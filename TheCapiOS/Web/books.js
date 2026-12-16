/* =====================================================================================
   BOOKS / MANGA / COMICS LIBRARY  +  in-app reader hub.   (window.Books)
   Self-contained module loaded AFTER app.js, reusing its globals: callApi, jget, esc,
   _kvGet/_kvSet, track, toast, switchView. Mounted into Study's "Library" tab when the
   adult world is OFF (White Cap always; The Cap when adult-hidden) — see app.js
   renderStudyLibrary(). All the user ever sees is: discover -> tap Download -> one bar ->
   the book flies into My Books -> read. "Torrent" is never shown; native picks the best
   source (direct HTTP / MangaDex->CBZ / racing torrents) behind the single book_dl stream.
   ===================================================================================== */
(function () {
  "use strict";

  var Books = window.Books = {
    jobs: {},          // jobId -> { item, barEl, fillEl, txtEl }
    reader: null,      // { overlay, iframe, bookId, ready }
    prefs: null,       // cached reader prefs
  };

  /* ---------- tiny local helpers (defensive — never assume app.js internals) ---------- */
  function E(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  // make a non-button element keyboard-operable (so :focus-visible rings fire) — a11y
  function a11yTap(el) { try { el.setAttribute("role", "button"); el.setAttribute("tabindex", "0"); el.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (el.onclick) el.onclick(); } }); } catch (e) {} return el; }
  function esc2(s) { try { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); } catch (e) { return ""; } }
  function toastMsg(m, err) { try { if (typeof toast === "function") toast(m, !!err); } catch (e) {} }
  function tracke(t, l, s, meta) { try { if (typeof track === "function") track(t, l, s || 0, meta || {}); } catch (e) {} }
  function kvGet(k) { try { if (typeof _kvGet === "function") { var r = _kvGet(k); if (r && r.supported) return r.value; } } catch (e) {} try { return localStorage.getItem("thecap_" + k); } catch (e) {} return null; }
  function kvSet(k, v) { try { if (typeof _kvSet === "function") _kvSet(k, v); } catch (e) {} try { localStorage.setItem("thecap_" + k, v); } catch (e) {} }
  // Series-level "Continue reading" for manga: page position stays per-file (bk_prog), but this remembers
  // WHICH file/chapter was last open per SERIES, so you jump straight back in instead of hunting.
  function mangaContinueAll() { try { return JSON.parse(kvGet("manga_continue") || "{}") || {}; } catch (e) { return {}; } }
  function mangaContinueSet(rec) { try { var all = mangaContinueAll(); all[rec.key] = rec; var ks = Object.keys(all); if (ks.length > 120) { ks.map(function (k) { return all[k]; }).sort(function (a, b) { return a.ts - b.ts; }).slice(0, ks.length - 120).forEach(function (r) { delete all[r.key]; }); } kvSet("manga_continue", JSON.stringify(all)); } catch (e) {} }
  function mangaContinueRemove(key) { try { var all = mangaContinueAll(); if (all[key]) { delete all[key]; kvSet("manga_continue", JSON.stringify(all)); } } catch (e) {} }
  function mangaContinueList(adult) { return Object.keys(mangaContinueAll()).map(function (k) { return mangaContinueAll()[k]; }).filter(function (r) { return r && !!r.adult === !!adult; }).sort(function (a, b) { return b.ts - a.ts; }); }
  function ownedRec(id) { var l = Books._ownedCache || []; for (var i = 0; i < l.length; i++) if (l[i] && l[i].id === id) return l[i]; return null; }
  function _mkMangaCont(r) { var rec = ownedRec(r.fileId); return { kind: r.adult ? "hmanga" : "manga", title: r.title, cover: r.cover || (rec && rec.cover) || "", ts: r.ts, badge: "", key: r.key, open: function () { openReaderById(r.fileId, r.title, (rec && rec.ext) || r.ext || ""); }, remove: function () { mangaContinueRemove(r.key); } }; }
  // Dismiss a plain BOOK from the Continue shelf WITHOUT losing its page (bk_prog stays). Opening the book
  // again un-dismisses it, so it re-surfaces if you keep reading. Manga uses its own series-continue remove.
  function bookContDismissAll() { try { return JSON.parse(kvGet("book_cont_dismiss") || "{}") || {}; } catch (e) { return {}; } }
  Books.bookContDismiss = function (id) { try { var all = bookContDismissAll(); all[id] = Date.now(); kvSet("book_cont_dismiss", JSON.stringify(all)); } catch (e) {} };
  Books.bookContUndismiss = function (id) { try { var all = bookContDismissAll(); if (all[id]) { delete all[id]; kvSet("book_cont_dismiss", JSON.stringify(all)); } } catch (e) {} };
  // Everything the Books/manga side is mid-way through, for the global "Continue" shelf (app.js reads this).
  // `hot` = include 18+ (hentai manga). Books show when there's real reading progress.
  Books.continueItems = function (hot) {
    var out = [];
    try { mangaContinueList(false).forEach(function (r) { if (!Books._ownedCache || ownedRec(r.fileId)) out.push(_mkMangaCont(r)); }); } catch (e) {}
    if (hot) { try { mangaContinueList(true).forEach(function (r) { if (!Books._ownedCache || ownedRec(r.fileId)) out.push(_mkMangaCont(r)); }); } catch (e) {} }
    var dism = bookContDismissAll();
    try { (Books._ownedCache || []).forEach(function (b) { if (!b) return; var src = b.source || ""; if (src === "manga" || src === "hmanga") return; if (dism[b.id]) return; var p = null; try { p = JSON.parse(kvGet("bk_prog:" + b.id) || "null"); } catch (e) {} if (p && typeof p.fraction === "number" && p.fraction > 0.01 && p.fraction < 0.985) { out.push({ kind: "book", title: b.title || b.name, cover: b.cover || "", ts: 0, badge: "", open: (function (bb) { return function () { openReaderById(bb.id, bb.title || bb.name, bb.ext || ""); }; })(b), remove: (function (bb) { return function () { Books.bookContDismiss(bb.id); }; })(b) }); } }); } catch (e) {}
    return out;
  };
  Books.refreshOwned = function () { return refreshOwned(); };
  function jGet(url) { if (typeof jget === "function") return jget(url); return fetch(url).then(function (r) { return r.json(); }); }
  async function api(name) { var args = Array.prototype.slice.call(arguments, 1); try { return await callApi.apply(null, [name].concat(args)); } catch (e) { return null; } }

  /* ---------- native-capability gate ----------
     The web hub ships over OTA to every installed app, but the book bridges only exist in the
     APK that introduced them. Probe SYNCHRONOUSLY via the raw bridge: the new native returns a
     JSON ARRAY for book_list; an older APK hits the dispatcher's default {"ok":true} (an object).
     So "is an array" == supported. Cached. When false, app.js keeps the old Library view. */
  Books._cap = undefined;
  Books.supported = function () {
    if (Books._cap !== undefined) return Books._cap;
    Books._cap = false;
    try { if (window.AndroidApi && window.AndroidApi.call) { var j = JSON.parse(window.AndroidApi.call("book_list", "[]") || "null"); Books._cap = Array.isArray(j); } } catch (e) {}
    return Books._cap;
  };

  /* ---------- inline-SVG icons (HARD RULE: never emoji) ---------- */
  function ic(path, sz) { sz = sz || 20; return '<svg class="ic" viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + "</svg>"; }
  var ICON = {
    search: function (s) { return ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/>', s); },
    book: function (s) { return ic('<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v16H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20"/>', s); },
    down: function (s) { return ic('<path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 21h14"/>', s); },
    check: function (s) { return ic('<path d="m20 6-11 11-5-5"/>', s); },
    x: function (s) { return ic('<path d="M18 6 6 18M6 6l12 12"/>', s); },
    read: function (s) { return ic('<path d="M2 5s3-1.5 5-1.5S12 5 12 5v14s-3-1.5-5-1.5S2 19 2 19z"/><path d="M12 5s3-1.5 5-1.5S22 5 22 5v14s-3-1.5-5-1.5-5 1.5-5 1.5"/>', s); },
    manga: function (s) { return ic('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>', s); },
    globe: function (s) { return ic('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>', s); },
    retry: function (s) { return ic('<path d="M21 12a9 9 0 1 1-2.6-6.3"/><path d="M21 4v5h-5"/>', s); },
    study: function (s) { return ic('<path d="M12 4 1.5 9 12 14l10.5-5L12 4Z"/><path d="M6 11v4.5c0 1.1 2.7 2.5 6 2.5s6-1.4 6-2.5V11"/><path d="M22.5 9v5"/>', s); },
    bookBig: function (s) { return ic('<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v16H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20"/><path d="M9 7h7M9 10h7"/>', s); },
    playBig: function (s) { return ic('<circle cx="12" cy="12" r="9.2"/><path d="M10 8.5v7l6-3.5z" fill="currentColor" stroke="none"/>', s); },
    arrow: function (s) { return ic('<path d="M5 12h14M13 6l6 6-6 6"/>', s); },
    back: function (s) { return ic('<path d="M19 12H5M11 6l-6 6 6 6"/>', s); },
  };

  /* ---------- cover rendering (generated tile when no image — NCERT/regional often lack covers) ---------- */
  var TILE_GRAD = [["#2b2140", "#4a2f6b"], ["#15324a", "#1f5d7a"], ["#3a2516", "#6b4421"], ["#132a22", "#1f5d48"], ["#2a1528", "#6b2159"], ["#20243a", "#3a4580"]];
  function tileFor(title, author) {
    var h = 0, s = String(title || "?"); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    var g = TILE_GRAD[h % TILE_GRAD.length];
    var t = String(title || "").slice(0, 60), a = String(author || "").slice(0, 40);
    return '<div class="bk-tile" style="background:linear-gradient(150deg,' + g[0] + ',' + g[1] + ')">' +
      '<div class="bk-tile-t">' + esc2(t) + "</div>" + (a ? '<div class="bk-tile-a">' + esc2(a) + "</div>" : "") + "</div>";
  }
  function coverHtml(item) {
    if (item.cover) return '<img class="bk-cv-img" src="' + esc2(item.cover) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.outerHTML=window.Books._tile(this.dataset.t,this.dataset.a)" data-t="' + esc2(item.title) + '" data-a="' + esc2(item.author || "") + '">';
    return tileFor(item.title, item.author);
  }
  Books._tile = tileFor;

  /* ========================= DISCOVERY DATA SOURCES ========================= */
  // Books: Open Library (discovery + covers) and Gutendex (public-domain, direct download).
  async function searchBooks(q, lang) {
    var out = [];
    try {
      var lf = lang ? "&language=" + lang : "";
      var j = await jGet("https://openlibrary.org/search.json?q=" + encodeURIComponent(q) + lf + "&limit=24&fields=" + OL_FIELDS);
      (j && j.docs || []).forEach(function (d) { out.push(mapOL(d)); });
    } catch (e) {}
    return out;
  }
  async function railGutenberg(topic, page) {
    var out = [];
    try {
      var j = await jGet("https://gutendex.com/books?" + (topic ? "topic=" + encodeURIComponent(topic) + "&" : "") + "sort=popular&page=" + (page || 1));
      (j && j.results || []).slice(0, 32).forEach(function (b) {
        var f = b.formats || {};
        var epub = f["application/epub+zip"], moby = f["application/x-mobipocket-ebook"], txt = f["text/plain; charset=utf-8"] || f["text/plain"];
        var url = epub || moby || txt || "";
        var ext = epub ? "epub" : (moby ? "mobi" : "txt");
        out.push({
          media: "book", src: "gutenberg", title: b.title, author: (b.authors || [])[0] && b.authors[0].name || "",
          cover: f["image/jpeg"] || "", directUrl: url, ext: ext, year: "",
        });
      });
    } catch (e) {}
    return out;
  }
  async function railOpenSubject(subject, lang) {
    return searchBooks(subject, lang);
  }
  // Gutenberg SEARCH (public-domain) — results carry a DIRECT epub, so they're instantly downloadable.
  async function searchGutendex(q) {
    var out = [];
    try {
      var j = await jGet("https://gutendex.com/books?search=" + encodeURIComponent(q));
      (j && j.results || []).slice(0, 12).forEach(function (b) {
        var f = b.formats || {}, epub = f["application/epub+zip"], moby = f["application/x-mobipocket-ebook"], txt = f["text/plain; charset=utf-8"] || f["text/plain"];
        var url = epub || moby || txt; if (!url) return;
        out.push({ media: "book", src: "gutenberg", title: b.title, author: (b.authors || [])[0] && b.authors[0].name || "", cover: f["image/jpeg"] || "", directUrl: url, ext: epub ? "epub" : (moby ? "mobi" : "txt") });
      });
    } catch (e) {}
    return out;
  }
  // Manga: native MangaDex bridge (UA-gated, can't be fetched from the WebView).
  // ratings defaults to SFW (safe+suggestive) so the education/Study section never shows adult manga;
  // the Hot world's hentai section passes ["erotica","pornographic"].
  async function searchManga(q, sort, ratings, offset) {
    var r = await api("manga_search", { q: q || "", sort: sort || (q ? "relevance" : "popular"), limit: 24, offset: offset || 0, ratings: ratings || ["safe", "suggestive"] });
    if (!r || !r.length) return [];
    return r.map(function (m) { return { media: "manga", src: "mangadex", id: m.id, title: m.title, author: "", cover: m.cover || "", desc: m.desc || "", year: m.year || "", tags: m.tags || [], rating: m.rating || 0 }; });
  }

  /* ========================= HUB UI ========================= */

  /* ===== STUDY MODE FUSION shell: Home (Read Books vs Watch Videos) -> discovery -> detail.
     "Apple decides behavior; Hearthstone inspires feel." Spec is the authority; art per the
     hearthstone-style doc. The .sf root carries the --hs-* tokens (study-fusion.css); #sfView
     holds the current screen; the portal overlay lives on the root so a view-swap can't remove
     it mid-animation. ===== */
  var SF_FILTERS = [["all", "All"], ["textbook", "Textbooks"], ["manga", "Manga"], ["notes", "Notes"], ["mcq", "MCQ"]];

  Books.enterHub = function (body) {
    Books._body = body;
    var root = E("div", "sf"); Books._root = root;
    var view = E("div", ""); view.id = "sfView"; root.appendChild(view); Books._view = view;
    body.innerHTML = ""; body.appendChild(root);
    refreshOwned();   // know what's already downloaded so browse cards show "Saved" + tap-to-read
    renderHome(view);
  };

  /* ========================= HENTAI HUB (hot world, 18+) =========================
     A SEPARATE adult manga hub so hentai never mixes with the SFW Study/education books. It REUSES
     everything: sfCard grid, SFDetail (download), the reader. The only differences: erotica+
     pornographic content ratings, a hot (magenta) skin, and a web tripwire mirroring the native one
     that drops any minor-coded title (defence in depth — MangaDex also platform-bans that content).
     Opened as its own full-screen overlay from a card in the hot-world Library. */
  var MINOR_RE = /\b(loli(con)?|shota(con)?|toddlercon|under[\s-]?age[d]?|minor|child(ren)?|infant|toddler|diaper|age[\s-]?play|preschool|kindergarten|elementary|grade[\s-]?school|middle[\s-]?school)\b/i;
  function hentaiSafe(it) {
    try {
      var hay = (it.title || "") + " " + (it.desc || "") + " " + ((it.tags || []).join(" "));
      return !MINOR_RE.test(hay);
    } catch (e) { return false; }   // fail closed
  }
  // Education world (My Books / Jump-back / count) must NEVER show 18+ manga (source "hmanga");
  // those live only in the hot-world "My Hentai Manga" library.
  function sfwList(l) { return (Array.isArray(l) ? l : []).filter(function (b) { return b && (b.source || "") !== "hmanga"; }); }
  function hmangaList(l) { return (Array.isArray(l) ? l : []).filter(function (b) { return b && (b.source || "") === "hmanga"; }); }
  // Recognize ALREADY-DOWNLOADED titles while browsing, so tapping one you own opens the READER (and
  // resumes where you left off) instead of prompting to download it again. Matched by normalized title
  // against book_list; the cache is refreshed when a hub opens and after any download/delete.
  Books._ownedCache = null;
  function normTitle(t) { return String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  async function refreshOwned() { try { var l = await api("book_list"); Books._ownedCache = Array.isArray(l) ? l : []; } catch (e) { if (!Books._ownedCache) Books._ownedCache = []; } return Books._ownedCache; }
  function ownedForTitle(title) { var l = Books._ownedCache; if (!l || !l.length) return null; var n = normTitle(title); if (!n) return null; for (var i = 0; i < l.length; i++) { if (l[i] && normTitle(l[i].title) === n) return l[i]; } return null; }
  async function hentaiManga(q, sort, offset) {
    var list = await searchManga(q, sort, ["erotica", "pornographic"], offset);
    // Tag adult so a download lands in the HOT-world manga library, never the SFW education "My Books".
    return (list || []).filter(hentaiSafe).map(function (m) { if (m) m._adult = true; return m; });
  }
  // NOTE: distinct name from the Study genre browse's MANGA_SORTS (declared later in this IIFE) — a
  // shared `var` name would be overwritten at load and silently drop the "My Manga" library entry.
  var MGHUB_SORTS = [["popular", "Trending"], ["latest", "Latest"], ["rating", "Top rated"], ["library", "My Manga"]];
  // Downloaded books of ONE kind: "manga" (normal) or "hmanga" (18+). Each hub tab shows only its own.
  function kindList(l, kind) { return (Array.isArray(l) ? l : []).filter(function (b) { return b && (b.source || "") === kind; }); }
  function mangaCfg(mode) {
    if (mode === "hentai") return { title: "18+ Manga", badge: '<span class="hh-badge">HENTAI</span>', ratings: ["erotica", "pornographic"], source: "hmanga", sortKey: "hmanga", placeholder: "Search hentai manga, authors…", adult: true, skin: "" };
    return { title: "Manga", badge: "", ratings: ["safe", "suggestive"], source: "manga", sortKey: "manga", placeholder: "Search manga, authors…", adult: false, skin: "mg-normal" };
  }
  /* ===== Unified MANGA HUB — Normal (SFW) + Hentai (18+) as two tabs in one overlay. Each tab has its
     own browse, Trending/Latest/Top-rated sort, endless scroll, and a "My Manga" library of the manga
     it downloaded — read offline, with visible ✕ content-management (delete) and reader-resume (in-
     progress floats to the top). Downloads persist in the native manifest, so the library is there on
     every return. The Hentai tab is omitted entirely in White Cap (family-safe); opening the hub in
     "hentai" mode there falls back to Normal. Reuses sfCard / the reader / attachCardManage. ===== */
  Books.enterMangaHub = function (initialMode) {
    if (Books._hhOpen) return;
    var white = (typeof IS_WHITE !== "undefined" && IS_WHITE);
    var mode = (initialMode === "hentai" && !white) ? "hentai" : "normal";
    Books._hhOpen = true;
    var ov = E("div", "sf hh-ov mg-ov");
    document.body.appendChild(ov);
    requestAnimationFrame(function () { ov.classList.add("show"); });
    Books._hhOv = ov;
    // endless scroll bound ONCE on the persistent overlay; it drives whichever tab is mounted.
    ov.addEventListener("scroll", function () { if (ov.scrollTop + ov.clientHeight >= ov.scrollHeight - 700) { if (Books._mgMore) Books._mgMore(false); } });

    function mount(m) {
      mode = m;
      tracke(m === "hentai" ? "hentai_manga_hub" : "manga_hub", m);   // which manga tab the user is in
      var c = mangaCfg(m);
      ov.className = "sf hh-ov mg-ov show" + (c.skin ? " " + c.skin : "");
      var tabsHtml = white ? "" :
        '<div class="sf-seg mg-tabs" role="tablist">' +
          '<button class="sf-seg-btn' + (m === "normal" ? " on" : "") + '" data-m="normal" role="tab">Normal</button>' +
          '<button class="sf-seg-btn' + (m === "hentai" ? " on" : "") + '" data-m="hentai" role="tab">Hentai</button></div>';
      ov.innerHTML =
        '<div class="hh-top"><button class="sf-back" id="hhBack"></button><h2 style="flex:1">' + c.title + '</h2>' + c.badge + '</div>' +
        tabsHtml +
        '<div class="sf-searchrow"><div class="sf-search" id="hhSearchWrap">' + ICON.search(18) + '<input id="hhQ" type="search" placeholder="' + c.placeholder + '" autocomplete="off"></div><div class="sf-sortslot" id="hhSort"></div></div>' +
        '<div id="hhCont" class="mg-continue"></div>' +
        '<div id="hhGrid" class="sf-grid"></div>';
      var back = ov.querySelector("#hhBack"); back.innerHTML = ICON.back(20); back.onclick = closeHentaiHub;
      if (!white) Array.prototype.forEach.call(ov.querySelectorAll(".mg-tabs .sf-seg-btn"), function (b) { b.onclick = function () { if (b.dataset.m !== mode) mount(b.dataset.m); }; });
      var grid = ov.querySelector("#hhGrid"), sortEl = ov.querySelector("#hhSort");
      var curSort = sortPref(c.sortKey, "popular", MGHUB_SORTS.map(function (s) { return s[0]; })), curQ = "", offset = 0, loading = false, done = false, seen = {};

      // "My Manga" — this tab's downloaded manga, offline + manageable. Currently-reading floats up.
      async function renderLibrary() {
        grid.innerHTML = skelCards(4, true);
        var list = kindList(await api("book_list"), c.source);
        if (!list.length) { grid.innerHTML = '<div class="sf-empty sf-empty-big"><p>No downloaded manga yet.</p><p class="sf-empty-sub">Open a title and download a chapter — it reads offline and lives here.</p></div>'; return; }
        function frac(bkf) { try { var p = JSON.parse(kvGet("bk_prog:" + bkf.id) || "null"); return (p && typeof p.fraction === "number") ? p.fraction : 0; } catch (e) { return 0; } }
        list.sort(function (a, b) { var ia = (frac(a) > 0.01 && frac(a) < 0.985) ? 1 : 0, ib = (frac(b) > 0.01 && frac(b) < 0.985) ? 1 : 0; return ib - ia; });
        grid.innerHTML = "";
        list.forEach(function (bkf) {
          var it = { media: "manga", title: bkf.title || bkf.name, author: "", cover: bkf.cover || "", _owned: bkf };
          var card = sfCard(it, false);
          attachCardManage(card, {
            title: it.title, removeLabel: "Delete from device", openLabel: "Read",
            onRemove: function () { api("book_delete", { id: bkf.id, deleteFile: true }); },
            onOpen: function () { openReaderById(bkf.id, it.title, bkf.ext); },
            after: renderLibrary,
          });
          grid.appendChild(card);
        });
      }
      async function loadMore(first) {
        if (curSort === "library") return;
        if (loading || done) return; loading = true;
        try {
          // RAW page (pre-filter) decides "end": the hentai tripwire drops some items, so a filtered
          // count < 24 must NOT end the scroll after page one.
          var raw = await searchManga(curQ, curSort, c.ratings, offset);
          var items = c.adult ? (raw || []).filter(hentaiSafe) : (raw || []);
          if (c.adult) items.forEach(function (it) { if (it) it._adult = true; });
          if (first) grid.innerHTML = "";
          var fresh = items.filter(function (it) { return it && it.id && !seen[it.id]; });
          fresh.forEach(function (it) { seen[it.id] = 1; grid.appendChild(sfCard(it)); });
          offset += 24;
          if (!raw || raw.length === 0) done = true;
          // Never leave the grid empty with no way forward. A BROWSE that came back empty is usually a
          // transient MangaDex hiccup → one-tap retry (not "try another search"); a search with no hits says so.
          if (!grid.children.length) {
            if (curQ && done) grid.innerHTML = '<div class="sf-empty">No results — try another title.</div>';
            else { grid.innerHTML = '<div class="sf-empty sf-empty-tap" style="cursor:pointer">Couldn\'t load — tap to retry</div>'; var _rt = grid.querySelector(".sf-empty-tap"); if (_rt) _rt.onclick = function () { reset(); }; }
          }
        } catch (e) { if (first && !grid.children.length) { grid.innerHTML = '<div class="sf-empty sf-empty-tap" style="cursor:pointer">Couldn\'t load — tap to retry</div>'; var _rc = grid.querySelector(".sf-empty-tap"); if (_rc) _rc.onclick = function () { reset(); }; } }
        loading = false;
      }
      var contEl = ov.querySelector("#hhCont");
      // "Continue reading" rail — one card per manga SERIES you're mid-way through (browse view only).
      function renderMangaContinue() {
        if (!contEl) return;
        contEl.innerHTML = "";
        if (curQ || curSort === "library") return;
        var list = mangaContinueList(c.adult).filter(function (r) { return ownedRec(r.fileId); }).slice(0, 12);
        if (!list.length) return;
        var sec = E("div", "an-cont-sec");
        sec.innerHTML = '<div class="an-sec" style="margin-left:2px">Continue reading</div>';
        var row = E("div", "an-cont-row");
        list.forEach(function (r) {
          var rec = ownedRec(r.fileId);
          var it = { media: "manga", title: r.title, cover: r.cover || (rec && rec.cover) || "", _owned: rec };
          var card = sfCard(it, true); card.classList.add("an-cont-card");
          card.onclick = function () { openReaderById(r.fileId, r.title, (rec && rec.ext) || r.ext || ""); };
          attachCardManage(card, { title: r.title, removeLabel: "Remove from Continue reading", onRemove: function () { mangaContinueRemove(r.key); }, onOpen: function () { openReaderById(r.fileId, r.title, (rec && rec.ext) || r.ext || ""); }, after: renderMangaContinue });
          row.appendChild(card);
        });
        sec.appendChild(row); contEl.appendChild(sec);
      }
      Books._mgContinue = renderMangaContinue;
      function reset() {
        renderMangaContinue();
        if (curSort === "library") {
          // Typing a query while "My Manga" is selected must SEARCH, not silently re-render the library.
          if (curQ) { curSort = "popular"; setSortPref(c.sortKey, "popular"); if (Books._mgSyncSort) Books._mgSyncSort("popular"); }
          else { renderLibrary(); return; }
        }
        offset = 0; done = false; loading = false; seen = {}; grid.innerHTML = skelCards(8, true); loadMore(true);
      }
      Books._mgMore = loadMore;
      var sortCtl = buildSortControl(MGHUB_SORTS, curSort, function (v) { curSort = v; setSortPref(c.sortKey, v); reset(); });
      sortEl.appendChild(sortCtl);
      Books._mgSyncSort = function (v) { try { var s = sortCtl.querySelector("select"); if (s) s.value = v; } catch (e) {} };
      var q = ov.querySelector("#hhQ"), t = null;
      var _trkSearch = function () { if (curQ) tracke(c.adult ? "hentai_manga_search" : "manga_search", curQ); };
      q.addEventListener("input", function () { clearTimeout(t); t = setTimeout(function () { curQ = q.value.trim(); _trkSearch(); reset(); }, 400); });
      q.addEventListener("keydown", function (e) { if (e.key === "Enter") { clearTimeout(t); curQ = q.value.trim(); _trkSearch(); reset(); } });
      Books._hhReset = reset;   // the download-done handler refreshes this grid so a new download shows "Saved"
      refreshOwned().then(reset);   // know what's already downloaded BEFORE the first grid renders
    }
    mount(mode);
  };
  // Back-compat: existing callers that opened the adult-only hub now land on the Hentai tab.
  Books.enterHentaiHub = function () { Books.enterMangaHub("hentai"); };
  function closeHentaiHub() {
    var ov = Books._hhOv; if (!ov) { Books._hhOpen = false; return; }
    ov.classList.remove("show");
    setTimeout(function () { try { ov.remove(); } catch (e) {} }, 240);
    Books._hhOv = null; Books._hhOpen = false; Books._mgMore = null;
  }
  Books.closeHentaiHub = closeHentaiHub;

  // place-entry portal: route fires IMMEDIATELY; the overlay just plays over the top (non-blocking).
  function enterPlace(cardEl, nav) {
    try {
      if (window.SFAnim && window.SFAnim.portal) { window.SFAnim.portal(cardEl, nav); return; }   // refined portal when loaded
      if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) { nav(); return; }
      nav();
      var r = cardEl.getBoundingClientRect();
      var p = E("div", "sf hs-portal");
      p.style.cssText = "left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px;padding:0;";
      p.innerHTML = '<div class="hs-portal__rim"></div><div class="hs-portal__leaf hs-portal__leaf--l"></div><div class="hs-portal__leaf hs-portal__leaf--r"></div><div class="hs-portal__seam"></div><div class="hs-portal__dest"></div>';
      document.body.appendChild(p);
      setTimeout(function () { try { p.remove(); } catch (e) {} }, 440);
    } catch (e) { nav(); }
  }

  /* ---------- HOME: the Read Books / Watch Videos split ---------- */
  function renderHome(view) {
    Books._screen = "home";
    view.innerHTML = "";
    var head = E("div", "sf-head");
    head.innerHTML = '<span class="sf-head-ic">' + ICON.study(28) + "</span><div><h2>Study</h2><p>Your library — read books or watch lectures.</p></div>";
    view.appendChild(head);

    var portals = E("div", "sf-portals hs-reveal");
    var pb = E("div", "sf-portal-card books hs-grain");
    pb.innerHTML = '<span class="sf-portal-glyph">' + ICON.bookBig(42) + "</span>" +
      '<div class="sf-portal-title">Read Books</div><div class="sf-portal-sub">Textbooks, notes, PDFs, manga &amp; more</div>' +
      '<div class="sf-portal-go">' + ICON.arrow(18) + "</div>";
    pb.onclick = function () { enterPlace(pb, function () { enterBooks(view); }); };
    var pv = E("div", "sf-portal-card videos hs-grain");
    pv.innerHTML = '<span class="sf-portal-glyph">' + ICON.playBig(46) + "</span>" +
      '<div class="sf-portal-title">Watch Videos</div><div class="sf-portal-sub">Lecture series, courses &amp; educators</div>' +
      '<div class="sf-portal-go">' + ICON.arrow(18) + "</div>";
    pv.onclick = function () { enterPlace(pv, function () { enterVideos(view); }); };
    a11yTap(pb); a11yTap(pv);
    portals.append(pb, pv);
    view.appendChild(portals);
    renderNewDots();

    // Preserve the My-exam syllabus (per-subject books + courses) as a quick entry — nothing is lost.
    if (typeof renderExamStudy === "function") {
      var syl = E("div", "sf-syllabus hs-reveal");
      syl.style.cssText = "display:flex;align-items:center;gap:12px;margin-top:14px;padding:14px;border-radius:14px;background:var(--hs-raise);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hs-gold) 30%,transparent);cursor:pointer";
      syl.innerHTML = '<span style="color:var(--hs-teal);display:flex">' + ICON.study(22) + '</span><div style="flex:1;min-width:0"><div style="font-weight:700;font-size:14.5px">Your exam syllabus</div><div style="font-size:12px;color:var(--hs-ink-dim)">Books &amp; courses for your exam, subject by subject</div></div><span style="color:var(--hs-gold);display:flex">' + ICON.arrow(16) + "</span>";
      syl.onclick = function () { enterSyllabus(view); };
      a11yTap(syl);
      view.appendChild(syl);
    }

    // "Jump back in" — a peek of downloaded books (real data; hidden if none)
    var cont = E("div", "sf-continue"); cont.id = "sfContinue"; view.appendChild(cont);
    api("book_list").then(function (list) {
      list = sfwList(list);
      if (!list.length || Books._screen !== "home") return;
      var html = '<div class="sf-sechead"><h3>Jump back in</h3><button class="sf-more" id="sfAllBooks">My Books ›</button></div><div class="sf-shelf"></div>';
      cont.innerHTML = html;
      var shelf = cont.querySelector(".sf-shelf");
      list.slice(0, 10).forEach(function (bkf) {
        var c = sfCard(ownedItem(bkf), true);
        shelf.appendChild(c);
      });
      var a = cont.querySelector("#sfAllBooks"); if (a) a.onclick = function () { enterBooks(view, "mybooks"); };
    });
  }

  // The existing per-subject exam syllabus (books + courses), reused inside the fusion so nothing is lost.
  function enterSyllabus(view) {
    Books._screen = "syllabus";
    view.innerHTML = '<div class="sf-topbar" style="margin:2px 0 12px"><button class="sf-back" id="sfSylBack"></button><h2 style="flex:1">Your exam syllabus</h2></div><div id="sfSylBody" class="study-body"></div>';
    var bb = view.querySelector("#sfSylBack"); bb.innerHTML = ICON.back(20); bb.onclick = function () { renderHome(view); };
    var body = view.querySelector("#sfSylBody");
    try { if (typeof renderExamStudy === "function") renderExamStudy(body); else body.innerHTML = '<div class="sf-empty">Pick your exam in Settings to see its syllabus.</div>'; }
    catch (e) { body.innerHTML = '<div class="sf-empty">Couldn\'t load the syllabus.</div>'; }
  }

  /* ---------- BOOKS discovery ---------- */
  function enterBooks(view, jumpTo) {
    Books._screen = "books";
    view.innerHTML = "";
    var bar = E("div", "sf-topbar hs-reveal");
    var back = E("button", "sf-back", ICON.back(20)); back.onclick = function () { renderHome(view); };
    var mbBtn = E("button", "sf-back", ICON.book(18)); mbBtn.setAttribute("aria-label", "My Books");
    mbBtn.onclick = function () { renderMyBooks(document.getElementById("sfFeed")); };
    bar.appendChild(back); bar.insertAdjacentHTML("beforeend", "<h2 style='flex:1'>Books</h2>"); bar.appendChild(mbBtn);
    bar.id = "sfBooksBar";
    view.appendChild(bar);

    var sb = E("div", "sf-search"); sb.id = "sfBooksSearch";
    sb.innerHTML = ICON.search(18) + '<input id="sfQ" type="search" placeholder="Search books, manga, authors…" autocomplete="off">';
    view.appendChild(sb);

    var feed = E("div", "hs-reveal"); feed.id = "sfFeed"; view.appendChild(feed);

    var q = sb.querySelector("#sfQ"), t = null;
    q.addEventListener("input", function () { clearTimeout(t); var v = q.value.trim(); t = setTimeout(function () { booksSearch(v, feed); }, 400); });
    q.addEventListener("keydown", function (e) { if (e.key === "Enter") { clearTimeout(t); booksSearch(q.value.trim(), feed); } });

    if (jumpTo === "mybooks") { renderMyBooks(feed); return; }
    booksDefault(feed);
  }

  // what each filter maps to for discovery
  function filterIsManga() { return Books._filter === "manga"; }
  // geometry-matched STATIC skeletons (no animation -> no heat, no layout jump when results land)
  function skelCards(n, grid) { var h = "", i; n = n || 6; for (i = 0; i < n; i++) { h += '<div class="sf-cv" style="' + (grid ? "" : "flex:0 0 118px") + '"><div class="sf-cv-frame"></div><div style="height:10px;width:82%;background:var(--hs-raise);border-radius:4px;margin:8px 2px 0"></div></div>'; } return h; }
  function filterLabel(f) { for (var i = 0; i < SF_FILTERS.length; i++) if (SF_FILTERS[i][0] === f) return SF_FILTERS[i][1]; return "Books"; }
  // Books landing = a clean GENRE grid (decluttered). Tap a genre -> top books -> download & read.
  var GENRES = [
    ["Classics", "__gutenberg"], ["Fiction", "fiction"], ["Fantasy", "fantasy"], ["Sci-Fi", "science_fiction"],
    ["Mystery", "mystery"], ["Romance", "romance"], ["Self-Help", "self-help"], ["Business", "business"],
    ["Science", "science"], ["History", "history"], ["Biography", "biography"], ["Philosophy", "philosophy"],
    ["Poetry", "poetry"], ["Exam Prep", "__exam"], ["NCERT", "__ncert"], ["Reference", "__reference"],
    ["Regional", "__regional"], ["Manga", "__manga"]
  ];
  // Show/hide the Books top bar + search — hidden inside a genre / My Books so the top isn't a stack
  // of three headers (the owner's "cluttered from the top" fix). Each drill-down has its own back.
  function booksChrome(show) {
    var b = document.getElementById("sfBooksBar"), s = document.getElementById("sfBooksSearch");
    if (b) b.style.display = show ? "" : "none";
    if (s) s.style.display = show ? "" : "none";
  }
  async function booksDefault(feed) {
    booksChrome(true);
    feed.innerHTML = "";
    // Prominent "My Books" entry — so people always know WHERE their downloaded books are + how to read them.
    var mb = E("div", "sf-mybooks-entry hs-reveal");
    mb.style.cssText = "display:flex;align-items:center;gap:12px;margin:2px 2px 16px;padding:14px;border-radius:14px;cursor:pointer;border:2px solid transparent;background:linear-gradient(var(--hs-raise),var(--hs-raise)) padding-box,linear-gradient(160deg,var(--hs-gold-hi),var(--hs-gold) 45%,var(--hs-gold-lo)) border-box;box-shadow:0 3px 12px rgba(0,0,0,.3)";
    mb.innerHTML = '<span style="color:var(--hs-gold);display:flex">' + ICON.book(24) + '</span><div style="flex:1;min-width:0"><div style="font-weight:800;font-size:15px">My Books</div><div id="sfMbSub" style="font-size:12px;color:var(--hs-ink-dim)">Your downloaded books — tap to read</div></div><span style="color:var(--hs-gold);display:flex">' + ICON.arrow(18) + "</span>";
    mb.onclick = function () { renderMyBooks(document.getElementById("sfFeed")); };
    a11yTap(mb); feed.appendChild(mb);
    renderNewDots();
    api("book_list").then(function (list) { var n = sfwList(list).length; var s = document.getElementById("sfMbSub"); if (s && n) s.textContent = n + (n === 1 ? " book" : " books") + " in your library — tap to read"; });

    // Want-to-read quick entry (only when the wishlist has items) — keeps it intuitive, not clutter.
    try {
      var wl = wishList();
      if (wl.length) {
        var wr = E("div", "sf-mybooks-entry hs-reveal");
        wr.style.cssText = "display:flex;align-items:center;gap:12px;margin:-6px 2px 16px;padding:12px 14px;border-radius:14px;cursor:pointer;background:var(--hs-raise);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hs-gold) 22%,transparent)";
        wr.innerHTML = '<span style="color:var(--hs-gold);display:flex">' + ICON.read(20) + '</span><div style="flex:1;min-width:0"><div style="font-weight:700;font-size:14px">Want to read</div><div style="font-size:12px;color:var(--hs-ink-dim)">' + wl.length + (wl.length === 1 ? " book" : " books") + ' on your list</div></div><span style="color:var(--hs-gold);display:flex">' + ICON.arrow(16) + "</span>";
        wr.onclick = function () { _myTab = "want"; renderMyBooks(document.getElementById("sfFeed")); };
        a11yTap(wr); feed.appendChild(wr);
      }
    } catch (e) {}

    var grid = E("div", "sf-cats");
    GENRES.forEach(function (g) {
      var t = E("div", "cat-tile");
      // start with the colour tile; swap in the category's TOP-TRENDING book cover when it loads, so
      // people can SEE what kind of books are inside.
      t.innerHTML = '<div class="sf-tile cat-cover" style="background:' + tileGrad(g[0]) + '"></div><span class="cat-tile__facet"></span><span class="cat-tile__label">' + esc2(g[0]) + "</span>";
      // Manga opens the dedicated Manga hub (own browse + sort + managed "My Manga" library + reader-
      // resume) instead of the generic genre grid — so Study/White users get the same hub as the Hot world.
      t.onclick = (g[1] === "__manga")
        ? function () { try { Books.enterMangaHub("normal"); } catch (e) { genreView(g[0], g[1], feed); } }
        : function () { genreView(g[0], g[1], feed); };
      a11yTap(t); grid.appendChild(t);
      genreCover(g[1]).then(function (cover) {
        if (!cover) return; var cc = t.querySelector(".cat-cover"); if (!cc) return;
        cc.innerHTML = ""; cc.style.backgroundImage = 'url("' + cover + '")'; cc.style.backgroundSize = "cover"; cc.style.backgroundPosition = "center top";
      });
    });
    section(feed, "Genres", grid);
  }
  /* ---------- recent & relevant discovery (THIS YEAR's popular books per genre) ----------
     The old /subjects/{g}.json ranks works by all-time edition count, so it served 1800s classics
     and the tiles looked dead. Instead use search.json with a recent-year window (Trending), or the
     sort the user picks. Covers + ratings come straight from the same docs. (research 2026-10-20) */
  var CUR_YEAR = new Date().getFullYear();
  function realSubject(key) { return !/^__/.test(key); }          // specials start with __
  var OL_FIELDS = "title,author_name,first_publish_year,cover_i,edition_count,ratings_average,ratings_count,ia,ebook_access,key,language";
  function olRecentUrl(subject, sort, page) {
    var S = encodeURIComponent(subject), pg = "&page=" + (page || 1), base = "https://openlibrary.org/search.json?q=subject:" + S;
    if (sort === "new") return base + "+language:eng&sort=new&limit=48" + pg + "&fields=" + OL_FIELDS;
    if (sort === "rating") return base + "&sort=rating&limit=40" + pg + "&fields=" + OL_FIELDS;
    // trending (default) + az: recent-window, ranked by edition count (popular & current)
    return base + "+first_publish_year:[" + (CUR_YEAR - 2) + "+TO+" + CUR_YEAR + "]&sort=editions&limit=48" + pg + "&fields=" + OL_FIELDS;
  }
  function mapOL(d) {
    return {
      media: "book", src: "openlibrary", title: d.title || "", author: (d.author_name || [])[0] || "",
      year: d.first_publish_year || "", key: d.key || "",
      cover: d.cover_i ? ("https://covers.openlibrary.org/b/id/" + d.cover_i + "-M.jpg") : "",
      ia: (d.ia || [])[0] || "", ebook_access: d.ebook_access || "",
      rating: (typeof d.ratings_average === "number" && d.ratings_average > 0) ? Math.round(d.ratings_average * 10) / 10 : 0,
      ratingCount: d.ratings_count || 0,
    };
  }
  var JUNK_RE = /\b(planner|journal|notebook|calendar|colou?ring|workbook|boxed set|audiobook|quiz)\b|summary of|study guide/i;
  function cleanBooks(items, opts) {
    opts = opts || {}; var seen = {}, out = [];
    (items || []).forEach(function (b) {
      if (!b || !b.title) return;
      if (opts.requireCover && !b.cover) return;
      if (!b.author && opts.requireAuthor !== false) return;
      if (JUNK_RE.test(b.title)) return;
      if (b.year && b.year > CUR_YEAR + 1) return;   // kill pre-orders / bad dates
      var k = String(b.title).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + "|" + String(b.author || "").toLowerCase();
      if (seen[k]) return; seen[k] = 1; out.push(b);
    });
    return out.slice(0, 24);
  }
  async function recentByGenre(subject, sort, page) {
    try {
      var j = await jGet(olRecentUrl(subject, sort || "trending", page || 1));
      var items = cleanBooks((j && j.docs || []).map(mapOL), { requireCover: sort !== "rating" });
      if (sort === "az") items.sort(function (a, b) { return String(a.title).localeCompare(String(b.title)); });
      return items;
    } catch (e) { return []; }
  }

  // Top-trending cover for a genre tile — this YEAR's popular book, not an all-time classic. Cached.
  var _genreCovers = {};
  async function genreCover(key) {
    if (_genreCovers[key] !== undefined) return _genreCovers[key];
    _genreCovers[key] = "";
    try {
      if (key === "__regional") return "";
      if (key === "__manga") { var m = await searchManga("", "popular"); for (var i = 0; i < m.length; i++) { if (m[i].cover) { _genreCovers[key] = m[i].cover; break; } } return _genreCovers[key]; }
      if (key === "__gutenberg") { var gg = await railGutenberg(""); for (var j2 = 0; j2 < gg.length; j2++) { if (gg[j2].cover) { _genreCovers[key] = gg[j2].cover; break; } } return _genreCovers[key]; }
      if (key === "__exam" || key === "__ncert" || key === "__reference") {
        var fn = key === "__exam" ? (window.SFData && SFData.examBooks) : key === "__ncert" ? (window.SFData && SFData.ncert) : (window.SFData && SFData.reference);
        if (typeof fn === "function") { var it = await fn(); for (var k2 = 0; k2 < (it || []).length; k2++) { if (it[k2].cover) { _genreCovers[key] = it[k2].cover; break; } } }
        return _genreCovers[key];
      }
      // a real subject: this year's top book's cover (light fetch — just need one cover_i)
      var cu = "https://openlibrary.org/search.json?q=subject:" + encodeURIComponent(key) +
        "+first_publish_year:[" + (CUR_YEAR - 2) + "+TO+" + CUR_YEAR + "]&sort=editions&limit=6&fields=cover_i";
      var jj = await jGet(cu), docs = (jj && jj.docs) || [];
      for (var i2 = 0; i2 < docs.length; i2++) { if (docs[i2].cover_i) { _genreCovers[key] = "https://covers.openlibrary.org/b/id/" + docs[i2].cover_i + "-M.jpg"; break; } }
    } catch (e) {}
    return _genreCovers[key];
  }
  // A genre's top books (or a special source), then download + read. Real OL subjects get sort chips.
  var GENRE_SORTS = [["trending", "Trending"], ["new", "Newest"], ["rating", "Top rated"], ["az", "A–Z"]];
  // Normal (SFW) manga is a MangaDex-backed genre → its own sort keys (trending=followedCount, etc.).
  var MANGA_SORTS = [["popular", "Trending"], ["latest", "Latest"], ["rating", "Top rated"]];
  async function genreView(label, key, feed) {
    booksChrome(false);
    var sortDefs = realSubject(key) ? { opts: GENRE_SORTS, pref: "booksgenre", def: "trending" }
                 : (key === "__manga") ? { opts: MANGA_SORTS, pref: "booksmanga", def: "popular" } : null;
    feed.innerHTML = '<div class="sf-topbar" style="margin:2px 0 10px"><button class="sf-back" id="sfGback"></button><h2 style="flex:1">' + esc2(label) + '</h2><div class="sf-sortslot" id="sfSortSlot"></div></div>' +
      '<div id="sfGenreBody"><div class="sf-grid">' + skelCards(8, true) + "</div></div>";
    var gb = feed.querySelector("#sfGback"); gb.innerHTML = ICON.back(20); gb.onclick = function () { booksDefault(feed); };
    var body = feed.querySelector("#sfGenreBody");
    if (key === "__regional") { regionalPicker(body); return; }
    // Endless scroll: every genre keeps pulling the next page as the user nears the bottom. A bottom
    // SENTINEL + IntersectionObserver fires loadMore regardless of which ancestor actually scrolls.
    var curSort = sortDefs ? sortPref(sortDefs.pref, sortDefs.def, sortDefs.opts.map(function (s) { return s[0]; })) : "trending";
    var page = 1, loading = false, done = false, seen = {}, io = null;
    function fetchPage(p) {
      if (key === "__gutenberg") return railGutenberg("", p);
      if (key === "__manga") return searchManga("", curSort, ["safe", "suggestive"], (p - 1) * 24);
      if (key === "__exam") return p === 1 ? ((window.SFData && SFData.examBooks) ? SFData.examBooks() : searchBooks("exam textbook")) : [];
      if (key === "__ncert") return p === 1 ? ((window.SFData && SFData.ncert) ? SFData.ncert() : []) : [];
      if (key === "__reference") return p === 1 ? ((window.SFData && SFData.reference) ? SFData.reference() : searchBooks("dictionary encyclopedia reference")) : [];
      return genreBooks(key, curSort, p);
    }
    async function loadMore(first) {
      if (loading || done) return; loading = true;
      try {
        var items = await Promise.resolve(fetchPage(page));
        var g = body.querySelector(".sf-grid"); if (!g) { loading = false; return; }
        if (first) g.innerHTML = "";
        var added = 0;
        (items || []).forEach(function (it) {
          if (!it) return; var id = (it.id || it.title || "") + "|" + (it.media || "");
          if (seen[id]) return; seen[id] = 1; g.appendChild(sfCard(it)); added++;
        });
        page++;
        if (!items || items.length === 0) done = true;   // a truly empty page = end
        if (done && !g.children.length) g.innerHTML = '<div class="sf-empty">Nothing here yet — try search.</div>';
      } catch (e) {
        var ge = body.querySelector(".sf-grid");
        if (first && ge && !ge.children.length) {
          ge.innerHTML = '<div class="sf-empty sf-empty-tap" style="cursor:pointer">Couldn\'t load — tap to retry</div>';
          var rt = ge.querySelector(".sf-empty-tap"); if (rt) rt.onclick = function () { reset(); };
        }
      }
      loading = false;
    }
    function ensureSentinel() {
      if (io) { try { io.disconnect(); } catch (e) {} io = null; }
      var sent = E("div", "sf-sentinel"); sent.style.cssText = "height:1px;width:100%";
      body.appendChild(sent);
      io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) loadMore(false); }, { rootMargin: "900px 0px" });
      io.observe(sent);
    }
    function reset() {
      page = 1; done = false; loading = false; seen = {};
      body.innerHTML = '<div class="sf-grid">' + skelCards(8, true) + "</div>";
      ensureSentinel(); loadMore(true);
    }
    if (sortDefs) {
      feed.querySelector("#sfSortSlot").appendChild(buildSortControl(sortDefs.opts, curSort, function (v) { curSort = v; setSortPref(sortDefs.pref, v); reset(); }));
    }
    reset();
  }
  // Top books in an Open Library subject — recent & popular, by the chosen sort (covers + ratings).
  async function genreBooks(subject, sort, page) { return await recentByGenre(subject, sort || "trending", page || 1); }
  // Regional: language chips -> top books in that language.
  function regionalPicker(body) {
    var langs = (window.SFData && SFData.regionalLangs) ? SFData.regionalLangs() : [["hin", "हिन्दी"], ["ben", "বাংলা"], ["tam", "தமிழ்"], ["tel", "తెలుగు"], ["mar", "मराठी"], ["kan", "ಕನ್ನಡ"], ["mal", "മലയാളം"], ["guj", "ગુજરાતી"], ["pan", "ਪੰਜਾਬੀ"], ["ori", "ଓଡ଼ିଆ"], ["urd", "اردو"]];
    body.innerHTML = '<div class="sf-chips" id="sfLangs"></div><div class="sf-grid" id="sfRegGrid"><div class="sf-empty">Pick a language.</div></div>';
    var chipsEl = body.querySelector("#sfLangs"), gridEl = body.querySelector("#sfRegGrid");
    langs.forEach(function (L) {
      var code = L[0] || L, name = L[1] || L;
      var c = E("button", "sf-chip", esc2(name));
      c.onclick = function () {
        Array.prototype.forEach.call(chipsEl.children, function (x) { x.classList.remove("on"); }); c.classList.add("on");
        gridEl.innerHTML = skelCards(8, true);
        var src = (window.SFData && SFData.regional) ? SFData.regional(code) : searchBooks(name, code);
        Promise.resolve(src).then(function (items) { gridEl.innerHTML = ""; if (!items || !items.length) { gridEl.innerHTML = '<div class="sf-empty">Nothing here yet.</div>'; return; } items.forEach(function (it) { gridEl.appendChild(sfCard(it)); }); }).catch(function () { gridEl.innerHTML = '<div class="sf-empty">Couldn\'t load.</div>'; });
      };
      chipsEl.appendChild(c);
    });
  }

  var SEARCH_SORTS = [["relevance", "Relevance"], ["title", "Title A–Z"], ["year", "Newest"]];
  async function booksSearch(q, feed) {
    booksChrome(true);
    if (!q) { booksDefault(feed); return; }
    var curSort = sortPref("bookssearch", "relevance", SEARCH_SORTS.map(function (s) { return s[0]; }));
    feed.innerHTML = '<div class="sf-sechead" style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">Results for “' + esc2(q) + '”</h3><div class="sf-sortslot" id="sfResSort"></div></div><div class="sf-grid" id="sfResGrid"><div class="sf-load">Searching…</div></div>';
    var grid = feed.querySelector("#sfResGrid");
    tracke("book_search", q.slice(0, 80));
    var tasks = filterIsManga() ? [Promise.resolve([]), Promise.resolve([]), searchManga(q)] : [searchGutendex(q), searchBooks(q), searchManga(q)];
    var r = await Promise.all(tasks);
    var seen = {}, items = [];
    r[0].concat(r[1]).concat(r[2]).forEach(function (it) { var k = (it.media || "") + "|" + String(it.title || "").toLowerCase().trim(); if (seen[k]) return; seen[k] = 1; items.push(it); });
    if (!items.length) { grid.innerHTML = '<div class="sf-empty">No matches. Try another title.</div>'; return; }
    function paint() {
      var a = items.slice();
      if (curSort === "title") a.sort(function (x, y) { return String(x.title || "").localeCompare(String(y.title || "")); });
      else if (curSort === "year") a.sort(function (x, y) { return (parseInt(y.year, 10) || 0) - (parseInt(x.year, 10) || 0); });
      grid.innerHTML = ""; a.forEach(function (it) { grid.appendChild(sfCard(it)); });
    }
    var slot = feed.querySelector("#sfResSort");
    if (slot) slot.appendChild(buildSortControl(SEARCH_SORTS, curSort, function (v) { curSort = v; setSortPref("bookssearch", v); paint(); }));
    paint();
  }

  /* ---------- VIDEOS discovery (Phase 1: reuse existing educators/lectures/CA) ---------- */
  function enterVideos(view) {
    Books._screen = "videos";
    view.innerHTML = "";
    var bar = E("div", "sf-topbar hs-reveal");
    var back = E("button", "sf-back", ICON.back(20)); back.onclick = function () { renderHome(view); };
    bar.appendChild(back); bar.insertAdjacentHTML("beforeend", "<h2>Videos</h2>");
    view.appendChild(bar);
    var feed = E("div", "hs-reveal"); view.appendChild(feed);
    // Full Videos discovery module takes over when loaded; else the Phase-1 reuse below.
    if (window.SFVideos && window.SFVideos.render) { try { window.SFVideos.render(feed); return; } catch (e) {} }

    // big entries into the existing video surfaces (reuse, do NOT rebuild the player)
    var entries = [["Lecture series", "lectures", ICON.playBig(26)], ["Educators", "educators", ICON.study(24)], ["Current Affairs", "ca", ICON.manga(22)]];
    var grid = E("div", "sf-cats");
    entries.forEach(function (en) {
      var t = E("div", "cat-tile");
      t.innerHTML = '<div class="sf-tile" style="background:' + tileGrad(en[0]) + '"><span style="position:absolute;top:12px;left:12px;color:#fff;opacity:.9">' + en[2] + "</span></div><span class=\"cat-tile__facet\"></span><span class=\"cat-tile__label\">" + esc2(en[0]) + "</span>";
      t.onclick = function () {
        try {
          if (typeof studyState === "object" && typeof studyLoad === "function") {
            studyState.tab = en[1];
            document.querySelectorAll("#studyTabs .study-tab").forEach(function (b) { b.classList.toggle("active", b.dataset.stab === en[1]); });
            if (typeof studyRenderExams === "function") studyRenderExams();
            studyLoad();
          }
        } catch (e) {}
      };
      grid.appendChild(t);
    });
    section(feed, "Watch", grid);

    // Popular educators from the live course catalog (real data), tap -> existing educators surface
    var popWrap = E("div", "sf-grid"); section(feed, "Popular educators", popWrap);
    try {
      var chans = [], seen = {};
      var SC = window.STUDY_COURSES || {};
      Object.keys(SC).forEach(function (g) { (SC[g].top_channels || []).forEach(function (c) { if (c && c.name && !seen[c.name]) { seen[c.name] = 1; chans.push(c); } }); });
      if (!chans.length) { popWrap.innerHTML = '<div class="sf-empty">Pick an exam to see educators.</div>'; }
      chans.slice(0, 9).forEach(function (c) {
        var card = E("div", "sf-cv");
        card.innerHTML = '<div class="sf-cv-frame" style="aspect-ratio:1/1"><div class="sf-tile" style="background:' + tileGrad(c.name) + '"><div class="sf-tile-t" style="-webkit-line-clamp:3">' + esc2(c.name) + "</div></div></div>";
        card.onclick = function () { var el = document.querySelector('#studyTabs .study-tab[data-stab="educators"]'); if (el) el.click(); };
        popWrap.appendChild(card);
      });
    } catch (e) { popWrap.innerHTML = '<div class="sf-empty">Educators unavailable.</div>'; }
  }

  /* ---------- sf helpers ---------- */
  function section(host, title, contentEl, moreFn) {
    var h = E("div", "sf-sechead"); h.innerHTML = "<h3>" + esc2(title) + "</h3>" + (moreFn ? '<button class="sf-more">See all ›</button>' : "");
    host.appendChild(h); if (moreFn) h.querySelector(".sf-more").onclick = moreFn;
    host.appendChild(contentEl);
  }
  function gridOf(items) { var g = E("div", "sf-grid"); (items || []).forEach(function (it) { g.appendChild(sfCard(it)); }); if (!items || !items.length) g.innerHTML = '<div class="sf-empty">Nothing here yet.</div>'; return g; }
  var _GRAD = ["#2b2140,#4a2f6b", "#15324a,#1f5d7a", "#3a2516,#6b4421", "#132a22,#1f5d48", "#2a1528,#6b2159", "#20243a,#3a4580"];
  function tileGrad(s) { var h = 0; s = String(s || "?"); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return "linear-gradient(150deg," + _GRAD[h % _GRAD.length] + ")"; }
  function sfTile(title, author) { return '<div class="sf-tile" style="background:' + tileGrad(title) + '"><div class="sf-tile-t">' + esc2(String(title || "").slice(0, 60)) + "</div>" + (author ? '<div class="sf-tile-a">' + esc2(author) + "</div>" : "") + "</div>"; }
  function sfCover(item) {
    if (item.cover) return '<img src="' + esc2(item.cover) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.outerHTML=window.Books._sfTile(this.dataset.t,this.dataset.a)" data-t="' + esc2(item.title) + '" data-a="' + esc2(item.author || "") + '">';
    return sfTile(item.title, item.author);
  }
  Books._sfTile = sfTile;
  // (Removed the old ★-glyph starRow widget — cards use the universal gold ratingBadge; it was dead code
  //  and the ★ characters violated the no-glyph-as-icon rule.)
  // a cover card in the fusion (image-first, title below, compact meta). `strip`=shelf sizing.
  function sfCard(item, strip) {
    if (!item._owned) { try { var _o = ownedForTitle(item.title); if (_o) item._owned = _o; } catch (e) {} }
    var card = E("div", "sf-cv" + (strip ? "" : ""));
    if (strip) card.style.cssText = "flex:0 0 118px";
    var badge = item.media === "manga" ? '<span class="sf-badge">MANGA</span>' : "";
    if (item._owned) badge += '<span class="sf-badge" style="left:auto;right:6px;background:var(--hs-gold,#e3b23c);color:#241b06;font-weight:800">SAVED</span>';
    var metaLine = item.author ? esc2(item.author) : (item.year ? esc2(item.year) : "");
    // Universal gold→red rating on the poster (same badge as movies/anime). Manga/hentai-manga ratings
    // are 0–10 (MangaDex); book ratings are 0–5 (Open Library) — ratingBadge normalises both.
    var _rb = "";
    try { if (window.ratingBadge) _rb = window.ratingBadge(item.rating, 11, item.media === "manga" ? 10 : 5); } catch (e) {}
    var _rate = _rb ? '<span class="mov-rating">' + _rb + "</span>" : "";
    card.innerHTML = '<div class="sf-cv-frame">' + sfCover(item) + badge + _rate + "</div>" +
      '<div class="sf-cv-name">' + esc2(item.title) + "</div>" +
      (metaLine ? '<div class="sf-cv-meta">' + metaLine + "</div>" : "");
    card.onclick = function () {
      if (item._owned) { openReaderById(item._owned.id, item.title, item._owned.ext); return; }
      if (window.SFDetail && window.SFDetail.open) { try { window.SFDetail.open(item); return; } catch (e) {} }
      openDetail(item, card);
    };
    // a11y: keyboard-operable so :focus-visible rings actually trigger
    try { card.setAttribute("role", "button"); card.setAttribute("tabindex", "0"); card.setAttribute("aria-label", item.title || "Open"); card.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); card.onclick(); } }); } catch (e) {}
    try { if (window.SFAnim && window.SFAnim.rippleOn) window.SFAnim.rippleOn(card.querySelector(".sf-cv-frame")); } catch (e) {}
    return card;
  }

  /* ========================= DETAIL + DOWNLOAD ========================= */
  async function openDetail(item, srcCard) {
    try { tracke(item.media === "manga" ? (item._adult ? "hentai_manga_open" : "manga_open") : "book_open", item.title || "", 0, { adult: !!item._adult, media: item.media || "book" }); } catch (e) {}
    var ov = E("div", "bk-sheet-scrim");
    var sheet = E("div", "bk-sheet");
    sheet.innerHTML =
      '<button class="bk-sheet-x" aria-label="Close">' + ICON.x(20) + "</button>" +
      '<div class="bk-detail"><div class="bk-detail-cv">' + coverHtml(item) + "</div>" +
      '<div class="bk-detail-meta"><div class="bk-detail-t">' + esc2(item.title) + "</div>" +
      (item.author ? '<div class="bk-detail-a">' + esc2(item.author) + "</div>" : "") +
      (item.year ? '<div class="bk-detail-y">' + esc2(item.year) + "</div>" : "") +
      '</div></div>' +
      (item.desc ? '<div class="bk-detail-desc">' + esc2(item.desc) + "</div>" : "") +
      '<div class="bk-detail-act" id="bkAct"></div>';
    ov.appendChild(sheet); document.body.appendChild(ov);
    requestAnimationFrame(function () { ov.classList.add("show"); });
    var close = function () { ov.classList.remove("show"); setTimeout(function () { ov.remove(); }, 220); };
    sheet.querySelector(".bk-sheet-x").onclick = close;
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); });

    var act = sheet.querySelector("#bkAct");
    if (item.media === "manga") {
      act.innerHTML = '<div class="bk-load">Loading volumes…</div>';
      var ch = await api("manga_chapters", { mangaId: item.id, title: item.title, adult: !!item._adult, lang: "en" });
      act.innerHTML = "";
      var vols = (ch && ch.volumes) || [];
      if (!vols.length) { act.innerHTML = '<div class="bk-empty">No English chapters found.</div>'; return; }
      var hasVolumes = vols.some(function (v) { return v.vol && v.vol !== "none"; });
      if (hasVolumes) {
        // Real volume metadata → one button per VOLUME (download just that volume).
        vols.forEach(function (v) {
          var ids = (v.chapters || []).map(function (c) { return c.id; }).filter(Boolean);
          if (!ids.length) return;
          var b = E("button", "bk-dlbtn", ICON.down(16) + "<span>Volume " + esc2(v.vol) + " · " + ids.length + " ch</span>");
          b.onclick = function () { startJob({ media: "manga", mangaId: item.id, title: item.title, lang: "en", chapterIds: ids, volumeName: "Vol " + v.vol }, b, item); };
          act.appendChild(b);
        });
      } else {
        // NO volume metadata (common for hentai/doujin) — DON'T lump every chapter into one "download the
        // whole thing" button. Offer one button PER CHAPTER so the viewer grabs just the part they want.
        // Chunked list (a long series has 1000+ chapters): order toggle, jump-to-chapter, source tag.
        Books.chapterList(act, item, vols, ch, function (ids, name, b) {
          startJob({ media: "manga", mangaId: item.id, title: item.title, lang: "en", chapterIds: ids, volumeName: name }, b, item);
        });
      }
      var all = E("button", "bk-dlbtn bk-dlbtn-all", ICON.down(16) + "<span>Download everything (English)</span>");
      // "Everything" can be hundreds of chapters — guard with a two-tap confirm (no blocking dialog).
      var allArmed = false, allTmr = null;
      all.onclick = function () {
        var sp = all.querySelector("span");
        if (!allArmed) { allArmed = true; if (sp) sp.textContent = "Tap again — downloads the WHOLE series"; clearTimeout(allTmr); allTmr = setTimeout(function () { allArmed = false; if (all.querySelector("span")) all.querySelector("span").textContent = "Download everything (English)"; }, 4000); return; }
        clearTimeout(allTmr); allArmed = false;
        startJob({ media: "manga", mangaId: item.id, title: item.title, lang: "en", chapterIds: [], volumeName: "" }, all, item);
      };
      if (act.querySelector(".bk-chl-head")) act.insertBefore(all, act.firstChild); else act.appendChild(all);   // keep it reachable above a 1000-row list
    } else {
      var b2 = E("button", "bk-dlbtn bk-dlbtn-main", ICON.down(18) + "<span>Download</span>");
      b2.onclick = function () { startJob({ media: "book", item: item }, b2, item); };
      act.appendChild(b2);
    }
  }

  // INTERNAL SOURCE MAP + resolver. For a chosen book we try real free-ebook sources that give a
  // DIRECT file (so the user actually gets the book), in priority order, and only fall to the racing
  // torrent engine if none has it. The user never learns which source was used. Routed by media type:
  //   books  -> item's own direct link (Gutenberg) -> archive.org copy -> Gutenberg by title
  //             -> archive.org by title (public-domain) -> torrent
  //   manga  -> MangaDex (handled in startJob, always direct-assembled to .cbz)
  //   comics -> torrent / public-domain (legal direct comic sources are scarce)
  async function resolveBookDownload(item) {
    if (item.directUrl) return { kind: "direct", url: item.directUrl, ext: item.ext || "epub" };   // Gutenberg rail item
    if (item.ia) { var a = await archiveDirect(item.ia); if (a) return a; }                         // IA copy attached to the result
    // Run the two public-domain lookups CONCURRENTLY (each is a slow worker-proxy hop) so the resolve
    // takes ~one hop instead of two. Prefer Gutenberg (cleaner epub), else archive.org.
    var pd = await Promise.all([
      gutendexByTitle(item.title, item.author).catch(function () { return null; }),
      archiveByTitle(item.title, item.author).catch(function () { return null; }),
    ]);
    if (pd[0]) return pd[0];
    if (pd[1]) return pd[1];
    return { kind: "torrent" };                                                                     // last resort: racing torrents
  }
  // loose title match so we don't download the WRONG book from a fuzzy source search
  function looseMatch(want, got) {
    var norm = function (s) { return String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim(); };
    var w = norm(want), c = norm(got); if (!w || !c) return false;
    var words = w.split(" ").filter(function (x) { return x.length > 3; });
    if (!words.length) words = w.split(" ");
    var hit = words.filter(function (x) { return c.indexOf(x) >= 0; }).length;
    return hit >= Math.max(1, Math.ceil(words.length * 0.5));   // at least half the significant words
  }
  // Project Gutenberg (public domain) — a direct epub/mobi/txt, via the Gutendex API.
  async function gutendexByTitle(title, author) {
    try {
      var j = await jGet("https://gutendex.com/books?search=" + encodeURIComponent((title + " " + (author || "")).trim()));
      var r = (j && j.results || [])[0]; if (!r || !looseMatch(title, r.title)) return null;
      var f = r.formats || {}, epub = f["application/epub+zip"], moby = f["application/x-mobipocket-ebook"], txt = f["text/plain; charset=utf-8"] || f["text/plain"];
      var url = epub || moby || txt; if (!url) return null;
      return { kind: "direct", url: url, ext: epub ? "epub" : (moby ? "mobi" : "txt") };
    } catch (e) { return null; }
  }
  // archive.org — search PD items that carry an EPUB/PDF, then resolve the first downloadable one.
  async function archiveByTitle(title, author) {
    try {
      var q = 'title:(' + title + ') AND (format:(EPUB) OR format:(PDF))';
      var j = await jGet("https://archive.org/advancedsearch.php?q=" + encodeURIComponent(q) + "&fl[]=identifier&fl[]=title&rows=6&output=json");
      var docs = (j && j.response && j.response.docs) || [];
      for (var i = 0; i < docs.length; i++) { if (docs[i].title && !looseMatch(title, docs[i].title)) continue; var a = await archiveDirect(docs[i].identifier); if (a) return a; }
    } catch (e) {}
    return null;
  }
  async function archiveDirect(iaId) {
    try {
      var m = await jGet("https://archive.org/metadata/" + encodeURIComponent(iaId));
      if (!m || (m.metadata && (m.metadata["access-restricted-item"] === "true" || m.metadata["access-restricted-item"] === true))) return null;
      var files = m.files || [], pick = null, order = ["epub", "pdf", "txt"];
      for (var oi = 0; oi < order.length && !pick; oi++) {
        for (var i = 0; i < files.length; i++) { var n = (files[i].name || "").toLowerCase(); if (n.endsWith("." + order[oi])) { pick = files[i].name; break; } }
      }
      if (!pick) return null;
      return { kind: "direct", url: "https://archive.org/download/" + iaId + "/" + encodeURIComponent(pick), ext: pick.split(".").pop().toLowerCase() };
    } catch (e) { return null; }
  }

  async function startJob(spec, btn, item) {
    // swap the button(s) for a single progress bar — no torrent UI, ever.
    var host = btn.parentElement;
    Array.prototype.forEach.call(host.querySelectorAll(".bk-dlbtn"), function (b) { b.disabled = true; b.classList.add("bk-dl-dim"); });
    var bar = E("div", "bk-prog");
    bar.innerHTML = '<div class="bk-prog-fill" style="width:0%"></div><div class="bk-prog-txt">Starting…</div>';
    host.appendChild(bar);
    var res = null;
    if (spec.media === "manga") res = await Books.beginDownload(item, { chapterIds: spec.chapterIds, volumeName: spec.volumeName, lang: spec.lang });
    else res = await Books.beginDownload(spec.item);
    if (!res || !res.ok || !res.job) { bar.querySelector(".bk-prog-txt").textContent = "Couldn't start — tap to retry"; bar.classList.add("bk-prog-err"); bar.onclick = function () { bar.remove(); Array.prototype.forEach.call(host.querySelectorAll(".bk-dlbtn"), function (b) { b.disabled = false; b.classList.remove("bk-dl-dim"); }); }; return; }
    Books.jobs[res.job] = { item: item, barEl: bar, fillEl: bar.querySelector(".bk-prog-fill"), txtEl: bar.querySelector(".bk-prog-txt"), sheetScrim: host.closest(".bk-sheet-scrim") };
    tracke("book_download", item.media + ":" + String(item.title).slice(0, 60));
  }

  /* ---------- public download API used by the fusion modules (sf-detail etc.) ---------- */
  Books._jobSubs = {};
  Books.onJob = function (job, cb) { if (!job || typeof cb !== "function") return; (Books._jobSubs[job] = Books._jobSubs[job] || []).push(cb); };
  // Resolve the best source + fire the right native bridge. Caller observes via Books.onJob(job,cb).
  Books.beginDownload = async function (item, opts) {
    opts = opts || {};
    try { tracke(item.media === "manga" ? (item._adult ? "hentai_manga_download" : "manga_download") : "book_download", String(item.title || "").slice(0, 80), 0, { media: item.media || "book", adult: !!item._adult }); } catch (e) {}
    if (item.media === "manga") return await api("book_download_manga", { mangaId: item.id, title: item.title, lang: opts.lang || "en", chapterIds: opts.chapterIds || [], volumeName: opts.volumeName || "", cover: item.cover || "", adult: !!item._adult });
    var r = await resolveBookDownload(item);
    if (r.kind === "direct") return await api("book_download_direct", { url: r.url, title: item.title, author: item.author || "", ext: opts.ext || r.ext, cover: item.cover || "" });
    return await api("book_acquire", { q: (item.title + " " + (item.author || "")).trim(), title: item.title, author: item.author || "", formats: opts.formats || ["epub", "pdf"], media: "book", cover: item.cover || "" });
  };
  Books.mangaVolumes = async function (item) { try { var ch = await api("manga_chapters", { mangaId: item.id, title: item.title, adult: !!item._adult, lang: "en" }); item._chMeta = ch || null; return (ch && ch.volumes) || []; } catch (e) { return []; } };
  /* Big chapter list (One Piece 1190+): chunked rows, newest/oldest toggle, jump-to-chapter, source tag.
     onPick(chapterIds, volumeName, buttonEl) starts the download. Used by openDetail and sf-detail. */
  Books.chapterList = function (host, item, vols, meta, onPick) {
    var all = [];
    (vols || []).forEach(function (v) { (v.chapters || []).forEach(function (c) { if (c && c.id) all.push(c); }); });
    var num = function (c) { var n = parseFloat(c.chapter); return isNaN(n) ? -1 : n; };
    all.sort(function (a, b) { return num(a) - num(b); });
    var desc = true, shown = 0, STEP = 100;
    var srcs = meta && meta.sources ? Object.keys(meta.sources).map(function (k) { return k + " " + meta.sources[k]; }).join(" · ") : "";
    var head = E("div", "bk-chl-head", '<span class="bk-chl-n">' + all.length + " chapters</span>" + (srcs ? '<span class="bk-chl-src">' + esc2(srcs) + "</span>" : ""));
    var tools = E("div", "bk-chl-tools");
    var jump = E("input", "bk-chl-jump"); jump.type = "number"; jump.inputMode = "decimal"; jump.placeholder = "Go to chapter #";
    var ord = E("button", "bk-chl-ord", "Newest first");
    tools.appendChild(jump); tools.appendChild(ord);
    var list = E("div", "bk-chl-list"), more = E("button", "bk-chl-more", "Show more");
    host.appendChild(head); host.appendChild(tools); host.appendChild(list); host.appendChild(more);
    function order() { return desc ? all.slice().reverse() : all; }
    function row(c) {
      var r = E("div", "bk-chl-row");
      var lbl = "Chapter " + (c.chapter || "?") + (c.title ? " · " + c.title : "");
      r.innerHTML = '<span class="bk-chl-t">' + esc2(lbl) + "</span>" + (c.src && c.src !== "mangadex" ? '<small class="bk-chl-s">' + esc2(c.src) + "</small>" : "");
      var b = E("button", "bk-dlbtn bk-chl-dl", ICON.down(16)); b.setAttribute("aria-label", "Download " + lbl);
      b.onclick = function () { onPick([c.id], c.chapter ? "Ch " + c.chapter : "", b); };
      r.appendChild(b); return r;
    }
    function fill(upTo) {
      var o = order(); while (shown < Math.min(upTo, o.length)) list.appendChild(row(o[shown++]));
      more.style.display = shown < o.length ? "" : "none"; more.textContent = "Show more (" + (o.length - shown) + " left)";
    }
    function reset(upTo) { list.innerHTML = ""; shown = 0; fill(upTo || STEP); }
    more.onclick = function () { fill(shown + STEP); };
    ord.onclick = function () { desc = !desc; ord.textContent = desc ? "Newest first" : "Oldest first"; reset(); };
    jump.onchange = function () {
      var n = parseFloat(jump.value); if (isNaN(n)) return;
      var o = order(), i = -1; for (var k = 0; k < o.length; k++) { if (num(o[k]) === n) { i = k; break; } }
      if (i < 0) { jump.classList.add("bk-chl-miss"); setTimeout(function () { jump.classList.remove("bk-chl-miss"); }, 900); return; }
      reset(i + 1);
      var el = list.children[i]; if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("bk-chl-hit"); setTimeout(function () { el.classList.remove("bk-chl-hit"); }, 1500); }
    };
    reset();
  };
  /* ---------- "Want to read" wishlist (local, per-device, via native KV) ---------- */
  function wishKey(item) { return String(item.media || "book") + "|" + String(item.title || "").toLowerCase().trim() + "|" + String(item.author || "").toLowerCase().trim(); }
  function wishList() { try { return JSON.parse(kvGet("bk_wishlist") || "[]") || []; } catch (e) { return []; } }
  function wishSave(a) { try { kvSet("bk_wishlist", JSON.stringify(a.slice(0, 300))); } catch (e) {} }
  Books.wishList = wishList;
  Books.wishHas = function (item) { var k = wishKey(item), a = wishList(); for (var i = 0; i < a.length; i++) if (a[i]._k === k) return true; return false; };
  Books.wishToggle = function (item) {
    var k = wishKey(item), a = wishList(), i, found = -1;
    for (i = 0; i < a.length; i++) if (a[i]._k === k) { found = i; break; }
    if (found >= 0) { a.splice(found, 1); wishSave(a); return false; }
    a.unshift({ _k: k, media: item.media || "book", title: item.title || "", author: item.author || "", cover: item.cover || "", year: item.year || "", key: item.key || "", ia: item.ia || "", ebook_access: item.ebook_access || "", id: item.id || "", rating: item.rating || 0, directUrl: item.directUrl || "", ext: item.ext || "" });
    wishSave(a); return true;
  };
  // Save = "Want to read" (the sheet's Save button). Returns the new state (true = in your list).
  Books.saveToggle = function (item) { try { return Books.wishToggle(item); } catch (e) {} return false; };
  Books.wishState = function (item) { try { return Books.wishHas(item); } catch (e) {} return false; };
  Books.coverHtml = coverHtml;
  Books.openReaderById = openReaderById;   // used by sf-detail "Read" / "Read now"
  Books.flyToLibrary = flyToLibrary;       // used by sf-detail for the 3D fly-to-library on done

  /* ---------- "new book in your library" notification dot ---------- */
  function newCount() { var n = parseInt(kvGet("bk_newcount") || "0", 10); return isNaN(n) ? 0 : n; }
  function bumpNewBadge() { try { kvSet("bk_newcount", String(newCount() + 1)); } catch (e) {} renderNewDots(); }
  function clearNewBadge() { try { kvSet("bk_newcount", "0"); } catch (e) {} renderNewDots(); }
  Books.newCount = newCount;
  function setDot(host) {
    if (!host) return;
    if (newCount() > 0) { if (!host.querySelector(".sf-dot")) host.appendChild(E("span", "sf-dot")); }
    else { var ex = host.querySelector(".sf-dot"); if (ex) ex.remove(); }
  }
  function renderNewDots() {
    try { setDot(document.querySelector(".sf-portal-card.books")); } catch (e) {}
    try { setDot(document.querySelector(".sf-mybooks-entry")); } catch (e) {}
  }
  Books.renderNewDots = renderNewDots;

  /* ---------- import the user's OWN book files ---------- */
  Books.importBooks = function () { try { toastMsg("Choose book files to add…"); } catch (e) {} api("book_import"); };
  Books.onImport = function (p) {
    if (!p) return;
    if (p.ok && p.added) {
      toastMsg(p.added + (p.added === 1 ? " book" : " books") + " added to your library");
      var feed = document.getElementById("sfFeed");
      if (feed && Books._screen === "books" && _myTab === "downloaded") renderMyBooks(feed);
    } else { toastMsg("No books added", true); }
  };

  /* ---------- native book_dl event stream (dispatched from app.js __thecap_push) ---------- */
  Books.onDl = function (p) {
    if (!p || !p.job) return;
    // external subscribers (sf-detail owns its own bar via Books.onJob)
    var subs = Books._jobSubs[p.job];
    if (subs) { subs.forEach(function (cb) { try { cb(p); } catch (e) {} }); if (p.phase === "done" || p.phase === "error") delete Books._jobSubs[p.job]; }
    if (p.phase === "done" && p.bookId) { bumpNewBadge(); refreshOwned().then(function () { try { if (Books._hhOpen && Books._hhReset) Books._hhReset(); } catch (e) {} }); }   // recognize the new download (shows "Saved" + tap-to-read)
    var j = Books.jobs[p.job]; if (!j) return;
    if (p.phase === "searching") { j.txtEl.textContent = "Finding best copy…"; return; }
    if (p.phase === "racing") { j.txtEl.textContent = "Connecting…"; return; }
    if (p.phase === "verifying") { j.txtEl.textContent = "Finishing…"; return; }
    if (p.phase === "downloading") {
      var pct = Math.max(0, Math.min(99, p.pct || 0));
      j.fillEl.style.width = pct + "%"; j.txtEl.textContent = "Loading " + pct + "%";
      return;
    }
    if (p.phase === "done") {
      j.fillEl.style.width = "100%"; j.txtEl.textContent = "Done";
      j.bookId = p.bookId;
      flyToLibrary(j);
      delete Books.jobs[p.job];
      return;
    }
    if (p.phase === "error") {
      j.txtEl.textContent = (p.err ? p.err : "Download failed") + " — tap to retry";
      j.barEl.classList.add("bk-prog-err");
      j.barEl.onclick = function () { if (j.sheetScrim) j.sheetScrim.querySelector(".bk-sheet-x").click(); };
      delete Books.jobs[p.job];
    }
  };

  /* ---------- the 3D "flies into your Library" moment ---------- */
  function flyToLibrary(j) {
    try {
      var scrim = j.sheetScrim, cvHtml = (j.item && (j.item.cover || tileFor(j.item.title, j.item.author))) || "";
      var fly = E("div", "bk-fly");
      fly.innerHTML = '<div class="bk-fly-card">' + (j.item && j.item.cover ? '<img src="' + esc2(j.item.cover) + '" referrerpolicy="no-referrer">' : tileFor(j.item && j.item.title, j.item && j.item.author)) + "</div>";
      document.body.appendChild(fly);
      requestAnimationFrame(function () { fly.classList.add("go"); });
      setTimeout(function () {
        fly.remove();
        if (scrim) { scrim.classList.remove("show"); setTimeout(function () { scrim.remove(); }, 200); }
        toastReadNow(j);
      }, 1050);
    } catch (e) { toastReadNow(j); }
  }
  function toastReadNow(j) {
    var t = E("div", "bk-readnow");
    t.innerHTML = '<span>' + ICON.check(16) + "Added to your Library</span>" + (j.bookId ? '<button>' + ICON.read(15) + "Read now</button>" : "");
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add("show"); });
    var b = t.querySelector("button");
    if (b && j.bookId) b.onclick = function () { t.remove(); openReaderById(j.bookId, j.item && j.item.title, (j.item && j.item.ext) || ""); };
    setTimeout(function () { t.classList.remove("show"); setTimeout(function () { t.remove(); }, 300); }, 6000);
    // refresh My Books if the user is looking at it
    // (My Books refreshes on next open; no fragile live-refresh needed)
  }

  /* ========================= MY BOOKS (your library) ========================= */
  // Build a discovery-style item from a manifest entry (so it has a real cover/title/author).
  function ownedItem(bkf) {
    return { media: "book", title: bkf.title || prettyName(bkf.name), author: bkf.author || "", cover: bkf.cover || "", year: bkf.year || "", _owned: bkf };
  }
  function prettyName(n) { return String(n || "").replace(/\.[a-z0-9]+$/i, "").replace(/_/g, " ").trim(); }

  var _myTab = "downloaded";                 // which My Books tab is showing
  var MYB_SORTS = [["recent", "Recently added"], ["title", "Title A–Z"], ["author", "Author A–Z"]];
  async function renderMyBooks(wrap) {
    booksChrome(false);
    clearNewBadge();                         // opening the library clears the "new book" dot
    wrap.innerHTML =
      '<div class="sf-topbar" style="margin:2px 0 10px"><button class="sf-back" id="sfMbBack"></button><h2 style="flex:1">My Library</h2>' +
      '<div class="sf-sortslot" id="sfMbSort"></div>' +
      '<button class="sf-back" id="sfMbImport" aria-label="Import your own books" title="Import books">' + ICON.down(18) + "</button></div>" +
      '<div class="sf-seg" id="sfMbTabs" role="tablist">' +
        '<button class="sf-seg-btn" data-mt="downloaded" role="tab">Downloaded</button>' +
        '<button class="sf-seg-btn" data-mt="want" role="tab">Want to read</button></div>' +
      '<div id="sfMbBody"></div>';
    var feed = document.getElementById("sfFeed");
    wrap.querySelector("#sfMbBack").innerHTML = ICON.back(20);
    wrap.querySelector("#sfMbBack").onclick = function () { if (feed) booksDefault(feed); };
    wrap.querySelector("#sfMbImport").onclick = function () { Books.importBooks(); };
    var tabsEl = wrap.querySelector("#sfMbTabs"), sortEl = wrap.querySelector("#sfMbSort"), body = wrap.querySelector("#sfMbBody");
    var curSort = sortPref("mybooks", "recent", MYB_SORTS.map(function (s) { return s[0]; }));

    function paintSortChips(forWant) {
      sortEl.innerHTML = "";
      if (!sortHas(curSort)) curSort = MYB_SORTS[0][0];
      sortEl.appendChild(buildSortControl(MYB_SORTS, curSort, function (v) { curSort = v; setSortPref("mybooks", v); draw(); }));
    }
    function sortHas(k) { return MYB_SORTS.some(function (s) { return s[0] === k; }); }
    function readFrac(it) { try { var bkf = it._owned; if (!bkf) return 0; var p = JSON.parse(kvGet("bk_prog:" + bkf.id) || "null"); return (p && typeof p.fraction === "number") ? p.fraction : 0; } catch (e) { return 0; } }
    function sortItems(items) {
      var a = items.slice();
      if (curSort === "title") a.sort(function (x, y) { return String(x.title).localeCompare(String(y.title)); });
      else if (curSort === "author") a.sort(function (x, y) { return String(x.author || "~").localeCompare(String(y.author || "~")); });
      else {
        // "Recently added" → but float books you're CURRENTLY READING (started, not finished) to the top;
        // the rest keep the newest-downloaded order (stable sort preserves it).
        a.sort(function (x, y) {
          var fx = readFrac(x), fy = readFrac(y);
          var ix = (fx > 0.01 && fx < 0.985) ? 1 : 0, iy = (fy > 0.01 && fy < 0.985) ? 1 : 0;
          return iy - ix;
        });
      }
      return a;
    }

    async function draw() {
      body.innerHTML = '<div class="sf-grid"><div class="sf-load">Loading…</div></div>';
      if (_myTab === "want") {
        var w = wishList();
        if (!w.length) { body.innerHTML = emptyBox(ICON.read(42), "Nothing saved yet.", "Tap the heart on any book to add it to Want to read."); return; }
        var grid = E("div", "sf-grid");
        sortItems(w).forEach(function (it) { grid.appendChild(sfCard(it, false)); });
        body.innerHTML = ""; body.appendChild(grid);
        return;
      }
      var list = sfwList(await api("book_list"));
      if (!list.length) { body.innerHTML = emptyBox(ICON.book(42), "No books yet.", "Discover something and tap Download — it lands here, ready to read. Or import your own with the ↓ button."); return; }
      var items = list.map(ownedItem);
      var grid = E("div", "sf-grid");
      sortItems(items).forEach(function (it) {
        var bkf = it._owned || {};
        var card = sfCard(it, false);
        try { var fr = card.querySelector(".sf-cv-frame"); if (fr) fr.insertAdjacentHTML("beforeend", '<span class="sf-badge" style="left:auto;right:6px">' + esc2((bkf.ext || "").toUpperCase()) + "</span>"); } catch (e) {}
        attachBookLongPress(card, it);
        grid.appendChild(card);
      });
      body.innerHTML = ""; body.appendChild(grid);
    }

    Array.prototype.forEach.call(tabsEl.children, function (b) {
      b.classList.toggle("on", b.dataset.mt === _myTab);
      b.setAttribute("aria-selected", b.dataset.mt === _myTab ? "true" : "false");
      b.onclick = function () {
        _myTab = b.dataset.mt;
        Array.prototype.forEach.call(tabsEl.children, function (x) { x.classList.remove("on"); x.setAttribute("aria-selected", "false"); });
        b.classList.add("on"); b.setAttribute("aria-selected", "true");
        paintSortChips(); draw();
      };
    });
    paintSortChips(); draw();
  }
  function emptyBox(icon, title, sub) {
    return '<div class="sf-empty sf-empty-big"><div>' + icon + "</div><p>" + esc2(title) + '</p><p class="sf-empty-sub">' + esc2(sub) + "</p></div>";
  }
  // Long-press a downloaded book → a small sheet to Read / Remove from library.
  function attachBookLongPress(card, item) {
    var timer = null, moved = false;
    var start = function () { timer = setTimeout(function () { bookActionsSheet(item); }, 500); };
    var cancel = function () { if (timer) { clearTimeout(timer); timer = null; } };
    card.addEventListener("touchstart", function () { moved = false; start(); }, { passive: true });
    card.addEventListener("touchmove", function () { moved = true; cancel(); }, { passive: true });
    card.addEventListener("touchend", cancel);
    card.addEventListener("contextmenu", function (e) { e.preventDefault(); bookActionsSheet(item); });
  }
  function bookActionsSheet(item) {
    var bkf = item._owned; if (!bkf) return;
    var ov = E("div", "bk-mini-scrim");
    ov.innerHTML = '<div class="bk-mini sf hs-stone">' +
      '<div class="bk-mini-t">' + esc2(item.title) + "</div>" +
      '<button class="bk-mini-act" data-a="read">' + ICON.read(18) + "<span>Read</span></button>" +
      '<button class="bk-mini-act bk-mini-del" data-a="del">' + ICON.x(18) + "<span>Remove from library</span></button>" +
      "</div>";
    document.body.appendChild(ov);
    requestAnimationFrame(function () { ov.classList.add("show"); });
    var close = function () { ov.classList.remove("show"); setTimeout(function () { try { ov.remove(); } catch (e) {} }, 200); };
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
    ov.querySelector('[data-a="read"]').onclick = function () { close(); openReaderById(bkf.id, item.title, bkf.ext); };
    ov.querySelector('[data-a="del"]').onclick = function () {
      close();
      api("book_delete", { id: bkf.id, deleteFile: true }).then(function () {
        toastMsg("Removed from your library");
        var feed = document.getElementById("sfFeed"); if (feed && Books._screen === "books") renderMyBooks(feed);
      });
    };
  }

  /* ========================= READER OVERLAY ========================= */
  function readerPrefs() {
    if (Books.prefs) return Books.prefs;
    try { Books.prefs = JSON.parse(kvGet("bk_prefs") || "null"); } catch (e) {}
    if (!Books.prefs) Books.prefs = { theme: (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"), fontPct: 100, font: "serif", lineHeight: 1.6, flow: "paginated", margin: 48, dir: "ltr", spread: 0, brightness: 1, paper: "off" };
    if (Books.prefs.brightness == null) Books.prefs.brightness = 1;
    if (Books.prefs.paper == null) Books.prefs.paper = "off";
    return Books.prefs;
  }
  async function openReaderById(id, name, ext) {
    try { Books.bookContUndismiss(id); } catch (e) {}   // reopening un-hides it from Continue
    var s = await api("book_serve", id);
    if (!s || !s.ok || !s.base) { toastMsg("Couldn't open this book.", true); return; }
    var prog = null; try { prog = JSON.parse(kvGet("bk_prog:" + id) || "null"); } catch (e) {}
    var marks = []; try { marks = JSON.parse(kvGet("bk_marks:" + id) || "[]") || []; } catch (e) {}
    var pr = readerPrefs();
    var ov = E("div", "bk-reader-ov");
    var frame = E("iframe", "bk-reader-if");
    frame.setAttribute("allow", "fullscreen");
    frame.src = s.base + "/reader/reader.html";
    ov.appendChild(frame); document.body.appendChild(ov);
    requestAnimationFrame(function () { ov.classList.add("show"); });
    Books.reader = { overlay: ov, iframe: frame, bookId: id, ready: false, name: name, ext: ext, url: s.url || (s.base + "/book/" + id) };

    var onMsg = function (ev) {
      var d = ev.data; if (!d || typeof d !== "object") return;
      var R = Books.reader; if (!R || ev.source !== frame.contentWindow) return;
      if (d.type === "reader_ready") {
        R.ready = true;
        // The reader runs in an IFRAME, which never receives env(safe-area-inset-*) — so pass the
        // app's real insets, or its top bar jams under the status bar and its buttons can't be tapped.
        var ins = function (n) { try { var v = getComputedStyle(document.documentElement).getPropertyValue(n).trim(); return v || "0px"; } catch (e) { return "0px"; } };
        frame.contentWindow.postMessage({
          type: "open", id: id, name: R.name || id, fmt: (R.ext || ""), bookUrl: R.url,
          progress: prog, bookmarks: marks, theme: pr.theme, fontPct: pr.fontPct, font: pr.font,
          lineHeight: pr.lineHeight, flow: pr.flow, margin: pr.margin, dir: pr.dir, spread: pr.spread,
          brightness: pr.brightness, paper: pr.paper,
          safeTop: ins("--sat"), safeBottom: ins("--sab"), safeLeft: ins("--sal"), safeRight: ins("--sar"),
        }, "*");
        try { api("set_keep_awake", true); } catch (e) {}
        tracke("book_read", (R.name || "").slice(0, 60));
      } else if (d.type === "progress") {
        clearTimeout(R._pt); R._pt = setTimeout(function () {
          kvSet("bk_prog:" + id, JSON.stringify({ loc: d.loc, fraction: d.fraction, label: d.label }));
          // series-level manga memory: remember which file/chapter was last read for this manga series
          try { var rec = ownedRec(id); if (rec && (rec.source === "manga" || rec.source === "hmanga")) { mangaContinueSet({ key: normTitle(rec.title), title: rec.title, cover: rec.cover || "", fileId: id, ext: rec.ext || "", source: rec.source, adult: rec.source === "hmanga", fraction: d.fraction || 0, label: d.label || "", ts: Date.now() }); } } catch (e) {}
        }, 900);
      } else if (d.type === "prefs") {
        Books.prefs = { theme: d.theme, fontPct: d.fontPct, font: d.font, lineHeight: d.lineHeight, flow: d.flow, margin: d.margin, dir: d.dir, spread: d.spread, brightness: (d.brightness == null ? 1 : d.brightness), paper: (d.paper || "off") };
        kvSet("bk_prefs", JSON.stringify(Books.prefs));
      } else if (d.type === "immersive") {
        try { api("set_immersive", !!d.on); } catch (e) {}
      } else if (d.type === "brightness") {
        try { api("set_brightness", (typeof d.value === "number" ? d.value : -1)); } catch (e) {}
      } else if (d.type === "keep_awake") {
        try { api("set_keep_awake", !!d.on); } catch (e) {}
      } else if (d.type === "bookmark") {
        var cur = []; try { cur = JSON.parse(kvGet("bk_marks:" + id) || "[]") || []; } catch (e) {}
        if (d.action === "add") { cur.push({ loc: d.loc, label: d.label }); }
        else if (d.action === "remove") { cur = cur.filter(function (m) { return m.loc !== d.loc; }); }
        kvSet("bk_marks:" + id, JSON.stringify(cur));
      } else if (d.type === "close") {
        closeReader();
      } else if (d.type === "external") {
        // reader can't render this format (CBR/DjVu/DRM) — hand off to an external viewer by path
        api("book_list").then(function (l) { var f = (l || []).filter(function (x) { return x.id === id; })[0]; if (f && typeof callApi === "function") { callApi("open_in_app", f.path).catch(function () { callApi("open_external", f.path); }); } });
      } else if (d.type === "error") {
        if (d.msg) toastMsg(d.msg, true);
      }
    };
    window.addEventListener("message", onMsg);
    Books.reader._onMsg = onMsg;
  }
  function closeReader() {
    var R = Books.reader; if (!R) return;
    try { window.removeEventListener("message", R._onMsg); } catch (e) {}
    // undo the reader's window changes so the rest of the app is normal again
    try { api("set_immersive", false); } catch (e) {}
    try { api("set_brightness", -1); } catch (e) {}
    try { api("set_keep_awake", false); } catch (e) {}
    R.overlay.classList.remove("show");
    setTimeout(function () { try { R.overlay.remove(); } catch (e) {} }, 240);
    Books.reader = null;
  }
  Books.closeReader = closeReader;
  // Android back button hook (app.js may call window.Books.onBack).
  // Order = deepest overlay first, then step UP the Study-Fusion stack to the Home split, so hardware
  // back mirrors the on-screen back buttons instead of falling through to Search.
  Books.onBack = function () {
    if (Books.reader) { closeReader(); return true; }
    if (Books._hhOpen) { closeHentaiHub(); return true; }
    // sf-videos detail sheet (video series) — close it before stepping the view (reuses the real close()).
    try { var sfv = document.querySelector(".sfv-sheet"); if (sfv) { var x = sfv.querySelector(".sfv-close"); if (x) x.click(); else sfv.remove(); return true; } } catch (e) {}
    // Study-Fusion drill-downs (syllabus / books / videos) → back to Home, not out to Search.
    if (Books._view && Books._screen && Books._screen !== "home") {
      try { renderHome(Books._view); return true; } catch (e) {}
    }
    return false;
  };

})();
