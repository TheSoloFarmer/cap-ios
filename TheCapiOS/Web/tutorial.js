/* The Cap first-run tutorial: a short guided tour (tap what is lit), per-tab tips and a Help centre. Web layer only (OTA friendly).
   State (never WebView localStorage alone): the SYNCED pref "tut" (sync.js PREFS, stored as kv/ls key tut_v2, pref name tut2) = {v, st:"run|done|skipped", seeded?, ts}
   plus device-local keys tut_ckpt, tut_seed, tut_last_open, tut_last_app_ver, tut_tips. Written through native kv with a localStorage mirror.
   Policy (pure function policy(), unit-tested in testing/tutorial): full tour only for a NEW user (no tut anywhere after sync had a chance
   and no prior usage at first load); a user with usage on first run of this build is seeded "done"; a user returning after >= 45 days or
   >= 5 minor versions gets a 3-step refresher + What's New once; an ordinary update never triggers anything.
   No third-party library. No emoji, inline SVG only. The Hot (adult) tutorial text lives only in tutorial-hot.js, which is never loaded in the White edition. */
(function (root) {
    "use strict";
    var TV = 2, DAY = 864e5, GAP_DAYS = 45, MINORS = 5;
    /* MANDATORY MODE (owner decision 2026-11-17): the first-run tour cannot be skipped until it has been COMPLETED once (state tut_v2, synced).
       EMERGENCY SWITCH: set this to false and publish a web OTA, OR (faster, no new bundle) add "tutorial_mandatory_off":1 to the web-manifest.json served at
       <worker>/web_version (gh release upload web-latest web-manifest.json --clobber). Either makes the tour skippable again within minutes. */
    var TUTORIAL_MANDATORY = true;
    function verIdx(v) { var m = /(\d+)\.(\d+)/.exec(String(v || "")); return m ? (+m[1]) * 100 + (+m[2]) : 0; }

    /* ---------------- pure policy ---------------- */
    /* o: {tut:{st,v}|null, ...} -> "resume|full|none" (v2 policy: every user gets the tour until it is completed once) */
    function policy(o) {
        var t = o.tut;
        if (t && t.st === "run") return "resume";
        // completed (or emergency-skipped) at the current tutorial version: never again, whatever the app version or time away.
        if (t && (t.st === "done" || t.st === "skipped") && (t.v == null || t.v >= TV)) return "none";
        return "full";            // nothing recorded (new, existing with usage, skipped under v1) or an older tutorial version: the full tour
    }
    var api = { policy: policy, verIdx: verIdx, TV: TV, GAP_DAYS: GAP_DAYS, MINORS: MINORS };
    root.CapTutorial = api;
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    if (typeof document === "undefined" || !document.body || api.__loaded) return;
    api.__loaded = true;

    var $ = function (s, r) { return (r || document).querySelector(s); };
    var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
    var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    var DESK = !!window.__CAP_DESKTOP || !!(window.pywebview) || /pywebview|desktop/i.test(document.documentElement.className);
    function isCar() { return document.documentElement.classList.contains("car"); }
    function white() { try { return typeof IS_WHITE !== "undefined" && IS_WHITE === true; } catch (e) { return false; } }
    function hot() { return !white() && !document.body.classList.contains("adult-hidden"); }
    function isDesk() { return !!(window.__CAP_DESKTOP || document.documentElement.classList.contains("desktop") || document.body.classList.contains("desktop") || (window.pywebview && !window.AndroidApi) || window.__capDesktop); }

    /* ---------------- storage ---------------- */
    function kvGet(k) {
        var v = null;
        try { if (typeof _kvGet === "function") { var r = _kvGet(k); if (r && r.supported && r.value != null) v = r.value; } } catch (e) {}
        if (v == null) { try { v = localStorage.getItem(k); } catch (e) {} }
        return v;
    }
    function kvSet(k, v) {
        v = String(v);
        try { if (typeof _kvSet === "function") _kvSet(k, v); } catch (e) {}
        try { localStorage.setItem(k, v); } catch (e) {}
    }
    function kvDel(k) { try { if (typeof _kvSet === "function") _kvSet(k, ""); } catch (e) {} try { localStorage.removeItem(k); } catch (e) {} }
    function jget(k) { var s = kvGet(k); if (!s) return null; try { return JSON.parse(s); } catch (e) { return null; } }
    function getTut() { var t = jget("tut_v2"); return (t && typeof t === "object" && t.st) ? t : null; }
    function setTut(o) {
        if (o.st === "run") { var c = getTut(); if (c && c.st === "done" && (c.v == null || c.v >= TV)) return; }      // never reopen a completed tour (cross-device race)
        o.ts = Date.now(); o.v = TV; kvSet("tut_v2", JSON.stringify(o));
    }
    function getTips() { var t = jget("tut_tips"); return (t && typeof t === "object") ? t : { seen: [], off: 0 }; }
    function setTips(t) { kvSet("tut_tips", JSON.stringify(t)); }

    function legacyState() { try { var t = jget("tut_v1"); return t && t.st ? String(t.st) : ""; } catch (e) { return ""; } }   // analytics only; v1 state migrates nothing

    var MOFF_URL = ((typeof STUDY_WORKER === "string" && STUDY_WORKER) ? STUDY_WORKER : "https://get.capdeck-node.workers.dev") + "/web_version";
    function remoteOff() { var o = jget("tut_moff"); return !!(o && o.off); }
    function fetchMoff(cb) {                 // existing endpoint the app already polls (web_version manifest); a failed fetch keeps the last known value
        try {
            var ac = (typeof AbortController === "function") ? new AbortController() : null, tm = ac ? setTimeout(function () { try { ac.abort(); } catch (e) {} }, 6000) : null;
            fetch(MOFF_URL, { cache: "no-store", signal: ac ? ac.signal : undefined }).then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
                if (tm) clearTimeout(tm);
                if (m && typeof m === "object") {
                    var off = (m.tutorial_mandatory_off || m.mandatory_off) ? 1 : 0, was = remoteOff() ? 1 : 0;
                    if (off !== was) { kvSet("tut_moff", JSON.stringify({ off: off, ts: Date.now() })); ev("tutorial_mandatory_flag", String(off), 0, null); }
                }
                if (cb) cb();
            }, function () { if (tm) clearTimeout(tm); if (cb) cb(); });
        } catch (e) { if (cb) cb(); }
    }
    function mandatory() { return !!(T.forced && T.mode === "tour" && TUTORIAL_MANDATORY && !remoteOff()); }

    function ev(type, label, secs, meta) {          // analytics: ids and counts only, never content
        try { if (typeof callApi === "function") callApi("track", type, String(label == null ? "" : label).slice(0, 80), secs || 0, meta ? JSON.stringify(meta) : ""); } catch (e) {}
    }

    /* ---------------- inline svg ---------------- */
    var I = {
        tap: '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11V5a1.6 1.6 0 0 1 3.2 0v5.2l3.1.7a2 2 0 0 1 1.5 1.9V16a5 5 0 0 1-5 5h-1.2a4 4 0 0 1-3.1-1.5L5 15.6a1.5 1.5 0 0 1 2.2-2L9 15"/></svg>',
        swipe: '<svg viewBox="0 0 48 24" width="64" height="32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12h30M30 6l6 6-6 6"/><circle cx="8" cy="12" r="3" fill="currentColor" stroke="none"/></svg>',
        dbl: '<svg viewBox="0 0 48 24" width="64" height="32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="16" cy="12" r="4"/><circle cx="16" cy="12" r="8" opacity=".5"/><circle cx="34" cy="12" r="4"/><circle cx="34" cy="12" r="8" opacity=".5"/></svg>',
        q: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8"/><circle cx="12" cy="17" r=".8" fill="currentColor" stroke="none"/></svg>',
        chev: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'
    };

    /* ---------------- world gates ---------------- */
    function gateOK(g) {
        if (!g) return true;
        var t = String(g).split(/\s+/), i;
        for (i = 0; i < t.length; i++) {
            var k = t[i];
            if (k === "std" && white()) return false;
            if (k === "hot" && !hot()) return false;
            if (k === "sealed" && hot()) return false;
            if (k === "phone" && isDesk()) return false;
            if (k === "pc" && !isDesk()) return false;
            if (k === "tasteok" && !(hot() || white())) return false;
        }
        return true;
    }

    /* ---------------- content ---------------- */
    /* Topics: the Help centre, the tab tips and the coverage map. feats = feature ids (TUTORIAL_RESEARCH_INTERNAL section 8), ed = editions it covers.
       TIPFOR = the tab (view) whose first open may show it. */
    var TOPICS = [
        { id: "nav", t: "Moving around", l: ["The bar at the bottom (the left rail on a PC) switches between the main areas.", "The small pill shows how the app is connected: Direct means all is well.", "A short message at the bottom confirms each action. If you lose the connection, a bar offers Reconnect, and your downloads and Library keep working offline."], view: "search", sel: ".sidebar", feats: ["G01", "G02", "G03", "G04", "G11"], ed: "SEWPC" },
        { id: "search", t: "Search and download", l: ["Type a movie or show title (not just 'movies'). Add up to four words; tap the pill between words to switch AND / OR.", "Green results matched every word, amber matched some. Tap a trending title to try it."], view: "search", sel: "#chipBar", feats: ["F01", "F06", "F08"], ed: "SEWPC" },
        { id: "result", t: "Open a result", l: ["Tap a result to see its size, quality and health, then Download to save it, or Stream to watch while it downloads."], view: "search", sel: "#results", feats: ["F07"], ed: "SEWPC" },
        { id: "searchtools", t: "Narrow your search", l: ["Category pills, the Filters button (exclude words) and the Sort button sit above the results. The pill between two words switches AND / OR.", "The wand opens Auto: it searches for you on a schedule.", "On the phone, the bar at the top links your PC; see PC link."], view: "search", sel: ".srch-top", feats: ["F02", "F03", "F04", "F05", "F09", "G14"], ed: "SEWPC", tip: "search" },
        { id: "auto", t: "Auto searches", l: ["Add keywords, then tap Check now. Auto looks across your sources and lists what is new.", "Turn on auto-grab to download matches by itself. Titles you schedule from Watch appear here too."], view: "matrix", sel: "#mxPrimaryInput", feats: ["F12", "F13", "F14"], ed: "SEWPC", tip: "matrix" },
        { id: "watch", t: "Watch: browse titles", l: ["Browse popular films and series, pick All, Series or Movies, sort them, search by name or filter by platform, language, year and genre."], view: "movies", sel: "#movMedia", feats: ["W01", "W02"], ed: "SEWPC" },
        { id: "watchdetail", t: "Title pages and ratings", l: ["Open a title for Want to watch, Watched, Find it (jumps to Search) and Schedule in Auto. Your list syncs with your account.", "The gold-to-red badge on a poster is its rating; sort buttons remember your choice."], view: "movies", sel: "#movGrid", feats: ["W03", "W04", "G15"], ed: "SEWPC", tip: "movies" },
        { id: "anime", t: "Anime", l: ["The Anime button opens a hub with its own search, sort and genres. Pick sub or dub, tap an episode and it plays in the app.", "Continue watching sits at the top, and pull down on the list to refresh."], view: "movies", sel: "#movAnimeTab", feats: ["W05"], ed: "SEWPC" },
        { id: "tube", t: "Tube", l: ["Search videos or pick a topic chip. Open a video to Play, Save, listen as Audio or read comments.", "Sign in with the profile icon to see your own subscriptions."], view: "tube", sel: "#tubeSearch", feats: ["T01", "T02"], ed: "SEWPC", tip: "tube" },
        { id: "library", t: "Your Library", l: ["Everything you downloaded lives here. Tap a poster to open it, tap the gold button to resume. Continue where you left off sits at the top.", "Long-press (or right-click) a card to remove it. The icons at the top open Downloads, Nearby sharing and multi-select."], view: "library", sel: "#view-library .view-head", feats: ["L01", "L02", "L03", "L04", "G16", "G17"], ed: "SEWPC" },
        { id: "downloads", t: "Downloads", l: ["Watch progress, pause or resume, open the folder, or stream while a title is still downloading.", "Paste a magnet link in the box to add one yourself."], view: "downloads", sel: "#magnetInput", feats: ["D01"], ed: "SEWPC", tip: "downloads" },
        { id: "nearby", t: "Nearby sharing", l: ["Send a downloaded title to a friend's phone next to you, or tap the wireless icon in Library to receive."], view: "library", sel: "#nearbyBtn", feats: ["L05"], ed: "SEW", gate: "phone" },
        { id: "player", t: "Player gestures", l: ["Double-tap the left or right side to jump back or forward. Press and hold for 2x speed.", "Drag up or down on the left for brightness and on the right for volume. Pinch to zoom, and flick down to shrink the video into a small window."], view: "", sel: "", feats: ["G20"], ed: "SEW", gate: "phone", ill: "dbl" },
        { id: "study", t: "Study", l: ["Read Books opens textbooks and notes with a reader built in. Watch Videos has lecture series and educators; pick your exam syllabus to get a path.", "Jump back in returns you to the last book or lesson, and Scroll is a quick feed of study clips."], view: "study", sel: "#view-study", feats: ["ST01", "ST02", "ST03", "ST05", "ST06"], ed: "EWPC", gate: "sealed", tip: "study" },
        { id: "learn", t: "Learn any topic", l: ["Type any topic and Learn builds a short course for it from free material."], view: "study", sel: "#studyTabs", feats: ["ST04"], ed: "PC", gate: "pc sealed" },
        { id: "tavern", t: "Tavern / Study Group", l: ["An anonymous chat room. Join with a name and a mask, and report anything that is not okay. You are never joined automatically."], view: "tavern", sel: "#tavEnter", feats: ["C01"], ed: "SEPC", gate: "std", tip: "tavern" },
        { id: "link", t: "PC link", l: ["Link your phone and PC: the bar at the top of Search (or the pill on the PC) shows a QR code and a code to pair them.", "Once paired you can browse the other device's library and send files across."], view: "search", sel: ".clf-bar,.clf-pill", feats: ["K01", "K02", "K03", "F10"], ed: "SEP", gate: "std", tip: "search" },
        { id: "pcsignin", t: "Sign in your PC with your phone", l: ["Every PC needs a sign-in. On the PC, choose Sign in with your phone: it shows a QR code and a 6-digit number.", "On this phone open Settings > Account > Sign in a PC, scan the code and type the number. The PC signs in without a password, and Remove next to it signs that PC out."], view: "settings", sel: "#pcsRow", feats: ["K04"], ed: "SEP", gate: "std" },
        { id: "linkbrowse", t: "Browse your other device", l: ["When your phone and PC are linked, Library shows a row for the other device (Your PC on the phone, Your phone on the PC). Tap it; the switch at the top flips between this device and the other one.", "Tap a title to open it. Play now streams it, Get saves a copy here. If the other device is asleep the list stays and the button tells you what to do.", "Your own titles get Send to PC (Send to phone on the PC), the other half of Get."], view: "library", sel: "#clLibRow", feats: ["K01", "K02", "K03"], ed: "SEP", gate: "std", tip: "library" },
        { id: "share", t: "Share the app", l: ["Settings has a link and a QR code to share The Cap with a friend, and the first visit to Library offers it once."], view: "settings", sel: "#shareGroup", feats: ["G07"], ed: "SPC", gate: "std" },
        { id: "car", t: "Car mode", l: ["Settings > Car mode turns your phone into the server for the car app. Install the car app from the link there, then use Find & connect on the car screen (or type the phone's address and code).", "The car shows the same app with bigger buttons."], view: "settings", sel: "#carGroup", feats: ["SET3", "X01", "X02"], ed: "SEC", gate: "std phone" },
        { id: "settings", t: "Settings", l: ["Account and sync, the start screen, theme, player, subtitle language, storage, download folder, API keys and language all live here.", "Everything saves as soon as you change it."], view: "settings", sel: "#settingsBody", feats: ["SET1", "G09", "G12"], ed: "SEWPC" },
        { id: "account", t: "Account, sync and offline", l: ["Sign in once and your lists, follows, progress and tour progress follow you to your other devices. The status line under your email shows the last sync; tap it to sync now.", "The app also works offline for a while: Library and Downloads stay open, and your activity is sent when you reconnect. Usage counts help improve the app."], view: "settings", sel: "#setAcctEmail", feats: ["G05", "G24", "G22", "G23"], ed: "SEWPC" },
        { id: "updates", t: "Updates and notifications", l: ["When a new version is ready a banner appears on Home and a dot on Settings. Update now, or choose Later.", "Notifications tell you about finished downloads and new versions; allow them when Android asks."], view: "settings", sel: "#setCheckUpd", feats: ["G08", "G25", "F11"], ed: "SEW", gate: "phone" },
        { id: "helpguide", t: "Guide and repair", l: ["How to use opens the full written guide. If something misbehaves, Repair checks the connection and fixes what it can."], view: "settings", sel: "#setGuide", feats: ["G26", "G21"], ed: "SEWPC" },
        { id: "gest", t: "Back, refresh and press-and-hold", l: ["The Back button closes the top screen first, then returns to Search.", "Pull down on a list to refresh it (on a PC press the Refresh button or F5). Long-press or right-click a card to manage it."], view: "", sel: "", feats: ["G06", "G18", "G17"], ed: "SEWPC", ill: "swipe" },
        { id: "pin", t: "Your PIN", l: ["Settings > Hot World lets you set a four-digit PIN. The app asks for it before it seals or unseals protected areas."], view: "settings", sel: "#vaultWrap", feats: ["G10", "SET2"], ed: "SEP", gate: "std" },
        { id: "taste", t: "Your taste", l: ["The app learns what you like on this device. Settings > Your taste shows it, and you can reset it any time."], view: "settings", sel: "#setTaste", feats: ["G13"], ed: "SWP", gate: "tasteok" },
        { id: "pc", t: "PC shortcuts", l: ["Ctrl+K opens the command palette. Press ? for every shortcut. Ctrl+1 to 7 jump between areas, F11 is full screen and Alt+Left goes back.", "The top bar searches everything, and the downloads dock shows progress. Tray, start with Windows and the player are in Settings."], view: "", sel: "", feats: ["P01", "P02"], ed: "P", gate: "pc" }
    ];
    /* The core tour. ord = order across worlds (used to keep the place if the world changes mid-tour). mode: card | next | tap. */
    var CORE = [
        { id: "welcome", ord: 10, mode: "card", t: "Welcome to The Cap", l: ["A two-minute tour, shown once. Tap what lights up; the rest of the screen waits.", "You can replay it any time from Settings > Help."], feats: ["G01"], ed: "SEWPC" },
        { id: "bar", ord: 20, mode: "next", view: "search", sel: ".sidebar", t: "Your tabs", l: ["This bar switches areas. Search is home. Settings is the last tab; Help and updates live there."], feats: ["G01", "G02"], ed: "SEWPC" },
        { id: "search", ord: 30, mode: "tap", view: "search", sel: "#chipBar", t: "Search", l: ["Type a movie or show title, then tap the lit search button.", "Words you add become chips; the pill between them switches AND / OR."], hint: "Type a title, then tap search", done: "results", feats: ["F01", "F02", "F06", "F08"], ed: "SEWPC", net: true },
        { id: "result", ord: 40, needs: "results", mode: "tap", view: "search", sel: "#results .result", t: "Open a result", l: ["Tap the first result to see its details."], hint: "Tap the lit result", done: "preview", feats: ["F06", "F07"], ed: "SEWPC", net: true },
        { id: "preview", ord: 50, needs: "preview", mode: "next", view: "search", sel: "#previewPanel .pv-actions", t: "Download or stream", l: ["Download saves it to your Library. Stream starts watching while it downloads. Seeders and size tell you how healthy it is."], leave: "closePreview", feats: ["F07"], ed: "SEWPC", net: true, optional: true },
        { id: "watch", ord: 60, mode: "tap", view: "search", sel: '.nav-item[data-view="movies"]', t: "Watch", l: ["Watch is the catalogue of films and series. Tap it."], hint: "Tap Watch", done: "view:movies", feats: ["W01", "W02", "W03", "W04", "G15", "G14"], ed: "SEWPC" },
        { id: "anime", ord: 70, mode: "tap", view: "movies", sel: "#movAnimeTab", t: "Anime", l: ["Anime has its own hub and plays right in the app. Tap it."], hint: "Tap Anime", done: "anime", feats: ["W05"], ed: "SEWPC" },
        { id: "animeinfo", ord: 80, needs: "anime", mode: "next", view: "movies", sel: "#anQ,#animeOv .an-search,#animeOv", t: "Pick, then play", l: ["Search, sort or pick a genre, choose sub or dub, then tap an episode. Continue watching sits at the top."], leave: "closeAnime", feats: ["W05"], ed: "SEWPC", optional: true },
        { id: "library", ord: 90, mode: "tap", view: "movies", sel: '.nav-item[data-view="library"]', t: "Library", l: ["Everything you download lives in Library. Tap it."], hint: "Tap Library", done: "view:library", feats: ["L01", "L02", "L04", "G16", "G17"], ed: "SEWPC" },
        { id: "libinfo", ord: 100, mode: "next", view: "library", sel: "#view-library .view-head", t: "Your shelf", l: ["Nothing here yet; downloads appear as posters. Tap one to open it, then the gold button to resume. Continue where you left off sits at the top.", "The icons here open Downloads, Nearby sharing and multi-select. Long-press a card to remove it."], feats: ["L01", "L03", "D01", "L05"], ed: "SEWPC" },
        { id: "player", ord: 110, mode: "card", ill: "dbl", t: "In the player", l: ["Double-tap either side to jump 10 seconds. Press and hold for 2x speed.", "Drag the left edge for brightness and the right edge for volume. Flick down to shrink the video into a floating window."], gate: "phone", feats: ["G20"], ed: "SEW" },
        { id: "study", ord: 120, mode: "tap", view: "library", sel: '.nav-item[data-view="study"]', t: "Study", l: ["Study has free textbooks, lectures and exam help. Tap it."], hint: "Tap Study", done: "view:study", gate: "sealed", feats: ["ST01", "ST02", "ST03", "ST06"], ed: "EWPC" },
        { id: "studyinfo", ord: 130, mode: "next", view: "study", sel: ".sf-portal-card.books,#view-study", t: "Read and watch", l: ["Read Books opens textbooks and notes in the built-in reader. Watch Videos has lecture series; pick your exam syllabus for a path. Jump back in returns you to where you stopped."], gate: "sealed", feats: ["ST05", "ST04"], ed: "EWPC" },
        { id: "settings", ord: 900, mode: "tap", view: "", sel: '.nav-item[data-view="settings"]', t: "Settings", l: ["Account, sync, updates and Help live in Settings. Tap it."], hint: "Tap Settings", done: "view:settings", feats: ["SET1", "G09", "G12", "G24", "G25", "G08", "G05"], ed: "SEWPC" },
        { id: "help", ord: 910, mode: "next", view: "settings", sel: "#ctHelpRow,#setGuide", t: "Help is here", l: ["Replay this tour, browse a tip for every part of the app, or reset the tips. Look for the Help card in Settings any time."], ldesk: ["Replay this tour, browse a tip for every part of the app, or reset the tips from Settings > Updates & About > Help."], feats: ["G26"], ed: "SEWPC", last: true }
    ];
    var HOT = { steps: [], topics: [] };       // filled by tutorial-hot.js (never loaded in the White edition)
    var REFRESH = [
        { id: "r_bar", ord: 1, mode: "next", view: "search", sel: ".sidebar", t: "Welcome back", l: ["The bar at the bottom switches areas. Search is home."] },
        { id: "r_search", ord: 2, mode: "next", view: "search", sel: "#chipBar", t: "Find anything", l: ["Type a title in Search and tap a result to download or stream it."] },
        { id: "r_help", ord: 3, mode: "next", view: "", sel: '.nav-item[data-view="settings"]', t: "Help any time", l: ["Settings > Help replays the full tour and shows a tip for every part."] }
    ];
    var WHATS_NEW = ["New: a short guided tour of the app. You can replay it from Settings > Help.", "New: a tip for every part of the app. Tap the ? button on a tab, or open Settings > Help."];

    api.data = function () {
        var hs = HOT.steps || [], ht = HOT.topics || [];
        return { topics: TOPICS.concat(ht), core: CORE.concat(hs), refresh: REFRESH, tv: TV };
    };
    api.addHot = function (h) { HOT = h || HOT; };

    /* ---------------- engine state ---------------- */
    var T = { on: false, mode: "", steps: [], i: 0, root: null, blk: [], ring: null, pop: null, tgt: null, tapped: 0, stepAt: 0, timer: null, paused: false, loadAt: Date.now(), sessionTip: false, tipEl: null, helpEl: null, backBusy: false, forced: false, stuck: false, wdMs: 0 };

    function listFor(mode) {
        if (mode === "refresh") return REFRESH.slice();
        return CORE.concat(HOT.steps || []).filter(function (s) { return gateOK(s.gate) && (s.hotOnly ? hot() : true); }).sort(function (a, b) { return a.ord - b.ord; });
    }
    function curView() { try { return (state && state._view && state._view.v) || ""; } catch (e) { return ""; } }
    function fullscreenMedia() {
        if (document.fullscreenElement) return true;
        var hs = $("#view-hotscroll.active"); if (hs) { var hl = $("#hotLanding"); if (!(hl && visible(hl))) return true; }
        if ($("#view-studyscroll.active")) return true;
        var vs = document.querySelectorAll("video");
        for (var i = 0; i < vs.length; i++) { var v = vs[i]; if (!v.paused && !v.ended && v.offsetWidth >= innerWidth * 0.9 && v.offsetHeight >= innerHeight * 0.7) return true; }
        return !!$("#readerOverlay,.player-hat.show");
    }
    function playingMedia() {              // real playback in progress (never start or cover it); tiny muted decorative loops do not count
        var vs = document.querySelectorAll("video,audio"), i, W = innerWidth * innerHeight;
        for (i = 0; i < vs.length; i++) {
            var v = vs[i]; if (v.paused || v.ended || v.readyState < 2) continue;
            if (v.tagName === "AUDIO" || !v.muted) return true;
            if (v.offsetWidth * v.offsetHeight >= W * 0.25) return true;
        }
        var fr = document.querySelectorAll("iframe");
        for (i = 0; i < fr.length; i++) { var f = fr[i]; if (T.root && T.root.contains(f)) continue; if (f.offsetWidth * f.offsetHeight >= W * 0.25 && visible(f) && /youtube|youtu\.be|embed|player/i.test(f.src || "")) return true; }
        return false;
    }
    function topBlocking() { return !!($("#authGate:not([hidden])") || $(".pin-scrim") || $(".un-scrim")); }

    /* ---------------- overlay DOM ---------------- */
    function build() {
        if (T.root) return;
        var r = document.createElement("div"); r.className = "cap-tut"; r.id = "capTut"; r.setAttribute("aria-live", "polite");
        for (var i = 0; i < 5; i++) { var b = document.createElement("div"); b.className = "ct-blk" + (i === 4 ? " ct-c" : ""); r.appendChild(b); T.blk.push(b); }
        T.ring = document.createElement("div"); T.ring.className = "ct-ring"; r.appendChild(T.ring);
        T.pop = document.createElement("div"); T.pop.className = "ct-pop"; T.pop.setAttribute("role", "dialog"); T.pop.setAttribute("aria-label", "Tutorial"); r.appendChild(T.pop);
        r.addEventListener("click", onRootClick);
        r.addEventListener("wheel", function (e) { e.preventDefault(); }, { passive: false });
        document.body.appendChild(r); T.root = r; document.body.classList.add("cap-tut-on");
    }
    function teardown() {
        clearInterval(T.timer); T.timer = null;
        document.body.classList.remove("cap-tut-on");
        if (T.root) { T.root.remove(); T.root = null; T.blk = []; T.ring = null; T.pop = null; }
        T.on = false; T.tgt = null; T.tapped = 0;
    }
    function box(el, x, y, w, h) { el.style.left = Math.round(x) + "px"; el.style.top = Math.round(y) + "px"; el.style.width = Math.max(0, Math.round(w)) + "px"; el.style.height = Math.max(0, Math.round(h)) + "px"; }
    function vw() { return window.innerWidth || document.documentElement.clientWidth; }
    function vh() { return window.innerHeight || document.documentElement.clientHeight; }

    var lastKey = "";
    function layout(force) {
        if (!T.root) return;
        var st = T.steps[T.i], W = vw(), H = vh(), mid = !st || st.mode === "card" || !T.tgt || T.paused;
        var key;
        if (mid) key = "m" + W + "x" + H + (T.paused ? "p" : "") + (T.pop ? T.pop.offsetHeight : 0);
        else {
            var r0 = T.tgt.getBoundingClientRect();
            key = [Math.round(r0.left), Math.round(r0.top), Math.round(r0.width), Math.round(r0.height), W, H, T.pop ? T.pop.offsetHeight : 0].join(",");
        }
        if (!force && key === lastKey) return;
        lastKey = key;
        var pop = T.pop;
        if (mid) {
            box(T.blk[0], 0, 0, W, H); for (var k = 1; k < 5; k++) box(T.blk[k], 0, 0, 0, 0);
            T.ring.style.display = "none"; pop.classList.add("ct-mid"); pop.style.left = ""; pop.style.top = "";
            return;
        }
        pop.classList.remove("ct-mid");
        var r = T.tgt.getBoundingClientRect(), pad = 6;
        var x = Math.max(0, r.left - pad), y = Math.max(0, r.top - pad), w = Math.min(W - x, r.width + 2 * pad), h = Math.min(H - y, r.height + 2 * pad);
        box(T.blk[0], 0, 0, W, y + 1); box(T.blk[1], 0, y + h - 1, W, H - (y + h) + 1); box(T.blk[2], 0, y, x + 1, h); box(T.blk[3], x + w - 1, y, W - (x + w) + 1, h);   // 1px overlaps hide seams
        if (st.mode === "next") box(T.blk[4], x, y, w, h); else box(T.blk[4], 0, 0, 0, 0);       // tapping a lit "next" target = Next
        T.ring.style.display = ""; box(T.ring, x, y, w, h);
        try { T.ring.style.borderRadius = (parseFloat(getComputedStyle(T.tgt).borderRadius) || 12) + pad + "px"; } catch (e) {}
        // popover: below the target if it fits, else above, else centred at the bottom; always clamped on screen
        var ph = pop.offsetHeight, pw = pop.offsetWidth, m = 10, sat = safe("top"), sab = safe("bottom");
        var py;
        if (y + h + m + ph <= H - sab - m) py = y + h + m; else if (y - m - ph >= sat + m) py = y - m - ph; else py = Math.max(sat + m, H - sab - m - ph);
        var px = Math.min(Math.max(m, x + w / 2 - pw / 2), W - pw - m);
        pop.style.left = Math.round(px) + "px"; pop.style.top = Math.round(py) + "px";
    }
    function safe(side) {
        try { var v = getComputedStyle(document.documentElement).getPropertyValue("--sa" + (side === "top" ? "t" : "b")); var n = parseFloat(v); return isFinite(n) ? n : 0; } catch (e) { return 0; }
    }

    /* ---------------- steps ---------------- */
    function findTarget(st) {
        if (!st.sel) return null;
        var parts = st.sel.split(","), i, el;
        // selectors containing commas inside :not() etc. are not used; a plain comma list = first visible match wins
        for (i = 0; i < parts.length; i++) {
            try { el = $(parts[i].trim()); } catch (e) { el = null; }
            if (el && !visible(el) && window.CapSettingsReveal) { try { window.CapSettingsReveal(el); } catch (e) {} }   // PC: Settings pages show one at a time; open the page that holds the target
            if (el && visible(el)) return el;
        }
        return null;
    }
    function visible(el) { var r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden"; }

    function showStep(i) {
        if (!T.on) return;
        while (i < T.steps.length && (!gateOK(T.steps[i].gate))) i++;
        if (i >= T.steps.length) { finish(); return; }
        T.i = i; T.tapped = 0; T.tgt = null; lastKey = ""; T.stuck = false; T.wdMs = 0;
        var st = T.steps[i];
        // a step that needs what an earlier tap produced (results, the open preview, the anime hub) is re-entered at the step that makes it
        if (st.needs && navigator.onLine !== false && !doneKind({ done: st.needs })) {
            if (T.noNeeds && T.noNeeds[st.needs]) {
                // the earlier step could not produce this (e.g. no search results): skip it if optional, else explain it without a target
                if (st.optional) { showStep(i + 1); return; }
                st = T.steps[i] = Object.assign({}, st, { mode: "card", offline: false });
                // the explain-only card cannot produce its own result either: later steps that need it must not bounce back here (card -> preview -> card loop)
                if (st.done) { T.noNeeds[st.done] = 1; }
            } else { for (var q = i - 1; q >= 0; q--) { if (T.steps[q].done === st.needs) { i = q; break; } } st = T.steps[i]; T.i = i; }
        }
        ckpt(st);
        // offline: steps that need the network become explain-only
        if (st.net && navigator.onLine === false) st = T.steps[i] = Object.assign({}, st, { mode: "next", sel: st.sel, offline: true });
        var vwNow = curView();
        if (st.view && vwNow !== st.view && !st.noAlign) { try { switchView(st.view); } catch (e) {} }
        var tries = 0;
        (function wait() {
            if (!T.on || T.i !== i) return;
            var el = st.mode === "card" ? null : findTarget(st);
            if (!el && st.mode !== "card" && tries < 24) { tries++; setTimeout(wait, 150); return; }
            if (!el && st.mode !== "card") {
                if (st.optional || st.offline) { ev("tutorial_step_skipped", st.id, 0, { why: "missing" }); showStep(i + 1); return; }
                st = T.steps[i] = Object.assign({}, st, { mode: "card" });        // required target missing: explain-only card, never a dead end
            }
            T.tgt = el; T.stepAt = Date.now();
            if (el) { try { el.scrollIntoView({ block: "center", inline: "nearest" }); } catch (e) {} }
            render(st);
            ev("tutorial_step_viewed", st.id, 0, { i: i, of: T.steps.length });
        })();
    }
    function render(st) {
        build(); T.on = true;
        var n = T.steps.length, i = T.i, nxt = (st.mode === "next" || st.mode === "card");
        var lines = ((isDesk() && st.ldesk) || st.l || []).map(function (s) { return "<p>" + esc(s) + "</p>"; }).join("");
        if (st.offline) lines += '<p class="ct-dim">You are offline, so this is just a preview. It works once you reconnect.</p>';
        var ill = st.ill ? '<div class="ct-ill">' + (I[st.ill] || "") + "</div>" : "";
        var hint = st.mode === "tap" ? '<div class="ct-hint">' + I.tap.replace(/34/g, "20") + "<span>" + esc(st.hint || "Tap the lit area") + "</span></div>" : "";
        var cont = (st.mode === "tap" && ((T.tapped && Date.now() - T.tapped > 9000) || T.stuck)) ? '<button class="ct-btn" data-ct="next">Continue</button>' : "";
        var label = st.mode === "card" && st.id === "welcome" ? "Start" : (st.last ? "Done" : "Next");
        T.pop.innerHTML = '<h3>' + esc(st.t) + "</h3>" + ill + lines + hint +
            '<div class="ct-foot"><div class="ct-dots" aria-label="Step ' + (i + 1) + ' of ' + n + '"><span>' + (i + 1) + " of " + n + '</span><i><b style="width:' + Math.round(100 * (i + 1) / n) + '%"></b></i></div>' +
            (i > 0 ? '<button class="ct-btn alt" data-ct="back" aria-label="Back">Back</button>' : "") +
            (mandatory() ? "" : '<button class="ct-btn alt" data-ct="skip">Skip</button>') +
            (nxt ? '<button class="ct-btn" data-ct="next">' + label + "</button>" : cont) + "</div>";
        requestAnimationFrame(function () { if (!T.root) return; T.root.classList.add("on"); layout(true); try { T.pop.setAttribute("tabindex", "-1"); T.pop.style.outline = "none"; T.pop.focus({ preventScroll: true }); } catch (e) {} });
        if (!T.timer) T.timer = setInterval(tick, 300);
    }
    function ckpt(st) { try { kvSet("tut_ckpt", JSON.stringify({ id: st.id, ord: st.ord, mode: T.mode, ts: Date.now() })); } catch (e) {} }

    function doneKind(st) {
        var d = st.done || "";
        if (d === "results") return !!$("#results .result");
        if (d === "preview") { var p = $("#previewPanel"); return !!(p && p.classList.contains("show")); }
        if (d === "anime") return !!$("#animeOv");
        if (d.indexOf("view:") === 0) return curView() === d.slice(5);
        return false;
    }
    function tick() {
        if (!T.on || !T.root) return;
        if (T.mode === "tip") return;
        // never cover a playing video or a system-like layer: hide while one is up
        var busy = fullscreenMedia() || topBlocking() || (T.mode === "tour" && playingMedia());
        T.root.style.visibility = busy ? "hidden" : "visible";
        if (busy) return;
        var st = T.steps[T.i]; if (!st) return;
        // stuck watchdog: more than 90 s of visible time on one step without progress -> a Continue button on any tap step (never trap)
        if (T.mode === "tour" && !T.paused && !T.stuck) {
            T.wdMs += 300;
            if (T.wdMs >= 90000) { T.stuck = true; ev("tutorial_stuck", st.id, 90, { i: T.i }); if (st.mode === "tap") render(st); }
        }
        if (!gateOK(st.gate)) { showStep(T.i + 1); return; }
        if (st.view && !T.tapped && !T.paused && curView() !== st.view && Date.now() - T.stepAt > 1500 && Date.now() - (T.alignAt || 0) > 2500) { T.alignAt = Date.now(); try { switchView(st.view); } catch (e) {} }   // something moved the app away (Back, a notification): bring the step's screen back
        if (st.mode === "tap" && T.tapped) {
            if (doneKind(st)) { advance(); return; }
            if (Date.now() - T.tapped > 9000 && !T.pop.querySelector('[data-ct="skipstep"],[data-ct="next"]')) render(st);   // network stall: offer Continue, never trap
        }
        if (st.mode === "tap" && !T.tapped && st.done && st.done.indexOf("view:") === 0 && doneKind(st)) { advance(); return; }
        // live lists re-sort under us: always follow what the selector matches NOW, never a stale element
        if (st.mode !== "card") {
            var cur = findTarget(st); if (cur && cur !== T.tgt) { T.tgt = cur; lastKey = ""; try { cur.scrollIntoView({ block: "center", inline: "nearest" }); } catch (e) {} }
            var rr = T.tgt && T.tgt.getBoundingClientRect();
            if (!T.tgt || !rr || rr.bottom <= 0 || rr.top >= vh() || rr.width < 2) {      // target lost or off screen: re-scroll, then never trap the user
                T.lostAt = T.lostAt || Date.now();
                if (T.tgt) { try { T.tgt.scrollIntoView({ block: "center" }); } catch (e) {} }
                if (Date.now() - T.lostAt > 3000) { T.steps[T.i] = Object.assign({}, st, { mode: "card" }); T.tgt = null; T.lostAt = 0; render(T.steps[T.i]); return; }
            } else T.lostAt = 0;
        }
        layout(false);
    }
    function onDocClick(e) {
        if (!T.on || T.mode === "tip" || T.paused) return;
        var st = T.steps[T.i]; if (!st || st.mode !== "tap" || !T.tgt) return;
        if (T.root && T.root.contains(e.target)) return;
        if (T.tgt.contains(e.target) || (e.target.closest && e.target.closest(st.sel.split(",")[0]))) {
            T.tapped = Date.now();
            setTimeout(function () { tick(); }, 250);
        }
    }
    function onRootClick(e) {
        var b = e.target.closest && e.target.closest("[data-ct]");
        var st = T.steps[T.i];
        if (b) {
            var a = b.getAttribute("data-ct");
            if (a === "next") advance(); else if (a === "back") back(); else if (a === "skip") { if (!mandatory()) skip(); }
            else if (a === "resume") { T.paused = false; render(T.steps[T.i]); }
            else if (a === "skipnow") { if (!mandatory()) skip(true); }
            else if (a === "replayfull") { var wasRef = T.mode === "refresh"; teardown(); start("full", true); }
            return;
        }
        if (st && st.mode === "next" && e.target === T.blk[4]) advance();
    }
    function leaveStep(st) {
        try {
            if (st.leave === "closePreview" && typeof closePreview === "function") closePreview();
            if (st.leave === "closeAnime" && typeof closeAnimeHub === "function") closeAnimeHub();
        } catch (e) {}
    }
    function advance() {
        var st = T.steps[T.i]; if (!st) return;
        ev("tutorial_step_done", st.id, Math.round((Date.now() - T.stepAt) / 1000), { ms: Date.now() - T.stepAt });
        // the user pressed Continue on a tap step whose result never came (search returned nothing, network stall): remember it so later steps
        // that depend on that result are shown as plain explanations instead of sending the user back to the step that cannot finish
        if (st.mode === "tap" && st.done && !doneKind(st)) { T.noNeeds = T.noNeeds || {}; T.noNeeds[st.done] = 1; }
        leaveStep(st);
        T.root && T.root.classList.remove("on");
        var next = T.i + 1;
        setTimeout(function () { showStep(next); }, 260);
    }
    function back() {
        var j = T.i - 1; while (j > 0 && !gateOK(T.steps[j].gate)) j--;
        if (j < 0) return;
        leaveStep(T.steps[T.i]);
        showStep(j);
    }
    function skip(force) {
        if (!force && T.mode === "tour" && false) return;
        var st = T.steps[T.i];
        if (T.mode === "tour" || T.mode === "refresh") ev("tutorial_skipped", st ? st.id : "", 0, { i: T.i, mode: T.mode });
        if (T.mode === "tour" && T.forced) { setTut({ st: "skipped", emergency: 1 }); var tp = getTips(); tp.off = 1; setTips(tp); }   // only reachable when mandatory mode is off; a replay never changes the stored state
        kvDel("tut_ckpt");
        if (st) leaveStep(st);
        teardown();
    }
    function finish() {
        var wasTour = T.mode === "tour";
        ev("tutorial_completed", T.mode, Math.round((Date.now() - (T.t0 || Date.now())) / 1000), { steps: T.steps.length, forced: T.forced ? 1 : 0, white: white(), hot: hot(), desk: isDesk() });
        if (wasTour) { setTut({ st: "done" }); if (!T.forced) { var tp2 = getTips(); tp2.off = 0; setTips(tp2); } }     // a finished replay turns mini-tips back on; the forced first run leaves tips as they were
        kvDel("tut_ckpt");
        if (T.mode === "refresh") { whatsNew(); return; }
        teardown();
    }
    function whatsNew() {
        build(); T.on = true; T.mode = "whatsnew"; T.paused = false; T.tgt = null; T.steps = [{ id: "whatsnew", mode: "card" }]; T.i = 0;
        T.pop.innerHTML = "<h3>What is new</h3><ul>" + WHATS_NEW.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("") + "</ul>" +
            '<div class="ct-foot"><div class="ct-dots"></div><button class="ct-btn alt" data-ct="replayfull">Take the full tour</button><button class="ct-btn" data-ct="skipnow">Close</button></div>';
        requestAnimationFrame(function () { if (T.root) { T.root.classList.add("on"); layout(true); } });
        if (!T.timer) T.timer = setInterval(tick, 300);
    }

    /* Back during the tour asks first */
    function askPause() {
        if (!T.on || T.paused) return false;
        T.paused = true; lastKey = "";
        ev("tutorial_paused", (T.steps[T.i] || {}).id || "", 0, { i: T.i, mandatory: mandatory() ? 1 : 0 });
        T.pop.innerHTML = mandatory()
            ? "<h3>Tour paused</h3><p>This short tour is needed once. Resume to carry on where you left off.</p>" +
              '<div class="ct-foot"><button class="ct-btn" data-ct="resume">Resume</button></div>'
            : "<h3>Pause the tutorial?</h3><p>You can pick it up again from Settings > Help.</p>" +
              '<div class="ct-foot"><button class="ct-btn alt" data-ct="skipnow">Skip tour</button><button class="ct-btn" data-ct="resume">Resume</button></div>';
        layout(true);
        return true;
    }

    /* ---------------- start / resume ---------------- */
    function start(mode, replay, atId, forced) {
        if (T.on) teardown();
        T.mode = mode === "refresh" ? "refresh" : "tour"; T.paused = false; T.forced = !!forced; T.t0 = Date.now();
        T.noNeeds = null;
        T.steps = listFor(T.mode === "refresh" ? "refresh" : "tour");
        var i = 0;
        if (atId) { for (var k = 0; k < T.steps.length; k++) if (T.steps[k].id === atId.id || T.steps[k].ord >= atId.ord) { i = k; break; } }
        T.on = true; T.i = i;
        if (T.mode === "tour" && T.forced) {
            setTut({ st: "run" });
            ev("tutorial_forced_start", atId ? "resume" : "first", 0, { resume: atId ? 1 : 0, prev: legacyState(), seed: SEED, white: white(), hot: hot(), desk: isDesk() });
            fetchMoff(function () { if (T.on && T.forced && !T.paused && T.steps[T.i]) render(T.steps[T.i]); });
            if (!T.moffTimer) T.moffTimer = setInterval(function () { if (T.on && T.forced) fetchMoff(function () { if (T.on && T.forced && !T.paused && T.steps[T.i]) render(T.steps[T.i]); }); }, 180000);
            var tp0 = jget("tut_tips"); if (!tp0 && SEED === "usage") setTips({ seen: [], off: 1 });   // an existing user who never had tips on keeps them off
        }
        ev(replay ? "tutorial_replayed" : (atId ? "tutorial_resumed" : (T.mode === "refresh" ? "tutorial_refresher" : "tutorial_started")), T.mode, 0, { steps: T.steps.length, white: white(), hot: hot() });
        showStep(i);
    }

    /* ---------------- first-load decision ---------------- */
    var USAGE_KEYS = ["follow", "an_prog", "an_saved", "tube_prog", "tube_saved", "hen_prog", "hen_saved", "vid_prog", "hs_interests", "vid_interests", "manga_continue", "bk_wishlist", "study_saved", "taste_v1", "un_first_seen", "thecap_share_nudged", "thecap_hotlib", "thecap_ca_seen", "thecap_mx_viewed"];
    function hasUsage() {
        for (var i = 0; i < USAGE_KEYS.length; i++) {
            var v = kvGet(USAGE_KEYS[i]);
            if (v != null && v !== "" && v !== "[]" && v !== "{}" && v !== "0" && v !== "null") return true;
        }
        try { for (var j = 0; j < localStorage.length; j++) { var k = localStorage.key(j); if (/^(bk_prog:|bk_marks:)/.test(k)) return true; } } catch (e) {}
        return false;
    }
    function curVer() {
        try { if (window.AndroidApi && AndroidApi.call) { var o = JSON.parse(AndroidApi.call("app_info", "[]") || "{}"); if (o && o.version) return String(o.version); } } catch (e) {}
        return "";
    }
    function curVerAsync(cb) {
        var v = curVer(); if (v) return cb(v);
        try { callApi("app_info").then(function (o) { cb((o && o.version) ? String(o.version) : ""); }, function () { cb(""); }); } catch (e) { cb(""); }
    }
    // snapshot BEFORE the app (or the first sync cycle) writes any usage on this build; decided once
    var SEED = kvGet("tut_seed");
    if (!SEED) { SEED = (getTut() ? "has" : (hasUsage() ? "usage" : "new")); kvSet("tut_seed", SEED); }

    var SAW_AUTH = false;                   // the sign-in gate was shown in this session: the user just signed in, so the first sync may still hold a completed tour from another device
    function ready() {
        try { if ($("#authGate:not([hidden])")) SAW_AUTH = true; } catch (e) {}
        try { return !!(state && state.ready) && !topBlocking() && Date.now() - T.loadAt > 2600; } catch (e) { return false; }
    }
    function waitReady(cb) {
        var n = 0;
        (function p() { if (ready()) return cb(); setTimeout(p, ++n > 400 ? 3000 : 500); })();      // slow phone: keep waiting (lightly), never give up
    }
    // never start over playback: wait until the app is visible and nothing is playing / fullscreen / being read, then go
    function waitIdle(cb) {
        (function p() { if (ready() && !document.hidden && !fullscreenMedia() && !playingMedia() && !T.helpEl && !T.on) return cb(); setTimeout(p, 1500); })();
    }
    function waitSync(cb) {
        var t0 = Date.now(), cs = window.CapSync;
        (function p() {
            if (getTut()) return cb();                                            // the synced profile already knows this user
            var s = cs && cs.status ? cs.status() : null, el = Date.now() - t0;
            if (SAW_AUTH && cs && s && s.state !== "ok" && !window.__tutKicked) { window.__tutKicked = 1; try { cs.syncNow(); } catch (e) {} }   // just signed in: sync NOW (the next periodic cycle is up to 50 s away) so a tour completed on another device is known first
            if (!cs || !s) return el > 2500 ? cb() : setTimeout(p, 300);
            if (s.state === "ok" && s.last > t0 - 1000) return setTimeout(cb, 400);
            if ((s.state === "signedout" || s.state === "offline" || s.state === "error") && el > (SAW_AUTH ? 20000 : 4500)) return cb();
            if (el > (SAW_AUTH ? 26000 : 14000)) return cb();
            setTimeout(p, 400);
        })();
    }
    function heartbeat(ver) {
        function w() { kvSet("tut_last_open", Date.now()); if (ver) kvSet("tut_last_app_ver", ver); }
        w(); setInterval(function () { if (!document.hidden) w(); }, 120e3);
        document.addEventListener("visibilitychange", function () { if (document.hidden) w(); });
        window.addEventListener("pagehide", w);
    }
    function boot() {
        if (isCar()) return;                                              // the car shows the phone's UI: never tour a driver
        waitReady(function () {
            waitSync(function () {
                curVerAsync(function (ver) {
                    var tut = getTut(), lo = +kvGet("tut_last_open") || 0, lv = kvGet("tut_last_app_ver") || "";
                    var d = policy({ tut: tut, seed: SEED, now: Date.now(), lastOpen: lo, lastVer: lv, curVer: ver });
                    api.lastDecision = { d: d, lo: lo, lv: lv, ver: ver, seed: SEED, tut: tut && tut.st };
                    heartbeat(ver);
                    if (d === "full" || d === "resume") {
                        waitIdle(function () {
                            var t2 = getTut();                                          // a completion synced while we waited wins
                            if (t2 && t2.st !== "run" && (t2.v == null || t2.v >= TV)) { scheduleTips(); return; }
                            if (d === "resume" || (t2 && t2.st === "run")) { var ck = jget("tut_ckpt"); start("tour", false, ck || { id: "", ord: 0 }, true); }
                            else start("tour", false, null, true);
                        });
                    } else scheduleTips();
                });
            });
        });
    }

    /* a synced completion from another device ends a tour running here */
    window.addEventListener("capsync:applied", function () {
        try {
            var t = getTut();
            if (T.on && T.mode === "tour" && t && t.st !== "run") { kvDel("tut_ckpt"); teardown(); }
        } catch (e) {}
    });

    /* ---------------- mini-tips (one per session, never while a video plays) ---------------- */
    function tipTopics(view) { return TOPICS.concat(HOT.topics || []).filter(function (t) { return t.tip === view && gateOK(t.gate); }); }
    function showTip(t) {
        hideTip();
        var d = document.createElement("div"); d.className = "ct-tip" + (isDesk() ? " ct-pc" : ""); d.setAttribute("role", "status");
        d.innerHTML = "<h4>" + esc(t.t) + "</h4>" + t.l.map(function (s) { return "<p>" + esc(s) + "</p>"; }).join("") +
            '<div class="ct-tipacts"><button class="ct-btn alt" data-tp="more">More tips</button><button class="ct-btn" data-tp="ok">Got it</button></div>';
        d.addEventListener("click", function (e) {
            var b = e.target.closest && e.target.closest("[data-tp]"); if (!b) return;
            var a = b.getAttribute("data-tp"); ev("minitip_dismissed", t.id, Math.round((Date.now() - T.tipAt) / 1000), { how: a });
            hideTip(); if (a === "more") openHelp(t.id);
        });
        document.body.appendChild(d); T.tipEl = d; T.tipAt = Date.now(); T.sessionTip = true;
        var tp = getTips(); if (tp.seen.indexOf(t.id) < 0) tp.seen.push(t.id); setTips(tp);
        requestAnimationFrame(function () { d.classList.add("on"); });
        ev("minitip_shown", t.id, 0, null);
        setTimeout(function () { if (T.tipEl === d) { ev("minitip_dismissed", t.id, 12, { how: "auto" }); hideTip(); } }, 14000);
    }
    function hideTip() { if (T.tipEl) { T.tipEl.remove(); T.tipEl = null; } }
    function tipFor(view) {
        if (T.on || T.sessionTip || !view) return;
        var tp = getTips(); if (tp.off) return;
        var t = getTut(); if (!t || t.st !== "done") return;
        var list = tipTopics(view).filter(function (x) { return tp.seen.indexOf(x.id) < 0; });
        if (!list.length) return;
        setTimeout(function () {
            if (T.on || T.sessionTip || curView() !== view || fullscreenMedia() || topBlocking() || document.hidden || T.helpEl) return;
            showTip(list[0]);
        }, 1600);
    }
    var tipsArmed = false;
    function scheduleTips() { tipsArmed = true; }
    function onView(v) { hideTip(); if (tipsArmed) tipFor(v); try { injectQ(v); } catch (e) {} }

    /* ---------------- Help centre + Settings card + "?" ---------------- */
    function allTopics() { return TOPICS.concat(HOT.topics || []).filter(function (t) { return gateOK(t.gate); }); }
    function openHelp(openId) {
        closeHelp(); hideTip();
        var d = document.createElement("div"); d.className = "ct-help"; d.setAttribute("role", "dialog"); d.setAttribute("aria-label", "Tips");
        var list = allTopics();
        d.innerHTML = '<div class="ct-sheet"><h3>Tips for every part</h3><div class="ct-sub">Tap a topic. Show me takes you there.</div>' +
            list.map(function (t) {
                return '<div class="ct-row" data-id="' + t.id + '"><button class="ct-rh" aria-expanded="false">' + esc(t.t) + I.chev + '</button><div class="ct-rb" hidden>' +
                    t.l.map(function (s) { return "<p>" + esc(s) + "</p>"; }).join("") +
                    (t.view && t.sel ? '<div class="ct-acts2"><button class="ct-btn" data-sh="' + t.id + '">Show me</button></div>' : "") + "</div></div>";
            }).join("") + '<div class="ct-acts2" style="margin-top:12px"><button class="ct-btn alt" data-hp="close">Close</button></div></div>';
        d.addEventListener("click", function (e) {
            if (e.target === d) { closeHelp(); return; }
            var h = e.target.closest && e.target.closest(".ct-rh");
            if (h) { var b = h.nextElementSibling; var open = b.hidden; $$(".ct-rb", d).forEach(function (x) { x.hidden = true; }); $$(".ct-rh", d).forEach(function (x) { x.setAttribute("aria-expanded", "false"); }); b.hidden = !open; h.setAttribute("aria-expanded", open ? "true" : "false"); return; }
            var sh = e.target.closest && e.target.closest("[data-sh]"); if (sh) { var id = sh.getAttribute("data-sh"); closeHelp(); showMe(id); return; }
            if (e.target.closest && e.target.closest('[data-hp="close"]')) closeHelp();
        });
        document.body.appendChild(d); T.helpEl = d;
        if (openId) { var row = $('.ct-row[data-id="' + openId + '"] .ct-rh', d); if (row) { row.click(); try { row.scrollIntoView({ block: "center" }); } catch (e) {} } }
    }
    function closeHelp() { if (T.helpEl) { T.helpEl.remove(); T.helpEl = null; } }
    function showMe(id) {                // a one-step, non-blocking-everywhere spotlight on a topic's target
        var t = allTopics().filter(function (x) { return x.id === id; })[0]; if (!t) return;
        if (t.view) { try { switchView(t.view); } catch (e) {} }
        setTimeout(function () {
            var st = { id: "show_" + id, mode: "next", view: t.view, sel: t.sel, t: t.t, l: t.l, optional: false };
            if (T.on) teardown();
            T.mode = "show"; T.steps = [st]; T.i = 0; T.on = true; T.paused = false;
            ev("tutorial_replayed", "show_" + id, 0, null);
            showStepSingle(st);
        }, 500);
    }
    function showStepSingle(st) {
        var tries = 0;
        (function w() {
            var el = findTarget(st);
            if (!el && tries++ < 20) return setTimeout(w, 150);
            T.tgt = el; if (!el) st.mode = "card";
            T.stepAt = Date.now(); lastKey = ""; render1(st);
        })();
    }
    function render1(st) {
        build(); T.on = true;
        T.pop.innerHTML = "<h3>" + esc(st.t) + "</h3>" + st.l.map(function (s) { return "<p>" + esc(s) + "</p>"; }).join("") +
            '<div class="ct-foot"><div class="ct-dots"></div><button class="ct-btn" data-ct="skipnow">Got it</button></div>';
        requestAnimationFrame(function () { if (T.root) { T.root.classList.add("on"); layout(true); } });
        if (!T.timer) T.timer = setInterval(tick, 300);
    }
    function replay() { closeHelp(); start("tour", true); }
    function resetTips() { setTips({ seen: [], off: 0 }); try { toast("Tips are back on"); } catch (e) {} }

    /* Settings > Help card (Settings is rebuilt on every visit, so re-inject) */
    function injectSettings() {
        var host = $("#setGuide"); if (!host) return;
        var grp = host.closest(".set-group"); if (!grp || $("#ctHelpRow", grp)) return;
        var row = document.createElement("div"); row.className = "set-row ct-setrow"; row.id = "ctHelpRow";
        row.innerHTML = '<div><div class="label">Help &amp; tutorial</div><div class="desc">Replay the tour, browse a tip for every part, or turn tips back on.</div>' +
            '<div class="ct-acts2"><button class="btn small" data-h="replay">Replay tutorial</button><button class="btn small" data-h="tips">Tips for this tab</button><button class="btn small" data-h="reset">Reset tips</button></div></div>';
        row.addEventListener("click", function (e) {
            var b = e.target.closest && e.target.closest("[data-h]"); if (!b) return;
            var a = b.getAttribute("data-h");
            if (a === "replay") replay(); else if (a === "tips") openHelp(); else if (a === "reset") resetTips();
        });
        grp.insertBefore(row, host.closest(".set-row").nextSibling);
    }
    function injectQ(v) {
        v = v || curView(); if (!v || v === "hotscroll" || v === "studyscroll") return;
        var view = $("#view-" + v); if (!view) return;
        if ($(".ct-q", view)) return;
        var vh = $(".view-head", view), h1 = vh && vh.querySelector(":scope > h1"); if (h1 && (isDesk() || !h1.offsetWidth)) h1 = null;    // the PC shows the title in its own top bar: keep the old spot there (room beside the buttons)          // on the title row (next to the h1), never inside a button row that is already full
        var host = h1 ? null : ($(".head-actions", view) || $(".ent-tools", view) || vh);
        if (!h1 && !host) return;
        var b = document.createElement("button"); b.className = "ct-q"; b.setAttribute("aria-label", "Tips for this tab"); b.title = "Tips for this tab"; b.innerHTML = I.q;
        b.addEventListener("click", function (e) { e.stopPropagation(); var id = ""; var l = TOPICS.concat(HOT.topics || []).filter(function (t) { return t.view === v && gateOK(t.gate); }); if (l.length) id = l[0].id; openHelp(id); });
        if (h1) h1.insertAdjacentElement("afterend", b); else host.appendChild(b);
    }
    window.addEventListener("capsync:applied", function () { /* the Settings card survives re-renders through the observer below */ });
    try { new MutationObserver(function () { injectSettings(); }).observe(document.body, { childList: true, subtree: true }); } catch (e) {}

    /* ---------------- hooks: back button, navigation, resize ---------------- */
    function wrapBack() {
        var o = window.__thecap_back;
        if (typeof o !== "function" || o.__tut) return;
        var w = function () {
            if (T.escAt && Date.now() - T.escAt < 250) return true;      // the same Escape key press already handled here (the PC shell also routes Esc to Back): never toggle twice
            if (T.on && T.mode !== "show") { if (T.paused) { T.paused = false; render(T.steps[T.i]); return true; } return askPause(); }
            if (T.on) { teardown(); return true; }
            if (T.helpEl) { closeHelp(); return true; }
            if (T.tipEl) { hideTip(); return true; }
            return o.apply(this, arguments);
        };
        w.__tut = 1; window.__thecap_back = w;
    }
    function wrapSwitch() {
        var o = window.switchView;
        if (typeof o !== "function" || o.__tut) return;
        var w = function (v) { var r = o.apply(this, arguments); try { setTimeout(function () { onView(v); layout(false); }, 50); } catch (e) {} return r; };
        w.__tut = 1; window.switchView = w;
    }
    document.addEventListener("click", onDocClick, true);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && T.on && T.mode !== "show" && T.mode !== "whatsnew") { e.preventDefault(); e.stopPropagation(); T.escAt = Date.now(); if (T.paused) { T.paused = false; render(T.steps[T.i]); } else askPause(); } }, true);
    window.addEventListener("resize", function () { layout(true); });
    window.addEventListener("orientationchange", function () { setTimeout(function () { layout(true); }, 350); });
    try { if (window.visualViewport) window.visualViewport.addEventListener("resize", function () { layout(true); }); } catch (e) {}
    try {   // seal / unseal mid-tour: rebuild the world-specific step list, keep the place
        var lastHot = hot();
        new MutationObserver(function () {
            var h = hot(); if (h === lastHot) return; lastHot = h;
            if (T.on && (T.mode === "tour")) {
                var cur = T.steps[T.i], ord = cur ? cur.ord : 0;
                T.steps = listFor("tour"); var j = 0; for (var k = 0; k < T.steps.length; k++) { if (T.steps[k].ord >= ord) { j = k; break; } j = k + 1; }
                if (j >= T.steps.length) finish(); else showStep(j);
            }
        }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    } catch (e) {}
    // wrap after the other layers had their turn (they wrap in their own scripts)
    setTimeout(function () { wrapBack(); wrapSwitch(); }, 0);
    setTimeout(function () { wrapBack(); wrapSwitch(); }, 3000);
    setInterval(function () { try { if (!document.hidden) injectQ(); } catch (e) {} }, 2500);

    api.start = start; api.TUTORIAL_MANDATORY = TUTORIAL_MANDATORY; api.mandatory = mandatory; api.fetchMoff = fetchMoff; api.playingMedia = playingMedia; api.openHelp = openHelp; api.replay = replay; api.state = T; api.hasUsage = hasUsage;
    api.debug = { showTip: function (id) { var t = TOPICS.concat(HOT.topics || []).filter(function (x) { return x.id === id; })[0]; if (t) showTip(t); }, getTut: getTut, setTut: setTut, kvGet: kvGet, kvSet: kvSet, boot: boot, gateOK: gateOK, listFor: listFor, hot: hot, askPause: askPause };

    /* the Hot (adult) tutorial text is a separate file, fetched only outside the White edition */
    function loadHot(cb) {
        if (white() || isCar()) return cb();
        var s = document.createElement("script"); s.src = "tutorial-hot.js?v=1"; s.onload = function () { cb(); }; s.onerror = function () { cb(); };
        document.head.appendChild(s);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { loadHot(boot); }); else loadHot(boot);
})(typeof window !== "undefined" ? window : this);
