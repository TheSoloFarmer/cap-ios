/* Library: titles that live on the OTHER device ("On your phone" on the PC, "On your PC" on the phone). The Library list
   only gets ONE compact row ("On your PC · 42 titles · Connected"); tapping it opens a full-screen panel (a sheet on PC)
   with a source switch (This phone | Your PC), a calm status chip, poster cards and a detail page (Play now, Get).
   Grouping/posters/entries come from link.js via window.CapLinkCore: nothing duplicated.
   LINKBROWSE rules (why this file looks the way it does):
     - the connection state has hysteresis (CONN): one failed ping or one failed manifest never flips the screen;
     - the grid is RECONCILED by stable key, never rebuilt (cards, posters, scroll and focus survive every refresh);
     - the sort is explicit and total (user choice is sticky, ties broken by key), so the order never shuffles;
     - the last known list stays visible and usable while reconnecting/offline; actions explain WHY in one line + Retry;
     - ONE self-scheduling refresher (backs off when the peer is unreachable, wakes on focus/visibility/online).
   Bridge calls: link_manifest, link_mine, link_stream, link_stream_stop, link_get, link_reconnect, resume_states.
   STREAM_SPEC.md. Inline SVG only; wording: "copy"/"download", never "torrent". */
(function () {
    "use strict";
    if (window.CapLinkLib) return;
    var C = function () { return window.CapLinkCore; };
    var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
    var LS_KEY = "thecap_peer_manifest", LS_SORT = "thecap_peer_sort";
    var L = { gen: 0, dev: {}, data: null, all: [], mode: "normal", open: false, busyPlay: false, sort: "az", detKey: "", stats: { gridBuilds: 0, cardsMade: 0, cardsRemoved: 0, refreshes: 0, manifestCalls: 0 } };
    try { var sv = localStorage.getItem(LS_SORT); if (sv === "az" || sv === "new" || sv === "cont") L.sort = sv; } catch (e) {}

    function fmtClock(ms) {
        var s = Math.max(0, Math.round((ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
        var p = function (n) { return (n < 10 ? "0" : "") + n; };
        return h ? h + ":" + p(m) + ":" + p(x) : m + ":" + p(x);
    }
    function agoText(ts) {
        if (!ts) return "earlier";
        var s = Math.max(0, Math.round((Date.now() - ts) / 1000));
        if (s < 90) return "a moment ago";
        if (s < 3600) return Math.round(s / 60) + " min ago";
        if (s < 86400) return Math.round(s / 3600) + " h ago";
        return Math.round(s / 86400) + " d ago";
    }
    function lsGet() { try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch (e) { return {}; } }
    function lsPut(pid, items) {
        try {
            var o = lsGet();
            var keep = items.slice().sort(function (a, b) { return (b.updated || 0) - (a.updated || 0) || (a.key < b.key ? -1 : 1); }).slice(0, 120).map(function (i) {
                return { key: i.key, kind: i.kind, name: i.name, size: i.size, media: i.media, year: i.year, poster: i.poster, done: true, updated: i.updated,
                    shelf: i.shelf, files: (i.files || []).slice(0, 60) };
            });
            o[pid] = { ts: Date.now(), items: keep };
            localStorage.setItem(LS_KEY, JSON.stringify(o));
        } catch (e) {}
    }
    function lsGetPeer(pid) { var e = lsGet()[pid]; return { items: (e && e.items) || [], ts: (e && e.ts) || 0 }; }

    /* Which peer items belong on the shelf being viewed. The peer tags each item shelf:"hot"|"study" (absent = normal).
       Strict partition: normal shows only untagged items, hot only hot, study only study. On the White edition / while the
       adult sections are hidden, hot items are shown NOWHERE (never leak into the normal shelf). */
    function shelfFilter(items, mode, adultHidden) {
        mode = mode === "hot" || mode === "study" ? mode : "normal";
        return (items || []).filter(function (x) {
            var s = x && x.shelf;
            if (s !== "hot" && s !== "study") s = "";
            if (s === "hot" && adultHidden) return false;
            if (mode === "hot") return s === "hot";
            if (mode === "study") return s === "study";
            return s === "";
        });
    }
    function adultHiddenNow() {
        var b = document.body;
        return !!(b && b.classList && (b.classList.contains("adult-hidden") || b.classList.contains("white-edition")));
    }
    function otherName() { var k = C(); return k && k.OTHER === "phone" ? "phone" : "PC"; }
    function selfName() { var k = C(); return k && k.SELF === "PC" ? "PC" : "phone"; }

    /* ---------- connection state with hysteresis ----------
       online -> reconnecting needs 2 failed observations AND 12 s without a success; reconnecting -> offline after 90 s;
       back to online on 2 successes (or 1 after a 6 s dwell). A flapping ping can therefore never flip the screen. */
    var CONN = {};
    function conn(pid) { return CONN[pid] || (CONN[pid] = { state: "online", fails: 0, oks: 0, lastOk: 0, since: 0, flipAt: 0, known: false }); }
    function setState(c, s) { if (c.state !== s) { c.state = s; c.flipAt = Date.now(); if (s !== "online") c.since = c.since || Date.now(); else c.since = 0; return true; } return false; }
    function observe(pid, ok) {
        var c = conn(pid), now = Date.now(), changed = false;
        if (ok) {
            c.fails = 0; c.oks++; c.lastOk = now;
            if (c.state !== "online" && (!c.known || c.oks >= 2 || now - c.flipAt > 6000)) changed = setState(c, "online");
        } else {
            c.oks = 0; c.fails++;
            if (!c.known) changed = setState(c, "reconnecting");
            else if (c.state === "online" && c.fails >= 2 && now - c.lastOk > 12000) changed = setState(c, "reconnecting");
            else if (c.state === "reconnecting" && now - c.since > 90000) changed = setState(c, "offline");
        }
        c.known = true;
        if (changed) { paintStatus(); paintRowSoon(); }
        return changed;
    }
    function devState(pid) { return conn(pid).state; }

    /* ---------- data ---------- */
    function itemsSig(items) { return items.map(function (i) { return i.key + ":" + (i.size || 0) + ":" + (i.shelf || "") + ":" + ((i.files || []).length); }).sort().join("|"); }
    function devFor(p) {
        var d = L.dev[p.id];
        if (!d) { var c = lsGetPeer(p.id); d = L.dev[p.id] = { peer: p, items: c.items, ts: c.ts, sig: itemsSig(c.items), fetching: false }; }
        d.peer = p; return d;
    }
    async function fetchPeer(d) {
        var k = C(); d.fetching = true; L.stats.manifestCalls++;
        try {
            var r = await k.api("link_manifest", d.peer.id);
            if (r && r.ok !== false && Array.isArray(r.items)) {
                observe(d.peer.id, true);
                var items = r.items.filter(function (x) { return x.done; }), sig = itemsSig(items);
                d.ts = Date.now();
                if (sig !== d.sig) { d.items = items; d.sig = sig; lsPut(d.peer.id, items); }   // timestamps alone never replace the list
                return true;
            }
            observe(d.peer.id, false); return false;
        } finally { d.fetching = false; }
    }
    /* force = the user asked (open / Retry): always try. Otherwise an offline peer is not hammered. */
    async function load(force) {
        var k = C(); if (!k) return null;
        if (!k.S.st) { try { await k.refreshStatus(); } catch (e) {} }
        var st = k.S.st; if (!st || !st.enabled) return null;
        var peers = (st.peers || []).filter(function (p) { return p.kind === k.OTHERKEY; });
        if (!peers.length) return null;
        var out = [], allOk = true;
        for (var i = 0; i < peers.length; i++) {
            var p = peers[i], d = devFor(p);
            if (force || devState(p.id) !== "offline" || p.online) { var ok = await fetchPeer(d); if (!ok) allOk = false; }
            else allOk = false;
            out.push(d);
        }
        var mine = await k.api("link_mine");
        return { devs: out, mine: (mine && mine.items) ? mine.items.filter(function (x) { return x.done; }) : [], allOk: allOk };
    }

    function cardsFor(dev, mineIx) {
        var k = C(), cards = k.buildCards(dev.items), out = [];
        cards.forEach(function (c) {
            var ents = c.entries.filter(function (e) { return !k.hasEntry(mineIx, e); });
            if (!ents.length) return;
            var cc = Object.assign({}, c, { entries: ents, size: ents.reduce(function (a, e) { return a + (e.size || 0); }, 0), _dev: dev });
            out.push(cc);
        });
        return out;
    }

    async function loadStates(cards) {
        var keys = [], seen = {};
        cards.forEach(function (c) { c.entries.forEach(function (e) { var f = window.CapMedia && CapMedia.fromEntry(e); if (f && !seen[f.key]) { seen[f.key] = 1; e._ck = f.key; keys.push(f.key); } else if (f) e._ck = f.key; }); });
        if (!keys.length) return {};
        var r = await C().api("resume_states", keys.slice(0, 600));
        return (r && r.states) || {};
    }
    /* Which entry "Continue" should play, and a label. Mirrors the Library's computeGroupRS. */
    function pickEntry(c, states) {
        var ents = c.kind === "ep" ? c.entries.slice().sort(function (a, b) { return (a.season - b.season) || (a.episode - b.episode); }) : c.entries.slice();
        if (c.kind !== "ep") {
            var e0 = ents[0], s0 = states[e0._ck];
            return { idx: 0, ents: ents, st: s0 && !s0.watched && s0.position > 0 ? s0 : null, entry: e0 };
        }
        var inProg = null;
        ents.forEach(function (e) { var s = states[e._ck]; if (!s) return; if (!s.watched && s.position > 0 && (!inProg || (s.ts || 0) > (states[inProg._ck].ts || 0))) inProg = e; });
        var cont = inProg || ents.filter(function (e) { var s = states[e._ck]; return !(s && s.watched); })[0] || ents[0];
        var st = states[cont._ck];
        return { idx: ents.indexOf(cont), ents: ents, st: st && !st.watched && st.position > 0 ? st : null, entry: cont };
    }
    function epTag(e) { return "S" + (e.season < 10 ? "0" : "") + e.season + "E" + (e.episode < 10 ? "0" : "") + e.episode; }
    function labelOf(c, e) { return c.kind === "ep" ? c.title + " " + epTag(e) : c.title + (c.year ? " (" + c.year + ")" : ""); }

    /* ---------- reasons (plain words, one line) ---------- */
    function reasonFor(pid) {
        var w = otherName(), s = devState(pid);
        if (s === "online") return "";
        if (s === "reconnecting") return "Reconnecting to your " + w + ". This usually takes a few seconds.";
        return "Your " + w + " is asleep, closed or on another Wi-Fi. Open The Cap on it and stay on the same Wi-Fi.";
    }

    /* ---------- play (stream over the link) ---------- */
    var ERR = {
        offline: function () { return reasonFor(firstPid()) || "Your " + otherName() + " is not reachable right now."; },
        not_found: function () { return "That file is no longer on your " + otherName() + "."; },
        busy: function () { return "Your " + otherName() + " is busy. Try again in a moment."; }
    };
    function firstPid() { var k = Object.keys(L.dev); return k[0] || ""; }
    function errText(r) {
        if (!r) return "Streaming is not available in this version. Update The Cap on both devices.";
        var e = String(r.error || "");
        if (ERR[e]) return ERR[e]();
        return e || "Could not start the stream.";
    }
    async function streamOne(peerId, c, e) {
        var f = window.CapMedia && CapMedia.fromEntry(e), rk = f ? f.key : "";
        var r = await C().api("link_stream", peerId, e.item.key, e.idx, rk);
        if (!r || r.ok === false || !r.url) return { err: r };
        return { r: r, rk: r.resumeKey || rk, e: e };
    }
    /* Play entry `e` (or the Continue entry) of card `c` from peer `peerId`. Builds a small playlist window so next/previous works. */
    async function playCard(peerId, c, e, btn) {
        var k = C(); if (!k || L.busyPlay) return;
        L.busyPlay = true;
        if (btn) { btn.classList.add("busy"); btn.setAttribute("aria-busy", "true"); }
        try {
            var states = await loadStates([c]);
            var pick = pickEntry(c, states), ents = pick.ents;
            var at = e ? ents.indexOf(e) : pick.idx;
            if (at < 0) at = 0;
            var lo = Math.max(0, at - 1), hi = Math.min(ents.length, at + 4), want = [];
            for (var i = lo; i < hi; i++) want.push(ents[i]);
            var res = await Promise.all(want.map(function (x) { return streamOne(peerId, c, x); }));
            var cur = res[at - lo];
            if (!cur || cur.err) { note(errText(cur && cur.err), true); return; }
            var list = [], index = 0;
            res.forEach(function (x, j) {
                if (!x || x.err) return;
                if (j === at - lo) index = list.length;
                list.push({ url: x.r.url, title: labelOf(c, x.e), ext: x.r.ext || "", resumeKey: x.rk });
            });
            var sm = { q: c.title, year: c.year || "", media: c.kind === "ep" ? "tv" : "movie" };
            if (c.kind === "ep") sm.season = cur.e.season, sm.episode = cur.e.episode;
            if (window.CapLink && window.CapLink.close) { try { window.CapLink.close(); } catch (x) {} }
            var opts = { ext: cur.r.ext || "", resumeKey: cur.rk, playlist: list.length > 1 ? list : null, index: index, subMeta: sm };
            if (typeof window.playNative === "function") window.playNative(cur.r.url, labelOf(c, cur.e), opts);
            else k.api("play_native", cur.r.url, labelOf(c, cur.e), opts.ext, cur.rk, list.length > 1 ? JSON.stringify(list) : "", index, JSON.stringify(sm));
        } catch (x) { note("Could not start the stream.", true); }
        finally { L.busyPlay = false; if (btn) { btn.classList.remove("busy"); btn.removeAttribute("aria-busy"); } }
    }
    async function getCard(peerId, c, btn, only) {
        var k = C(); if (btn) btn.classList.add("busy");
        var ents = only ? [only] : c.entries;
        var plan = k.planOf(ents), bad = 0;
        for (var i = 0; i < plan.length; i++) {
            var p = plan[i];
            var r = p.only ? await k.api("link_get", peerId, p.key, p.only) : await k.api("link_get", peerId, p.key);
            if (!r || r.ok === false) { bad++; note(errText(r && r.error ? r : { error: (r && r.error) || "offline" }), true); }
        }
        if (plan.length - bad > 0) {
            k.say("Getting " + (ents.length > 1 ? ents.length + " episodes" : "1 item") + " from your " + k.OTHER + ". Progress shows on the card and in Transfers.");
            paintXferSoon();
        }
        if (btn) btn.classList.remove("busy");
    }

    /* ---------- one-line note with Retry (never a dead button) ---------- */
    var NT = null, ntT = null;
    function note(msg, retry) {
        if (!P) { var k = C(); if (k) k.say(msg, true); return; }
        if (!NT) {
            NT = document.createElement("div"); NT.className = "cl-lnote"; NT.setAttribute("role", "status");
            NT.innerHTML = '<span class="cl-lnote-t"></span><button type="button" class="btn small cl-lnote-r">Retry</button>';
            NT.querySelector(".cl-lnote-r").onclick = function () { hideNote(); retryNow(); };
            P.el.appendChild(NT);
        }
        NT.querySelector(".cl-lnote-t").textContent = msg;
        NT.querySelector(".cl-lnote-r").hidden = !retry;
        NT.classList.add("show"); clearTimeout(ntT); ntT = setTimeout(hideNote, 9000);
    }
    function hideNote() { if (NT) NT.classList.remove("show"); }

    /* ---------- transfers in place (progress ticks never rebuild anything) ---------- */
    function xferOf(c) {
        var k = C(), best = null;
        if (!k || !k.S.tx) return null;
        var keys = {}; c.entries.forEach(function (e) { keys[e.item.key] = 1; });
        k.S.tx.forEach(function (t) {
            if (t.dir !== "in" || !keys[t.key]) return;
            if (t.state === "running" || t.state === "queued") { if (!best || (t.done || 0) > (best.done || 0)) best = t; }
        });
        if (!best) return null;
        return best.total > 0 ? Math.min(99, Math.round((best.done || 0) / best.total * 100)) : 0;
    }
    var xfT = null;
    function paintXferSoon() { if (xfT) return; xfT = setTimeout(function () { xfT = null; patchAll(); }, 250); }

    /* ---------- cards ---------- */
    var els = new Map();                                     // key -> element (the keyed reconcile)
    var posterObs = null;
    function keyOf(c) { return c.gkey + "|" + c._dev.peer.id; }
    function hueOf(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }
    function initials(t) { var w = String(t).replace(/[^A-Za-z0-9 ]+/g, " ").trim().split(/\s+/).filter(Boolean); return ((w[0] || "?")[0] + ((w[1] || "")[0] || "")).toUpperCase(); }
    function isHotCard(c) { return c.entries.some(function (e) { return e.item && e.item.shelf === "hot"; }); }
    function cardView(c, pick) {
        var k = C(), meta = k.cardMeta(c), st = devState(c._dev.peer.id), xf = xferOf(c);
        var resume = "";
        if (pick && pick.st) resume = (c.kind === "ep" ? "Resume " + epTag(pick.entry) + " at " : "Resume at ") + fmtClock(pick.st.position);
        else if (pick && c.kind === "ep" && pick.idx > 0) resume = "Next: " + epTag(pick.entry);
        var pct = pick && pick.st && pick.st.duration ? Math.min(100, Math.round(pick.st.position / pick.st.duration * 100)) : 0;
        var line = xf != null ? "Getting it from your " + k.OTHER + " " + xf + "%" : (resume || meta[1]);
        return { meta0: meta[0], line: line, pct: pct, xf: xf, st: st, title: c.title };
    }
    function makeCard(c, pick) {
        var k = C(), w = k.kindWord(c._dev.peer.kind), hot = isHotCard(c);
        var badge = c.kind === "ep" ? (c.season === 0 ? "SPECIALS" : "SEASON " + c.season) : c.kind === "movie" ? "MOVIE" : "FILE";
        var el = document.createElement("div");
        el.className = "cl-card cl-rcard"; el.setAttribute("data-gk", c.gkey); el.setAttribute("data-dev", c._dev.peer.id); el._c = c;
        var ph = k.placeholderHtml(c);
        el.innerHTML = '<div class="cl-poster" data-open="1">' + ph + '<span class="cl-kind">' + badge + '</span>' +
            '<div class="cl-pstate"><span class="cl-chip cl-state">' + (c._dev.peer.kind === "pc" ? k.IC.pc(12) : k.IC.phone(12)) + '<span>On your ' + esc(k.OTHER) + '</span></span></div>' +
            '<div class="cl-rprog"><i></i></div></div>' +
            '<div class="cl-ctitle" data-open="1"></div><div class="cl-cmeta cl-m0"></div><div class="cl-cmeta cl-rres"></div>' +
            '<div class="cl-ract">' + (c.kind !== "other" ? '<button type="button" class="btn small primary cl-cact" data-play="1" aria-label="Play">' + k.IC.play(13) + '<span>Play</span></button>' : "") +
            '<button type="button" class="btn small cl-cact" data-get="1" aria-label="Get a copy">' + k.IC.get(13) + '<span>Get</span></button></div>';
        var phEl = el.querySelector(".cl-ph");
        if (hot) {                                              // Hot titles never go out to an artwork lookup: a private generated tile
            var hh = hueOf(c.title);
            phEl.classList.add("cl-ph-gen"); phEl.style.background = "linear-gradient(145deg,hsl(" + hh + ",38%,26%),hsl(" + ((hh + 50) % 360) + ",42%,14%))";
            var b = phEl.querySelector("b"); if (b) b.remove();
            phEl.insertAdjacentHTML("beforeend", '<b>' + esc(initials(c.title)) + '</b>');
        } else if (c.kind !== "other") {
            phEl.classList.add("cl-shim"); setTimeout(function () { if (phEl.isConnected) phEl.classList.remove("cl-shim"); }, 6000);
            if (posterObs) posterObs.observe(el.querySelector(".cl-poster"));
        }
        L.stats.cardsMade++;
        return el;
    }
    function patchCard(el, c, pick) {
        el._c = c;
        var v = cardView(c, pick), sig = v.meta0 + "\u0001" + v.line + "\u0001" + v.pct + "\u0001" + v.st + "\u0001" + v.title + "\u0001" + (v.xf == null ? "" : v.xf);
        if (el._sig === sig) return;
        el._sig = sig;
        var t = el.querySelector(".cl-ctitle"); if (t.textContent !== v.title) t.textContent = v.title;
        var m = el.querySelector(".cl-m0"); if (m.textContent !== v.meta0) m.textContent = v.meta0;
        var r = el.querySelector(".cl-rres"); if (r.textContent !== v.line) r.textContent = v.line;
        el.classList.toggle("off", v.st === "offline");
        el.classList.toggle("lag", v.st === "reconnecting");
        var bar = el.querySelector(".cl-rprog"), i = bar.firstElementChild, p = v.xf != null ? v.xf : v.pct;
        bar.style.display = p > 1 ? "" : "none"; i.style.transform = "scaleX(" + (p / 100) + ")";
        el.classList.toggle("xfer", v.xf != null);
        if (L.detKey === keyOf(c)) paintDetailProgress(c, v);
    }
    function patchAll() {
        if (!L.open) return;
        els.forEach(function (el) { if (el._c) patchCard(el, el._c, el._pick); });
    }
    function sortCards(all, picks) {
        var mode = L.sort;
        function newest(c) { var m = 0; c.entries.forEach(function (e) { m = Math.max(m, e.item.updated || 0); }); return m; }
        function inprog(c) { var p = picks[keyOf(c)]; return p && p.st ? (p.st.ts || 1) : 0; }
        var a = all.slice();
        a.sort(function (x, y) {
            var r = 0;
            if (mode === "new") r = newest(y) - newest(x);
            else if (mode === "cont") r = inprog(y) - inprog(x);
            if (r) return r;
            r = x.title.localeCompare(y.title, undefined, { sensitivity: "base" }) || ((x.season || 0) - (y.season || 0));
            if (r) return r;
            var kx = keyOf(x), ky = keyOf(y); return kx < ky ? -1 : kx > ky ? 1 : 0;      // total order: no ties, no shuffles
        });
        return a;
    }
    /* Keyed reconcile: create what is new, patch what changed, move only what is out of place, remove what is gone. */
    function reconcile(grid, sorted, picks) {
        var seen = {}, cur = grid.firstElementChild;
        sorted.forEach(function (c) {
            var key = keyOf(c), el = els.get(key);
            if (!el) { el = makeCard(c, picks[key]); els.set(key, el); }
            el._pick = picks[key];
            patchCard(el, c, picks[key]);
            seen[key] = 1;
            if (cur === el) cur = cur.nextElementSibling; else grid.insertBefore(el, cur);
        });
        els.forEach(function (el, key) { if (!seen[key]) { if (posterObs && el.firstElementChild) { try { posterObs.unobserve(el.firstElementChild); } catch (e) {} } el.remove(); els.delete(key); L.stats.cardsRemoved++; } });
    }

    /* ---------- the compact row in the Library list ---------- */
    var CHEV = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    var BACK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>';
    function anyState() {
        var d = L.data && L.data.devs && L.data.devs[0]; return d ? devState(d.peer.id) : "online";
    }
    function stateWord(s) { return s === "online" ? "Connected" : s === "reconnecting" ? "Reconnecting" : "Offline"; }
    function statusLine(n) { return n + (n === 1 ? " title" : " titles") + " · " + stateWord(anyState()); }
    var rowT = null;
    function paintRowSoon() { clearTimeout(rowT); rowT = setTimeout(function () { var list = document.getElementById("libList"); if (list && L.data) paintRow(list, L.data, L.all); }, 50); }
    function paintRow(list, data, all) {
        var row = document.getElementById("clLibRow");
        if (!all.length) { if (row) row.remove(); return; }
        var k = C(), s = anyState();
        if (!row) {
            row = document.createElement("button");
            row.type = "button"; row.id = "clLibRow"; row.className = "cl-lrow";
            row.onclick = openPanel;
        }
        var nm = data.devs[0] && data.devs[0].peer && data.devs[0].peer.name ? data.devs[0].peer.name : "";
        var sig = JSON.stringify([otherName(), all.length, s, nm]);
        if (row.dataset.sig !== sig) {
            row.dataset.sig = sig;
            row.classList.toggle("off", s === "offline");
            row.setAttribute("aria-label", "Your " + otherName() + ", " + statusLine(all.length));
            row.innerHTML = '<span class="cl-lrow-ic">' + (k.OTHERKEY === "pc" ? k.IC.pc(22) : k.IC.phone(22)) + '<span class="cl-lrow-led' + (s === "online" ? " on" : s === "reconnecting" ? " warn" : "") + '"></span></span>' +
                '<span class="cl-lrow-tx"><b>Your ' + esc(otherName()) + '</b><small>' + esc((nm ? nm + " · " : "") + statusLine(all.length)) + '</small></span>' +
                '<span class="cl-lrow-go">' + CHEV + '</span>';
        }
        var grid = list.querySelector(".lib-grid");
        if (grid) { try { row.style.setProperty("--cl-lrow-x", getComputedStyle(grid).paddingLeft || "16px"); } catch (e) {} }
        var noteEl = null;
        for (var n = list.firstElementChild; n; n = n.nextElementSibling) { if (n.classList.contains("lib-empty-inline")) { noteEl = n; break; } }
        if (noteEl) { if (row.parentNode !== list || row.nextElementSibling !== noteEl) list.insertBefore(row, noteEl); }
        else if (row.parentNode !== list || list.lastElementChild !== row) list.appendChild(row);
    }

    /* ---------- the full-screen panel (sheet on PC) ---------- */
    var P = null;
    var SORTS = [["az", "A to Z"], ["new", "Newest"], ["cont", "Continue"]];
    function ensurePanel() {
        if (P) return P;
        var k = C();
        var scrim = document.createElement("div"); scrim.className = "cl-lp-scrim"; scrim.hidden = true;
        var el = document.createElement("div"); el.className = "cl-lpanel" + (k && k.DESK ? " cl-lp-desk" : ""); el.hidden = true;
        el.setAttribute("role", "dialog");
        el.innerHTML = '<div class="cl-lp-head"><button type="button" class="lib-iconbtn cl-lp-back" aria-label="Back">' + BACK + '</button>' +
            '<div class="cl-lp-tt"><h2></h2><small></small></div>' +
            '<div class="cl-lseg" role="tablist" aria-label="Library source"><button type="button" role="tab" data-seg="here"></button><button type="button" role="tab" class="on" aria-selected="true" data-seg="there"></button></div></div>' +
            '<div class="cl-lp-body">' +
            '<div class="cl-lstat" role="status"><span class="cl-lled"></span><span class="cl-ltxt"></span><button type="button" class="btn small cl-lretry">Retry</button></div>' +
            '<div class="cl-lhelp"></div>' +
            '<div class="cl-lsortbar" hidden>' + SORTS.map(function (s) { return '<button type="button" class="cl-fchip" data-sort="' + s[0] + '">' + s[1] + '</button>'; }).join("") + '</div>' +
            '<div class="cl-grid cl-lgrid"></div><div class="cl-empty cl-lp-empty" hidden></div></div>' +
            '<div class="cl-ldet" hidden></div>';
        document.body.appendChild(scrim); document.body.appendChild(el);
        P = { scrim: scrim, el: el, body: el.querySelector(".cl-lp-body"), grid: el.querySelector(".cl-lgrid"), empty: el.querySelector(".cl-lp-empty"), det: el.querySelector(".cl-ldet"),
            stat: el.querySelector(".cl-lstat"), help: el.querySelector(".cl-lhelp"), sortbar: el.querySelector(".cl-lsortbar") };
        el.querySelector(".cl-lp-back").onclick = onBack;
        scrim.onclick = closePanel;
        el.querySelector('[data-seg="here"]').textContent = "This " + selfName();
        el.querySelector('[data-seg="there"]').textContent = "Your " + otherName();
        el.querySelector('[data-seg="here"]').onclick = closePanel;
        P.stat.querySelector(".cl-lretry").onclick = retryNow;
        P.sortbar.onclick = function (ev) {
            var b = ev.target.closest("[data-sort]"); if (!b) return;
            L.sort = b.getAttribute("data-sort"); try { localStorage.setItem(LS_SORT, L.sort); } catch (e) {}
            paintSort(); applyView();
        };
        P.grid.onclick = function (ev) {                          // one delegated handler: nothing to re-bind after any refresh
            var card = ev.target.closest(".cl-rcard"); if (!card) return;
            var c = card._c; if (!c) return;
            var pid = c._dev.peer.id;
            if (ev.target.closest("[data-play]")) { ev.stopPropagation(); actPlay(pid, c, null, ev.target.closest("[data-play]")); }
            else if (ev.target.closest("[data-get]")) { ev.stopPropagation(); actGet(pid, c, null, ev.target.closest("[data-get]")); }
            else openDetail(c);
        };
        if (typeof IntersectionObserver === "function") {
            posterObs = new IntersectionObserver(function (ents) {
                ents.forEach(function (en) {
                    if (!en.isIntersecting) return;
                    posterObs.unobserve(en.target);
                    var card = en.target.closest(".cl-rcard"), c = card && card._c; if (!c) return;
                    var k2 = C(); k2.wantPoster(c, function (hit) { if (card.isConnected) { k2.paintPoster(en.target, c, hit); var ph = en.target.querySelector(".cl-ph"); if (ph) ph.classList.remove("cl-shim"); } });
                });
            }, { root: P.body, rootMargin: "240px 0px" });
        }
        return P;
    }
    function paintSort() { if (!P) return; P.sortbar.querySelectorAll("[data-sort]").forEach(function (b) { var on = b.getAttribute("data-sort") === L.sort; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); }); }
    function setText(el, t) { if (el && el.textContent !== t) el.textContent = t; }
    function paintStatus() {
        if (!P) return;
        var d = L.data && L.data.devs && L.data.devs[0];
        var n = (L.all || []).length, s = d ? devState(d.peer.id) : "online", nm = d && d.peer.name ? d.peer.name : "Your " + otherName();
        setText(P.el.querySelector(".cl-lp-tt h2"), nm);
        setText(P.el.querySelector(".cl-lp-tt small"), d ? statusLine(n) : "");
        P.el.setAttribute("aria-label", "Your " + otherName());
        var txt = s === "online" ? "Connected. Play streams straight from your " + otherName() + "; Get saves a copy here."
            : s === "reconnecting" ? "Reconnecting to " + nm + ". Showing the list from " + agoText(d && d.ts) + "."
            : nm + " is offline. Showing the list from " + agoText(d && d.ts) + ".";
        setText(P.stat.querySelector(".cl-ltxt"), txt);
        P.stat.className = "cl-lstat " + s;
        P.stat.querySelector(".cl-lretry").hidden = s === "online";
        setText(P.help, s === "offline" ? reasonFor(d ? d.peer.id : "") : "");
        P.help.hidden = s !== "offline";
    }
    async function applyView() {
        if (!L.open || !P) return;
        var gen = ++L.gen, all = L.all || [];
        paintStatus(); paintSort();
        if (!L.data) { P.grid.hidden = true; P.sortbar.hidden = true; P.stat.hidden = true; P.empty.hidden = false; P.empty.textContent = "Your " + otherName() + " is not linked right now. Turn on Cap Link in Settings to pair it."; return; }
        P.stat.hidden = false;
        if (!all.length) { P.grid.hidden = true; P.sortbar.hidden = true; P.empty.hidden = false; P.empty.textContent = "Nothing new on your " + otherName() + " for this shelf. Titles you already have here are not listed twice."; reconcile(P.grid, [], {}); return; }
        P.empty.hidden = true; P.grid.hidden = false; P.sortbar.hidden = all.length < 6;
        var states = {}; try { states = await loadStates(all); } catch (e) {}
        if (gen !== L.gen || !P || !L.open) return;
        var picks = {}; all.forEach(function (c) { picks[keyOf(c)] = pickEntry(c, states); });
        var sorted = sortCards(all, picks);
        var sc = P.body.scrollTop;
        reconcile(P.grid, sorted, picks);
        if (P.body.scrollTop !== sc) P.body.scrollTop = sc;
        L.stats.gridBuilds++;
        if (L.detKey && !els.has(L.detKey)) closeDetail(true);
    }
    function onBack() { if (L.detKey) closeDetail(); else closePanel(); }
    function openPanel() {
        ensurePanel();
        L.open = true;
        P.scrim.hidden = false; P.el.hidden = false;
        requestAnimationFrame(function () { P.scrim.classList.add("show"); P.el.classList.add("show"); });
        applyView();                                                   // painted at once from the last known list
        refreshSection({ force: true });                               // then a fresh manifest, in place
    }
    function closePanel() {
        if (!L.open || !P) return;
        L.open = false; L.gen++; closeDetail(true); hideNote();
        P.scrim.classList.remove("show"); P.el.classList.remove("show");
        setTimeout(function () { if (!L.open) { P.scrim.hidden = true; P.el.hidden = true; } }, 240);
    }

    /* ---------- actions that always answer ---------- */
    function actPlay(pid, c, e, btn) {
        if (devState(pid) === "offline") { note(reasonFor(pid), true); return; }
        playCard(pid, c, e, btn);
    }
    function actGet(pid, c, e, btn) {
        if (devState(pid) === "offline") { note(reasonFor(pid), true); return; }
        getCard(pid, c, btn, e);
    }
    async function retryNow() {
        var k = C(), d = L.data && L.data.devs && L.data.devs[0];
        if (d) { try { await k.api("link_reconnect", d.peer.id); } catch (e) {} }
        sch.fails = 0;
        refreshSection({ force: true });
    }

    /* ---------- detail page (inside the panel: works for every shelf, never leaves the Hot seal) ---------- */
    var DIC = {
        play: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>',
        get: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12M6 11l6 6 6-6M5 20h14"/></svg>'
    };
    DIC.pcplay = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M10.5 7.5v5l4-2.5z"/></svg>';
    DIC.folder = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
    async function actRemote(pid, c, btn) {
        if (devState(pid) === "offline") { note(reasonFor(pid), true); return; }
        var k = C(), act = btn.getAttribute("data-dremote");
        var pick = (els.get(keyOf(c)) || {})._pick || pickEntry(c, {}), e = pick.entry || c.entries[0];
        btn.classList.add("busy");
        try {
            var r = await k.api("link_remote", pid, e.item.key, e.idx < 0 ? 0 : e.idx, act);
            if (r && r.ok) k.say(act === "play" ? "Playing on your PC" : "Opened on your PC");
            else note((r && r.error) || "Could not reach your PC.", true);
        } finally { btn.classList.remove("busy"); }
    }
    function openDetail(c) {
        var k = C(); ensurePanel();
        var key = keyOf(c), pid = c._dev.peer.id, pick = (els.get(key) || {})._pick || pickEntry(c, {});
        L.detKey = key;
        var meta = k.cardMeta(c), hot = isHotCard(c), hh = hueOf(c.title);
        var rows = c.entries.length > 1 || c.kind === "ep" ? c.entries.slice().sort(function (a, b) { return (a.season - b.season) || (a.episode - b.episode); }).map(function (e, i) {
            return '<div class="cl-ep" data-i="' + i + '"><div class="cl-epn"><b>' + (c.kind === "ep" ? e.episode : i + 1) + '</b></div><div class="cl-epm"><div class="cl-ept">' +
                esc(c.kind === "ep" ? "Episode " + e.episode : e.fname || c.title) + '</div><div class="cl-eps2">' + esc(k.fmtSize(e.size)) + '</div></div>' +
                '<button type="button" class="btn small primary cl-epbtn" data-eplay="' + i + '" aria-label="Play">' + k.IC.play(13) + '<span>Play</span></button>' +
                '<button type="button" class="btn small cl-epbtn" data-eget="' + i + '" aria-label="Get">' + k.IC.get(13) + '<span>Get</span></button></div>';
        }).join("") : "";
        var posterStyle = hot ? ' style="background:linear-gradient(145deg,hsl(' + hh + ',38%,26%),hsl(' + ((hh + 50) % 360) + ',42%,14%))"' : "";
        P.det.innerHTML = '<div class="cl-ldet-in"><div class="cl-dhead"><div class="cl-poster cl-dposter"' + posterStyle + '>' + (hot ? '<div class="cl-ph cl-ph-gen"><b>' + esc(initials(c.title)) + '</b></div>' : k.placeholderHtml(c)) + '</div>' +
            '<div class="cl-dinfo"><h3 class="cl-dt">' + esc(c.title) + (c.kind === "movie" && c.year ? ' <span>(' + esc(c.year) + ')</span>' : "") + '</h3>' +
            '<div class="cl-cmeta">' + esc(meta[0]) + '</div><div class="cl-cmeta">' + esc(meta[1]) + '</div>' +
            '<div class="cl-cmeta cl-rres cl-dres"></div><div class="cl-ldprog"><i></i></div></div></div>' +
            '<div class="cl-dwhy" hidden></div>' +
            '<div class="cl-dacts">' + (c.kind !== "other" ? '<button type="button" class="cl-dbig primary" data-dplay="1">' + DIC.play + '<span><b>Play now</b><small>Streams from your ' + esc(otherName()) + ', nothing is copied</small></span></button>' : "") +
            '<button type="button" class="cl-dbig" data-dget="1">' + DIC.get + '<span><b>Get from your ' + esc(otherName()) + '</b><small>Saves a copy on this ' + esc(selfName()) + '</small></span></button>' +
            (k.OTHERKEY === "pc" && c.kind !== "other" ? '<button type="button" class="cl-dbig" data-dremote="play">' + DIC.pcplay + '<span><b>Play on your PC</b><small>Starts it on the PC screen</small></span></button>' : "") +
            (k.OTHERKEY === "pc" ? '<button type="button" class="cl-dbig" data-dremote="folder">' + DIC.folder + '<span><b>Open folder on your PC</b><small>Shows the file in Explorer on the PC</small></span></button>' : "") + '</div>' +
            (rows ? '<div class="cl-eplist">' + rows + '</div>' : "") + '</div>';
        var hd = P.el.querySelector('.cl-lp-head'); P.det.style.top = (hd.offsetTop + hd.offsetHeight) + 'px';
        P.det.hidden = false; P.det.scrollTop = 0; requestAnimationFrame(function () { P.det.classList.add("show"); });
        var sorted = c.entries.slice().sort(function (a, b) { return (a.season - b.season) || (a.episode - b.episode); });
        P.det.onclick = function (ev) {
            var t;
            if ((t = ev.target.closest("[data-dplay]"))) actPlay(pid, c, null, t);
            else if ((t = ev.target.closest("[data-dget]"))) actGet(pid, c, null, t);
            else if ((t = ev.target.closest("[data-dremote]"))) actRemote(pid, c, t);
            else if ((t = ev.target.closest("[data-eplay]"))) actPlay(pid, c, sorted[+t.getAttribute("data-eplay")], t);
            else if ((t = ev.target.closest("[data-eget]"))) actGet(pid, c, sorted[+t.getAttribute("data-eget")], t);
        };
        if (!hot && c.kind !== "other") k.wantPoster(c, function (hit) { if (L.detKey === key) k.paintPoster(P.det.querySelector(".cl-dposter"), c, hit); });
        paintDetailProgress(c, cardView(c, pick));
    }
    function paintDetailProgress(c, v) {
        if (!P || P.det.hidden) return;
        var r = P.det.querySelector(".cl-dres"); if (r) setText(r, v.line === C().cardMeta(c)[1] ? "" : v.line);
        var b = P.det.querySelector(".cl-ldprog"); if (b) { var p = v.xf != null ? v.xf : v.pct; b.style.display = p > 1 ? "" : "none"; b.firstElementChild.style.transform = "scaleX(" + (p / 100) + ")"; }
        var w = P.det.querySelector(".cl-dwhy"); if (w) { var why = v.st === "online" ? "" : reasonFor(c._dev.peer.id); setText(w, why); w.hidden = !why; }
    }
    function closeDetail(quiet) {
        if (!P) return;
        L.detKey = ""; P.det.classList.remove("show");
        var d = P.det; setTimeout(function () { if (!L.detKey) { d.hidden = true; d.innerHTML = ""; } }, quiet ? 0 : 200);
    }

    /* ---------- refresh: ONE scheduler ---------- */
    var running = false, again = false, lastRun = 0;
    var sch = { t: null, fails: 0 };
    function active() { return L.open || libVisible() && !!document.getElementById("clLibRow"); }
    function schedule(ms) { clearTimeout(sch.t); sch.t = setTimeout(tick, ms); }
    async function tick() {
        if (document.hidden || !active()) { schedule(15000); return; }
        var ok = await refreshSection({});
        sch.fails = ok === false ? Math.min(sch.fails + 1, 3) : 0;
        schedule(30000 * Math.pow(2, sch.fails));                    // 30 s, then 60/120/240 s while the peer is unreachable
    }
    async function refreshSection(opts) {
        opts = opts || {};
        if (running) { again = again || opts.force; return; }
        if (!opts.force && Date.now() - lastRun < 3000) return;      // never faster than every 3 s
        running = true; lastRun = Date.now(); L.stats.refreshes++;
        var ok = true;
        try {
            var list = document.getElementById("libList");
            if (!list || !list.isConnected) return true;
            var mode = (typeof libMode !== "undefined") ? libMode : "normal";
            var data = await load(!!opts.force);
            if (!data) {
                var old = document.getElementById("clLibRow"); if (old) old.remove();
                L.data = null; L.all = [];
                if (L.open) applyView();
                return true;
            }
            ok = data.allOk;
            var hid = adultHiddenNow();
            var view = { devs: data.devs.map(function (d) { return Object.assign({}, d, { items: shelfFilter(d.items, mode, hid) }); }), mine: data.mine };
            /* The user may have switched shelf while we were loading: bail out (the next loadLibrary refreshes again). */
            if ((typeof libMode !== "undefined" ? libMode : "normal") !== mode) return true;
            var k = C(), mineIx = k.presence(data.mine), all = [];
            view.devs.forEach(function (d) { cardsFor(d, mineIx).forEach(function (c) { all.push(c); }); });
            L.data = view; L.all = all; L.mode = mode;
            paintRow(list, view, all);
            if (L.open) await applyView();
        } catch (e) {
        } finally {
            running = false;
            if (again) { again = false; setTimeout(function () { refreshSection({ force: true }); }, 50); }
        }
        return ok;
    }

    /* After every Library render (plain reassignment, no accessor tricks). */
    function wrapLoadLibrary() {
        var orig = window.loadLibrary;
        if (typeof orig !== "function" || orig.__capLinkLib) return false;
        var w = async function () {
            var r;
            try { r = await orig.apply(this, arguments); } finally { setTimeout(function () { refreshSection({ force: true }); }, 0); }
            return r;
        };
        w.__capLinkLib = true;
        window.loadLibrary = w;
        return true;
    }

    function libVisible() { if (L.open) return true; var v = document.getElementById("libList"); return !!(v && v.offsetParent !== null); }
    var evT = null;
    function onEvent(ev, p) {
        if (ev === "link_transfer" && p) {
            if (L.open || libVisible()) paintXferSoon();
            if (p.state === "done" && libVisible()) { clearTimeout(evT); evT = setTimeout(function () { refreshSection({ force: true }); }, 600); }
            return;
        }
        if (ev === "link_peer") {
            /* a peer event is only an observation: a quick "online" can help, an "offline" never flips the screen by itself */
            if (p && p.online && p.id && libVisible()) { observe(p.id, true); clearTimeout(evT); evT = setTimeout(function () { refreshSection({}); }, 1500); }
            return;
        }
        if (ev === "link_pair_result" && libVisible()) { clearTimeout(evT); evT = setTimeout(function () { refreshSection({ force: true }); }, 600); }
    }

    function wrapBack() {
        var orig = window.__thecap_back;
        if (typeof orig !== "function") return false;
        if (orig.__capLinkBack) return true;
        var w = function () {
            try {
                var F = window.CapLinkFront && window.CapLinkFront.state && window.CapLinkFront.state();
                if (F && F.open) { window.CapLinkFront.close(); return true; }
                if (window.CapLink && window.CapLink.isOpen && window.CapLink.isOpen()) { window.CapLink.close(); return true; }
                if (L.open) { onBack(); return true; }
            } catch (e) {}
            return orig.apply(this, arguments);
        };
        w.__capLinkBack = true;
        window.__thecap_back = w;
        return true;
    }

    window.CapLibLoad = function () { return refreshSection({ force: true }); };
    window.CapLinkLib = { shelfFilter: shelfFilter, playCard: playCard, getCard: getCard, refresh: refreshSection, onEvent: onEvent, fmtClock: fmtClock,
        openPanel: openPanel, closePanel: closePanel, isOpen: function () { return L.open; }, stats: L.stats, conn: conn, observe: observe, state: devState,
        order: function () { return Array.prototype.map.call(P ? P.grid.children : [], function (e) { return e.getAttribute("data-gk"); }); } };

    function boot() {
        var tries = 0, bt = 0;
        (function t() { if (wrapLoadLibrary()) return; if (tries++ < 40) setTimeout(t, 250); })();
        (function b() { if (wrapBack()) return; if (bt++ < 40) setTimeout(b, 250); })();
        window.addEventListener("keydown", function (e) {                           // capture on window: before the PC shell's Esc = Back
            if (e.key !== "Escape") return;
            var F = window.CapLinkFront && window.CapLinkFront.state && window.CapLinkFront.state();
            if (F && F.open) return;
            var done = false;
            if (window.CapLink && window.CapLink.isOpen && window.CapLink.isOpen()) { window.CapLink.close(); done = true; }
            else if (L.open) { onBack(); done = true; }
            if (done) { e.preventDefault(); e.stopImmediatePropagation(); }
        }, true);
        schedule(30000);
        /* wake up when the user comes back, the app regains focus or the network changes (no waiting for the next tick) */
        var wake = function () { if (!document.hidden && active()) { sch.fails = 0; refreshSection({}); schedule(30000); } };
        document.addEventListener("visibilitychange", wake);
        window.addEventListener("focus", wake);
        window.addEventListener("online", wake);
        /* every status poll is one more observation for the hysteresis; the row/panel only repaint when the STATE changes */
        var lastSig = null;
        (function sub() {
            if (!(window.CapLink && window.CapLink.on)) { setTimeout(sub, 500); return; }
            window.CapLink.on(function (ev, st) {
                if (ev !== "status" || !st) return;
                var k = C(); (st.peers || []).forEach(function (p) { if (k && p.kind === k.OTHERKEY && L.dev[p.id]) observe(p.id, !!p.online); });
                var sig = JSON.stringify([!!st.enabled, (st.peers || []).map(function (p) { return p.id; })]);
                if (lastSig !== null && sig !== lastSig && libVisible()) { clearTimeout(evT); evT = setTimeout(function () { refreshSection({ force: true }); }, 300); }
                lastSig = sig;
            });
        })();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
