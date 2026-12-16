/* Creator share (creator-share.js): one resolver for "open this creator" from every entry.
   Entries: the Android share sheet (native pushes the parsed handles), a pasted Instagram link / @handle / name in the Stars
   search box, the PC Ctrl+K palette. Output: the creator's profile page (openCreatorView) or, for several creators at once,
   one progress sheet with a row per creator.
   Rules this file keeps (see CREATOR_SHARE_RESEARCH.md):
   - the handle is taken from the URL path only (profile, /_u/, /stories/, /<handle>/reel/<code>, igsh/utm params dropped);
   - a handle is tried under its spelling variants (dots / underscores / hyphens / none) because RedGifs names carry no dots;
   - native/PC handler creator_resolve (repo + RedGifs creator search) is used when present, else clip_creator per variant;
   - hits are cached (alias map, 30 days); a miss is cached for 90 s and ONLY when the source said "definitely not there";
     transient errors are never cached and get one automatic retry, then a Retry button;
   - at most 4 lookups run at once with a small start gap (RedGifs allows ~100 calls per hour per IP);
   - Hot-world only: nothing runs when csOK() is false (White edition or sealed Hot), the caller falls back to its old path. */
(function () {
    "use strict";
    var MAX_HANDLES = 24, PAR = 4, GAP_MS = 220, NEG_MS = 90000, ALIAS_TTL = 30 * 864e5, KEY = "thecap_cs_alias";

    function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function log() { try { console.info.apply(console, ["[creator-share]"].concat([].slice.call(arguments))); } catch (e) {} }
    function ok() { try { return typeof csOK === "function" ? !!csOK() : true; } catch (e) { return false; } }
    function norm(s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, ""); }

    /* ---------------------------------------------------------------- parsing */
    var IG_RESERVED = {}; ("reel reels p tv stories story explore accounts direct share s _u _n about legal privacy terms help developer directory web oauth challenge tags locations audio ar emails session login signup embed highlights live archive saved tagged channel igtv popular videos hashtag").split(" ").forEach(function (w) { IG_RESERVED[w] = 1; });
    var GEN_RESERVED = {}; ("home i search explore share intent hashtag status statuses settings login signup about help privacy terms messages notifications compose watch video videos photo photos user users u r c channels model pornstar add").split(" ").forEach(function (w) { GEN_RESERVED[w] = 1; });
    var URL_RE = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:instagram\.com|instagr\.am|tiktok\.com|twitter\.com|x\.com|onlyfans\.com|fansly\.com|reddit\.com|redgifs\.com)\/[^\s'"<>)\]]*/gi;

    function dec(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
    /* One URL -> {handle, platform} | {post:url} | null. Query string and fragment are dropped first (igsh, utm_source ...). */
    function parseUrl(u) {
        var m = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)*)([a-z0-9-]+\.[a-z]+)\/([^?#]*)/i.exec(u.replace(/^\s+|[\s.,;:!?]+$/g, ""));
        if (!m) return null;
        var host = m[2].toLowerCase(), segs = m[3].split("/").filter(Boolean).map(dec), s0 = (segs[0] || "").toLowerCase(), h;
        if (host === "instagram.com" || host === "instagr.am") {
            if (s0 === "_u" || s0 === "stories") { h = segs[1]; if (h && IG_RESERVED[h.toLowerCase()]) h = ""; }
            else if (s0 === "reel" || s0 === "reels" || s0 === "p" || s0 === "tv" || s0 === "share" || s0 === "s") return { post: u };
            else if (s0 && !IG_RESERVED[s0]) h = segs[0];
            return h && /^[A-Za-z0-9._]{1,30}$/.test(h) ? { handle: h, platform: "Instagram" } : null;
        }
        if (host === "tiktok.com") { h = /^@([A-Za-z0-9._]{2,40})$/.exec(segs[0] || ""); return h ? { handle: h[1], platform: "TikTok" } : null; }
        if (host === "x.com" || host === "twitter.com") { h = segs[0] || ""; return /^[A-Za-z0-9_]{1,15}$/.test(h) && !GEN_RESERVED[h.toLowerCase()] ? { handle: h, platform: "X" } : null; }
        if (host === "reddit.com") { return (s0 === "u" || s0 === "user") && /^[A-Za-z0-9_-]{2,40}$/.test(segs[1] || "") ? { handle: segs[1], platform: "Reddit" } : null; }
        if (host === "redgifs.com") { return s0 === "users" && /^[A-Za-z0-9._-]{2,60}$/.test(segs[1] || "") ? { handle: segs[1], platform: "RedGifs" } : null; }
        if (host === "onlyfans.com" || host === "fansly.com") { h = segs[0] || ""; return /^[A-Za-z0-9._-]{2,40}$/.test(h) && !GEN_RESERVED[h.toLowerCase()] ? { handle: h, platform: host === "fansly.com" ? "Fansly" : "OnlyFans" } : null; }
        return null;
    }
    /* Any text -> {handles:[{handle,platform}], posts:[url]} in the order written, de-duplicated, capped. Read line by line:
       URLs and @handles anywhere; a line that is just a name ("joafterdark", "joafterdark, layndare", "IG: name") is a name;
       a multi-word line is a name only when the text has no links at all (so "look at this" next to a link is ignored). */
    function parseText(text) {
        text = String(text || "");
        var out = [], seen = {}, posts = [], hasLinks = false;
        function add(h, plat) {
            h = String(h || "").trim().replace(/^@+/, "").replace(/\.+$/, "");   // a trailing "." is sentence punctuation; a trailing "_" or "-" is part of real names ("jinxx_")
            var k = norm(h); if (h.length < 2 || !k || seen[k] || out.length >= MAX_HANDLES) return; seen[k] = 1; out.push({ handle: h, platform: plat || "" });
        }
        function links(s) {
            var rest = s.replace(URL_RE, function (u) { hasLinks = true; var r = parseUrl(u); if (r && r.handle) add(r.handle, r.platform); else if (r && r.post) posts.push(r.post); return " "; });
            return rest.replace(/(^|[^A-Za-z0-9._])@([A-Za-z0-9._-]{2,40})/g, function (_m, _p, h) { hasLinks = true; add(h, "@"); return " "; });
        }
        var lines = text.split(/\r?\n/), rests = lines.map(links);
        rests.forEach(function (rest, i) {
            var consumed = rest.trim() !== lines[i].trim();                     // this line held a link / @handle: its leftover words are not names
            if (consumed) return;
            rest.split(/[,;|]+/).forEach(function (piece) {
                var t = piece.replace(/^\s*(?:instagram|insta|ig|handle|creator|user(?:name)?)\s*[:=-]\s*/i, "").trim();
                if (!t || t.length > 40) return;
                if (/^[A-Za-z0-9._-]{2,40}$/.test(t)) add(t, "");
                else if (!hasLinks && lines.filter(Boolean).length === 1 && !/[,;|]/.test(text) && /^[A-Za-z0-9._-]+(?: [A-Za-z0-9._-]+){1,2}$/.test(t) && !/[.!?]$/.test(t)) add(t.replace(/ +/g, "_"), "");
            });
        });
        return { handles: out, posts: posts };
    }
    /* "Does this input mean a creator?" (URL, @handle, or several names): the Stars box uses it to decide between a star search and this flow. */
    function looksLikeCreatorInput(text) {
        text = String(text || "").trim(); if (!text) return false;
        if (/(instagram\.com|instagr\.am|tiktok\.com\/@|redgifs\.com\/users|(^|\s)@[A-Za-z0-9._-]{2,})/i.test(text)) return true;
        return false;
    }
    /* Spelling variants of one handle, exact first. RedGifs names use letters, digits, _ and - (no dots). */
    function variants(handle) {
        var s = String(handle || "").trim().replace(/^@+/, "").toLowerCase().replace(/\s+/g, "_"), v = [], seen = {};
        function p(x, derived) { x = String(x || ""); if (derived) x = x.replace(/^[._-]+|[._-]+$/g, ""); if (/^[a-z0-9._-]{2,60}$/.test(x) && !seen[x]) { seen[x] = 1; v.push(x); } }
        p(s); p(s.replace(/\./g, "_"), 1); p(s.replace(/\./g, ""), 1); p(s.replace(/\./g, "-"), 1); p(s.replace(/[._]/g, ""), 1); p(s.replace(/[._]/g, "-"), 1); p(s.replace(/-/g, "_"), 1); p(s.replace(/[._-]/g, ""), 1);
        var c = s.replace(/[._-]/g, ""); if (/official$/.test(c) && c.length > 10) p(c.replace(/official$/, ""), 1);
        return v.slice(0, 6);
    }

    /* ---------------------------------------------------------------- caches */
    var neg = {};                                         // key -> until (ms): ONLY definitive misses
    function aliasAll() { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } }
    function aliasGet(k) { var a = aliasAll()[k]; return a && Date.now() - a.t < ALIAS_TTL ? a : null; }
    function aliasPut(k, name, display) {
        try { var a = aliasAll(), ks = Object.keys(a); if (ks.length > 300) { ks.sort(function (x, y) { return a[x].t - a[y].t; }).slice(0, 60).forEach(function (x) { delete a[x]; }); } a[k] = { n: name, d: display || "", t: Date.now() }; localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) {}
    }

    /* ---------------------------------------------------------------- lookup */
    var nativeOk = null;                                  // null = unknown, true = creator_resolve answered with rv:1, false = not available
    function withTimeout(p, ms) { return new Promise(function (res) { var t = setTimeout(function () { res(null); }, ms); Promise.resolve(p).then(function (v) { clearTimeout(t); res(v); }, function () { clearTimeout(t); res(null); }); }); }
    /* -> {state:"found"|"notfound"|"error", name, display, clips, suggestions:[{name,display,clips}], retryIn} */
    async function lookup(handle, force) {
        var key = norm(handle), vs = variants(handle), t0 = Date.now();
        if (!force) {
            var a = aliasGet(key); if (a) return { state: "found", name: a.n, display: a.d, clips: 0, suggestions: [], via: "alias" };
            if ((neg[key] || 0) > Date.now()) return { state: "notfound", suggestions: [], via: "neg-cache" };
        } else delete neg[key];
        if (!vs.length) return { state: "notfound", suggestions: [] };
        var sugg = [], anyAnswer = false, liveAnswer = false, retryIn = 0;
        if (nativeOk !== false && typeof callApi === "function") {
            var r = await withTimeout(callApi("creator_resolve", handle, vs, !!force), 25000);
            if (r && r.rv === 1) {
                nativeOk = true;
                var f = (r.found || []).filter(function (x) { return x && x.name; });
                var ex = f.filter(function (x) { return x.exact; })[0];
                log("resolve", handle, "->", ex ? ex.name : (f.length + " suggestions"), "via", ex && ex.via, "definitive=" + !!r.definitive, (Date.now() - t0) + "ms");
                if (ex) { aliasPut(key, ex.name, ex.display); return { state: "found", name: ex.name, display: ex.display || "", clips: ex.clips || 0, suggestions: [], via: ex.via }; }
                sugg = f.slice(0, 5);
                if (r.definitive) { neg[key] = Date.now() + NEG_MS; return { state: "notfound", suggestions: sugg }; }
                return { state: "error", suggestions: sugg, retryIn: r.retry_in || 0 };
            }
            if (r && r.ok === false && r.reason === "locked") return { state: "error", suggestions: [], locked: true };
            if (r == null) { /* timeout or no answer: keep nativeOk unknown, fall through to the old path once */ } else nativeOk = false;
        }
        for (var i = 0; i < vs.length; i++) {              // fallback: the creator's clips under each spelling
            var c = await withTimeout(callApi("clip_creator", vs[i], 1, []), 20000);
            if (c && c.ok) {
                anyAnswer = true; if (c.source === "live" || c.source === "mixed" || c.live === true) liveAnswer = true;
                if (c.items && c.items.length) { var nm = c.name || vs[i]; log("resolve(clip_creator)", handle, "->", nm, (Date.now() - t0) + "ms"); aliasPut(key, nm, ""); return { state: "found", name: nm, display: "", clips: c.total || c.items.length, suggestions: [], via: "clips" }; }
            }
        }
        // clip_creator answers source:"repo" with no clips both for "no such creator" (RedGifs 404) and for "RedGifs/repo unreachable right now",
        // so only an answer that came from the LIVE source counts as "not found"; anything else is "could not confirm" (retryable, never cached).
        return { state: liveAnswer ? "notfound" : "error", suggestions: sugg, retryIn: retryIn };
    }

    /* ---------------------------------------------------------------- session + UI */
    var S = null;                                          // {rows:[], order:[], running:0, lastStart:0, el, single:bool}
    function css() {
        if (document.getElementById("csShareCss")) return;
        var st = document.createElement("style"); st.id = "csShareCss";
        st.textContent = ".cs-share{position:fixed;inset:0;z-index:3850;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.55)}" +
            ".cs-share.cs-slim{background:transparent;pointer-events:none}.cs-share.cs-slim .cs-sh-card{pointer-events:auto}" +
            ".cs-sh-card{width:100%;max-width:560px;max-height:78vh;overflow-y:auto;box-sizing:border-box;background:var(--hs-bg,#111);color:var(--hs-ink,#fff);border-radius:18px 18px 0 0;padding:14px 14px calc(14px + var(--safe-b,env(safe-area-inset-bottom,0px)));box-shadow:0 -8px 30px rgba(0,0,0,.45)}" +
            ".cs-share.cs-slim .cs-sh-card{border-radius:16px;margin-bottom:calc(76px + var(--safe-b,env(safe-area-inset-bottom,0px)));width:calc(100% - 24px)}" +
            ".cs-sh-head{display:flex;align-items:center;gap:8px}.cs-sh-t{flex:1;font-weight:700;font-size:16px}.cs-sh-x{background:none;border:0;color:inherit;padding:6px;opacity:.8}" +
            ".cs-sh-sub{opacity:.7;font-size:13px;margin:2px 0 8px}.cs-row{display:flex;align-items:center;gap:10px;padding:9px 4px;border-top:1px solid rgba(127,127,127,.18)}.cs-row:first-of-type{border-top:0}" +
            ".cs-av{flex:0 0 38px;height:38px;border-radius:50%;background:linear-gradient(135deg,#b0246e,#ff5db1);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700}" +
            ".cs-tx{flex:1;min-width:0}.cs-nm{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cs-st{font-size:12.5px;opacity:.72}.cs-st.ok{opacity:1;color:#4cd964}.cs-st.bad{color:#ffb020;opacity:1}" +
            ".cs-dots{display:inline-block;animation:csPulse 1.1s infinite ease-in-out}@keyframes csPulse{0%,100%{opacity:.3}50%{opacity:1}}" +
            ".cs-btn{border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;border-radius:999px;padding:6px 12px;font-size:13px}.cs-btn.pri{background:#ff5db1;border-color:#ff5db1;color:#fff;font-weight:600}" +
            ".cs-sug{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.cs-foot{display:flex;gap:8px;justify-content:flex-end;margin-top:10px}.cs-open{cursor:pointer}" +
            "@media (prefers-reduced-motion:reduce){.cs-dots{animation:none}}";
        document.head.appendChild(st);
    }
    function ensureEl() {
        css();
        if (S.el && S.el.isConnected) return S.el;
        var el = document.createElement("div"); el.id = "csShare"; el.className = "cs-share";
        el.innerHTML = '<div class="cs-sh-card" role="dialog" aria-label="Creators from your share"></div>';
        el.addEventListener("click", function (e) { if (e.target === el && !el.classList.contains("cs-slim")) closeSession(); });
        document.body.appendChild(el); S.el = el; return el;
    }
    function closeSession() { if (S && S.el) { try { S.el.remove(); } catch (e) {} } S = null; }
    function counts() { var f = 0, d = 0; S.rows.forEach(function (r) { if (r.state === "found") f++; if (r.state === "found" || r.state === "notfound") d++; }); return { found: f, done: d, total: S.rows.length }; }
    function render() {
        if (!S) return;
        var el = ensureEl(), card = el.querySelector(".cs-sh-card"), n = counts(), single = S.rows.length <= 1;
        el.classList.toggle("cs-slim", single && !S.rows.some(function (r) { return r.state === "notfound" || r.state === "error"; }));
        var allDone = !S.rows.some(function (r) { return r.state === "queued" || r.state === "searching"; });
        var title = single ? "Opening creator" : (allDone ? "Found " + n.found + " of " + n.total : "Finding creators");
        var sub = single ? "" : (allDone ? (n.found ? "Tap a creator to open their page" : "Nothing found yet - try Retry") : "Found " + n.found + " of " + n.total + " so far");
        var rows = S.rows.map(function (r, i) {
            var nm = r.state === "found" ? (r.display || r.name) : "@" + r.handle;
            var st = "", acts = "";
            if (r.state === "queued" || r.state === "searching") st = '<span class="cs-st">Searching<span class="cs-dots">...</span></span>';
            else if (r.state === "found") {
                st = '<span class="cs-st ok">' + (r.name !== r.handle.toLowerCase() ? "Found as @" + esc(r.name) : "Found") + (r.clips ? " - " + r.clips + " clips" : "") + "</span>";
                acts = typeof followStarBtn === "function" ? followStarBtn(r.name, "creator", "pf-sm", 17) : "";
            } else if (r.state === "notfound") {
                st = '<span class="cs-st bad">Not found yet</span>';
                acts = '<button class="cs-btn" data-a="retry" data-i="' + i + '">Retry</button><button class="cs-btn" data-a="kw" data-i="' + i + '">Search clips</button>';
            } else { st = '<span class="cs-st bad">Could not confirm yet</span>'; acts = '<button class="cs-btn pri" data-a="retry" data-i="' + i + '">Retry</button><button class="cs-btn" data-a="kw" data-i="' + i + '">Search clips</button>'; }
            var sug = (r.state === "notfound" || r.state === "error") && r.suggestions && r.suggestions.length ?
                '<div class="cs-sug">' + r.suggestions.map(function (s) { return '<button class="cs-btn" data-a="sug" data-i="' + i + '" data-n="' + esc(s.name) + '">' + esc("@" + s.name + (s.clips ? " (" + s.clips + ")" : "")) + "</button>"; }).join("") + "</div>" : "";
            return '<div class="cs-row' + (r.state === "found" ? " cs-open" : "") + '" data-i="' + i + '"><div class="cs-av">' + esc((nm.replace(/^@/, "").charAt(0) || "?").toUpperCase()) + '</div><div class="cs-tx"><div class="cs-nm">' + esc(nm) + "</div>" + st + sug + "</div>" + acts + "</div>";
        }).join("");
        var foundN = n.found, foot = "";
        if (!single && foundN > 1) foot = '<div class="cs-foot"><button class="cs-btn pri" data-a="all">Follow all ' + foundN + "</button></div>";
        card.innerHTML = '<div class="cs-sh-head"><span class="cs-sh-t">' + esc(title) + '</span><button class="cs-sh-x" data-a="close" aria-label="Close">' + (typeof iconClose === "function" ? iconClose(18) : "x") + "</button></div>" + (sub ? '<div class="cs-sh-sub">' + esc(sub) + "</div>" : "") + rows + foot;
        try { if (typeof wireFollowStars === "function") wireFollowStars(card); } catch (e) {}
        card.onclick = function (e) {
            var b = e.target.closest("[data-a]"), row = e.target.closest(".cs-row"), a = b && b.dataset.a, r = b && b.dataset.i != null ? S.rows[+b.dataset.i] : null;
            if (a === "close") { closeSession(); return; }
            if (a === "retry" && r) { r.state = "queued"; r.force = true; r.tries = 0; render(); pump(); return; }
            if (a === "kw" && r) { keywordSearch(r); return; }
            if (a === "sug" && r) { openProfile(b.dataset.n); return; }
            if (a === "all") { S.rows.forEach(function (x) { if (x.state === "found" && typeof personFollowed === "function" && !personFollowed(x.name)) personFollow(x.name, "creator"); }); try { followUiRefresh(); toast("Following " + counts().found + " creators"); } catch (e2) {} render(); return; }
            if (!b && row && S.rows[+row.dataset.i] && S.rows[+row.dataset.i].state === "found" && !e.target.closest(".pf-star")) openProfile(S.rows[+row.dataset.i].name);
        };
    }
    function openProfile(name) {
        var single = S && S.rows.length <= 1;
        if (single) closeSession();
        try { if (typeof exitHsImmersive === "function") exitHsImmersive(); } catch (e) {}
        try { openCreatorView(name); } catch (e) { log("openCreatorView failed", e && e.message); }
    }
    function keywordSearch(r) {
        var h = r.handle, spaced = h.replace(/[._-]+/g, " ").trim();
        closeSession();
        try { onSharedSearch({ _legacy: 1, username: h, name: spaced, queries: [spaced, h].filter(function (x, i, a) { return x && a.indexOf(x) === i; }) }); } catch (e) { try { toast("Could not start the search", true); } catch (e2) {} }
    }
    function pump() {
        if (!S) return;
        var s = S;
        while (s.running < PAR) {
            var r = s.rows.filter(function (x) { return x.state === "queued"; })[0]; if (!r) break;
            var wait = GAP_MS - (Date.now() - s.lastStart);
            if (wait > 0) { if (!s.timer) s.timer = setTimeout(function () { s.timer = 0; pump(); }, wait); break; }
            s.lastStart = Date.now(); s.running++; r.state = "searching"; run(s, r);
        }
        render();
    }
    async function run(s, r) {
        var res; try { res = await lookup(r.handle, r.force); } catch (e) { res = { state: "error", suggestions: [] }; }
        r.force = false; s.running--;
        if (S !== s) return;                                // session closed meanwhile
        r.tries = (r.tries || 0) + 1;
        if (res.state === "error" && r.tries < 2 && !res.locked) {   // one automatic retry (honours the server's wait, capped)
            r.state = "searching"; render();
            setTimeout(function () { if (S === s) { r.state = "queued"; pump(); } }, Math.min(8000, Math.max(2500, (res.retryIn || 0) * 1000)));
            pump(); return;
        }
        r.state = res.state; r.name = res.name || r.name; r.display = res.display || ""; r.clips = res.clips || 0; r.suggestions = res.suggestions || [];
        if (res.state === "found" && S.rows.length <= 1 && !S.opened) { S.opened = 1; openProfile(r.name); pump(); return; }
        pump();
    }
    /* Public: add handles to the (new or open) session. entries = [{handle, platform}] */
    function addEntries(entries) {
        if (!entries.length) return false;
        if (!S) S = { rows: [], running: 0, lastStart: 0, el: null, opened: 0 };
        var added = 0;
        entries.forEach(function (e) {
            var k = norm(e.handle); if (!k || S.rows.some(function (r) { return norm(r.handle) === k; }) || S.rows.length >= MAX_HANDLES) return;
            S.rows.push({ handle: String(e.handle).replace(/^@+/, ""), platform: e.platform || "", state: "queued", tries: 0, key: k, suggestions: [] }); added++;
        });
        if (S.rows.length > 1) S.opened = 1;               // several creators: never auto-jump into one of them
        log("intake", S.rows.map(function (r) { return r.handle; }).join(","), "new=" + added);
        pump(); return true;
    }
    /* payload: the native share event ({handles:[{handle,name,platform}], username, name, queries}) or a plain string. -> true when taken over. */
    var lastSig = "", lastAt = 0;
    function intake(p) {
        if (!ok()) return false;
        var entries = [];
        if (typeof p === "string") entries = parseText(p).handles;
        else if (p && p.v === 2) {                          // native 2.5.8+: raw handles resolved from every link, plus the raw text (typed @handles / bare names)
            var seen = {};
            (p.handles || []).concat(parseText(p.raw || "").handles).forEach(function (h) { var k = h && h.handle ? norm(h.handle) : ""; if (k && !seen[k]) { seen[k] = 1; entries.push({ handle: h.handle, platform: h.platform || "" }); } });
        } else if (p && typeof p === "object" && (p.username || p.name) && !p._legacy) entries = [{ handle: String(p.username || p.name).trim(), platform: p.platform || "" }];   // older native payload: username is the cleaned handle (spaces); variants() rebuilds the spellings
        entries = entries.filter(function (e) { return e.handle && e.handle.length >= 2; });
        if (!entries.length) return false;
        var sig = entries.map(function (e) { return norm(e.handle); }).join("|");   // Android can deliver one share twice (intent + replay): same handles within 4 s = one share
        if (sig === lastSig && Date.now() - lastAt < 4000) return true;
        lastSig = sig; lastAt = Date.now();
        try { if (typeof track === "function") track("share", entries[0].handle); } catch (e) {}
        return addEntries(entries);
    }
    /* "Reading your link..." placeholder shown by onSharedPending while the native side resolves the link. */
    var pendT = 0;
    function begin() {
        if (!ok()) return false;
        if (!S) S = { rows: [], running: 0, lastStart: 0, el: null, opened: 0 };
        if (!S.rows.length) { S.pending = 1; var el = ensureEl(); el.classList.add("cs-slim"); el.querySelector(".cs-sh-card").innerHTML = '<div class="cs-sh-head"><span class="cs-sh-t">Reading your link<span class="cs-dots">...</span></span></div>'; }
        clearTimeout(pendT); pendT = setTimeout(function () { if (S && !S.rows.length) fail(); }, 30000);
        return true;
    }
    function fail(p) {
        if (!ok()) return false;
        clearTimeout(pendT);
        // The native side could not name a creator (older builds: IG link redirects ate 12 s), but the failure carries the shared text:
        // the handle is usually right there in the link, so read it here instead of giving up.
        try { var raw = p && p.raw ? parseText(p.raw).handles : []; if (raw.length) { if (S && !S.rows.length && S.el) { try { S.el.remove(); } catch (e) {} S.el = null; } log("recovered from shared_fail:", raw.map(function (h) { return h.handle; }).join(",")); return intake({ handles: raw, v: 2, raw: "" }); } } catch (e) {}
        if (S && S.rows.length) return true;
        if (!S) S = { rows: [], running: 0, lastStart: 0, el: null, opened: 0 };
        var el = ensureEl(); el.classList.add("cs-slim");
        el.querySelector(".cs-sh-card").innerHTML = '<div class="cs-sh-head"><span class="cs-sh-t">Could not read that link</span><button class="cs-sh-x" data-a="close" aria-label="Close">' + (typeof iconClose === "function" ? iconClose(18) : "x") + '</button></div><div class="cs-sh-sub">Share the creator\'s profile link, or type their @handle in the Stars search box.</div>';
        el.querySelector(".cs-sh-card").onclick = function (e) { if (e.target.closest("[data-a=close]")) closeSession(); };
        el.classList.add("cs-slim");
        return true;
    }
    var W = typeof window !== "undefined" ? window : globalThis;
    W.csShare = { parseText: parseText, parseUrl: parseUrl, variants: variants, looksLikeCreatorInput: looksLikeCreatorInput, intake: intake, begin: begin, fail: fail, lookup: lookup, _state: function () { return S; }, close: closeSession, _alias: aliasAll };
    W.csShareIntake = intake; W.csShareBegin = begin; W.csShareFail = fail; W.csShareLooksCreatorInput = looksLikeCreatorInput;
    if (typeof module !== "undefined" && module.exports) module.exports = W.csShare;
})();
