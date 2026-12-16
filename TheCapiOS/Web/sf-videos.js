/* =====================================================================================
 * sf-videos.js — VIDEOS discovery surface for "The Cap" Study Mode Fusion.
 * Exposes window.SFVideos.render(container).  Authority: Developer Spec §3.3 + §8, board
 * panels 4 (Videos–Discover), 5 (Videos–Categories), 6 (Educators), 8 (Video Detail).
 *
 * REUSE, never rebuild:
 *   • grid grammar from study-fusion.css — .sf tokens, .sf-cv/.sf-cv-frame/.sf-cv-play/
 *     .sf-cv-dur/.sf-cv-name/.sf-cv-meta, .sf-badge.v, .sf-grid, .sf-shelf, .sf-chips/.sf-chip,
 *     .sf-search, .sf-sechead, .sf-cats/.cat-tile, .sf-tile, .sf-load/.sf-empty, .hs-reveal.
 *   • the EXISTING player + handlers from app.js — studyPlayYt / studyPlayPlaylist (NO new
 *     player, per spec), studySavedToggle / studySavedHas (save state), openEducator (educator
 *     route), eduAvatar (real channel photo), studyCourseSubjects / studyFocusCtx / userExams /
 *     allEducators / defaultEducators (seed data from courses.js), jget + STUDY_WORKER (worker).
 *
 * Every app/courses.js global is feature-detected with typeof and degrades gracefully if absent
 * (so the surface still renders when loaded standalone or when the worker is unreachable).
 * Inline SVG icons only — never emoji.  Flat CSS motion only; honours prefers-reduced-motion.
 * ===================================================================================== */
(function () {
  "use strict";
  var G = (typeof window !== "undefined") ? window : this;

  /* ---------------- safe refs to app.js / courses.js globals ---------------- */
  var ESC = (typeof esc === "function") ? esc : function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  };
  var WORKER = (typeof STUDY_WORKER === "string" && STUDY_WORKER) ? STUDY_WORKER : "https://get.capdeck-node.workers.dev";

  function toastMsg(m) { try { if (typeof toast === "function") toast(m); } catch (e) {} }
  function hap() { try { if (typeof hapticTap === "function") hapticTap(); } catch (e) {} }
  function trackE(k, v) { try { if (typeof track === "function") track(k, v); } catch (e) {} }
  function openUrl(u) { try { if (typeof studyOpen === "function") return studyOpen(u); } catch (e) {} try { G.open(u, "_blank"); } catch (e) {} }

  /* worker JSON through the censorship-resilient /j proxy (app.js jget) when present. */
  function yget(url) {
    if (typeof jget === "function") { try { return Promise.resolve(jget(url)); } catch (e) { return Promise.reject(e); } }
    if (typeof fetch !== "function") return Promise.reject(0);
    var u = url.indexOf(WORKER) === 0 ? url : WORKER + "/j?u=" + encodeURIComponent(url);
    return fetch(u).then(function (r) { if (!r.ok) throw 0; return r.json(); });
  }
  function ytSearch(q, type, max) {
    try {
      var url = WORKER + "/yt_search?q=" + encodeURIComponent(q) + "&type=" + type + "&max=" + (max || 8);
      /* The first call after launch can lose the race with a cold worker/network (9 s timeout) and used to
         show "No series found" until the user tapped Retry. Try once more automatically before giving up. */
      var once = function () { return yget(url).then(function (j) { return (j && j.items) || []; }).catch(function () { return []; }); };
      return once().then(function (items) {
        if (items.length) return items;
        return new Promise(function (r) { setTimeout(r, 1200); }).then(once);
      });
    } catch (e) { return Promise.resolve([]); }
  }

  function focusCtx() { try { return (typeof studyFocusCtx === "function") ? studyFocusCtx() : null; } catch (e) { return null; } }
  function seedQuery() { var c = focusCtx(); return (c && c.q) ? c.q : "competitive exam"; }
  /* Current-Affairs seed — mirrors app.js renderCurrentAffairs: "<exam name> current affairs",
     seeded from studyFocusCtx() exactly like the other rails; generic fallback when no exam picked. */
  function caSeed() { var c = focusCtx(); var base = (c && c.name) ? c.name : ""; return (base || "competitive exam") + " current affairs"; }
  function subjectsList(limit) { try { return (typeof studyCourseSubjects === "function") ? (studyCourseSubjects(limit) || []) : []; } catch (e) { return []; } }
  function educatorsList() {
    try { if (typeof allEducators === "function") { var a = allEducators(); if (a && a.length) return a; } } catch (e) {}
    try { if (typeof defaultEducators === "function") return defaultEducators() || []; } catch (e) {}
    return [];
  }
  /* EVERY curated channel across ALL exam groups (the full union of STUDY_COURSES[*].top_channels),
     deduped by name — shaped like app.js educators ({name,note,group,label}) so eduAvatar/openEducator
     work unchanged. This is "ALL the famous channels we've curated", not just the focused exam's. */
  function allCuratedChannels() {
    var C = G.STUDY_COURSES; if (!C) return [];
    var out = [], seen = {};
    Object.keys(C).forEach(function (g) {
      var grp = C[g]; if (!grp || !grp.top_channels) return;
      grp.top_channels.forEach(function (ch) {
        var k = (ch.name || "").toLowerCase().trim();
        if (k && !seen[k]) { seen[k] = 1; out.push({ name: ch.name, note: ch.note || "", group: g, label: grp.label }); }
      });
    });
    return out;
  }
  /* The channel directory the surface shows: focused-exam channels FIRST (personalized), then every
     other curated channel appended (complete + reachable). Degrades to the app's own educator list. */
  function channelsList() {
    var all = allCuratedChannels();
    var focus = educatorsList();
    if (!all.length) return focus;
    var seen = {}, out = [];
    focus.concat(all).forEach(function (e) { var k = (e.name || "").toLowerCase().trim(); if (k && !seen[k]) { seen[k] = 1; out.push(e); } });
    return out;
  }
  /* subject-based categories (board panel 5) → fall back to the course GROUPS when no exam focus. */
  function categoriesList() {
    var subs = subjectsList(0);
    if (subs.length) return subs.map(function (x) { return { name: x.subject.name, yt: x.subject.yt_query, key: x.subject.key }; });
    var C = G.STUDY_COURSES;
    if (C) return Object.keys(C).map(function (g) {
      var grp = C[g]; var s0 = grp.subjects && grp.subjects[0];
      return { name: grp.label || g, yt: (s0 && s0.yt_query) || ((grp.label || g) + " full course"), key: g };
    });
    return [];
  }

  /* ---------------- save state (reuses app.js Study Library) ---------------- */
  function savedHas(c) {
    try { if (typeof studySavedHas === "function" && typeof studyRefKey === "function") return studySavedHas(studyRefKey(c)); } catch (e) {}
    return false;
  }
  function toggleSave(c) { try { if (typeof studySavedToggle === "function") return !!studySavedToggle(c); } catch (e) {} return false; }

  /* ---------------- playback (reuses the EXISTING player) ---------------- */
  function playYt(id, title) {
    if (typeof studyPlayYt === "function") return studyPlayYt(id, title);
    trackE("sfv_video", title || id); openUrl("https://www.youtube.com/watch?v=" + encodeURIComponent(id));
  }
  function playPl(id, title) {
    if (typeof studyPlayPlaylist === "function") return studyPlayPlaylist(id, title);
    trackE("sfv_series", title || id); openUrl("https://www.youtube.com/playlist?list=" + encodeURIComponent(id));
  }

  /* ---------------- inline SVG icons (no emoji) ---------------- */
  function icVideo(s) { s = s || 22; return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5.5" width="14" height="13" rx="2.5"/><path d="M16.5 10l5-3v10l-5-3z"/></svg>'; }
  function icSearch() { return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.2-3.2"/></svg>'; }
  function icPlay(s) { s = s || 44; return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="rgba(6,36,31,.6)" stroke="#3fd6bf" stroke-width="1.3"/><path d="M10 8.5l6 3.5-6 3.5z" fill="#aef8ea"/></svg>'; }
  function icPlaySm(s) { s = s || 16; return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="currentColor" aria-hidden="true"><path d="M8 6.5l10 5.5-10 5.5z"/></svg>'; }
  function icBookmark(on) { return '<svg viewBox="0 0 24 24" width="16" height="16" fill="' + (on ? "currentColor" : "none") + '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/></svg>'; }
  function icChevron() { return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'; }
  function icBack() { return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>'; }
  function icClose() { return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; }
  function icEmpty() { return '<svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5.5" width="14" height="13" rx="2.5"/><path d="M16.5 10l5-3v10l-5-3z"/></svg>'; }

  /* ---------------- small helpers ---------------- */
  var _uid = 0; function uid() { return "v" + (++_uid); }
  var OPEN = {}; /* uid -> card object (used by both open + save handlers) */
  function gid(id) { return document.getElementById(id); }
  function hashHue(t) { var h = 0, s = String(t || ""); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; var hues = [168, 192, 205, 150, 262, 28, 318]; return hues[h % hues.length]; }
  function tileBg(t) { var h = hashHue(t); return "background:linear-gradient(150deg,hsl(" + h + ",42%,30%),hsl(" + ((h + 40) % 360) + ",48%,16%))"; }
  function tileHtml(t, sub) { return '<span class="sf-tile" style="' + tileBg(t) + '"><span class="sf-tile-t">' + ESC(t) + '</span>' + (sub ? '<span class="sf-tile-a">' + ESC(sub) + '</span>' : '') + '</span>'; }

  function sechead(title, moreLabel, moreFilter) {
    var more = moreLabel ? '<button class="sf-more" data-more="' + ESC(moreFilter) + '">' + ESC(moreLabel) + ' ' + icChevron() + '</button>' : '';
    return '<div class="sf-sechead"><h3>' + ESC(title) + '</h3>' + more + '</div>';
  }
  function loaderLine() { return '<div class="sf-load">Loading…</div>'; }
  function skelCards(n) { var s = ""; for (var i = 0; i < (n || 6); i++) s += '<div class="sf-cv sfv-skel"><div class="sf-cv-frame"></div><div class="sf-cv-name sfv-skel-l"></div></div>'; return s; }
  function emptyBlock(msg, retryFn) {
    var d = document.createElement("div"); d.className = "sf-empty";
    d.innerHTML = '<div style="opacity:.6;margin-bottom:8px">' + icEmpty() + '</div>' + ESC(msg || "Nothing here right now.") + (retryFn ? '<div><button class="sfv-retry" type="button">Retry</button></div>' : '');
    if (retryFn) { var b = d.querySelector(".sfv-retry"); if (b) b.onclick = function () { hap(); retryFn(); }; }
    return d;
  }

  /* ---------------- card model + markup ---------------- */
  function mkVideo(v) {
    return { uid: uid(), kind: "video", isSeries: false, id: v.videoId, title: v.title || "Untitled",
      meta: v.channel || "", thumb: v.thumb || "", dur: v.duration || v.lengthText || v.length || "",
      ref: { t: "yt", v: v.videoId } };
  }
  function mkSeries(p) {
    var cnt = p.count || p.videoCount || p.videoCountText || 0;
    return { uid: uid(), kind: "lecture", isSeries: true, id: p.playlistId, title: p.title || "Course",
      meta: p.channel || "", thumb: p.thumb || "", count: cnt, ref: { t: "pl", id: p.playlistId } };
  }
  function durBadge(c) {
    if (c.isSeries) { if (typeof c.count === "number" && c.count > 0) return '<span class="sf-cv-dur">' + c.count + ' videos</span>'; if (typeof c.count === "string" && c.count) return '<span class="sf-cv-dur">' + ESC(c.count) + '</span>'; return ''; }
    return c.dur ? '<span class="sf-cv-dur">' + ESC(c.dur) + '</span>' : '';
  }
  function cardHtml(c) {
    OPEN[c.uid] = c;
    var frame = c.thumb
      ? '<img src="' + ESC(c.thumb) + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">'
      : tileHtml(c.title, c.meta);
    var badge = c.isSeries ? '<span class="sf-badge v">SERIES</span>' : '';
    var play = '<span class="sf-cv-play">' + icPlay(44) + '</span>';
    var saved = savedHas(c);
    var save = '<button class="sfv-cv-save' + (saved ? " on" : "") + '" data-save="' + c.uid + '" aria-label="Save to Study Library" title="Save to Study Library">' + icBookmark(saved) + '</button>';
    return '<div class="sf-cv" data-open="' + c.uid + '">'
      + '<div class="sf-cv-frame">' + frame + badge + play + durBadge(c) + save + '</div>'
      + '<div class="sf-cv-name">' + ESC(c.title) + '</div>'
      + (c.meta ? '<div class="sf-cv-meta">' + ESC(c.meta) + '</div>' : '')
      + '</div>';
  }
  function openCard(c) { if (c.isSeries) openDetail(c); else { hap(); playYt(c.id, c.title); } }

  function wireCards(root) {
    root.querySelectorAll("[data-open]").forEach(function (el) {
      el.onclick = function (e) { if (e.target.closest("[data-save]")) return; var c = OPEN[el.getAttribute("data-open")]; if (c) openCard(c); };
    });
    root.querySelectorAll("[data-save]").forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation(); var c = OPEN[b.getAttribute("data-save")]; if (!c) return;
        var on = toggleSave(c); b.classList.toggle("on", on); b.innerHTML = icBookmark(on);
        hap(); toastMsg(on ? "Saved to Study Library" : "Removed from Study Library");
      };
    });
  }

  function fillInto(node, cards, kind, retryFn) {
    if (!node) return;
    if (!cards.length) { node.innerHTML = ""; node.appendChild(emptyBlock(kind === "shelf" ? "No series found — check your connection." : "No videos found — check your connection.", retryFn)); return; }
    node.innerHTML = cards.map(cardHtml).join(""); wireCards(node);
  }

  /* ---------------- educators (board panels 4 + 6) ---------------- */
  function educatorsHtml(list) {
    return '<div class="sfv-eds">' + list.map(function (e, i) {
      var av = (typeof eduAvatar === "function") ? eduAvatar(e.name) : '<span class="sfv-ed-fallback">' + ESC((String(e.name || "E").trim()[0] || "E").toUpperCase()) + '</span>';
      return '<button class="sfv-ed" data-ed="' + i + '">'
        + '<span class="sfv-ed-av">' + av + '</span>'
        + '<span class="sfv-ed-b"><span class="sfv-ed-n">' + ESC(e.name) + '</span><span class="sfv-ed-note">' + ESC(e.note || e.label || "") + '</span></span>'
        + '<span class="sfv-ed-go">' + icChevron() + '</span></button>';
    }).join("") + '</div>';
  }
  function wireEds(root, list) {
    root.querySelectorAll(".sfv-ed").forEach(function (b) {
      b.onclick = function () { hap(); openEd(list[+b.getAttribute("data-ed")]); };
    });
  }
  /* compact channel directory — small circular avatar + name, ONE tidy grid that holds EVERY
     curated channel without the clutter of full-width rows. Avatars are real (eduAvatar). */
  function edAvatar(e) {
    if (typeof eduAvatar === "function") return eduAvatar(e.name);
    return '<span class="sfv-ed-fallback">' + ESC((String(e.name || "E").trim()[0] || "E").toUpperCase()) + '</span>';
  }
  function channelGridHtml(list) {
    return '<div class="sfv-chgrid">' + list.map(function (e, i) {
      return '<button class="sfv-ch" data-ch="' + i + '" title="' + ESC(e.name) + '">'
        + '<span class="sfv-ch-av">' + edAvatar(e) + '</span>'
        + '<span class="sfv-ch-n">' + ESC(e.name) + '</span></button>';
    }).join("") + '</div>';
  }
  function wireChannels(root, list) {
    root.querySelectorAll(".sfv-ch").forEach(function (b) {
      b.onclick = function () { hap(); openEd(list[+b.getAttribute("data-ch")]); };
    });
  }
  function openEd(ed) {
    if (!ed) return;
    if (typeof openEducator === "function") { trackE("sfv_educator", ed.name || ""); return openEducator(ed); }
    /* graceful fallback: find & play the educator's full course */
    trackE("sfv_educator_fallback", ed.name || "");
    ytSearch((ed.name || "") + " full course", "playlist", 1).then(function (items) {
      var p = items.filter(function (i) { return i.playlistId; })[0];
      if (p) openDetail(mkSeries(p)); else toastMsg("Couldn't load courses right now.");
    });
  }

  /* ---------------- section loaders ---------------- */
  function loadFeatured(node) {
    if (!node) return;
    var subs = subjectsList(3), queries;
    if (subs.length) queries = subs.map(function (x) { return x.subject.yt_query; });
    else queries = [seedQuery() + " full course"];
    Promise.all(queries.map(function (q) { return ytSearch(q, "playlist", 2); })).then(function (groups) {
      var seen = {}, cards = [];
      groups.forEach(function (items) {
        items.forEach(function (p) { if (p.playlistId && !seen[p.playlistId]) { seen[p.playlistId] = 1; cards.push(mkSeries(p)); } });
      });
      fillInto(node, cards.slice(0, 8), "shelf", function () { node.innerHTML = loaderLine(); loadFeatured(node); });
    });
  }
  /* Current Affairs — short exam-oriented news clips via the worker, rendered as standard .sf-cv
     video cards that play through the existing player (studyPlayYt). Feature-detected end-to-end:
     if nothing can be sourced it degrades to NOTHING (railMode removes the whole section; the
     dedicated view shows an honest empty+Retry — never a broken empty rail). */
  function loadCurrentAffairs(node, railMode, max) {
    if (!node) return;
    ytSearch(caSeed(), "video", max || 12).then(function (items) {
      var vids = items.filter(function (i) { return i.videoId; }).map(mkVideo);
      if (!vids.length) {
        if (railMode) { var w = gid("sfvCAWrap"); if (w && w.parentNode) w.parentNode.removeChild(w); return; }
        node.innerHTML = ""; node.appendChild(emptyBlock("No current affairs found — check your connection.", function () { node.innerHTML = skelCards(6); loadCurrentAffairs(node, false, max); }));
        return;
      }
      fillInto(node, vids, "grid", railMode ? null : function () { node.innerHTML = skelCards(6); loadCurrentAffairs(node, false, max); });
    });
  }
  function renderCatsInto(node) {
    if (!node) return;
    var cats = categoriesList();
    if (!cats.length) { node.appendChild(emptyBlock("Pick an exam to see subject categories.")); return; }
    node.innerHTML = '<div class="sf-cats">' + cats.map(function (c, i) {
      return '<button class="cat-tile" data-cat="' + i + '"><span class="sf-tile" style="' + tileBg(c.name) + '"></span><span class="cat-tile__facet"></span><span class="cat-tile__label">' + ESC(c.name) + '</span></button>';
    }).join("") + '</div>';
    node.querySelectorAll(".cat-tile").forEach(function (b) { b.onclick = function () { hap(); openSubject(cats[+b.getAttribute("data-cat")]); }; });
  }

  /* ---------------- filter views ---------------- */
  /* DEFAULT "All" view — ONE clean block per section, in the owner's order:
     Lecture Series (shelf) · Famous Channels (ALL curated, compact grid) · Current Affairs ·
     Browse by Subject. No redundant stacked video rails (the old generic "Popular" grid is gone). */
  function renderAll(body) {
    body.innerHTML =
      sechead("Lecture Series", "See all", "series") + '<div class="sf-shelf" id="sfvFeat">' + loaderLine() + '</div>'
      + sechead("Famous Channels", "See all", "educators") + '<div id="sfvEds"></div>'
      + '<div id="sfvCAWrap">' + sechead("Current Affairs", "See all", "ca") + '<div class="sf-grid" id="sfvCA">' + skelCards(4) + '</div></div>'
      + sechead("Browse by subject", "See all", "subjects") + '<div id="sfvCats"></div>';
    wireMore(body);
    loadFeatured(gid("sfvFeat"));
    /* ALL curated channels, present + reachable right here (not a trimmed 6). */
    var chans = channelsList();
    var edNode = gid("sfvEds");
    if (chans.length) { edNode.innerHTML = channelGridHtml(chans); wireChannels(edNode, chans); }
    else edNode.appendChild(emptyBlock("No channel list yet — pick your exam to tailor this."));
    loadCurrentAffairs(gid("sfvCA"), true, 12);
    renderCatsInto(gid("sfvCats"));
  }
  function renderSeriesView(body) {
    var subs = subjectsList(8);
    if (subs.length) {
      body.innerHTML = subs.map(function (x) {
        return sechead(x.subject.name + " — full courses") + '<div class="sf-grid" data-pl="' + ESC(x.subject.yt_query) + '">' + skelCards(4) + '</div>';
      }).join("");
      body.querySelectorAll("[data-pl]").forEach(function (node) {
        var q = node.getAttribute("data-pl");
        ytSearch(q, "playlist", 6).then(function (items) { fillInto(node, items.filter(function (i) { return i.playlistId; }).map(mkSeries), "grid"); });
      });
    } else {
      body.innerHTML = sechead("Full lecture series") + '<div class="sf-grid" id="sfvSer">' + skelCards(6) + '</div>';
      ytSearch(seedQuery() + " full course", "playlist", 15).then(function (items) {
        fillInto(gid("sfvSer"), items.filter(function (i) { return i.playlistId; }).map(mkSeries), "grid", function () { renderSeriesView(body); });
      });
    }
  }
  /* Full channel directory — every curated channel, rows with their note (the richer "See all"). */
  function renderEducatorsView(body) {
    var eds = channelsList();
    if (!eds.length) { body.innerHTML = ""; body.appendChild(emptyBlock("No channels yet — pick your exam to see coaching channels for it.")); return; }
    body.innerHTML = sechead("Famous Channels · " + eds.length) + '<div id="sfvEdsAll"></div>';
    var node = gid("sfvEdsAll"); node.innerHTML = educatorsHtml(eds); wireEds(node, eds);
  }
  function renderSubjectsView(body) {
    body.innerHTML = sechead("Browse by subject") + '<div id="sfvCatsAll"></div>';
    renderCatsInto(gid("sfvCatsAll"));
  }
  function renderCaView(body) {
    body.innerHTML = sechead("Current Affairs") + '<div class="sf-grid" id="sfvCAAll">' + skelCards(6) + '</div>';
    loadCurrentAffairs(gid("sfvCAAll"), false, 24);
    trackE("sfv_ca", (focusCtx() || {}).name || "");
  }
  function openSubject(cat) {
    if (!cat) return;
    var body = gid("sfvBody"); if (!body) return;
    body.innerHTML = '<button class="sfv-subback" type="button">' + icBack() + ' Subjects</button>'
      + sechead(ESC(cat.name) + " — courses") + '<div class="sf-shelf" id="suPl">' + loaderLine() + '</div>'
      + sechead("Video lessons") + '<div class="sf-grid" id="suV">' + skelCards(6) + '</div>';
    var back = body.querySelector(".sfv-subback"); if (back) back.onclick = function () { hap(); applyFilter("subjects"); };
    ytSearch(cat.yt, "playlist", 8).then(function (items) { fillInto(gid("suPl"), items.filter(function (i) { return i.playlistId; }).map(mkSeries), "shelf"); });
    ytSearch(cat.yt, "video", 12).then(function (items) { fillInto(gid("suV"), items.filter(function (i) { return i.videoId; }).map(mkVideo), "grid"); });
    trackE("sfv_subject", cat.name || "");
  }

  /* ---------------- search ---------------- */
  function renderSearch(body, q) {
    var eds = channelsList().filter(function (e) {
      var t = ((e.name || "") + " " + (e.note || "") + " " + (e.label || "")).toLowerCase();
      return t.indexOf(q.toLowerCase()) >= 0;
    });
    body.innerHTML =
      (eds.length ? sechead("Channels") + '<div id="sfvSrEd"></div>' : "")
      + sechead("Series") + '<div class="sf-shelf" id="sfvSrPl">' + loaderLine() + '</div>'
      + sechead("Videos") + '<div class="sf-grid" id="sfvSrV">' + skelCards(6) + '</div>';
    if (eds.length) { var en = gid("sfvSrEd"); en.innerHTML = educatorsHtml(eds.slice(0, 6)); wireEds(en, eds.slice(0, 6)); }
    ytSearch(q, "playlist", 10).then(function (items) { fillInto(gid("sfvSrPl"), items.filter(function (i) { return i.playlistId; }).map(mkSeries), "shelf", function () { renderSearch(body, q); }); });
    ytSearch(q, "video", 14).then(function (items) { fillInto(gid("sfvSrV"), items.filter(function (i) { return i.videoId; }).map(mkVideo), "grid", function () { renderSearch(body, q); }); });
    trackE("sfv_search", q);
  }

  /* ---------------- video detail sheet (board panel 8) — NOT a player ---------------- */
  function openDetail(c) {
    var sheet = document.createElement("div"); sheet.className = "sfv-sheet sf";
    var saved = savedHas(c);
    sheet.innerHTML =
      '<div class="sfv-sheet-card">'
      + '<button class="sfv-close" type="button" aria-label="Close">' + icClose() + '</button>'
      + '<div class="sfv-grip"></div>'
      + '<div class="sfv-sheet-hero">' + (c.thumb ? '<img src="' + ESC(c.thumb) + '" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">' : tileHtml(c.title, c.meta)) + '<button class="sfv-sheet-play" type="button" aria-label="Play">' + icPlay(58) + '</button></div>'
      + '<div class="sfv-sheet-title">' + ESC(c.title) + '</div>'
      + (c.meta ? '<div class="sfv-sheet-sub">' + ESC(c.meta) + (c.isSeries ? " · lecture series" : "") + '</div>' : '')
      + '<div class="sfv-sheet-actions">'
      + '<button class="sfv-btn pri" type="button" data-play>' + icPlaySm(16) + ' ' + (c.isSeries ? "Play series" : "Play") + '</button>'
      + '<button class="sfv-btn sec' + (saved ? " on" : "") + '" type="button" data-save>' + icBookmark(saved) + ' <span>' + (saved ? "Saved" : "Save") + '</span></button>'
      + '</div>'
      + sechead(c.isSeries ? "More lessons like this" : "Related lessons")
      + '<div id="sfvEp">' + loaderLine() + '</div>'
      + '</div>';
    document.body.appendChild(sheet);
    trackE("sfv_detail", c.title || "");

    function close() { if (sheet.parentNode) sheet.parentNode.removeChild(sheet); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", onKey);
    sheet.addEventListener("click", function (e) { if (e.target === sheet) close(); });
    sheet.querySelector(".sfv-close").onclick = close;

    function play() { hap(); if (c.isSeries) playPl(c.id, c.title); else playYt(c.id, c.title); }
    sheet.querySelector(".sfv-sheet-play").onclick = play;
    sheet.querySelector("[data-play]").onclick = play;
    sheet.querySelector("[data-save]").onclick = function () {
      var on = toggleSave(c); var btn = sheet.querySelector("[data-save]");
      btn.classList.toggle("on", on); btn.innerHTML = icBookmark(on) + ' <span>' + (on ? "Saved" : "Save") + '</span>';
      hap(); toastMsg(on ? "Saved to Study Library" : "Removed from Study Library");
    };

    /* real related lessons (search results — honestly labelled; the primary Play uses the real
       playlist/video via the existing player). */
    var epNode = sheet.querySelector("#sfvEp");
    ytSearch(((c.title || "") + " " + (c.meta || "")).trim() || seedQuery(), "video", 12).then(function (items) {
      var vids = items.filter(function (i) { return i.videoId; });
      if (!vids.length) { epNode.innerHTML = ""; epNode.appendChild(emptyBlock("No related lessons found.")); return; }
      epNode.innerHTML = vids.map(function (v, i) {
        var th = v.thumb ? '<img src="' + ESC(v.thumb) + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">' : tileHtml(v.title, "");
        return '<div class="sfv-ep" data-ep="' + i + '"><span class="sfv-ep-th">' + th + '<span class="sf-cv-play">' + icPlay(26) + '</span></span>'
          + '<span class="sfv-ep-b"><span class="sfv-ep-t">' + ESC(v.title || "Lesson") + '</span>' + (v.channel ? '<span class="sfv-ep-ch">' + ESC(v.channel) + '</span>' : '') + '</span></div>';
      }).join("");
      epNode.querySelectorAll(".sfv-ep").forEach(function (row) {
        row.onclick = function () { var v = vids[+row.getAttribute("data-ep")]; if (v) { hap(); playYt(v.videoId, v.title); } };
      });
    });
  }

  /* ---------------- shell + routing ---------------- */
  var ROOT = null;
  var STATE = { filter: "all", q: "" };
  var CHIPS = [["all", "All"], ["series", "Lecture Series"], ["educators", "Educators"], ["ca", "Current Affairs"], ["subjects", "Subjects"]];

  function wireMore(scope) {
    scope.querySelectorAll("[data-more]").forEach(function (b) { b.onclick = function () { hap(); applyFilter(b.getAttribute("data-more")); }; });
  }
  function chipsHtml() {
    return '<div class="sf-chips" id="sfvChips">' + CHIPS.map(function (c) {
      return '<button class="sf-chip' + (c[0] === STATE.filter ? " on" : "") + '" data-f="' + c[0] + '">' + ESC(c[1]) + '</button>';
    }).join("") + '</div>';
  }
  function applyFilter(key) {
    STATE.filter = key;
    if (ROOT) ROOT.querySelectorAll("#sfvChips .sf-chip").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-f") === key); });
    var body = gid("sfvBody"); if (!body) return;
    body.className = "hs-reveal"; body.innerHTML = "";
    /* restart the reveal animation */
    void body.offsetWidth; body.classList.add("hs-reveal");
    if (STATE.q) return renderSearch(body, STATE.q);
    if (key === "series") return renderSeriesView(body);
    if (key === "ca") return renderCaView(body);
    if (key === "educators") return renderEducatorsView(body);
    if (key === "subjects") return renderSubjectsView(body);
    return renderAll(body);
  }

  function render(container) {
    if (!container) return;
    OPEN = {};
    var root = document.createElement("div");
    root.className = "sf sfv-root hs-reveal";
    root.innerHTML =
      '<div class="sf-head"><span class="sf-head-ic">' + icVideo(22) + '</span>'
      + '<div><h2>Videos</h2><p>Lecture series, courses &amp; educators — watch free or download</p></div></div>'
      + '<div class="sf-search"><span>' + icSearch() + '</span><input type="search" id="sfvQ" placeholder="Search lectures, courses, educators…" autocomplete="off" autocapitalize="off"></div>'
      + chipsHtml()
      + '<div id="sfvBody" class="hs-reveal"></div>';
    container.innerHTML = "";
    container.appendChild(root);
    ROOT = root;

    root.querySelectorAll("#sfvChips .sf-chip").forEach(function (b) {
      b.onclick = function () { hap(); STATE.q = ""; var inp = gid("sfvQ"); if (inp) inp.value = ""; applyFilter(b.getAttribute("data-f")); };
    });
    var inp = gid("sfvQ"); var deb = null;
    function runSearch() { var q = (inp.value || "").trim(); if (q === STATE.q) return; STATE.q = q; var body = gid("sfvBody"); if (!body) return; body.innerHTML = ""; if (!q) return applyFilter(STATE.filter); renderSearch(body, q); }
    if (inp) {
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); clearTimeout(deb); runSearch(); } });
      inp.addEventListener("input", function () { clearTimeout(deb); deb = setTimeout(runSearch, 480); });
    }
    STATE.q = "";
    applyFilter(STATE.filter || "all");
    trackE("sfv_open", STATE.filter || "all");
  }

  G.SFVideos = { render: render, openDetail: openDetail, version: "1.0.0" };
})();
