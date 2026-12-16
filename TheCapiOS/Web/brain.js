/* THE CAP BRAIN: one taste brain for every device (phone + PC share this file and its data).

   Per tag and per creator it keeps two fading counts: hits (watched / Hot) and misses (quick skip / Cold).
     score = smoothed hit rate minus YOUR average hit rate, so it is always between -1 and 1 and recent taste can win.
   Signals follow short-video research: watched >= 50% of the clip = positive, gone in < 3 s = WEAK negative (skipped clips
   often resemble liked ones), Cold = strong negative; judged by share watched, not raw seconds (long clips are not favoured).
   Old evidence fades with a 10-day half-life using forward decay: stored numbers never change when read, so devices merge.
   Each device writes ONLY its own slot; merging keeps the newest copy of each slot, so nothing is lost or counted twice.
   Ranking draws from the uncertainty of each score (Thompson sampling), which explores new tags by itself.
   The scores are mirrored to the native key-value store ("brain_scores") where the phone and PC engines read them. */
(function (root) {
    "use strict";
    var DAY = 864e5, HL = 10 * DAY, EPOCH = Date.UTC(2026, 0, 1);
    var K = 2, CAP = 40, MAX_TAGS = 300, MAX_CREATORS = 150, MAX_DEV = 8;
    var STOP = { the: 1, a: 1, an: 1, and: 1, or: 1, of: 1, in: 1, on: 1, "for": 1, "with": 1, to: 1, porn: 1, video: 1, videos: 1, xxx: 1, hd: 1, sex: 1, http: 1, https: 1, www: 1, com: 1, mp4: 1, redgifs: 1 };
    var AI = /(^| )(ai|genai|deepfakes?|deepfaked)( |$)|ai generated|aigenerated|aiporn|midjourney|stable ?diffusion|deepfake/;

    var now = function () { return Date.now(); };
    var P = { v: 1, dev: {} }, me = "", cache = null, saveT = null;
    /* SESSION LAYER (in-memory, 20 min half-life): what you are into RIGHT NOW. Long-term taste is slow on purpose; this adapts inside a sitting
       (TikTok-style) so 2-3 Hots on a new tag already steer the next clips, then fades by itself so a one-off mood never rewrites your profile. */
    var SHL = 20 * 60 * 1000, SES = {}, SERVED = [];
    function sesAdd(tags, h, m) { var t = now(); tags.forEach(function (k) { var e = SES[k] || (SES[k] = [0, 0, t]), d = Math.pow(0.5, (t - e[2]) / SHL); e[0] = e[0] * d + h; e[1] = e[1] * d + m; e[2] = t; }); }
    function sesScore(k) { var e = SES[k]; if (!e) return 0; var d = Math.pow(0.5, (now() - e[2]) / SHL), h = e[0] * d, m = e[1] * d; return (h - m) / (h + m + 3); }
    /* SATIATION: tags in the last 24 served clips tire the next ones (the best feed is not 10 identical clips); decays as new clips are served */
    function fatigue(tags) { if (!tags.length || !SERVED.length) return 0; var n = 0; for (var i = 0; i < tags.length; i++) for (var j = 0; j < SERVED.length; j++) if (SERVED[j] === tags[i]) n++; return Math.min(0.3, 0.012 * n / tags.length); }

    function norm(s) { return String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(); }
    function tagList(c) {
        c = c || {};
        var raw = c.tags_csv ? String(c.tags_csv).split(",") : String(c.keywords || c.tags || "").split(/\s+/);
        var out = [], seen = {};
        for (var i = 0; i < raw.length && out.length < 8; i++) {
            var t = norm(raw[i]);
            if (t.length < 2 || t.length > 40 || STOP[t] || AI.test(t) || seen[t]) continue;
            seen[t] = 1; out.push(t);
        }
        return out;
    }
    function creatorOf(c) { var n = String((c && (c.creator || (c.sub ? "" : c.name))) || "").toLowerCase().trim(); return n === "null" ? "" : n; }

    /* ---------- evidence ---------- */
    function fw(t) { return Math.pow(2, (t - EPOCH) / HL); }
    function slot() { return P.dev[me] || (P.dev[me] = { at: 0, t: {}, c: {} }); }
    function put(kind, key, h, m, t) {
        if (!key) return;
        var s = slot(), map = s[kind], e = map[key] || (map[key] = [0, 0]), w = fw(t);
        e[0] += h * w; e[1] += m * w;
        var n = (e[0] + e[1]) / w;                       // cap how much old evidence can weigh, so taste can still move
        if (n > CAP) { e[0] *= CAP / n; e[1] *= CAP / n; }
        s.at = Math.max(s.at + 1, t); cache = null;
    }
    function totals() {
        var t = now(); if (cache && t - cache.at < 60000) return cache;
        var T = {}, C = {}, f = fw(t), H = 0, M = 0;
        Object.keys(P.dev).forEach(function (d) {
            [["t", T], ["c", C]].forEach(function (p) {
                var src = P.dev[d][p[0]] || {};
                Object.keys(src).forEach(function (k) { var e = p[1][k] || (p[1][k] = [0, 0]); e[0] += src[k][0] / f; e[1] += src[k][1] / f; });
            });
        });
        Object.keys(T).forEach(function (k) { H += T[k][0]; M += T[k][1]; });
        var prior = H + M > 0 ? H / (H + M) : 0.5;
        // prior capped at 0.6 (was 0.85): a Hot-only user's average hit rate sat at the ceiling, so every liked tag scored ~0.14 and they tied
        cache = { at: t, t: T, c: C, prior: Math.min(0.6, Math.max(0.2, prior)), n: Object.keys(T).length };
        return cache;
    }
    function gauss() { var u = 1 - Math.random(), v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
    function scoreOf(e, prior, sample) {
        if (!e && !sample) return 0;
        var a = (e ? e[0] : 0) + prior * K, b = (e ? e[1] : 0) + (1 - prior) * K, n = a + b, mean = a / n;
        if (sample) mean += gauss() * Math.sqrt(a * b / (n * n * (n + 1)));
        return Math.max(-1, Math.min(1, mean - prior));
    }
    function score(tag) { var T = totals(); return scoreOf(T.t[norm(tag)], T.prior, false); }
    /* creators are judged on their own record, not against your tag average: following one must count at once */
    function creatorScore(e) { return e ? (e[0] - e[1]) / (e[0] + e[1] + K) : 0; }
    function itemScore(item, draw) {
        var T = totals(), tags = tagList(item), s = 0;
        for (var i = 0; i < tags.length; i++) {
            var k = tags[i];
            if (draw) { if (!(k in draw)) draw[k] = scoreOf(T.t[k], T.prior, true); s += draw[k]; } else s += scoreOf(T.t[k], T.prior, false);
        }
        s = tags.length ? s / tags.length : 0;
        var cr = creatorOf(item); if (cr && T.c[cr]) s += 0.25 * creatorScore(T.c[cr]);   // 0.35 let one creator outweigh any tag
        if (tags.length) { var ss = 0; for (var q = 0; q < tags.length; q++) ss += sesScore(tags[q]); s += 0.5 * ss / tags.length; }   // right-now interest
        return s;
    }

    /* ---------- signals ---------- */
    function add(c, h, m, t, soft) {
        t = t || now();
        var tags = tagList(c), cr = creatorOf(c), T = soft && m > 0 ? totals() : null;
        // credit assignment: a Cold on a clip tagged "milf,anal" must not wipe a tag you already like, it is the least likely reason for the dislike
        tags.forEach(function (k) { put("t", k, h, T && scoreOf(T.t[k], T.prior, false) > 0.15 ? m * 0.35 : m, t); });
        put("c", cr, h, m, t);
        sesAdd(tags, h > 0 ? Math.min(h, 4) / 2 : 0, m > 0 ? Math.min(m, 6) / 2 : 0);
        // attention is zero-sum: liking new tags fades the HITS of the others (dislikes keep their memory), so a taste flip takes over in a few Hots, not weeks
        if (h > 0 && tags.length) { var tm = slot().t; Object.keys(tm).forEach(function (k) { if (tags.indexOf(k) < 0) tm[k][0] *= 0.985; }); }
        if (tags.length || cr) changed();
    }
    /* a finished view: ms on screen, len = clip length in seconds (0 = unknown); auto-scrolled views are not taste */
    function watch(c, ms, len, auto) {
        if (auto || !(ms >= 250)) return;
        var sec = ms / 1000, r = len > 0 ? sec / len : null;
        if (r != null ? r >= 0.5 : sec >= 10) add(c, r >= 1.5 ? 3 : r >= 0.9 ? 2 : 1.5, 0);
        else if (sec < 3) add(c, 0, 0.25);
        else add(c, 0, 0.1);
    }
    function signal(c, kind) {
        if (kind === "hot") add(c, 4, 0);
        else if (kind === "cold") add(c, 0, 6, 0, true);
        else if (kind === "share") add(c, 5, 0);
    }
    function event(type, label) {
        if (type === "follow_creator") add({ creator: label }, 5, 0);
        else if (type === "creator_open") add({ creator: label }, 1, 0);
        else if (type === "interest_add") add({ tags_csv: label }, 4, 0);
        else if (type === "interest_remove") add({ tags_csv: label }, 0, 4);
    }

    /* ---------- ordering: THE one ranker for the browse feed ---------- */
    function rank(items) {
        if (!items || items.length < 3 || totals().n < 1) return items || [];   // was n<3: a narrow-taste user got plain source order
        var draw = {};
        var arr = items.map(function (it, i) { var tg = tagList(it); return { it: it, i: i, s: itemScore(it, draw) - fatigue(tg), tags: tg, cr: creatorOf(it) }; });
        arr.sort(function (a, b) { return b.s - a.s || a.i - b.i; });
        var out = [];
        while (arr.length) {                              // variety: not the same creator within 4, not the same lead tag 3 in a row
            var pick = 0;
            for (var j = 0; j < Math.min(arr.length, 8); j++) {
                var x = arr[j], last = out.slice(-3);
                var sameCr = x.cr && last.some(function (y) { return y.cr === x.cr; });
                var sameTag = x.tags[0] && last.slice(-2).length === 2 && last.slice(-2).every(function (y) { return y.tags[0] === x.tags[0]; });
                if (!sameCr && !sameTag) { pick = j; break; }
            }
            out.push(arr.splice(pick, 1)[0]);
        }
        out.forEach(function (x) { x.tags.slice(0, 3).forEach(function (k) { SERVED.push(k); }); });   // remember what this batch served
        if (SERVED.length > 72) SERVED.splice(0, SERVED.length - 72);
        return out.map(function (x) { return x.it; });
    }
    /* strongest interests: liked more than average AND seen often enough to trust */
    function top(n) {
        var T = totals();
        return Object.keys(T.t).filter(function (k) { return T.t[k][0] >= 2; })
            .map(function (k) { return [k, scoreOf(T.t[k], T.prior, false) * Math.log(1 + T.t[k][0])]; })
            .filter(function (x) { return x[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; })
            .slice(0, n || 8).map(function (x) { return x[0]; });
    }
    function snapshot() {
        var T = totals(), s = {};
        Object.keys(T.t).map(function (k) { return [k, scoreOf(T.t[k], T.prior, false), T.t[k][0] + T.t[k][1]]; })
            .sort(function (a, b) { return Math.abs(b[1]) * b[2] - Math.abs(a[1]) * a[2]; }).slice(0, 250)
            .forEach(function (x) { s[x[0]] = Math.round(x[1] * 1000) / 1000; });
        return { v: 1, at: now(), top: top(8), s: s };
    }

    /* ---------- storage + sync ---------- */
    function prune() {
        var f = fw(now());
        Object.keys(P.dev).forEach(function (d) {
            [["t", MAX_TAGS], ["c", MAX_CREATORS]].forEach(function (p) {
                var m = P.dev[d][p[0]] || (P.dev[d][p[0]] = {}), ks = Object.keys(m);
                if (ks.length <= p[1]) return;
                ks.sort(function (a, b) { return (m[b][0] + m[b][1]) - (m[a][0] + m[a][1]); }).slice(p[1]).forEach(function (k) { delete m[k]; });
            });
            Object.keys(P.dev[d].t).forEach(function (k) { var e = P.dev[d].t[k]; if ((e[0] + e[1]) / f < 0.02) delete P.dev[d].t[k]; });
        });
        var ids = Object.keys(P.dev).filter(function (d) { return d !== me && d !== "seed"; });
        ids.sort(function (a, b) { return P.dev[b].at - P.dev[a].at; }).slice(MAX_DEV).forEach(function (d) { delete P.dev[d]; });
    }
    function kvGet(k) { try { if (root._kvGet) { var r = root._kvGet(k); if (r && r.supported) return r.value; } } catch (e) {} try { return root.localStorage.getItem("thecap_" + k); } catch (e) { return null; } }
    function kvSet(k, v) { try { if (root._kvSet && root._kvSet(k, v)) return; } catch (e) {} try { root.localStorage.setItem("thecap_" + k, v); } catch (e) {} }
    function save() {
        clearTimeout(saveT); saveT = null;
        try { prune(); kvSet("brain_v1", JSON.stringify(P)); kvSet("brain_scores", JSON.stringify(snapshot())); } catch (e) {}
    }
    function changed() {
        if (!saveT) saveT = setTimeout(save, 2500);
        try { if (root.Taste && root.Taste.touch) root.Taste.touch(); } catch (e) {}   // rides the taste profile's server mirror
    }
    function valid(s) { return s && typeof s === "object" && s.t && typeof s.t === "object" && typeof s.at === "number"; }
    function merge(remote) {
        if (!remote || !remote.dev) return false;
        var hit = false;
        Object.keys(remote.dev).forEach(function (d) {
            var r = remote.dev[d]; if (!valid(r)) return;
            if (!P.dev[d] || r.at > P.dev[d].at) { P.dev[d] = JSON.parse(JSON.stringify({ at: r.at, t: r.t, c: r.c || {} })); hit = true; }
        });
        if (hit) { cache = null; if (!saveT) saveT = setTimeout(save, 2500); }
        return hit;
    }
    /* once per account: carry over what the old phone brain knew (whole phrases) and the old web brain's dislikes */
    function seed(interests, negatives) {
        if (P.dev.seed || !((interests && interests.length) || negatives)) return false;
        var t = now(), s = { at: t, t: {}, c: {} }, w = fw(t);
        (interests || []).forEach(function (x) { var k = norm(x.tag); if (k && !STOP[k] && x.weight > 0.5) s.t[k] = [Math.min(12, 3 * Math.log(1 + x.weight) / Math.LN10) * w, 0.5 * w]; });
        Object.keys(negatives || {}).forEach(function (k) { var n = norm(k); if (!n || STOP[n]) return; var e = s.t[n] || (s.t[n] = [0, 0]); e[1] += Math.min(8, Math.abs(negatives[k].w || 0) / 2) * w; });
        if (!Object.keys(s.t).length) return false;
        P.dev.seed = s; cache = null; changed(); return true;
    }
    function load() {
        try { var s = kvGet("brain_v1"); if (s) { var o = JSON.parse(s); if (o && o.dev) P = o; } } catch (e) {}
        me = kvGet("brain_dev") || "";
        if (!me) { me = "d" + Math.random().toString(36).slice(2, 8) + (now() % 46656).toString(36); kvSet("brain_dev", me); }
        cache = null;
    }

    root.Brain = {
        watch: watch, signal: signal, event: event, rank: rank, top: top, score: score, itemScore: itemScore, tagList: tagList,
        snapshot: snapshot, merge: merge, seed: seed, save: save, _session: function () { return SES; }, _fatigue: fatigue,
        exportData: function () { return P; },
        size: function () { return totals().n; },
        _reset: function (id) { P = { v: 1, dev: {} }; if (id) me = id; cache = null; }
    };
    load();
    try { root.addEventListener("pagehide", save); root.document.addEventListener("visibilitychange", function () { if (root.document.hidden && saveT) save(); }); } catch (e) {}
})(typeof window !== "undefined" ? window : globalThis);
