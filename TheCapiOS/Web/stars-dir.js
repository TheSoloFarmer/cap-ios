/* Stars directory v2 (WS C). Loads ONE precomputed snapshot from the clip-api Worker (edge cached), keeps it on the device,
   sorts / filters / searches locally and renders a VIRTUALIZED grid so thousands of stars stay light. Wraps the legacy Stars
   functions from app.js instead of editing them: if the snapshot is unreachable and nothing is cached, everything falls back
   to the old path untouched. Follow = the shared personFollow / personFollowed (Following, Hot Scroll, follow manager). */
(function () {
  "use strict";
  var BASE = "https://clip-api.capdeck-node.workers.dev";
  var KEY = "stars_dir_v1";
  var SORTS = [["pop", "Popular"], ["trend", "Trending"], ["new", "New"], ["az", "A to Z"]];
  var COL = { u: 0, name: 1, f: 2, vM: 3, g: 4, flags: 5, cats: 6, av: 7, pop: 8, trend: 9, nw: 10, age: 11, pv: 12 };
  var SD = { on: false, failed: false, loaded: false, loading: false, items: [], keys: [], cats: [], v: "", ts: 0, sort: "pop", cat: 0, q: "", view: [], legacy: false, cols: 3, rowH: 200, colW: 110, top: 0, rows: new Map(), fromCache: false };
  var G = window;
  var orig = {};
  function $q(s) { return document.querySelector(s); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function nrm(s) { try { return String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, ""); } catch (e) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); } }
  function fmt(n) { n = +n || 0; if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M"; if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "K"; return String(n); }
  function wl() { try { return (typeof csOK === "function") ? csOK() : true; } catch (e) { return true; } }
  function avatar(av) {
    if (!av) return "";
    if (av.indexOf("c:") === 0) return "https://commons.wikimedia.org/wiki/Special:FilePath/" + encodeURIComponent(av.slice(2)) + "?width=240";
    return "https://userpic.redgifs.com/" + av;
  }
  function jget(url, ms) {
    var c = new AbortController(), t = setTimeout(function () { c.abort(); }, ms || 20000);
    return fetch(url, { signal: c.signal }).then(function (r) { clearTimeout(t); if (!r.ok) throw new Error("http " + r.status); return r.text(); }, function (e) { clearTimeout(t); throw e; });
  }
  // ---------- device cache (native KV when the APK has it, else localStorage; both optional) ----------
  function cacheGet() {
    try { if (typeof _kvGet === "function") { var kv = _kvGet(KEY); if (kv && kv.supported && kv.value) return kv.value; } } catch (e) {}
    try { return localStorage.getItem("thecap_" + KEY) || null; } catch (e) {} return null;
  }
  function cachePut(raw) {
    var ok = false;
    try { if (typeof _kvSet === "function") ok = _kvSet(KEY, raw); } catch (e) {}
    if (!ok) { try { localStorage.setItem("thecap_" + KEY, raw); } catch (e) {} }
  }
  function ingest(raw, fromCache) {
    var s = JSON.parse(raw);
    if (!s || !s.items || !s.items.length) throw new Error("empty");
    SD.items = s.items; SD.cats = s.cats || []; SD.v = s.v; SD.ts = s.ts || 0; SD.fromCache = !!fromCache;
    SD.keys = new Array(s.items.length);
    for (var i = 0; i < s.items.length; i++) SD.keys[i] = nrm(s.items[i][1]) + "|" + nrm(s.items[i][0]);
    SD.byU = null; SD.loaded = true;
  }
  function index() {   // lower username / normalized name -> row (for Following images)
    if (SD.byU) return SD.byU; var m = {};
    SD.items.forEach(function (r) { if (r[0] && r[0].indexOf("w:") !== 0) m[String(r[0]).toLowerCase()] = r; var k = nrm(r[1]); if (k && !m[k]) m[k] = r; });
    SD.byU = m; return m;
  }
  function load() {
    if (SD.loading) return Promise.resolve();
    SD.loading = true;
    var shown = SD.loaded, cached = shown ? null : cacheGet();
    if (cached) { try { ingest(cached, true); shown = true; } catch (e) {} }
    var net = jget(BASE + "/stars/meta", 12000).then(function (t) {
      var m = JSON.parse(t);
      if (shown && m.v === SD.v) { SD.ts = m.ts || SD.ts; SD.fromCache = false; return false; }
      return jget(BASE + "/stars/snapshot?v=" + encodeURIComponent(m.v), 30000).then(function (raw) { ingest(raw, false); cachePut(raw); return true; });
    });
    return net.then(function (changed) { SD.loading = false; SD.failed = false; return changed; }, function (e) {
      SD.loading = false; if (!SD.loaded) SD.failed = true; return false;
    });
  }
  // ---------- view model ----------
  function followedSet() {
    var s = {}; try { if (typeof followPeople === "function") followPeople().forEach(function (p) { s[String(p.name).toLowerCase()] = 1; s[nrm(p.name)] = 1; }); } catch (e) {}
    return s;
  }
  // Search also matches a performer's profile categories: a query that names (or is a common word for) a category pulls in everyone tagged with it.
  var ALIASES = { 14: "couple couples realcouple husband", 17: "kink fetish bdsm bondage femdom rough", 4: "milf mature mom stepmom", 22: "toys toy squirt squirting dildo vibrator",
    16: "trans shemale tgirl", 19: "hotwife swinger swingers cuckold cuck threesome", 2: "curvy bbw thick pawg", 7: "alt goth tattoo tattoos emo punk piercing",
    8: "latina latin", 1: "petite small tiny skinny", 13: "cosplay", 9: "asian", 3: "busty bigtits bigboobs boobs", 12: "fitness gym yoga muscle", 21: "anal",
    15: "lesbian girlgirl sapphic", 5: "redhead ginger", 20: "outdoor public outside flashing", 23: "cam camgirl cammodel webcam", 24: "studio studios brand",
    6: "blonde", 18: "feet foot footfetish", 10: "ebony black bbc interracial", 11: "indian desi", 103: "amateur homemade", 102: "creator", 101: "pro pornstar" };
  function catHits(q) {
    var ids = {}, any = false; if (q.length < 3) return null;
    SD.cats.forEach(function (c) {
      var hit = nrm(c[1]).indexOf(q) >= 0, al = ALIASES[c[0]];
      if (!hit && al) al.split(" ").forEach(function (a) { if (a === q || (q.length >= 4 && a.length >= 4 && (a.indexOf(q) === 0 || (q.indexOf(a) === 0 && q.length - a.length <= 2)))) hit = true; });
      if (hit) { ids[c[0]] = 1; any = true; }
    });
    return any ? ids : null;
  }
  function compute() {
    var items = SD.items, q = nrm(SD.q), cat = SD.cat, sort = SD.sort, out = [], fs = followedSet(); SD.fs = fs;
    var ix = sort === "trend" ? COL.trend : sort === "new" ? COL.nw : COL.pop;
    var ch = q ? catHits(q) : null;
    for (var i = 0; i < items.length; i++) {
      var r = items[i];
      if (cat && r[COL.cats].indexOf(cat) < 0) continue;
      if (q) {
        if (SD.keys[i].indexOf(q) < 0) {
          if (!ch) continue;
          var tagged = false; for (var k = 0; k < r[COL.cats].length; k++) if (ch[r[COL.cats][k]]) { tagged = true; break; }
          if (!tagged) continue;
        }
      }
      else {
        if ((sort === "trend" || sort === "new") && !(r[ix] > 0)) continue;
        if (fs[String(r[0]).toLowerCase()] || fs[nrm(r[1])]) continue;   // Discover hides the ones you follow (same rule as before)
      }
      out.push(r);
    }
    if (sort === "az") out.sort(function (a, b) { var ax = /^[a-z0-9]/i.test(a[1]) ? 0 : 1, bx = /^[a-z0-9]/i.test(b[1]) ? 0 : 1; return (ax - bx) || a[1].localeCompare(b[1]); });
    else if (q) out.sort(function (a, b) { var ap = nrm(a[1]).indexOf(q) === 0 ? 1 : 0, bp = nrm(b[1]).indexOf(q) === 0 ? 1 : 0; return (bp - ap) || (b[COL.pop] - a[COL.pop]); });
    else out.sort(function (a, b) { return (b[ix] - a[ix]) || (b[COL.f] - a[COL.f]); });
    // PROFILE-TAG matches (the chips on a creator's page: gangbang, amateur-girls, boobs ...) from the shared clip library, appended
    // after the name / category matches so nothing already shown jumps. Fetched once per query, then cached.
    if (q && !cat && q.length >= 3 && sort !== "az") {
      var tr = tagRowsFor(SD.q);
      if (tr && tr.length) {
        var have = {}; out.forEach(function (r) { have[String(r[0]).toLowerCase()] = 1; });
        tr.forEach(function (r) { var k = String(r[0]).toLowerCase(); if (!have[k]) { have[k] = 1; out.push(r); } });
      }
    }
    SD.view = out;
  }
  // ---------- profile-tag search (clip-api /rpc/creators_top, the same worker the directory snapshot comes from) ----------
  var TC = new Map();   // normalized query -> array of directory-shaped rows | "pending"
  function tagVariants(q) {
    var s = String(q || "").toLowerCase().trim().replace(/\s+/g, " "), v = [s];
    if (s.indexOf(" ") > 0) v.push(s.replace(/ /g, "-"));
    if (s.indexOf("-") > 0) v.push(s.replace(/-/g, " "));
    return v.filter(function (x, i) { return x && v.indexOf(x) === i; }).slice(0, 3);
  }
  function rowFor(c) {   // a creators_top row -> a directory row (the snapshot's own row when the creator is in it, else a light one)
    var nm = String(c.name || "").toLowerCase(); if (!nm) return null;
    var hit = index()[nm]; if (hit) return hit;
    return [nm, c.display || c.name, 0, 0, 0, 0, [], "", 0, 0, 0, -1, 0, (c.clips ? c.clips + " clip" + (c.clips === 1 ? "" : "s") : "")];
  }
  function tagRowsFor(q) {
    var key = nrm(q); if (!key) return null;
    var c = TC.get(key);
    if (c === "pending") return null;
    if (c) return c;
    TC.set(key, "pending");
    var variants = tagVariants(q);
    fetch(BASE + "/rpc/creators_top", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p_tags: variants, p_lim: 60 }) })
      .then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); })
      .then(function (list) {
        var rows = []; (Array.isArray(list) ? list : []).forEach(function (x) { var r = rowFor(x); if (r) rows.push(r); });
        TC.set(key, rows);
        if (SD.on && !SD.legacy && nrm(SD.q) === key && !stars.following) { var b = body(), y = b ? b.scrollTop : 0; render(false); if (b) b.scrollTop = y; }
      }, function () { TC.set(key, []); if (SD.on && nrm(SD.q) === key) { try { render(false); } catch (e) {} } });
    return null;
  }
  // ---------- virtual grid ----------
  function grid() { return $q("#starsGrid"); }
  function body() { return $q("#starsBody"); }
  function measure() {
    var g = grid(); if (!g) return false; var W = g.clientWidth; if (!W) return false;
    var gap = 12, minW = (document.documentElement.classList.contains("car") ? 150 : 104);
    SD.cols = Math.max(2, Math.floor((W + gap) / (minW + gap))); SD.colW = (W - gap * (SD.cols - 1)) / SD.cols;
    SD.gap = gap; SD.rowH = Math.round(SD.colW * 4 / 3 + 52 + gap);
    var b = body(); var gr = g.getBoundingClientRect(), br = b.getBoundingClientRect(); SD.top = gr.top - br.top + b.scrollTop;
    return true;
  }
  function cardEl(r, i) {
    var u = r[0], isW = u.indexOf("w:") === 0, name = r[1], fl = r[COL.flags];
    var c = document.createElement("div"); c.className = "star-card sd-card"; c.setAttribute("data-name", isW ? name : u); c.setAttribute("data-i", i);
    var letter = esc((name || "?").charAt(0).toUpperCase()), av = avatar(r[COL.av]);
    var img = av ? '<img data-src="' + esc(av) + '" alt="" referrerpolicy="no-referrer" decoding="async" data-fb="star" data-letter="' + letter + '" onload="this.className=\'ld\'" onerror="imgFallback(this)">' : '<div class="star-noimg">' + letter + '</div>';
    var b = "";
    if (fl & 2) b += '<span class="sd-b pro">Pro</span>';
    if (fl & 16) b += '<span class="sd-b rise">Rising</span>'; else if (fl & 32) b += '<span class="sd-b fresh">New</span>';
    var meta = r[COL.f] ? fmt(r[COL.f]) + " followers" : (r[COL.pv] ? fmt(r[COL.pv]) + " reads/mo" : (r[13] || "Pro performer"));
    if (SD.sort === "new" && r[COL.age] >= 0) meta = (r[COL.age] < 1 ? "today" : r[COL.age] + "d old") + " · " + fmt(r[COL.f]);
    var fs = SD.fs || {}, followed = !!(fs[String(u).toLowerCase()] || fs[nrm(name)] || fs[String(name).toLowerCase()]);
    c.innerHTML = '<div class="star-thumb">' + img + (b ? '<div class="sd-bs">' + b + "</div>" : "") +
      '<button class="star-follow' + (followed ? " on" : "") + '" type="button" aria-pressed="' + followed + '" aria-label="' + (followed ? "Following " : "Follow ") + esc(name) + '">' + iconStar(followed, 17) + "</button></div>" +
      '<div class="star-name">' + esc(name) + '</div><div class="sd-meta">' + esc(meta) + "</div>";
    // Pro stars open their full profile (bio, details, catalogue, Watch now); its "Creator clips" row leads on to the creator page.
    c.onclick = function () { try { if (isW || !wl() || (fl & 2)) openStar("", name); else openCreatorView(u); } catch (e) {} };
    c.querySelector(".star-follow").onclick = function (ev) { ev.stopPropagation(); follow(c, this, r); };
    return c;
  }
  function place(el, i) {
    var row = Math.floor(i / SD.cols), col = i % SD.cols;
    el.style.width = SD.colW + "px"; el.style.height = (SD.rowH - SD.gap) + "px";
    el.style.transform = "translate(" + Math.round(col * (SD.colW + SD.gap)) + "px," + (row * SD.rowH) + "px)";
  }
  function paint(force) {
    var g = grid(), b = body(); if (!g || !b || !SD.on || stars.following) return;
    if (!measure()) return;
    var n = SD.view.length, rows = Math.ceil(n / SD.cols);
    g.style.height = rows * SD.rowH + "px";
    var vh = b.clientHeight, st = b.scrollTop - SD.top;
    var r0 = Math.max(0, Math.floor(st / SD.rowH) - 2), r1 = Math.min(rows - 1, Math.ceil((st + vh) / SD.rowH) + 2);
    var lo = r0 * SD.cols, hi = Math.min(n - 1, (r1 + 1) * SD.cols - 1);
    if (force) { SD.rows.forEach(function (el) { el.remove(); }); SD.rows.clear(); }
    SD.rows.forEach(function (el, i) { if (i < lo || i > hi) { el.remove(); SD.rows.delete(i); } });
    var frag = document.createDocumentFragment();
    for (var i = lo; i <= hi; i++) { var el = SD.rows.get(i); if (!el) { el = cardEl(SD.view[i], i); SD.rows.set(i, el); frag.appendChild(el); } place(el, i); }
    g.appendChild(frag);
    SD.vr0 = Math.max(0, Math.floor(st / SD.rowH) - 1); SD.vr1 = Math.ceil((st + vh) / SD.rowH) + 1;
    if (!SD.fast) flushImgs();
  }
  // Images load only while the list is slow/idle: a fling creates no network + decode work, the cards pop in when it settles.
  function flushImgs() {
    SD.rows.forEach(function (el, i) {
      var r = Math.floor(i / SD.cols); if (r < SD.vr0 || r > SD.vr1) return;
      var im = el.firstChild && el.firstChild.firstChild; if (im && im.tagName === "IMG" && im.dataset.src) { im.src = im.dataset.src; im.removeAttribute("data-src"); }
    });
  }
  var raf = 0, lastY = 0, lastT = 0, idle = 0;
  function onScroll() { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; var b0 = body(), now = Date.now(), y = b0 ? b0.scrollTop : 0, v = Math.abs(y - lastY) / Math.max(1, now - lastT); lastY = y; lastT = now; paint(false); clearTimeout(idle); if (v > 1.2) { SD.fast = true; idle = setTimeout(function () { SD.fast = false; flushImgs(); }, 110); } else { SD.fast = false; flushImgs(); } var b = body(); if (b && !$q("#starsGridWrap").hidden) stars._scroll = b.scrollTop; }); }
  function render(resetScroll) {
    var g = grid(); if (!g) return;
    compute();
    g.classList.add("sd-virt"); g.classList.remove("sd-skel"); g.innerHTML = ""; SD.rows.clear();
    var b = body(); if (resetScroll && b) b.scrollTop = 0;
    paint(true);
    status();
    var ld = $q("#starsLoader"); if (ld) ld.hidden = true;
    var em = $q("#starsEmpty"); if (em) {
      if (!SD.view.length && !stars.following) {
        em.hidden = false;
        var q = SD.q.trim();
        if (q && TC.get(nrm(q)) === "pending") em.innerHTML = '<div class="se-big">Searching profile tags…</div>';
        else em.innerHTML = q ? '<div class="se-big">No match in the directory</div>Nothing called "' + esc(q) + '" here yet.<br><button class="btn small sd-legacy" type="button">Search all performers for "' + esc(q) + '"</button>' :
          (SD.sort === "trend" || SD.sort === "new") ? '<div class="se-big">Nothing here yet</div>Check back after the next daily update.' : '<div class="se-big">Nothing in this category</div>Try another one.';
        var lb = em.querySelector(".sd-legacy"); if (lb) lb.onclick = function () { legacySearch(q); };
      } else if (SD.on) em.hidden = true;
    }
  }
  function status() {
    var el = $q("#sdStatus"); if (!el) return;
    var ago = SD.ts ? Math.max(0, Math.round((Date.now() / 1000 - SD.ts) / 3600)) : null;
    el.textContent = SD.view.length.toLocaleString() + " star" + (SD.view.length === 1 ? "" : "s") + (SD.q ? " match" : "") + (ago != null ? " · updated " + (ago < 1 ? "just now" : ago < 48 ? ago + "h ago" : Math.round(ago / 24) + "d ago") : "") + (SD.fromCache && !SD.q ? " · offline copy" : "");
    el.hidden = !!stars.following;
  }
  // ---------- follow (shared with the rest of the app) ----------
  function follow(card, btn, r) {
    var u = r[0], isW = u.indexOf("w:") === 0, name = r[1], key = isW ? name : u;
    var was = false; try { was = personFollowed(key) || personFollowed(name); } catch (e) {}
    try {
      if (was) { personUnfollow(key); if (key !== name) personUnfollow(name); toast("Unfollowed " + name); }
      else { personFollow(key, (!isW && wl()) ? "creator" : "star"); toast("Following " + name); }
    } catch (e) {}
    try { csPaintChip(); } catch (e) {} try { updateFollowChipCount(); } catch (e) {}
    var now = !was; try { var f2 = SD.fs || (SD.fs = {}); [String(key).toLowerCase(), nrm(key), String(name).toLowerCase(), nrm(name)].forEach(function (k) { if (now) f2[k] = 1; else delete f2[k]; }); } catch (e) {}
    btn.classList.toggle("on", now); btn.innerHTML = iconStar(now, 17); btn.setAttribute("aria-pressed", now);
    if (now && !SD.q) {   // followed -> leaves Discover (rule unchanged): fade out, then close the gap
      card.style.transition = "opacity .2s ease"; card.style.opacity = "0";
      setTimeout(function () { var y = body().scrollTop; render(false); body().scrollTop = y; try { updateStarsMode(); } catch (e) {} }, 210);
    } else { try { updateStarsMode(); } catch (e) {} }
  }
  // ---------- controls ----------
  function syncActive() {   // active-category strip + filter-button badge
    var el = $q("#starActiveCat"), bd = $q("#starFBadge"); if (!el) return;
    var c = SD.cat ? SD.cats.filter(function (x) { return x[0] === SD.cat; })[0] : null;
    if (c) {
      el.hidden = false; el.innerHTML = '<button class="sac-pill" id="sacClear" type="button">' + esc(c[1]) + '<span class="sac-x">×</span></button>';
      $q("#sacClear").onclick = function () { SD.cat = 0; chips(); render(true); };
      if (bd) { bd.textContent = "1"; bd.hidden = false; }
    } else { el.hidden = true; el.innerHTML = ""; if (bd) bd.hidden = true; }
  }
  function chips() {
    var w = $q("#starCatsGrid") || $q("#starCats"); if (!w) return;
    var h = '<button class="star-cat' + (SD.cat ? "" : " active") + '" data-c="0">All</button>';
    SD.cats.forEach(function (c) { h += '<button class="star-cat' + (SD.cat === c[0] ? " active" : "") + '" data-c="' + c[0] + '">' + esc(c[1]) + '<span class="sd-n">' + fmt(c[3]) + "</span></button>"; });
    w.innerHTML = h; w.classList.add("sd-cats");
    w.querySelectorAll(".star-cat").forEach(function (b) {
      b.onclick = function () {
        SD.cat = +b.getAttribute("data-c"); SD.legacy = false; w.querySelectorAll(".star-cat").forEach(function (x) { x.classList.toggle("active", x === b); });
        var sh = $q("#starFilters"); if (sh) sh.hidden = true;
        render(true); syncActive();
      };
    });
    syncActive();
  }
  function sortCtl() {
    var slot = $q("#starSortSlot"); if (!slot) return;
    var allowed = SORTS.map(function (s) { return s[0]; });
    try { SD.sort = sortPref("stars2", SD.sort, allowed); } catch (e) {}
    slot.innerHTML = ""; slot.appendChild(buildSortControl(SORTS, SD.sort, function (v) { SD.sort = v; try { setSortPref("stars2", v); } catch (e) {} SD.legacy = false; render(true); }));
  }
  function ensureStatus() {
    if ($q("#sdStatus")) return; var g = grid(); if (!g) return;
    var s = document.createElement("div"); s.id = "sdStatus"; s.className = "sd-status"; s.setAttribute("aria-live", "polite"); g.parentElement.insertBefore(s, g);
  }
  function enable() {
    if (SD.on) return; SD.on = true; SD.legacy = false;
    ensureStatus(); sortCtl(); chips();
    var b = body(); if (b && !SD.bound) { b.addEventListener("scroll", onScroll, { passive: true }); SD.bound = true; }
    if (!SD.ro && G.ResizeObserver) { SD.ro = new ResizeObserver(function () { if (SD.on && !SD.legacy) { var y = body().scrollTop; paint(true); } }); SD.ro.observe(grid()); }
    document.documentElement.classList.add("sd-on");
  }
  function disable() {   // legacy path takes over (snapshot unavailable / user searched outside the directory)
    SD.on = false; document.documentElement.classList.remove("sd-on");
    var g = grid(); if (g) { g.classList.remove("sd-virt"); g.style.height = ""; g.innerHTML = ""; } SD.rows.clear();
    var s = $q("#sdStatus"); if (s) s.hidden = true;
  }
  function legacySearch(q) {
    SD.legacy = true; disable(); try { stars.query = q; orig.buildCatPills && orig.buildCatPills(); orig.loadStars(true); } catch (e) {}
  }
  function attach() {
    if (!wl()) return;
    var st = stars; if (!st) return;
    if (SD.on || SD.legacy) { if (SD.on) { paint(false); status(); } return; }
    var g = grid(); if (!g) return;
    ensureStatus();
    // first entry: cached copy paints instantly; otherwise skeletons while the (edge cached) snapshot loads
    var cachedNow = !SD.loaded && cacheGet();
    if (cachedNow) { try { ingest(cachedNow, true); } catch (e) {} }
    if (SD.loaded) { enable(); render(true); } else { try { g.classList.add("sd-skel"); skelGrid(g, 12, "star"); } catch (e) {} }
    var p = load();
    p.then(function (changed) {
      if (SD.loaded) { if (!SD.on) { enable(); render(true); } else if (changed) { var y = body().scrollTop; chips(); render(false); if (y < 40) body().scrollTop = 0; else body().scrollTop = y; } else { status(); } }
      else if (SD.failed) { g.classList.remove("sd-skel"); disable(); try { orig.buildCatPills(); orig.loadStars(true); } catch (e) {} }
    });
  }
  // ---------- wrap legacy functions (no app.js edit; if anything here throws, legacy keeps working) ----------
  function wrap() {
    ["enterStars", "loadStars", "renderStarsGrid", "buildCatPills", "syncCatPills", "followingStars"].forEach(function (n) { orig[n] = G[n]; });
    if (!orig.enterStars || !orig.loadStars) return;
    G.enterStars = function () { var r = orig.enterStars.apply(this, arguments); try { attach(); } catch (e) {} return r; };
    G.loadStars = function (reset) {
      if (SD.legacy && reset && !stars.query && wl() && SD.loaded) { SD.legacy = false; enable(); SD.q = ""; render(true); return; }
      if (wl() && !SD.failed && !SD.legacy) {   // directory mode (or still loading it): the legacy native feed must not paint into the grid
        if (SD.on && reset) { SD.q = (stars.query || "").trim(); stars.loading = false; render(true); }
        return;
      }
      return orig.loadStars.apply(this, arguments);
    };
    orig.onStarsDir = G.onStarsDir; if (orig.onStarsDir) G.onStarsDir = function (p) { if (wl() && !SD.failed && !SD.legacy) return; return orig.onStarsDir.apply(this, arguments); };
    G.renderStarsGrid = function () {
      if (SD.on && !SD.legacy && wl() && !stars.following) { render(false); try { updateStarsMode(); } catch (e) {} return; }
      if (SD.on && stars.following) { var g = grid(); if (g) { g.classList.remove("sd-virt"); g.style.height = ""; SD.rows.clear(); } var s = $q("#sdStatus"); if (s) s.hidden = true; }
      return orig.renderStarsGrid.apply(this, arguments);
    };
    G.buildCatPills = function () { if (SD.on || (!SD.failed && !SD.legacy && wl())) return; return orig.buildCatPills.apply(this, arguments); };
    G.syncCatPills = function () { if (SD.on && !SD.legacy) return; return orig.syncCatPills.apply(this, arguments); };
    G.followingStars = function () {   // the Following grid borrows directory images for people it only knows by name
      var out = orig.followingStars.apply(this, arguments);
      try { if (SD.loaded) { var m = index(); out.forEach(function (p) { if (!p.image) { var r = m[String(p.name).toLowerCase()] || m[nrm(p.name)]; if (r && r[COL.av]) p.image = avatar(r[COL.av]); } }); } } catch (e) {}
      return out;
    };
    // leaving Following -> back to Discover must re-enter virtual mode
    var rf = orig.starsRefresh = G.starsRefresh;   // Refresh: also re-check for a newer snapshot
    if (rf) G.starsRefresh = function () { var r = rf.apply(this, arguments); try { if (SD.on) SD.loading = false, load().then(function (c) { if (c) { chips(); render(false); } }); } catch (e) {} return r; };
  }
  G.StarsDir = { state: SD, load: load, render: render, wrap: wrap, syncActive: syncActive, _fmt: fmt, _avatar: avatar };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wrap); else wrap();
})();
