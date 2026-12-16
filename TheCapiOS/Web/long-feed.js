/* L-fix + I-fix: LONG VIDEOS in Hot Scroll.
   A tiny toggle (light) in the Hot Scroll top bar. ON = the vertical feed shows only full-length scenes (Reddit first, hqporner as the
   quiet backup), one card per video, and the video PLAYS INLINE in its own card (no native player, no external window): the card that is
   snapped on screen plays, the previous one is stopped and its decoder freed, exactly one video exists at a time. Same position lock as
   Hot Scroll (only the user's swipe, or the video ending -> the next card, moves the feed). Thin seek bar, double-tap -/+10 s, shared
   resume point with the Videos lane. Full-screen horizontal viewing stays the job of the Hot Videos section.
   Taste (interests + learned tags) orders it; Following stays STRICT (followed star AND interest, never filled
   with strangers); minors filter fails closed; White never loads this (IS_WHITE) and the native handlers refuse it too.
   Silent by design: a blocked source / no network just means fewer cards, never a toast or pill. */
(function () {
    "use strict";
    var MIN = 600;                       // seconds; hqporner (backup source) listing min 16 min / median 34 min, RedGifs max 63 s
    var MAXLONG = 14400;                 // LV-fix: seconds
    var RMIN = 180;                      // RV-fix: Reddit-hosted video (primary source): Reddit's own upload cap is ~15 min, so "long" = 3 min+
    var R_ENOUGH = 14;                   // RV-fix: hqporner backup only runs while fewer than this many Reddit videos have been served
    var KEY = "hs_long";
    var UNSAFE = /(loli|shota|child|\bkid(die|s)?\b|underage|under-age|preteen|pre-teen|toddler|infant|jailbait|\bminor\b|\bcp\b|little (girl|boy)|baby ?sit|prepubescent|\bpedo|schoolboy|1[2-7] ?y|lolicon|shotacon|csam|kindergarten|elementary|middle.?school|junior.?high|\bjs\b|\bjc\b|diaper|age.?play)/i;
    var UNSAFE_R = /(teen(s|age|ager|agers)?|young(er)?|barely|school ?girl|college|high ?school|student|jailbait|incest|step ?(sis|bro|mom|dad|daughter|son)|sleeping|asleep|passed ?out|drunk|forced?|rape|non-?con|hidden ?cam|spy ?cam|voyeur|leak(ed|s)?|revenge|expose[ds]?|1[0-7] ?(yo|y\/o|yr|years?)|bestiality|dog|zoo|scat)/i;   // mirror of SQL long_unsafe_r (Reddit rows)
    // sane brain-pick topics only: every word must be a known category/vibe word (a typo like "big fick" never becomes a search term)
    var VOCAB = (function () {
        var w = "4k 1080p 60fps amateur anal asian babe bdsm beach big ass dick tits bisexual blonde blowjob bondage brunette casting creampie cumshot deepthroat ebony fetish fingering fisting gangbang group sex hairy pussy handjob interracial japanese latina lesbian long hair masturbation mature milf moaning orgasm orgy outdoor pickup pov public licking redhead russian massage parties shaved shemale small squeezing squirt stockings tattooed threesome undressing uniforms vibrator vintage bbc pawg booty boobs busty cock black white cute petite curvy couple couples romantic sensual solo girlfriend wife wives hotwife cuckold nurse lingerie yoga shower bath kitchen bed oral riding cowgirl missionary doggy lesbians strip dance dancing tease teasing homemade home sextape slow hardcore soft passionate real natural hairy thick fit athletic goth alt tan blonde ginger glasses maid secretary office hotel vacation pool car swinger swingers threesomes foursome rough gentle kissing foreplay lick oil spanking femdom feet footjob cum swallow facial lingerie".split(/\s+/), o = {};
        w.forEach(function (x) { if (x) o[x] = 1; }); return o;
    })();
    function sanePick(t) { var ws = String(t || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); return ws.length > 0 && ws.length <= 4 && ws.every(function (x) { return VOCAB[x] === 1; }); }
    function white() { try { return typeof IS_WHITE !== "undefined" && IS_WHITE === true; } catch (e) { return true; } }
    function $q(s, r) { return (r || document).querySelector(s); }
    function esc2(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
    function kvGet() { try { return typeof _anKV === "function" ? _anKV(KEY, false) === true : localStorage.getItem("thecap_" + KEY) === "true"; } catch (e) { return false; } }
    function kvSet(v) { try { if (typeof _anKVset === "function") _anKVset(KEY, !!v); else localStorage.setItem("thecap_" + KEY, String(!!v)); } catch (e) {} }

    var st = { picks: [], on: false, items: [], seen: new Set(), seenFp: new Set(), loading: false, done: false, gen: 0, sig: "", rr: 0, pages: {}, dry: {}, fell: false, played: null, cur: null, ready: false, rDry: false, rCount: 0, rEmpty: 0, fellN: 0, fellDry: false };

    /* ---------- safety (fail closed) ---------- */
    function safe(s) {
        if (!s) return false;
        var t = (s.title || "") + " " + (s.name || "") + " " + ((s.tags || []).join(" ")) + " " + (s.page || "");
        if (s.source === "reddit" && UNSAFE_R.test(t + " " + (s.sub || ""))) return false;
        return !UNSAFE.test(t);
    }
    function isLong(s) {
        var d = +s.dur || 0;
        if (s.source === "reddit") return d >= RMIN && d <= 3600 && /^https:\/\/v\.redd\.it\/[a-z0-9]+$/.test(s.page || "");
        if (d >= MIN) return d <= MAXLONG;     // LV-fix: 4 h+ 'videos' are looped compilations, not a scene
        return !d && s.source === "hqporner";      // hqporner is full-length only; a missing duration there is a parse gap, not a short clip
    }
    function fmtDur(sec) {
        sec = Math.round(+sec || 0); if (sec <= 0) return "";
        var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
        return h ? (h + ":" + (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s) : (m + ":" + (s < 10 ? "0" : "") + s);
    }

    /* ---------- what to ask for (Home = taste/interests, Following = strict star x interest) ---------- */
    /* Private Browse: the Hot Videos feed is the plain vanilla Home feed - no taste, no followed stars, no typed interests, no learning */
    function priv() { try { return typeof hsIsPrivate === "function" && hsIsPrivate(); } catch (e) { return false; } }
    function modeFollowing() { try { return !priv() && typeof hs !== "undefined" && !!hs.following; } catch (e) { return false; } }   // hs is a top-level const (not on window)
    // Home = the search chips typed in Hot Scroll (hs.keywords); Following = the saved COMMON interests that apply to every followed star.
    function interests() {
        try {
            if (priv()) return [];
            if (modeFollowing()) return (hsInterestsGet() || []).map(String).filter(Boolean);
            return (hs.keywords || []).map(function (k) { return String((k && k.text) || k || ""); }).filter(Boolean);
        } catch (e) { return []; }
    }
    function stars() { try { return (followGet() || []).map(function (c) { return (c.kws && c.kws[0]) || ""; }).filter(Boolean); } catch (e) { return []; } }
    function signature() { return (priv() ? "P|" : "") + (modeFollowing() ? "F" : "H") + "|" + interests().join(",") + "|" + (modeFollowing() ? stars().join(",") : ""); }
    function queries() {
        if (priv()) return [{ k: "cat", cat: "" }];
        var ints = interests(), q = [];
        if (modeFollowing()) {
            var ss = stars();
            ss.forEach(function (n) { if (ints.length) ints.forEach(function (i) { q.push({ k: "star", name: n, interest: i }); }); else q.push({ k: "star", name: n, interest: "" }); });
            return q;
        }
        if (ints.length) ints.forEach(function (i) { q.push({ k: "cat", cat: i }); });
        else {   // no explicit interest: the learned taste (brain top tags) leads, ~25% popular keeps it fresh
            (st.picks || []).slice(0, 3).forEach(function (t) { q.push({ k: "cat", cat: t }); });
            q.push({ k: "cat", cat: "" });
        }
        return q;
    }
    function qkey(q) { return q.k === "star" ? ("s|" + q.name + "|" + q.interest) : ("c|" + q.cat); }

    function fp(s) { try { return _vidFPS(s) || _vidFP(s); } catch (e) { return s.id; } }
    function addItems(list) {
        var added = 0, fresh = [];
        (list || []).forEach(function (s) {
            if (!s || !s.id || !s.page) return;
            if (!isLong(s) || !safe(s)) return;
            if (st.seen.has(s.id)) return;
            var f = fp(s); if (f && st.seenFp.has(f)) return;
            st.seen.add(s.id); if (f) st.seenFp.add(f);
            fresh.push(s);
        });
        try { if (window.Taste && !priv() && fresh.length > 1) fresh = fresh.map(function (s, i) { return { s: s, i: i, sc: Taste.score({ title: s.title || "", cast: [s.name || ""], id: s.id }, "movie") }; }).sort(function (a, b) { return (b.sc - a.sc) || (a.i - b.i); }).map(function (x) { return x.s; }); } catch (e) {}
        fresh.forEach(function (s) { st.items.push(s); appendCard(s); added++; });
        return added;
    }

    async function fetchQuery(q) {
        var pk = qkey(q), pg = (st.pages[pk] = (st.pages[pk] || 0) + 1);
        var r = q.k === "star" ? await fullvidSearchAsync(q.name, pg, q.interest) : await fullvidBrowseAsync(pg, q.cat, true);
        return (r && r.items) || [];
    }

    // taste = interests first, then sane learned picks; in Following (strict) only the saved common interests and the followed stars' names
    function redditTags() {
        if (priv()) return [];
        var t = interests().slice();
        if (modeFollowing()) { stars().forEach(function (n) { t.push(n); }); }
        else (st.picks || []).slice(0, 4).forEach(function (p) { if (t.indexOf(p) < 0) t.push(p); });
        return t.map(function (x) { return String(x).toLowerCase(); }).filter(Boolean).slice(0, 10);
    }
    function followOk(s) {   // Following stays strict: a Reddit video must match the saved common interests (or name a followed star)
        var txt = ((s.title || "") + " " + (s.sub || "") + " " + (s.tags || []).join(" ")).toLowerCase();
        var ints = interests().map(function (x) { return x.toLowerCase(); }), sts = stars().map(function (x) { return x.toLowerCase(); });
        if (sts.some(function (n) { return n && txt.indexOf(n) >= 0; })) return true;
        return ints.length > 0 && ints.some(function (n) { return n && txt.indexOf(n) >= 0; });
    }
    async function loadReddit(gen) {
        var added = 0;
        try {
            var ex = st.items.filter(function (s) { return s.source === "reddit"; }).map(function (s) { return s.id; });
            var r = await callApi("long_reddit", { tags: redditTags(), exclude: ex, lim: 24 });
            if (gen !== st.gen) return 0;
            var items = ((r && r.items) || []).filter(function (s) { return s && s.source === "reddit"; });
            if (modeFollowing()) items = items.filter(followOk);
            var n = addItems(items); added += n; st.rCount += n;
            if (!n) { if (++st.rEmpty >= 2) st.rDry = true; } else st.rEmpty = 0;
            if (!items.length && !(r && r.items && r.items.length)) st.rDry = true;
        } catch (e) { st.rDry = true; }
        return added;
    }

    async function loadMore() {
        if (st.loading || st.done || !st.on) return;
        st.loading = true; var gen = st.gen, added = 0, tries = 0;
        var qs = queries();
        try {
            // RV-fix: REDDIT first (shared library, then live archive). The hqporner queries below are a quiet backup that only runs
            // when Reddit has nothing more to give AND fewer than R_ENOUGH Reddit videos have been served.
            for (var rt = 0; !st.rDry && added === 0 && rt < 3; rt++) {
                added += await loadReddit(gen);
                if (gen !== st.gen) return;
            }
            var backup = st.rDry && st.rCount < R_ENOUGH;
            while (added === 0 && backup && tries++ < Math.max(3, qs.length * 2) && qs.length) {
                var q = qs[st.rr++ % qs.length], pk = qkey(q);
                if (st.dry[pk]) { if (Object.keys(st.dry).length >= qs.length) break; continue; }
                var items = await fetchQuery(q);
                if (gen !== st.gen) return;
                var n = addItems(items);
                added += n;
                if (!items.length) st.dry[pk] = 1;
            }
            // silent fallback #1: the shared text-only library (Home only; strict Following is never padded with strangers).
            // LV-fix: no longer a one-shot - it keeps feeding (excluding what is already in the feed) until the server has nothing left,
            // so the bigger hqporner+eporner library is actually reachable; dead rows never leave the server (long_pull hides them).
            if (added === 0 && backup && !st.fellDry && !modeFollowing()) {
                st.fellN++;
                try {
                    var ex = st.items.map(function (s) { return s.id; });
                    var r = await callApi("long_pull", { tags: interests(), exclude: ex, min: MIN, lim: 30 });
                    if (gen !== st.gen) return;
                    var got = addItems((r && r.items) || []); added += got;
                    if (!got) st.fellDry = true;
                } catch (e) { st.fellDry = true; }
            }
        } catch (e) {}
        if (gen !== st.gen) return;
        st.loading = false;
        if (added === 0) { st.done = true; paintEmpty(); } else { paintProgress(); var L = layer(); if (L && L.scrollHeight <= L.clientHeight + 200 && st.items.length < 80) setTimeout(loadMore, 80); }
    }

    /* ---------- UI ---------- */
    function layer() { return document.getElementById("hsLongLayer"); }
    function feed() { return document.getElementById("hslFeed"); }
    function ensureLayer() {
        var L = layer(); if (L) return L;
        var hv = document.getElementById("view-hotscroll"), sc = document.getElementById("hsScroll"); if (!hv || !sc) return null;
        L = document.createElement("div"); L.id = "hsLongLayer"; L.className = "hsl-layer";
        L.innerHTML = '<div class="hsl-feed" id="hslFeed"></div><div class="hsl-note" id="hslNote" hidden></div>';
        hv.insertBefore(L, sc.nextSibling);
        window.addEventListener("resize", function () { setTimeout(sizeCards, 50); });
        try { if (typeof setupHsSwipe === "function") setupHsSwipe(L); } catch (e) {}   // FS-fix: the same sideways swipe = full screen as the clip feed
        L.addEventListener("touchstart", showUi, { passive: true, capture: true });
        L.addEventListener("mousemove", showUi, { passive: true });
        L.addEventListener("pointerdown", showUi, { passive: true, capture: true });
        try { new ResizeObserver(function () { sizeCards(); }).observe(L); } catch (e) {}
        L.addEventListener("scroll", onScroll, { passive: true });
        L.addEventListener("touchstart", function () { lk.touching = true; lk.allow = null; lnote('ts'); }, { passive: true, capture: true });
        var up = function () { lnote('up', { was: lk.touching }); if (!lk.touching) return; lk.touching = false; lk.userUntil = Math.max(lk.userUntil, Date.now() + 1500); };
        L.addEventListener("touchend", up, { passive: true, capture: true });
        L.addEventListener("touchcancel", up, { passive: true, capture: true });
        L.addEventListener("wheel", function () { lk.userUntil = Math.max(lk.userUntil, Date.now() + 900); lk.allow = null; }, { passive: true });
        L.addEventListener("pointerdown", function (e) { if (e.pointerType === "mouse" && !e.target.closest(".hsl-bar")) { lk.touching = true; lk.allow = null; } }, { passive: true });
        window.addEventListener("pointerup", function (e) { if (e.pointerType === "mouse") up(); }, { passive: true });
        document.addEventListener("keydown", function (e) { if (st.on && playable() && /^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End)$/.test(e.key)) { lk.userUntil = Math.max(lk.userUntil, Date.now() + 900); lk.allow = null; } });
        return L;
    }
    function sizeCards() {
        var L = layer(); if (!L || L.clientHeight <= 100) return;
        var h = L.clientHeight + "px", ch = L.style.getPropertyValue("--hsl-h");
        L.style.setProperty("--hsl-h", h);
        if (ch && ch !== h && st.cur) setTimeout(function () { try { if (st.cur && st.cur.isConnected) pin(st.cur); } catch (e) {} }, 30);   // FS-fix: a rotation / full-screen resize keeps the SAME card current
    }
    // FS-fix: the seek bar + title float over the picture in full screen; any touch/tap/seek shows them, 3 s of playing hides them again
    function showUi() {
        var L = layer(); if (!L) return;
        L.classList.add("hsl-ui"); clearTimeout(L._uiT); L._uiT = setTimeout(function () { try { L.classList.remove("hsl-ui"); } catch (e) {} }, 3200);
    }   // percent heights do not resolve through the wrapper
    function paintEmpty() {
        var n = document.getElementById("hslNote"); if (!n) return;
        if (st.items.length) { n.hidden = true; return; }
        n.hidden = false;
        n.textContent = modeFollowing() ? "Nothing long from your interests yet." : "No long videos right now. Pull the light off to go back.";
    }
    function paintProgress() { var n = document.getElementById("hslNote"); if (n) n.hidden = true; }

    var ICON_PLAY = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
    var ICON_PAUSE = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M7.5 5.5h3.2v13H7.5zM13.3 5.5h3.2v13h-3.2z" fill="currentColor"/></svg>';
    function iconVol(off) {
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.4L12 5.6v12.8l-4.6-3.9H4z" fill="currentColor" stroke="none"/>' +
            (off ? '<path d="M16 9.5l5 5M21 9.5l-5 5"/>' : '<path d="M15.6 9a4 4 0 0 1 0 6M18 6.6a7.6 7.6 0 0 1 0 10.8"/>') + '</svg>';
    }
    function isMuted() { try { return hs.muted !== false; } catch (e) { return true; } }

    function fillCard(c) {
        var s = c._scene; c._hollow = false;
        var thumb = s.thumb || "";
        var tags = (s.tags || []).slice(0, 3).map(function (t) { return '<span class="hsl-tag">' + esc2(t) + '</span>'; }).join("");
        c.innerHTML =
            (thumb ? '<div class="hsl-bg" style="background-image:url(\'' + esc2(thumb).replace(/'/g, "%27") + '\')"></div>' : '') +
            '<div class="hsl-frame">' +
              (thumb ? '<img class="hsl-img" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="' + esc2(thumb) + '">' : '') +
              '<span class="hsl-play" aria-hidden="true">' + ICON_PLAY + '</span>' +
              '<span class="hsl-spin" hidden aria-hidden="true"></span>' +
              '<span class="hsl-err" hidden>Can\'t play this one right now. Tap to retry, or swipe for the next.</span>' +
              '<span class="hsl-flash" hidden aria-hidden="true"></span>' +
            '</div>' +
            '<div class="hsl-ctl">' +
              '<span class="hsl-t0">0:00</span>' +
              '<div class="hsl-bar" role="slider" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i class="hsl-buf"></i><i class="hsl-fill"></i><b class="hsl-knob"></b></div>' +
              '<span class="hsl-t1">' + (s.dur ? fmtDur(s.dur) : "") + '</span>' +
              '<button class="hsl-mute" type="button" aria-label="' + (isMuted() ? "Unmute" : "Mute") + '">' + iconVol(isMuted()) + '</button>' +
            '</div>' +
            '<div class="hsl-meta"><div class="hsl-title">' + esc2(s.title || "Untitled") + '</div>' +
              '<div class="hsl-sub">' + (s.name ? '<span class="hsl-name' + (s.source === "reddit" ? ' hsl-rd' : '') + '">' + esc2(s.name) + '</span>' : '') + tags + '<span class="hsl-resume" hidden></span></div></div>';
        wireCard(c);
        refreshResume([c]);
    }
    function hollow(c) {
        if (c._hollow || c === st.cur) return;
        c._hollow = true; c.innerHTML = "";   // bounded DOM: far cards keep only their height
    }
    function appendCard(s) {
        var f = feed(); if (!f) return; sizeCards();
        var c = document.createElement("div"); c.className = "hsl-card"; c._scene = s; c.dataset.id = s.id;
        f.appendChild(c);
        var ci = st.cur ? [].indexOf.call(f.children, st.cur) : 0, ni = f.children.length - 1;
        if (ni - ci <= 3) fillCard(c); else c._hollow = true;   // bounded DOM: only the cards around the current one carry markup
        if (!st.cur && f.children.length === 1) setTimeout(function () { if (st.on && !st.cur && playable() && f.firstElementChild) activate(f.firstElementChild, true); }, 0);
    }

    /* ---------- inline playback ---------- */
    // Same position-lock principle as Hot Scroll: ONLY the user's own swipe/scroll/wheel/keys, or the current video FINISHING (-> exactly the next card),
    // may change the current card. Anything else that moves the scroller (re-layout, card append, resize) is put straight back.
    var lk = { touching: false, userUntil: 0, allow: null, tmr: 0, log: [] };
    function lnote(k, i) { try { lk.log.push(Object.assign({ t: Date.now() % 1e7, k: k }, i || {})); if (lk.log.length > 200) lk.log.shift(); } catch (e) {} }   // test/diag hook, like hsLock.log
    function userActive() { return lk.touching || Date.now() < lk.userUntil; }
    function topOf(c, L) { return c.getBoundingClientRect().top - L.getBoundingClientRect().top + L.scrollTop; }
    function pin(c) {
        var L = layer(); if (!L || !c || !c.isConnected || !L.clientHeight) return;
        var want = Math.round(topOf(c, L)); if (Math.abs(L.scrollTop - want) <= 1) return;
        L.classList.add("hsl-nosnap"); L.scrollTop = want; requestAnimationFrame(function () { try { L.classList.remove("hsl-nosnap"); } catch (e) {} });
    }
    function onScroll() {
        var L = layer(); if (!L) return;
        if (L.scrollTop + L.clientHeight >= L.scrollHeight - 900) loadMore();
        clearTimeout(lk.tmr); lk.tmr = setTimeout(settle, 130);
        if (lk.touching) return;
        if (Date.now() < lk.userUntil) { lk.userUntil = Math.max(lk.userUntil, Date.now() + 400); return; }
        var a = lk.allow; if (a && Date.now() < a.until) return;
        if (st.cur && st.cur.isConnected && Math.abs(L.scrollTop - topOf(st.cur, L)) > 2) { lk.rejected = (lk.rejected || 0) + 1; lnote('restore', { top: Math.round(L.scrollTop) }); pin(st.cur); }
    }
    function settle() {
        var L = layer(); if (!L || !st.on || lk.touching) return;
        var best = null, bd = 1e9, f = feed();
        [].forEach.call(f.children, function (c) { var d = Math.abs(topOf(c, L) - L.scrollTop); if (d < bd) { bd = d; best = c; } });
        if (!best || bd > 3 || best === st.cur) return;
        var a = lk.allow, ok = userActive() || (a && a.card === best && Date.now() < a.until + 400);
        lnote('settle', { ok: !!ok, to: [].indexOf.call(f.children, best) }); if (ok) { lk.allow = null; activate(best); } else if (st.cur) pin(st.cur);
    }
    function playable() { var v = document.getElementById("view-hotscroll"); return !!(v && v.classList.contains("active")) && !document.hidden && !document.body.classList.contains("hot-landing-on") && !(typeof hotscrollActive === "function" && !hotscrollActive()); }
    function vidOf(c) { return c && c._v || null; }

    function setState(c, what) {   // what: "loading" | "playing" | "paused" | "error" | ""
        if (!c || !c.isConnected) return;
        var fr = $q(".hsl-frame", c); if (!fr) return;
        $q(".hsl-spin", c).hidden = what !== "loading";
        $q(".hsl-err", c).hidden = what !== "error";
        var pl = $q(".hsl-play", c); pl.hidden = what === "playing" || what === "loading" || what === "error";
        pl.innerHTML = ICON_PLAY;
        c.classList.toggle("hsl-live", what === "playing" || what === "paused");
        c.classList.toggle("hsl-paused", what === "paused");   // FS-fix: a paused video keeps its controls on screen
    }
    function flash(c, svg) {
        var f = $q(".hsl-flash", c); if (!f) return; f.innerHTML = svg; f.hidden = false; f.classList.remove("go"); void f.offsetWidth; f.classList.add("go");
        clearTimeout(f._t); f._t = setTimeout(function () { f.hidden = true; }, 650);
    }
    function paintTime(c, v) {
        var d = (v && isFinite(v.duration) && v.duration > 0) ? v.duration : (+c._scene.dur || 0), t = v ? v.currentTime || 0 : 0;
        var t0 = $q(".hsl-t0", c), t1 = $q(".hsl-t1", c), fill = $q(".hsl-fill", c), knob = $q(".hsl-knob", c), bar = $q(".hsl-bar", c);
        if (!t0) return;
        if (!c._drag) {
            var p = d > 0 ? Math.min(100, t / d * 100) : 0;
            fill.style.width = p + "%"; knob.style.left = p + "%"; t0.textContent = fmtDur(t) || "0:00"; bar.setAttribute("aria-valuenow", String(Math.round(p)));
        }
        if (d > 0) t1.textContent = fmtDur(d);
        try { if (v && v.buffered && v.buffered.length && d > 0) { var e = v.buffered.end(v.buffered.length - 1); $q(".hsl-buf", c).style.width = Math.min(100, e / d * 100) + "%"; } } catch (e) {}
    }
    function saveResume(c, ended) {
        var v = vidOf(c); if (!v || !c._scene) return;
        var d = (isFinite(v.duration) && v.duration > 0) ? v.duration : (+c._scene.dur || 0);
        if (!ended && !(v.currentTime > 0)) return;
        try { callApi("long_resume", { keys: rkeys(c._scene), pos: Math.round((v.currentTime || 0) * 1000), dur: Math.round(d * 1000), ended: !!ended }); } catch (e) {}
    }

    // the resolver gives a CDN URL that needs the stream's own Referer/UA: the platform proxy (phone LongProxy / PC media proxy) attaches them and honours Range
    function ensureStream(s) {
        var now = Date.now();
        if (s._stream && now - s._stream.t < 15 * 60000) return s._stream.p;
        var p = (async function () {
            var r = await fullvidResolveAsync(s);
            if (!r || !r.ok || !r.url) throw new Error("resolve");
            try { if (!(s.tags && s.tags.length) && r.tags && r.tags.length) s.tags = r.tags; } catch (e) {}
            var kind = (r.kind === "hls" || /\.m3u8(\?|$)/i.test(r.url)) ? "hls" : "mp4";
            var w = await callApi("long_stream", { url: r.url, src: r.src_url || "", kind: kind });
            if (!w || !w.ok || !w.url) throw new Error("proxy");
            return { url: w.url, kind: w.kind || kind };
        })();
        s._stream = { p: p, t: now };
        p.catch(function () { if (s._stream && s._stream.p === p) s._stream = null; });
        return p;
    }
    var hlsLoading = null;
    function loadHlsJs() {
        if (window.Hls) return Promise.resolve(true);
        if (hlsLoading) return hlsLoading;
        hlsLoading = new Promise(function (res) {
            var sc = document.createElement("script"); sc.src = "hls.min.js"; sc.onload = function () { res(!!window.Hls); }; sc.onerror = function () { res(false); };
            document.head.appendChild(sc);
        });
        return hlsLoading;
    }
    /* ---------- LV-fix: dead-link hygiene ----------
       A long video whose stream is dead upstream (404 from the video CDN, expired page, 0 bytes) used to leave the user on an in-card error
       to swipe past. Now: (1) the next TWO cards are resolved AND probed (Range 0-1 through the local stream proxy) before the user gets
       there; a card whose stream answers 404/410/403 twice (fresh resolve each time) is dropped silently and reported; (2) if the CURRENT card never starts (resolve fail, error,
       or 25 s with no first frame) it is retried twice with a fresh URL, then reported and the feed moves to the next playable card by itself.
       That automatic move only ever happens for a card that never started playing, so the scroll-lock rule (a clip the user saw is never
       moved away from) stays intact. Reports go to the shared library (long_flag: 2 distinct signed-in voters hide a row for everybody). */
    var lvStat = { ok: 0, probed: 0, probeDead: 0, dropped: 0, flagged: 0, skipped: 0, retried: 0 };
    // certain = the stream itself answered 404/410/403. Otherwise (resolve / player error) we only report while this session has played something
    // (so an offline phone cannot mass-flag the library), and never more than 12 per session.
    function flagDead(s, certain) {
        try {
            if (lvStat.flagged >= 12 || (!certain && lvStat.ok < 1)) return;
            if (!s || s.source === "reddit" || !/^(hq|ep):/i.test(String(s.id || ""))) return;   // Reddit rows are flagged natively by RedditLong
            lvStat.flagged++; var pr = callApi("long_flag", { id: String(s.id) }); if (pr && pr.catch) pr.catch(function () {});
        } catch (e) {}
    }
    // true = playable bytes answered, false = DEFINITELY dead (404/410/403), null = unknown (timeout / proxy hiccup / CORS): never dropped on unknown
    async function probe(w) {
        if (!w || w.kind === "hls" || typeof fetch !== "function") return null;
        var ac = typeof AbortController === "function" ? new AbortController() : null, tm = setTimeout(function () { try { ac && ac.abort(); } catch (e) {} }, 9000);
        try {
            lvStat.probed++;
            var r = await fetch(w.url, { headers: { Range: "bytes=0-1" }, cache: "no-store", signal: ac ? ac.signal : undefined });
            try { if (r.body && r.body.cancel) r.body.cancel(); } catch (e) {}
            if (r.status === 200 || r.status === 206) return true;
            if (r.status === 404 || r.status === 410 || r.status === 403) { lvStat.probeDead++; return false; }
            return null;
        } catch (e) { return null; } finally { clearTimeout(tm); }
    }
    function dropCard(c) {   // remove a card that is NOT the current one, keep the scroller exactly where it was
        if (!c || c === st.cur || !c.isConnected) return false;
        var s = c._scene, cur = st.cur;
        try { c._dead = true; c.remove(); } catch (e) {}
        st.items = st.items.filter(function (x) { return x !== s; });
        lvStat.dropped++;
        try { if (cur) pin(cur); } catch (e) {}
        return true;
    }
    function prefetch(c) {
        if (!c || !c._scene || !st.on) return;
        var s = c._scene; if (s._pf) return; s._pf = 1;
        // resolve + register the stream (session/headers/proxy URL) for the NEXT cards only. No byte prefetch here beyond a 2-byte Range probe: a cross-origin
        // no-cors fetch cannot send a Range header, so it pulled the WHOLE file into the renderer (measured +16 MB per swipe on the emulator).
        ensureStream(s).then(function (w) { return probe(w); }).then(async function (ok) {
            if (ok !== false) return;
            // one fresh resolve before giving up: a different CDN mirror usually answers (see failCard)
            s._stream = null; var w2 = await ensureStream(s), ok2 = await probe(w2);
            if (ok2 === false) { flagDead(s, true); dropCard(c); }
        }).catch(function () {
            // cannot be played inline: drop it silently BEFORE the user reaches it (the current card is never moved or removed)
            dropCard(c);
        });
    }
    function failCard(c, why) {
        if (!c || !c.isConnected || c !== st.cur || c._dead || c._skipping) return;
        var s = c._scene; lnote("fail", { why: why, id: s && s.id });
        if ((c._lvRetry || 0) < 2) {   // up to two retries, each with a FRESHLY resolved URL: hqporner load-balances its player across CDN mirrors (s21/s32/s49...) and a mirror can be dead for one resolve and fine for the next (measured)
            c._lvRetry = (c._lvRetry || 0) + 1; lvStat.retried++; if (s) s._stream = null;
            stopCard(c); setState(c, "loading");
            setTimeout(function () { try { if (st.cur === c && c.isConnected && !c._dead) startCard(c); } catch (e) {} }, 700);
            return;
        }
        c._skipping = true; if (why !== "timeout" && why !== "nohls") flagDead(s, false); lvStat.skipped++;
        skipDead(c, 0);
    }
    function skipDead(c, tries) {
        var n = c.nextElementSibling; while (n && n._dead) n = n.nextElementSibling;
        var L = layer();
        if (!n || !L) {   // nothing after it yet: ask for more, keep the error visible, move as soon as a card exists
            setState(c, "error"); if (!st.done) loadMore();
            if (tries < 12) setTimeout(function () { try { if (st.cur === c && c._skipping && c.isConnected) skipDead(c, tries + 1); } catch (e) {} }, 1500);
            return;
        }
        stopCard(c);
        lk.allow = { card: n, until: Date.now() + 1800 };
        setTimeout(function () { try { if (st.cur === c && lk.allow && lk.allow.card === n) settle(); } catch (e) {} }, 1900);
        try { L.scrollTo({ top: topOf(n, L), behavior: "smooth" }); } catch (e) { pin(n); settle(); }
        setTimeout(function () { try { if (!dropCard(c) && st.cur === c && tries < 3) skipDead(c, tries + 1); } catch (e) {} }, 2400);   // removed only after the feed has moved on
    }

    function stopCard(c) {
        if (!c) return;
        if (c._v) {
            saveResume(c, false);
            try { c._v.pause(); } catch (e) {}
            try { if (c._hls) { c._hls.destroy(); c._hls = null; } } catch (e) {}
            try { c._v.removeAttribute("src"); c._v.load(); } catch (e) {}
            try { c._v._x = null; c._v.remove(); } catch (e) {}   // the element is kept (st.vel) and reused by the next card
            c._v = null;
        }
        c._gen = (c._gen || 0) + 1; clearInterval(c._sv); c._sv = 0; clearTimeout(c._wd);
        if (c.isConnected && !c._hollow) { setState(c, ""); paintTime(c, null); }
    }
    // ONE <video> element for the whole feed, moved into whichever card is current. Creating/destroying an element per card kept
    // ~45 MB of native decoder/buffer memory alive per swipe until GC (the renderer reached 1.2 GB after 25 swipes on the test
    // emulator); a single reused element is torn down deterministically (src removed + load()) on every card change.
    function getVideo() {
        if (st.vel) return st.vel;
        var v = document.createElement("video");
        v.className = "hsl-video"; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", ""); v.preload = "auto";
        v.setAttribute("referrerpolicy", "no-referrer"); v.controls = false; v.loop = false; v.disablePictureInPicture = true;
        var X = function () { var x = v._x; return (x && x.c._v === v && x.c._gen === x.gen) ? x : null; };
        v.addEventListener("loadedmetadata", function () {
            var x = X(); if (!x) return;
            if (x.resumeAt > 0 && isFinite(v.duration) && x.resumeAt < v.duration - 20) { try { v.currentTime = x.resumeAt; } catch (e) {} }
            x.resumeAt = 0; paintTime(x.c, v);
        });
        v.addEventListener("waiting", function () { var x = X(); if (x && !v.paused) setState(x.c, "loading"); });
        v.addEventListener("seeking", function () { var x = X(); if (x && !v.paused && !x.c._drag) setState(x.c, "loading"); });
        v.addEventListener("playing", function () { var x = X(); if (!x) return; x.started = true; lvStat.ok++; setState(x.c, "playing"); ensureLearn(); });
        v.addEventListener("pause", function () { var x = X(); if (x && !v.ended && x.started) { setState(x.c, "paused"); saveResume(x.c, false); } });
        v.addEventListener("timeupdate", function () { var x = X(); if (x) paintTime(x.c, v); });
        v.addEventListener("ended", function () { var x = X(); if (!x) return; saveResume(x.c, true); if (st.cur === x.c) advance(x.c); });
        v.addEventListener("error", function () { var x = X(); if (!x || !v.getAttribute("src")) return; if (!x.started) { failCard(x.c, "video"); return; } setState(x.c, "error"); });
        st.vel = v; return v;
    }
    async function startCard(c) {
        var s = c._scene, gen = c._gen = (c._gen || 0) + 1;
        setState(c, "loading");
        var w;
        try { w = await ensureStream(s); } catch (e) { if (c._gen === gen && st.cur === c) failCard(c, "resolve"); return; }
        if (c._gen !== gen || st.cur !== c || !st.on || !c.isConnected) return;
        var fr = $q(".hsl-frame", c); if (!fr) return;
        var v = getVideo(), x = { c: c, gen: gen, started: false, resumeAt: 0 };
        v._x = x; v.muted = isMuted();
        fr.insertBefore(v, fr.firstChild); c._v = v;
        try { var rs = await callApi("resume_states", rkeys(s)); var rx = stateOf((rs && rs.states) || {}, s); if (rx && rx.position > 15000) x.resumeAt = rx.position / 1000; } catch (e) {}
        if (c._gen !== gen || c._v !== v) return;
        try { var snap = await snapshot([s]); if (st.played) Object.assign(st.played.before, snap); } catch (e) {}
        if (c._gen !== gen || c._v !== v) return;
        c._sv = setInterval(function () { if (c._v === v && !v.paused) saveResume(c, false); }, 5000);
        if (w.kind === "hls") {
            // hls.js first (bundled, local): Android WebView and WebView2 report/attempt native HLS inconsistently (MEDIA_ERR_SRC_NOT_SUPPORTED on the
            // test WebView), MSE-based hls.js works on both. Native HLS stays as the fallback when MSE is missing.
            var ok = await loadHlsJs();
            if (c._gen !== gen || c._v !== v) return;
            if (ok && window.Hls && Hls.isSupported()) {
                var h = new Hls({ maxBufferLength: 30, enableWorker: true }); c._hls = h;
                h.on(Hls.Events.ERROR, function (ev, d) { if (d && d.fatal && c._gen === gen) { if (!x.started) failCard(c, "hls"); else setState(c, "error"); } });
                h.loadSource(w.url); h.attachMedia(v);
            } else if (v.canPlayType("application/vnd.apple.mpegurl")) { v.src = w.url; }
            else { failCard(c, "nohls"); return; }
        } else { v.src = w.url; }
        if (playable()) { var pr = v.play(); if (pr && pr.catch) pr.catch(function () { if (c._gen === gen && v.paused && !x.started) setState(c, "paused"); }); }
        else setState(c, "paused");
        // LV-fix: a stream that never starts (stalled CDN, 0 bytes) is a failed video too: 25 s without a first frame
        clearTimeout(c._wd); c._wd = setTimeout(function () { try { if (c._gen === gen && c._v === v && !x.started && st.cur === c && playable() && !c._userPaused) failCard(c, "timeout"); } catch (e) {} }, 25000);
    }
    function advance(c) {   // the ONLY programmatic move: the finished video -> exactly the next card
        var n = c.nextElementSibling, L = layer();
        if (!n || !L) { loadMore(); return; }
        lk.allow = { card: n, until: Date.now() + 1800 };
        setTimeout(function () { try { if (st.cur === c && lk.allow && lk.allow.card === n) settle(); } catch (e) {} }, 1900);
        try { L.scrollTo({ top: topOf(n, L), behavior: "smooth" }); } catch (e) { pin(n); settle(); }
    }
    function activate(c, first) {
        var prev = st.cur;
        if (prev === c && !first) return;
        if (prev && prev !== c) stopCard(prev);
        st.cur = c; if (c._hollow) fillCard(c);
        // bounded DOM: only the cards around this one keep their poster markup
        var f = feed(), all = f ? [].slice.call(f.children) : [], i = all.indexOf(c);
        all.forEach(function (x, j) { if (Math.abs(j - i) > 3) hollow(x); else if (x._hollow) fillCard(x); });
        startCard(c);
        prefetch(c.nextElementSibling); prefetch(c.nextElementSibling && c.nextElementSibling.nextElementSibling);   // LV-fix: next two
        if (i >= all.length - 3) loadMore();
    }
    function toggleCard(c) {
        var v = vidOf(c); showUi();
        if (!v) { if (c === st.cur) startCard(c); return; }
        if ($q(".hsl-err", c) && !$q(".hsl-err", c).hidden) { stopCard(c); startCard(c); return; }
        if (v.paused) { c._userPaused = false; v.play().catch(function () {}); flash(c, ICON_PLAY); } else { c._userPaused = true; v.pause(); flash(c, ICON_PAUSE); }
    }
    function skip(c, dt) {
        var v = vidOf(c); if (!v || !isFinite(v.duration)) return;
        try { v.currentTime = Math.max(0, Math.min(v.duration - 0.5, v.currentTime + dt)); } catch (e) {}
        flash(c, '<span class="hsl-skip">' + (dt < 0 ? "-10 s" : "+10 s") + '</span>');
    }
    function setMuted(m) {
        try { hs.muted = !!m; } catch (e) {}
        try { if (typeof syncHsMute === "function") syncHsMute(); } catch (e) {}
        [].forEach.call(document.querySelectorAll(".hsl-card"), function (c) {
            var b = $q(".hsl-mute", c); if (b) { b.innerHTML = iconVol(!!m); b.setAttribute("aria-label", m ? "Unmute" : "Mute"); }
            if (c._v) c._v.muted = !!m;
        });
    }
    function wireCard(c) {
        var fr = $q(".hsl-frame", c), bar = $q(".hsl-bar", c), mb = $q(".hsl-mute", c);
        // tap = play/pause (Hot Scroll's own gesture); double-tap left/right third = -10 s / +10 s
        var lastTap = 0, tapT = 0;
        fr.addEventListener("click", function (e) {
            if (c !== st.cur) return;
            var r = fr.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, now = Date.now();
            if (now - lastTap < 300 && (x < 0.35 || x > 0.65)) { clearTimeout(tapT); lastTap = 0; skip(c, x < 0.5 ? -10 : 10); return; }
            // double tap in the middle third = like (heart burst); the outer thirds keep the +/-10 s seek
            if (now - lastTap < 300 && x >= 0.35 && x <= 0.65 && window.CapDTapLike) { clearTimeout(tapT); lastTap = 0; window.CapDTapLike.likeLong(c, e.clientX, e.clientY); return; }
            lastTap = now; clearTimeout(tapT); tapT = setTimeout(function () { toggleCard(c); }, 260);
        });
        mb.addEventListener("click", function (e) { e.stopPropagation(); setMuted(!isMuted()); var v = vidOf(c); if (v && v.paused && !c._userPaused) { v.play().catch(function () {}); } });
        var seekTo = function (clientX, commit) {
            var v = vidOf(c), r = bar.getBoundingClientRect(), p = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
            var d = (v && isFinite(v.duration) && v.duration > 0) ? v.duration : (+c._scene.dur || 0);
            $q(".hsl-fill", c).style.width = (p * 100) + "%"; $q(".hsl-knob", c).style.left = (p * 100) + "%"; $q(".hsl-t0", c).textContent = fmtDur(p * d) || "0:00";
            if (commit && v && d > 0 && isFinite(v.duration)) { try { v.currentTime = p * v.duration; } catch (e) {} }
        };
        bar.addEventListener("pointerdown", function (e) { if (c !== st.cur) return; e.stopPropagation(); c._drag = true; c.classList.add("hsl-seeking"); try { bar.setPointerCapture(e.pointerId); } catch (x) {} seekTo(e.clientX, false); });
        bar.addEventListener("pointermove", function (e) { if (c._drag) { e.stopPropagation(); seekTo(e.clientX, false); } });
        var end = function (e) { if (!c._drag) return; seekTo(e.clientX, true); c._drag = false; c.classList.remove("hsl-seeking"); try { bar.releasePointerCapture(e.pointerId); } catch (x) {} var v = vidOf(c); if (v) paintTime(c, v); };
        bar.addEventListener("pointerup", end);
        bar.addEventListener("pointercancel", function (e) { c._drag = false; c.classList.remove("hsl-seeking"); });
        bar.addEventListener("click", function (e) { e.stopPropagation(); });
        bar.addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
    }
    // one decoder at a time: if anything else (the hidden clip feed) starts playing while the long feed is ON, stop it
    document.addEventListener("play", function (e) {
        try { if (st.on && e.target && e.target.closest && e.target.closest("#hsFeed")) e.target.pause(); } catch (x) {}
    }, true);
    // leaving the Hot Scroll tab / locking the phone pauses the card; coming back resumes it
    function syncPlayback() {
        if (st.on && !st.cur && playable()) { var f0 = feed(); if (f0 && f0.firstElementChild) activate(f0.firstElementChild, true); return; }
        var c = st.cur, v = vidOf(c); if (!st.on || !v) return;
        var errShown = !$q(".hsl-err", c).hidden;
        if (playable()) { if (v.paused && !v.ended && !c._userPaused && !errShown) v.play().catch(function () {}); }
        else { if (!v.paused) v.pause(); saveResume(c, false); }
    }

    /* resume progress comes from the player's own memory (resume_states). Phone key = fullvid:<id>; the PC player keys by "s:<title>". */
    function rkeys(s) { var t = ""; try { t = _vidTitle(s); } catch (e) { t = s.title || ""; } return ["fullvid:" + s.id, "s:" + t]; }
    function stateOf(states, s) { var k = rkeys(s); return states[k[0]] || states[k[1]] || null; }
    async function refreshResume(cards) {
        try {
            cards = cards || [].slice.call((feed() || { children: [] }).children); cards = cards.filter(function (c) { return !c._hollow; }); if (!cards.length) return;
            var keys = []; cards.forEach(function (c) { keys = keys.concat(rkeys(c._scene)); });
            var r = await callApi("resume_states", keys), states = (r && r.states) || {};
            cards.forEach(function (c) {
                var lab = $q(".hsl-resume", c); if (!lab) return;
                var s = stateOf(states, c._scene);
                if (s && s.position > 15000 && !s.watched) { lab.hidden = false; lab.textContent = "Continue " + fmtDur((s.position || 0) / 1000); } else lab.hidden = true;
            });
        } catch (e) {}
    }

    async function snapshot(list) {
        try {
            var keys = []; list.forEach(function (s) { keys = keys.concat(rkeys(s)); });
            var r = await callApi("resume_states", keys), st0 = (r && r.states) || {}, out = {};
            list.forEach(function (s) { var x = stateOf(st0, s); if (x) out["fullvid:" + s.id] = x; });
            return out;
        } catch (e) { return {}; }
    }
    /* the brain learns from LONG watch time: every 30 s while a long video is playing the watched delta is credited to the scene's tags
       through the native Behavior 'clip' reward (completion ratio). Same signal as before, now fed by the inline player's resume saves. */
    function nearby() { var i = st.items.indexOf(st.cur && st.cur._scene); return st.items.slice(Math.max(0, i - 2), Math.max(0, i) + 4); }
    function ensureLearn() {
        if (st.played && st.played.timer) return;
        st.played = { before: {}, t: Date.now(), idle: 0, busy: false };
        st.played.timer = setInterval(learnDelta, 30000);
    }
    async function learnDelta() {
        var p = st.played; if (!p || p.busy) return; p.busy = true;
        try {
            if (st.cur) saveResume(st.cur, false);
            var list = nearby(); if (st.cur && st.cur._scene) { var ci = list.indexOf(st.cur._scene); if (ci < 0) list.push(st.cur._scene); }
            var after = await snapshot(list), moved = false;
            list.forEach(function (s) {
                var k = "fullvid:" + s.id, a = after[k], b = p.before[k];
                if (!a) return;
                var posA = a.position || 0, posB = (b && b.position) || 0, durMs = a.duration || ((s.dur || 0) * 1000);
                var secs = Math.round((posA - posB) / 1000);
                if (a.watched && !(b && b.watched) && durMs) secs = Math.max(secs, Math.round(durMs / 1000 * 0.9));
                if (secs >= 20) {
                    moved = true; p.before[k] = a;
                    var tags = (s.tags || []).concat(interests()).filter(Boolean);
                    try { track("clip", s.title || "", Math.min(secs, 7200), JSON.stringify({ id: s.id, tags_csv: tags.join(","), len: Math.min(600, s.dur || Math.round(durMs / 1000) || 600), long: 1 })); } catch (e) {}
                } else if (!b) p.before[k] = a;
            });
            p.idle = moved ? 0 : (p.idle || 0) + 1;
            if (p.idle > 20) { clearInterval(p.timer); st.played = null; }
        } catch (e) {} finally { p.busy = false; }
        try { refreshResume(); } catch (e) {}
    }
    function learnFromReturn() { learnDelta(); setTimeout(function () { try { refreshResume(); } catch (e) {} }, 3000); }

    /* ---------- on / off ---------- */
    function paintBtn() {
        var b = document.getElementById("hsLong"); if (!b) return;
        b.classList.toggle("on", st.on); b.setAttribute("aria-pressed", st.on ? "true" : "false");
        b.title = st.on ? "Long videos on" : "Long videos off";
    }
    async function loadPicks() {
        try { var r = await callApi("behavior_feed", 6); st.picks = ((r && r.picks) || []).map(String).filter(function (t) { return t && t.length > 2 && safe({ title: t }) && sanePick(t); }); } catch (e) { st.picks = []; }
    }
    function resetFeed() {
        try { if (st.cur) stopCard(st.cur); } catch (e) {}
        st.cur = null; st.gen++; st.items = []; st.seen = new Set(); st.seenFp = new Set(); st.loading = false; st.done = false; st.rr = 0; st.pages = {}; st.dry = {}; st.fell = false; st.rDry = false; st.rCount = 0; st.rEmpty = 0;
        var f = feed(); if (f) f.innerHTML = "";
        var n = document.getElementById("hslNote"); if (n) n.hidden = true;
        st.sig = signature();
    }
    function setOn(on, silent) {
        if (white()) return;
        on = !!on; if (on === st.on && st.ready) return;
        st.on = on; st.ready = true; kvSet(on); paintBtn();
        var hv = document.getElementById("view-hotscroll"); if (hv) hv.classList.toggle("hsl-on", on);
        if (on) {
            try { var v = typeof hsCurVideo === "function" ? hsCurVideo() : null; if (v) v.pause(); } catch (e) {}
            ensureLayer(); sizeCards(); resetFeed();
            loadPicks().then(function () { loadMore(); });
            try { track("long_toggle", "on"); } catch (e) {}
        } else {
            st.gen++; st.loading = false;
            try { if (st.cur) { stopCard(st.cur); st.cur = null; } } catch (e) {}   // I-fix: OFF stops the inline video (decoder + src freed)
            try { var v2 = typeof hsCurVideo === "function" ? hsCurVideo() : null; if (v2 && document.getElementById("view-hotscroll").classList.contains("active")) v2.play().catch(function () {}); } catch (e) {}
            try { track("long_toggle", "off"); } catch (e) {}
        }
    }
    function checkSig() {
        if (!st.on) return;
        var sg = signature(); if (sg !== st.sig) { resetFeed(); loadPicks().then(function () { loadMore(); }); var L = layer(); if (L) L.scrollTop = 0; }
    }

    function init() {
        if (window.LongFeed && window.LongFeed._init) return;
        var b = document.getElementById("hsLong");
        if (white()) { if (b && b.parentNode) b.parentNode.removeChild(b); return; }       // White: no button, no layer, nothing
        if (!b) return;
        window.LongFeed = window.LongFeed || {}; window.LongFeed._init = true;
        b.hidden = false;
        b.addEventListener("click", function () { setOn(!st.on); });
        // Home / Following / interest changes while ON -> rebuild the long feed for the new (strict) context
        try { var tb = document.getElementById("hsTopics"); if (tb) new MutationObserver(function () { setTimeout(checkSig, 60); }).observe(tb, { attributes: true, subtree: true, attributeFilter: ["class"] }); } catch (e) {}
        try { var ch = document.getElementById("hsChips"); if (ch) new MutationObserver(function () { setTimeout(checkSig, 60); }).observe(ch, { childList: true }); } catch (e) {}
        document.addEventListener("visibilitychange", function () { syncPlayback(); if (!document.hidden) { learnFromReturn(); checkSig(); } });
        try { var hvw = document.getElementById("view-hotscroll"); if (hvw) new MutationObserver(function () { syncPlayback(); }).observe(hvw, { attributes: true, attributeFilter: ["class"] }); } catch (e) {}
        try { new MutationObserver(function () { syncPlayback(); }).observe(document.body, { attributes: true, attributeFilter: ["class"] }); } catch (e) {}
        window.addEventListener("focus", function () { learnFromReturn(); });
        if (kvGet()) setOn(true); else { st.ready = true; paintBtn(); }
    }
    window.LongFeed = Object.assign(window.LongFeed || {}, {
        init: init, setOn: setOn, isOn: function () { return st.on; }, items: function () { return st.items.slice(); },
        _state: st, _lk: lk, _lv: lvStat, _fail: failCard, _probe: probe, _prefetch: prefetch, _skipDead: skipDead, _add: addItems, _safe: safe, _isLong: isLong, MIN: MIN
    });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(init, 0); }); else setTimeout(init, 0);
})();
