/* CapSync: one platform-neutral sync layer used identically by the phone app and the PC app.
   Everything the user does (resume positions, Continue shelf, follows, interests, saved/want-to-read, book + manga
   positions, bookmarks, preferences) travels inside the signed-in user's own `taste` row, under the reserved key
   profile.__sync = { v:1, keys:{ "<store>/<item>": { v:<value>, t:<ms>, d:<deviceId>, x?:1 } } }.
   No new tables. taste.js's own profile fields are never touched (the native taste_get hides __sync, taste_put keeps it).
   Merge: every key is a register with a timestamp; deletes are tombstones (x:1); progress registers keep the furthest
   position when two stamps are within one minute; scalar prefs are last-writer-wins. See SYNC_INVENTORY.md.
   Part 1 (CORE) is pure and unit-tested with node; part 2 (BROWSER) wires it to the app's stores. */
(function (root) {
    "use strict";

    /* =========================== PART 1: CORE (pure) =========================== */
    var WINDOW_MS = 60000;                 // progress stamps within a minute: the furthest position wins
    var FUTURE_MS = 5 * 60000;             // a stamp further ahead than this (clock skew) is clamped to "now"
    var TOMB_TTL = 45 * 86400000;          // tombstones older than this are dropped
    var STORE_CAP = 500;                   // max live items kept per store in the bundle
    var BUNDLE_MAX = 700000;               // max serialized bytes of the bundle

    function hash(v) {
        var s = typeof v === "string" ? v : JSON.stringify(v === undefined ? null : v), h = 5381;
        for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
        return h.toString(36) + ":" + s.length;
    }
    function storeOf(key) { var i = key.indexOf("/"); return i < 0 ? key : key.slice(0, i); }
    function itemOf(key) { var i = key.indexOf("/"); return i < 0 ? "" : key.slice(i + 1); }
    function isLive(e) { return !!e && !e.x; }
    function rankOf(cfg, v) { try { return cfg && cfg.rank ? (Number(cfg.rank(v)) || 0) : 0; } catch (e) { return 0; } }
    function clamp(e, now) { if (e && e.t > now + FUTURE_MS) { var c = {}; for (var k in e) c[k] = e[k]; c.t = now; return c; } return e; }
    function sameVal(a, b) { if (!a || !b) return false; if (!!a.x !== !!b.x) return false; return a.x ? true : hash(a.v) === hash(b.v); }
    function sameEntry(a, b) { return !!a && !!b && a.t === b.t && sameVal(a, b); }
    function pickDet(a, b) {               // deterministic tie-break (symmetric)
        if (!!a.x !== !!b.x) return a.x ? b : a;              // equal stamps: a live value beats a delete
        var da = String(a.d || ""), db = String(b.d || "");
        if (da !== db) return da > db ? a : b;
        return hash(a.v) >= hash(b.v) ? a : b;
    }
    /* Merge two registers of one key. cfg = {type:"lww"|"progress", rank(v)}. Returns a or b (or a derived entry). */
    function mergeEntry(cfg, a, b, now) {
        a = clamp(a, now); b = clamp(b, now);
        if (!a) return b;
        if (!b) return a;
        if (sameEntry(a, b)) return a;
        if (cfg && cfg.type === "progress" && isLive(a) && isLive(b) && Math.abs(a.t - b.t) <= WINDOW_MS) {
            var ra = rankOf(cfg, a.v), rb = rankOf(cfg, b.v);
            var w = ra !== rb ? (ra > rb ? a : b) : pickDet(a, b);
            var mt = Math.max(a.t, b.t);
            return w.t === mt ? w : { v: w.v, t: mt, d: w.d };
        }
        if (a.t !== b.t) return a.t > b.t ? a : b;
        return pickDet(a, b);
    }
    function copyEntry(e) { var c = { v: e.v, t: e.t, d: e.d }; if (e.x) { c.x = 1; delete c.v; } if (e.lh !== undefined) c.lh = e.lh; return c; }

    /* Local scan -> register changes. reads = {store: {itemKey: value}|null}; o = {now, dev, baseline, cfgOf, stamp(key,v)}.
       State S = {keys:{key:entry}, shrink:{}}; entry.lh = hash of the local value we last wrote/saw ("x" once a delete is applied). */
    function detectLocal(S, reads, o) {
        var changed = [], seen = {}, known = {}, cand = {}, store;
        S.shrink = S.shrink || {};
        for (store in reads) {
            var flat = reads[store];
            if (!flat) continue;
            for (var ik in flat) {
                var k = store + "/" + ik, v = flat[ik];
                if (v === undefined) continue;
                seen[k] = 1;
                var e = S.keys[k], h = hash(v), st = o.stamp ? (o.stamp(k, v) || 0) : 0;
                if (!e || (e.x && e.lh === "x")) {
                    var t = (o.baseline && !e) ? (st || 1) : (st && st <= o.now ? st : o.now);
                    S.keys[k] = { v: v, t: t, d: o.dev, lh: h };
                    changed.push(k);
                } else if (e.lh !== undefined && e.lh !== "x" && e.lh !== h) {
                    var t2 = (st && st > e.t && st <= o.now) ? st : o.now;
                    S.keys[k] = { v: v, t: t2, d: o.dev, lh: h };
                    changed.push(k);
                }
                else if (e.lh === undefined && !e.x) {
                    // a remote value still waiting to be applied locally. The first local value we see is the old one (ph);
                    // if it later changes, the user edited it meanwhile: that edit is newer than the waiting remote value.
                    if (e.ph === undefined) e.ph = h;
                    else if (e.ph !== h) { S.keys[k] = { v: v, t: st && st <= o.now ? st : o.now, d: o.dev, lh: h }; changed.push(k); }
                }
            }
        }
        for (var k2 in S.keys) {
            var e2 = S.keys[k2], s2 = storeOf(k2);
            if (!reads[s2] || e2.x) continue;
            known[s2] = (known[s2] || 0) + 1;
            if (seen[k2] || e2.lh === undefined || e2.lh === "x") continue;
            var cfg = o.cfgOf(s2);
            if (cfg && cfg.noTomb) continue;            // prefs / reading positions are never erased by a vanished local value
            if (o.canDelete && !o.canDelete(k2)) continue;   // e.g. the book itself left this device: its bookmarks stay for the others
            (cand[s2] = cand[s2] || []).push(k2);
        }
        for (var s3 in cand) {
            var n = cand[s3].length;
            if (n > 8 && n > 0.5 * (known[s3] || 1) && S.shrink[s3] !== n) { S.shrink[s3] = n; continue; }   // mass vanish: confirm next scan
            S.shrink[s3] = 0;
            cand[s3].forEach(function (kk) { S.keys[kk] = { x: 1, t: o.now, d: o.dev, lh: "x" }; changed.push(kk); });
        }
        for (var s4 in S.shrink) if (!cand[s4]) S.shrink[s4] = 0;
        return changed;
    }

    /* Merge the remote bundle keys R into S. Returns {push:boolean}. Entries whose value changed get lh=undefined (to apply). */
    function mergeRemote(S, R, o) {
        var push = false, k, keys = {};
        for (k in S.keys) keys[k] = 1;
        for (k in R) keys[k] = 1;
        for (k in keys) {
            var a = S.keys[k], b = R[k];
            if (b && (typeof b !== "object" || typeof b.t !== "number")) { b = undefined; }
            var m = mergeEntry(o.cfgOf(storeOf(k)), a, b, o.now);
            if (!m) continue;
            if (!sameEntry(b, m)) push = true;
            if (a && sameEntry(a, m)) continue;
            var ne = { t: m.t, d: m.d };
            if (m.x) ne.x = 1; else ne.v = m.v;
            if (a && sameVal(a, m)) { if (a.lh !== undefined) ne.lh = a.lh; }   // same value, newer stamp: nothing to re-apply
            S.keys[k] = ne;
        }
        return { push: push };
    }

    /* Keys that still have to be written to the local stores. */
    function pendingKeys(S) {
        var out = [];
        for (var k in S.keys) if (S.keys[k].lh === undefined) out.push(k);
        return out;
    }

    /* Bundle to upload: no local-only fields, tombstone TTL, per-store cap, total byte cap. */
    function buildBundle(S, extra, o) {
        var keys = {}, byStore = {}, k;
        for (k in S.keys) {
            var e = S.keys[k];
            if (e.x && e.t < o.now - TOMB_TTL) continue;
            var c = { t: e.t, d: e.d };
            if (e.x) c.x = 1; else c.v = e.v;
            keys[k] = c;
            if (!e.x) (byStore[storeOf(k)] = byStore[storeOf(k)] || []).push(k);
        }
        for (var s in byStore) {
            var arr = byStore[s];
            if (arr.length > STORE_CAP) {
                arr.sort(function (x, y) { return keys[y].t - keys[x].t; });
                arr.slice(STORE_CAP).forEach(function (kk) { delete keys[kk]; });
            }
        }
        var b = {}; for (var ek in (extra || {})) b[ek] = extra[ek];
        b.v = 1; b.keys = keys;
        var size = JSON.stringify(b).length;
        if (size > BUNDLE_MAX) {                         // drop the oldest progress-like items until it fits
            var all = Object.keys(keys).filter(function (kk) { return !keys[kk].x; }).sort(function (x, y) { return keys[x].t - keys[y].t; });
            for (var i = 0; i < all.length && size > BUNDLE_MAX; i++) { size -= JSON.stringify(keys[all[i]]).length + all[i].length + 6; delete keys[all[i]]; }
        }
        return b;
    }

    var CORE = {
        WINDOW_MS: WINDOW_MS, FUTURE_MS: FUTURE_MS, TOMB_TTL: TOMB_TTL, STORE_CAP: STORE_CAP, BUNDLE_MAX: BUNDLE_MAX,
        hash: hash, storeOf: storeOf, itemOf: itemOf, mergeEntry: mergeEntry, detectLocal: detectLocal, mergeRemote: mergeRemote,
        pendingKeys: pendingKeys, buildBundle: buildBundle, copyEntry: copyEntry
    };
    if (typeof module !== "undefined" && module.exports) module.exports = CORE;
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (window.__capSyncLoaded) return;
    window.__capSyncLoaded = true;
    window.CapSyncCore = CORE;

    /* =========================== PART 2: BROWSER WIRING =========================== */
    var DESK = !!window.__CAP_DESKTOP;
    var LIVE_MS = 50000;                   // periodic pull while the app is visible
    var DEBOUNCE_MS = 7000;                // push this long after the last change
    var MIN_GAP_MS = 12000;                // never run two cycles closer than this
    var WATCH_RE = /^(thecap_)?(an_prog|an_saved|tube_prog|tube_saved|hen_prog|hen_saved|vid_prog|follow|hs_interests|vid_interests|manga_continue|book_cont_dismiss|bk_prog:|bk_marks:|bk_wishlist|study_saved|lang|read_theme|read_font|autoscroll|hs_preload|tut_v2)|^sort_/;

    function isWhite() { try { return typeof IS_WHITE !== "undefined" && IS_WHITE === true; } catch (e) { return false; } }
    function api(name) {
        var args = Array.prototype.slice.call(arguments, 1);
        try {
            var f = window.pywebview && window.pywebview.api && window.pywebview.api[name];
            if (!f) return Promise.resolve(null);
            return Promise.resolve(f.apply(null, args)).catch(function () { return null; });
        } catch (e) { return Promise.resolve(null); }
    }
    function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
    function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
    /* durable app key-value (native SharedPreferences / PC kv.json) with the same localStorage fallback the app uses */
    function kvR(k) {
        try { if (typeof _kvGet === "function") { var r = _kvGet(k); if (r && r.supported) { if (r.value != null) return r.value; } } } catch (e) {}
        return lsGet("thecap_" + k);
    }
    function kvW(k, v) {
        try { if (typeof _kvSet === "function") _kvSet(k, v); } catch (e) {}
        lsSet("thecap_" + k, v);
    }
    function kvJ(k, def) { var s = kvR(k); if (s == null || s === "") return def; try { return JSON.parse(s); } catch (e) { return undefined; } }
    function norm(s) { return String(s == null ? "" : s).toLowerCase().replace(/\.[a-z0-9]{2,4}$/, "").replace(/[^a-z0-9]+/g, " ").trim(); }

    /* ---- store definitions ----
       {name, cfg:{type,rank,noTomb}, adult, read():flat|null|Promise, apply(changes):[itemKeys applied] (changes[item] === undefined = delete),
        stamp(item,v):ms} */
    var STORES = [];
    function addStore(def) { STORES.push(def); return def; }
    function cfgOf(name) { for (var i = 0; i < STORES.length; i++) if (STORES[i].name === name) return STORES[i].cfg || { type: "lww" }; return { type: "lww" }; }

    function recTs(v) { return v && typeof v.ts === "number" ? v.ts : 0; }
    function kvMapStore(name, kvKey, opt) {
        opt = opt || {};
        return addStore({
            name: name, adult: !!opt.adult, cfg: opt.cfg || { type: "lww" }, refresh: opt.refresh || name,
            read: function () {
                var o = kvJ(kvKey, {});
                if (o === undefined || o === null) return null;
                if (typeof o !== "object" || Array.isArray(o)) return null;
                var flat = {};
                for (var k in o) { if (o[k] && typeof o[k] === "object" && (!opt.filter || opt.filter(o[k]))) flat[k] = o[k]; }
                return flat;
            },
            apply: function (ch) {
                var o = kvJ(kvKey, {}); if (!o || typeof o !== "object" || Array.isArray(o)) o = {};
                var done = [];
                for (var k in ch) { if (ch[k] === undefined) delete o[k]; else if (!opt.filter || opt.filter(ch[k])) o[k] = ch[k]; done.push(k); }
                kvW(kvKey, JSON.stringify(o));
                return done;
            },
            stamp: opt.stamp || function (k, v) { return recTs(v); }
        });
    }
    // D-fix: one record per identity, keeping the freshest (seen / ts); first occurrence keeps its slot. Idempotent.
    function dedupeList(a, itemKey) {
        var at = {}, out = [], dup = false;
        a.forEach(function (r) {
            var k = itemKey(r); if (!k) { out.push(r); return; }
            if (!(k in at)) { at[k] = out.length; out.push(r); return; }
            dup = true; var cur = out[at[k]], n = r && (+r.seen || +r.ts) || 0, o = cur && (+cur.seen || +cur.ts) || 0;
            if (n > o) out[at[k]] = r;
        });
        return dup ? out : a;
    }
    function kvListStore(name, kvKey, itemKey, opt) {   // array of records / strings in one kv key, identity from itemKey(rec)
        opt = opt || {};
        return addStore({
            name: name, adult: !!opt.adult, cfg: opt.cfg || { type: "lww" }, refresh: opt.refresh || name,
            read: function () {
                var a = opt.read ? opt.read() : kvJ(kvKey, []);
                if (a === undefined || a === null) return null;
                if (!Array.isArray(a)) return null;
                var flat = {};
                a.forEach(function (r) { var k = itemKey(r); if (k) flat[k] = r; });
                return flat;
            },
            apply: function (ch) {
                var a = opt.read ? opt.read() : kvJ(kvKey, []);
                if (!Array.isArray(a)) a = [];
                var done = [];
                for (var k in ch) {
                    // D-fix: the record's OWN identity picks its slot. An alias key (legacy "flw/name" carrying a creator record whose identity is "cr:name")
                    // never matched, so the record was pushed AGAIN every cycle (and stayed pending forever): the follow-list echo loop.
                    var id = k, own = ch[k] === undefined ? "" : itemKey(ch[k]); if (own) id = own;
                    var idx = -1; for (var i = 0; i < a.length; i++) if (itemKey(a[i]) === id) { idx = i; break; }
                    if (ch[k] === undefined) { if (idx >= 0) a.splice(idx, 1); }
                    else if (idx >= 0) { if (id === k) a[idx] = ch[k]; }   // an alias never overwrites the canonical record
                    else a.push(ch[k]);
                    done.push(k);
                }
                a = dedupeList(a, itemKey);
                if (opt.max && a.length > opt.max) a = a.slice(0, opt.max);
                (opt.write || function (arr) { kvW(kvKey, JSON.stringify(arr)); })(a);
                return done;
            },
            aliasOf: function (item, v) { var o = (v === undefined || v === null) ? "" : itemKey(v); return o && o !== item ? o : ""; },
            stamp: opt.stamp || function () { return 0; }
        });
    }

    // --- playback / continue shelves (web-owned) ---
    kvMapStore("anp", "an_prog", { cfg: { type: "progress", rank: function (v) { return (v && v.ep) || 0; } } });
    kvMapStore("ans", "an_saved");
    kvMapStore("tbp", "tube_prog");
    kvMapStore("tbs", "tube_saved");
    kvMapStore("hnp", "hen_prog", { adult: true });
    kvMapStore("hns", "hen_saved", { adult: true });
    kvMapStore("vdp", "vid_prog", { adult: true });
    // --- interests / follows (hot) ---
    function strStore(name, kvKey, max) {
        return kvListStore(name, kvKey, function (s) { return typeof s === "string" ? s.trim().toLowerCase() : ""; }, { adult: true, max: max });
    }
    strStore("hsi", "hs_interests", 4);
    strStore("vdi", "vid_interests", 6);
    // Identity: a STAR follow = its keywords; a CREATOR follow (Hot Scroll creator page, {kind:"creator",cr,kws,seen}) = "cr:<name>",
    // so a star and a creator with the same name are two different items and can never overwrite / convert each other.
    kvListStore("flw", "follow", function (c) {
        if (c && c.kind === "creator") { var n = String(c.cr || (c.kws && c.kws[0]) || "").trim().toLowerCase(); return n ? "cr:" + n : ""; }
        return c && c.kws && c.kws.length ? c.kws.map(function (x) { return String(x).toLowerCase(); }).sort().join("+") : ""; }, {
        adult: true, refresh: "follow",
        read: function () {
            var s = null;
            try { if (typeof _kvGet === "function") { var r = _kvGet("follow"); if (r && r.supported && r.value) s = r.value; } } catch (e) {}
            if (s == null) s = lsGet("thecap_follow");
            if (s == null) return [];
            try { var a = JSON.parse(s); return Array.isArray(a) ? a.filter(function (c) { return c && typeof c === "object" && c.kws && c.kws.length; }) : null; } catch (e) { return null; }
        },
        write: function (arr) { var j = JSON.stringify(arr); lsSet("thecap_follow", j); try { if (typeof _kvSet === "function") _kvSet("follow", j); } catch (e) {} try { window._followCache = null; } catch (e) {} }
    });
    kvListStore("sts", "study_saved", function (x) { return x && x.key ? String(x.key) : ""; }, {
        max: 500,
        read: function () { var s = lsGet("thecap_study_saved"); if (s == null) return []; try { var a = JSON.parse(s); return Array.isArray(a) ? a : null; } catch (e) { return null; } },
        write: function (arr) { var j = JSON.stringify(arr); lsSet("thecap_study_saved", j); try { api("kv_set", "thecap_study_saved", j); } catch (e) {} }
    });

    // --- books + manga (identity = normalised title, ids differ per device) ---
    function owned() { try { return (window.Books && Books._ownedCache) || null; } catch (e) { return null; } }
    function ckOf(b) { return norm((b && (b.title || b.name)) || ""); }
    function idByCk(ck) { var l = owned() || []; for (var i = 0; i < l.length; i++) if (l[i] && ckOf(l[i]) === ck) return l[i].id; return ""; }
    function ckById(id) { var l = owned() || []; for (var i = 0; i < l.length; i++) if (l[i] && l[i].id === id) return ckOf(l[i]); return ""; }
    var ownedAsked = false;
    function ensureOwned() { if (owned() === null && !ownedAsked) { ownedAsked = true; try { if (window.Books && Books.refreshOwned) Books.refreshOwned().then(function () { ownedAsked = false; schedule(2000); }, function () { ownedAsked = false; }); } catch (e) { ownedAsked = false; } } }

    addStore({
        name: "bkp", cfg: { type: "progress", noTomb: true, rank: function (v) { return (v && Number(v.fraction) || 0) * 1e6; } }, refresh: "books",
        read: function () {
            var l = owned(); if (l === null) { ensureOwned(); return null; }
            var flat = {};
            l.forEach(function (b) { if (!b) return; var ck = ckOf(b); if (!ck) return; var p = kvJ("bk_prog:" + b.id, null); if (p && typeof p === "object") flat[ck] = p; });
            return flat;
        },
        apply: function (ch) {
            var done = [];
            for (var ck in ch) {
                var id = idByCk(ck); if (!id) continue;
                if (ch[ck] === undefined) { continue; }       // reading position is never erased by a sync
                kvW("bk_prog:" + id, JSON.stringify(ch[ck])); done.push(ck);
            }
            return done;
        },
        stamp: function () { return 0; }
    });
    addStore({
        name: "bkm", cfg: { type: "lww" }, refresh: "books",
        canDelete: function (item) { return !!idByCk(item.slice(0, item.lastIndexOf("|"))); },
        read: function () {
            var l = owned(); if (l === null) { ensureOwned(); return null; }
            var flat = {};
            l.forEach(function (b) { if (!b) return; var ck = ckOf(b); if (!ck) return; var m = kvJ("bk_marks:" + b.id, []); if (Array.isArray(m)) m.forEach(function (x) { if (x && x.loc != null) flat[ck + "|" + x.loc] = { loc: x.loc, label: x.label || "" }; }); });
            return flat;
        },
        apply: function (ch) {
            var done = [], byId = {};
            for (var k in ch) {
                var bar = k.lastIndexOf("|"); var ck = k.slice(0, bar), loc = k.slice(bar + 1);
                var id = idByCk(ck); if (!id) continue;
                var arr = byId[id] || (byId[id] = kvJ("bk_marks:" + id, []));
                if (!Array.isArray(arr)) arr = byId[id] = [];
                var idx = -1; for (var i = 0; i < arr.length; i++) if (String(arr[i].loc) === loc) { idx = i; break; }
                if (ch[k] === undefined) { if (idx >= 0) arr.splice(idx, 1); }
                else if (idx < 0) arr.push({ loc: ch[k].loc, label: ch[k].label }); else arr[idx] = { loc: ch[k].loc, label: ch[k].label };
                done.push(k);
            }
            for (var bid in byId) kvW("bk_marks:" + bid, JSON.stringify(byId[bid]));
            return done;
        }
    });
    addStore({
        name: "bkd", cfg: { type: "lww" }, refresh: "books",
        canDelete: function (item) { return !!idByCk(item); },
        read: function () {
            var l = owned(); if (l === null) { ensureOwned(); return null; }
            var o = kvJ("book_cont_dismiss", {}); if (!o || typeof o !== "object") return null;
            var flat = {}; for (var id in o) { var ck = ckById(id); if (ck) flat[ck] = o[id]; } return flat;
        },
        apply: function (ch) {
            var o = kvJ("book_cont_dismiss", {}); if (!o || typeof o !== "object") o = {};
            var done = [];
            for (var ck in ch) { var id = idByCk(ck); if (!id) continue; if (ch[ck] === undefined) delete o[id]; else o[id] = ch[ck]; done.push(ck); }
            kvW("book_cont_dismiss", JSON.stringify(o)); return done;
        },
        stamp: function (k, v) { return typeof v === "number" ? v : 0; }
    });
    addStore({
        name: "mgc", cfg: { type: "lww" }, refresh: "books",
        read: function () {
            var l = owned(); if (l === null) { ensureOwned(); return null; }
            var o = kvJ("manga_continue", {}); if (!o || typeof o !== "object") return null;
            var flat = {};
            for (var k in o) { var r = o[k]; if (!r || typeof r !== "object") continue; if (isWhite() && r.adult) continue; var c = {}; for (var f in r) c[f] = r[f]; c.ck = ckById(r.fileId) || r.ck || ""; delete c.fileId; if (c.ck) flat[k] = c; }
            return flat;
        },
        apply: function (ch) {
            var o = kvJ("manga_continue", {}); if (!o || typeof o !== "object") o = {};
            var done = [];
            for (var k in ch) {
                if (ch[k] === undefined) { delete o[k]; done.push(k); continue; }
                if (isWhite() && ch[k].adult) { done.push(k); continue; }
                var id = idByCk(ch[k].ck || ""); if (!id) continue;             // the file is not on this device yet: wait
                var r = {}; for (var f in ch[k]) r[f] = ch[k][f]; r.fileId = id; delete r.ck; o[k] = r; done.push(k);
            }
            kvW("manga_continue", JSON.stringify(o)); return done;
        },
        stamp: function (k, v) { return recTs(v); }
    });
    kvListStore("bkw", "bk_wishlist", function (x) { return x && x._k ? String(x._k) : ""; }, { max: 300, refresh: "books" });

    // --- native resume positions (anime episodes, Tube/Study lessons, streamed movies): bridge sync_state_get/apply ---
    addStore({
        name: "rs", cfg: { type: "progress", rank: function (v) { return v && v.w ? 1e13 : ((v && v.p) || 0); } }, refresh: "library",
        read: function () {
            return api("sync_state_get").then(function (r) {
                if (!r || r.ok === false || !r.items) return null;
                var flat = {}; for (var k in r.items) { if (isWhite() && /^(hentai|fullvid):/.test(k)) continue; flat[k] = r.items[k]; } return flat;
            });
        },
        apply: function (ch) {
            var patch = {}, done = [];
            for (var k in ch) { if (ch[k] === undefined) { done.push(k); continue; } if (isWhite() && /^(hentai|fullvid):/.test(k)) { done.push(k); continue; } patch[k] = ch[k]; done.push(k); }
            return api("sync_state_apply", patch).then(function (r) { return r && r.ok === false ? [] : done; });
        },
        stamp: function (k, v) { return v && v.t || 0; }
    });

    // --- preferences (last writer wins, never "unset" by a vanished local value) ---
    var PREFS = [
        { k: "theme", get: function (s) { return s && s.theme; }, set: function (v) { return api("save_settings", { theme: v }).then(function () { try { if (typeof applyTheme === "function") applyTheme(); } catch (e) {} }); } },
        { k: "subtitle_lang", get: function (s) { return s && s.subtitle_lang; }, set: function (v) { return api("save_settings", { subtitle_lang: v }); } },
        { k: "preload_next", get: function (s) { return s && s.preload_next; }, set: function (v) { return api("save_settings", { preload_next: !!v }); } },
        { k: "lang", ls: "thecap_lang", set: function (v) { try { if (typeof setAppLang === "function") setAppLang(v); else lsSet("thecap_lang", v); } catch (e) {} } },
        { k: "tut2", kvkey: "tut_v2", lsraw: "tut_v2" }, { k: "read_theme", ls: "thecap_read_theme" }, { k: "read_font", ls: "thecap_read_font" },
        { k: "autoscroll", ls: "thecap_autoscroll", adult: true }, { k: "hs_preload", ls: "thecap_hs_preload", adult: true }
    ];
    ["anime", "bookssearch", "mybooks", "movies", "stars", "hs", "hanime"].forEach(function (s) {
        PREFS.push({ k: "sort_" + s, adult: (s === "hs" || s === "hanime" || s === "stars"), kvkey: "sort_" + s, lsraw: "sort_" + s });
    });
    addStore({
        name: "pref", cfg: { type: "lww", noTomb: true }, refresh: "pref",
        read: function () {
            return api("get_settings").then(function (s) {
                var flat = {};
                PREFS.forEach(function (p) {
                    if (p.adult && isWhite()) return;
                    var v;
                    if (p.get) { if (!s) return; v = p.get(s); }
                    else if (p.ls) v = lsGet(p.ls);
                    else { v = null; try { if (typeof _kvGet === "function") { var r = _kvGet(p.kvkey); if (r && r.supported) v = r.value; } } catch (e) {} if (v == null) v = lsGet(p.lsraw); }
                    if (v !== undefined && v !== null && v !== "") flat[p.k] = v;
                });
                return flat;
            });
        },
        apply: function (ch) {
            var done = [], waits = [];
            PREFS.forEach(function (p) {
                if (!(p.k in ch) || ch[p.k] === undefined) return;
                if (p.adult && isWhite()) { done.push(p.k); return; }
                var v = ch[p.k];
                if (p.set) { waits.push(Promise.resolve(p.set(v))); }
                else if (p.ls) lsSet(p.ls, String(v));
                else { try { if (typeof _kvSet === "function") _kvSet(p.kvkey, String(v)); } catch (e) {} lsSet(p.lsraw, String(v)); }
                done.push(p.k);
            });
            for (var k in ch) if (ch[k] === undefined && done.indexOf(k) < 0) done.push(k);
            return Promise.all(waits).then(function () { return done; });
        }
    });

    /* ---- engine state ---- */
    var S = { keys: {}, init: false, rev: "", shrink: {} };
    var dev = "", offset = 0, status = { state: "idle", last: 0, items: 0 };
    var busy = false, again = false, timer = null, lastRun = 0, applying = false, started = false, readOnly = false;

    function loadState() {
        dev = kvR("cap_sync_dev");
        if (!dev) { dev = (DESK ? "pc" : "ph") + Math.random().toString(36).slice(2, 8); try { kvW("cap_sync_dev", dev); } catch (e) {} }
        var s = kvR("cap_sync_state");
        if (s) { try { var o = JSON.parse(s); if (o && o.keys) S = { keys: o.keys, init: !!o.init, rev: "", shrink: {} }; } catch (e) {} }
        var of = parseInt(kvR("cap_sync_off") || "0", 10); if (isFinite(of) && Math.abs(of) < 864e5) offset = of;
    }
    function saveState() { try { kvW("cap_sync_state", JSON.stringify({ keys: S.keys, init: S.init })); } catch (e) {} }
    function nowAdj() { return Date.now() + offset; }

    function setStatus(state, extra) {
        status.state = state; if (extra) for (var k in extra) status[k] = extra[k];
        paintStatus();
    }
    function activeStores() { return STORES.filter(function (s) { return !(s.adult && isWhite()); }); }
    function cfgFor(name) { var c = cfgOf(name); return c; }
    /* D-fix: re-key alias entries (a key whose value's own identity is another key) onto the canonical key, or drop them when the canonical one exists. Returns how many. */
    function purgeAlias(m) {
        var n = 0;
        for (var k in m) {
            var e = m[k]; if (!e || e.x || e.v === undefined) continue;
            var st = STORES.filter(function (x) { return x.name === CORE.storeOf(k); })[0];
            if (!st || !st.aliasOf) continue;
            var can = ""; try { can = st.aliasOf(CORE.itemOf(k), e.v); } catch (x) {}
            if (!can) continue;
            var ck = st.name + "/" + can; if (!m[ck]) m[ck] = e;
            delete m[k]; n++;
        }
        return n;
    }

    function readAll() {
        var act = activeStores(), out = {};
        return Promise.all(act.map(function (s) {
            return Promise.resolve().then(function () { return s.read(); }).then(function (f) { out[s.name] = f || null; }, function () { out[s.name] = null; });
        })).then(function () { return out; });
    }
    function stampFn(key, v) {
        var st = STORES.filter(function (s) { return s.name === CORE.storeOf(key); })[0];
        if (!st || !st.stamp) return 0;
        var t = 0; try { t = st.stamp(CORE.itemOf(key), v) || 0; } catch (e) {}
        return t ? t + offset : 0;
    }
    function canDeleteFn(key) {
        var st = STORES.filter(function (x) { return x.name === CORE.storeOf(key); })[0];
        if (!st || !st.canDelete) return true;
        try { return !!st.canDelete(CORE.itemOf(key)); } catch (e) { return false; }
    }
    /* write every not-yet-applied entry of the active stores to the local stores, then record what we read back */
    function applyPending() {
        var pend = CORE.pendingKeys(S), by = {};
        pend.forEach(function (k) { var s = CORE.storeOf(k); (by[s] = by[s] || []).push(k); });
        var touched = {}, tasks = [];
        activeStores().forEach(function (st) {
            var ks = by[st.name]; if (!ks || !ks.length) return;
            var ch = {};
            ks.forEach(function (k) { var e = S.keys[k], item = CORE.itemOf(k); ch[item] = e.x ? undefined : e.v; });
            tasks.push(Promise.resolve().then(function () { return st.apply(ch); }).then(function (done) {
                return Promise.resolve(st.read()).then(function (flat) {
                    (done || []).forEach(function (item) {
                        var key = st.name + "/" + item, e = S.keys[key]; if (!e) return;
                        if (e.x) e.lh = "x";
                        else if (flat && flat[item] !== undefined) e.lh = CORE.hash(flat[item]);
                        touched[st.refresh || st.name] = 1;
                    });
                });
            }).catch(function () {}));
        });
        return Promise.all(tasks).then(function () { return Object.keys(touched); });
    }

    function call(name, a, b) { return api(name, a, b); }
    function updateOffset(rev) {
        var ms = Date.parse(rev); if (!isFinite(ms)) return;
        var d = ms - Date.now();
        if (Math.abs(d) < 3000) d = 0;
        if (Math.abs(d) > 864e5) return;
        offset = d; try { kvW("cap_sync_off", String(d)); } catch (e) {}
    }

    function cycle(reason) {
        if (busy) { again = true; return Promise.resolve(); }
        busy = true; lastRun = Date.now();
        var touchedAll = {}, pushedN = 0;
        return (async function () {
            try {
                var pr = await call("sync_cloud_pull");
                if (!pr || pr.ok === false) { setStatus(pr && pr.reason === "signed_out" ? "signedout" : "offline"); return; }
                var rev = pr.rev || "", R = (pr.bundle && pr.bundle.keys) || {}, remoteV = (pr.bundle && pr.bundle.v) || 1;
                readOnly = remoteV > 1;                       // a newer app version wrote a format we do not understand: only read
                var extra = {}; if (pr.bundle) for (var ek in pr.bundle) if (ek !== "keys" && ek !== "v") extra[ek] = pr.bundle[ek];
                try { if (window.Taste && Taste.pull) await Taste.pull(); } catch (e) {}
                var hadAlias = purgeAlias(R);
                for (var attempt = 0; attempt < 4; attempt++) {
                    purgeAlias(S.keys);
                    var reads = await readAll();
                    var o = { now: nowAdj(), dev: dev, baseline: !S.init, cfgOf: cfgFor, stamp: stampFn, canDelete: canDeleteFn };
                    applying = true;
                    try {
                        CORE.detectLocal(S, reads, o);
                        var mr = CORE.mergeRemote(S, R, o);
                        var touched = await applyPending();
                        touched.forEach(function (t) { touchedAll[t] = 1; });
                        if (!S.init) { S.init = true; }
                    } finally { applying = false; }
                    saveState();
                    if ((!mr.push && !hadAlias) || readOnly) { break; }
                    var bundle = CORE.buildBundle(S, extra, { now: nowAdj() });
                    var pu = await call("sync_cloud_push", JSON.stringify(bundle), rev);
                    if (pu && pu.ok) { pushedN = Object.keys(bundle.keys).length; if (pu.rev) { updateOffset(pu.rev); } break; }
                    if (pu && pu.conflict) {
                        var p2 = await call("sync_cloud_pull");
                        if (!p2 || p2.ok === false) { setStatus("offline"); return; }
                        rev = p2.rev || ""; R = (p2.bundle && p2.bundle.keys) || {}; hadAlias = purgeAlias(R);
                        continue;
                    }
                    setStatus("offline"); return;
                }
                setStatus("ok", { last: Date.now(), items: Object.keys(S.keys).length });
                var names = Object.keys(touchedAll);
                if (names.length) refreshUI(names);
            } catch (e) {
                setStatus("error");
            } finally {
                busy = false;
                var ws = idleWaiters; idleWaiters = [];
                if (again) { again = false; if (ws.length) { cycle("queued").then(function () { ws.forEach(function (r) { r(); }); }); } else schedule(2500); }
                else ws.forEach(function (r) { r(); });
            }
        })();
    }

    var idleWaiters = [];
    function runNow() {                      // always resolves after a FULL cycle that started after this call
        if (!busy) return cycle("manual");
        return new Promise(function (res) { idleWaiters.push(res); again = true; });
    }
    function refreshUI(names) {
        try { window.dispatchEvent(new CustomEvent("capsync:applied", { detail: { stores: names } })); } catch (e) {}
        try {
            var v = (typeof state !== "undefined" && state._view && state._view.v) || "";
            if (document.getElementById("readerOverlay")) return;
            if (v === "library" && typeof loadLibrary === "function") { var m = (typeof libMode !== "undefined") ? libMode : undefined; loadLibrary(m); }
            if (names.indexOf("follow") >= 0 && typeof syncStarFollowButtons === "function") syncStarFollowButtons();
            if (names.indexOf("pref") >= 0 && typeof applyTheme === "function") applyTheme();
        } catch (e) {}
    }

    function schedule(ms) {
        if (timer) clearTimeout(timer);
        var wait = Math.max(ms, MIN_GAP_MS - (Date.now() - lastRun));
        timer = setTimeout(function () { timer = null; cycle("timer"); }, Math.max(wait, 500));
    }
    function dirty(key) { if (applying) return; if (key && !WATCH_RE.test(String(key))) return; schedule(DEBOUNCE_MS); }

    /* plain one-shot wrappers (no getters/setters): a write to a synced key schedules a push */
    function hookWrites() {
        try {
            var kv0 = window._kvSet;
            if (typeof kv0 === "function" && !kv0.__capSync) {
                var w = function (k, v) { var r = kv0.apply(this, arguments); dirty(k); return r; }; w.__capSync = true; window._kvSet = w;
            }
        } catch (e) {}
        try {
            var sp = Storage.prototype, si = sp.setItem, ri = sp.removeItem;
            if (!si.__capSync) {
                var s2 = function (k, v) { var r = si.apply(this, arguments); dirty(k); return r; }; s2.__capSync = true; sp.setItem = s2;
                var r2 = function (k) { var r = ri.apply(this, arguments); dirty(k); return r; }; r2.__capSync = true; sp.removeItem = r2;
            }
        } catch (e) {}
    }

    /* ---- Settings -> Account status line (no buttons: tap the line to sync now) ---- */
    function ago(ms) {
        var s = Math.max(0, Math.round((Date.now() - ms) / 1000));
        if (s < 20) return "just now"; if (s < 90) return "a minute ago"; if (s < 3600) return Math.round(s / 60) + " min ago";
        if (s < 7200) return "an hour ago"; if (s < 86400) return Math.round(s / 3600) + " hours ago"; return Math.round(s / 86400) + " days ago";
    }
    function statusText() {
        switch (status.state) {
            case "ok": return "Synced " + ago(status.last) + " across your devices";
            case "offline": return "Waiting for a connection. Your changes are kept and will sync";
            case "signedout": return "Sign in to keep your devices in sync";
            case "error": return "Sync paused. It will retry";
            default: return "Syncing across your devices";
        }
    }
    function paintStatus() {
        try {
            var host = document.getElementById("setAcctEmail");
            var line = document.getElementById("capSyncStatus");
            if (!host) { if (line) line.remove(); return; }
            if (!line) {
                line = document.createElement("div"); line.id = "capSyncStatus"; line.className = "desc"; line.style.cssText = "margin-top:4px;opacity:.8;cursor:pointer";
                line.title = "Tap to sync now"; line.addEventListener("click", function () { cycle("manual"); });
                host.parentNode.appendChild(line);
            }
            var t = statusText(); if (line.textContent !== t) line.textContent = t;
        } catch (e) {}
    }

    function start() {
        if (started) return; started = true;
        loadState(); hookWrites();
        setTimeout(function () { cycle("boot"); }, 4000);
        setInterval(function () { if (!document.hidden && navigator.onLine !== false) cycle("tick"); paintStatus(); }, LIVE_MS);
        document.addEventListener("visibilitychange", function () {
            if (!document.hidden) schedule(1200);
            else if (timer) { clearTimeout(timer); timer = null; cycle("hide"); }   // leaving: flush what is waiting
        });
        window.addEventListener("focus", function () { schedule(1500); });
        window.addEventListener("online", function () { schedule(1500); });
        try { new MutationObserver(function () { paintStatus(); }).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
        // the app signs in / out at runtime: when the session appears, sync right away
        window.addEventListener("capsync:kick", function () { schedule(500); });
    }

    window.CapSync = {
        syncNow: function () { return runNow(); },
        status: function () { return { state: status.state, last: status.last, items: status.items, device: dev, white: isWhite() }; },
        _state: function () { return S; }, _stores: STORES
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})(typeof window !== "undefined" ? window : this);
