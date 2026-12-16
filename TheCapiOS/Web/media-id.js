/* CapMedia: ONE identity per title across phone and PC (STREAM_SPEC.md).
   Pure helpers, no DOM. Canonical resume/identity keys (normalised title = lowercase letters+digits only):
     movie    mv:<title>:<year>          episode  tv:<title>:s<SS>e<EE>          series  ser:<title>
   Built with the Library's own parser (parseMediaName / seriesTitleFromPath from app.js) so grouping stays identical.
   Legacy resume keys (the file path) stay readable: libraryStates() merges both, play paths copy a legacy position
   to the canonical key once (migrate-on-read). Shared by phone + PC, loaded before link.js. */
(function () {
    "use strict";
    if (window.CapMedia) return;

    var VID = /\.(mkv|mp4|m4v|avi|webm|mov|ts|m2ts|wmv|mpg|mpeg|flv)$/i;
    var SCHEME = /^(anime|hentai|tube|fullvid|watch|s|mv|tv|ser|f|https?|rtsp|ftp|blob|data):/i;

    function norm(s) { return String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, ""); }
    function pad(n) { n = Number(n) || 0; return (n < 10 ? "0" : "") + n; }
    function base(p) { return String(p || "").split(/[\\/]+/).pop(); }
    function stripExt(s) { return String(s || "").replace(/\.[a-z0-9]{2,4}$/i, ""); }

    function movieKey(title, year) { var t = norm(title); return t ? "mv:" + t + ":" + (year || "") : ""; }
    function episodeKey(title, season, ep) {
        var t = norm(title); if (!t || ep == null || !(Number(ep) > 0)) return "";
        return "tv:" + t + ":s" + pad(season == null ? 1 : season) + "e" + pad(ep);
    }
    function seriesKey(title) { var t = norm(title); return t ? "ser:" + t : ""; }

    function parse(name) {
        try { if (typeof parseMediaName === "function") return parseMediaName(name); } catch (e) {}
        var s = stripExt(name).replace(/[._]+/g, " ");
        var se = s.match(/\bS(\d{1,2})\s*E(\d{1,3})\b/i) || s.match(/\b(\d{1,2})x(\d{1,3})\b/);
        var ym = s.match(/\b(19|20)\d{2}\b/);
        var cut = [se ? se.index : -1, ym ? ym.index : -1].filter(function (x) { return x >= 0; });
        var title = (cut.length ? s.slice(0, Math.min.apply(null, cut)) : s).replace(/\s+/g, " ").trim();
        return { title: title, year: ym ? ym[0] : "", season: se ? +se[1] : null, episode: se ? +se[2] : null, isSeries: !!se };
    }

    /* A resume key that is just a local file path / file URI (the pre-canonical scheme). */
    function isPathKey(k) {
        k = String(k || "");
        if (!k) return false;
        if (/^[a-zA-Z]:[\\/]/.test(k) || /^\\\\/.test(k) || k.charAt(0) === "/") return true;
        if (/^(file|content):/i.test(k)) return true;
        return false;
    }

    /* {kind:"movie|ep", key, ser, title, year, season, episode} for a file path/name, or null when it is not a video
       or no stable title can be derived (caller then keeps the legacy key). */
    function fromFile(path, name, folder) {
        var nm = name || base(path);
        if (!VID.test(nm)) return null;
        var m = parse(nm), title = m.title, year = m.year;
        if (m.isSeries && (!title || title.length < 2)) {
            try { if (typeof seriesTitleFromPath === "function") { var d = seriesTitleFromPath(path, folder); if (d && d.title) { title = d.title; year = year || d.year; } } } catch (e) {}
        }
        if (!title) title = stripExt(nm);
        if (m.isSeries) {
            var k = episodeKey(title, m.season || 1, m.episode || 0);
            return k ? { kind: "ep", key: k, ser: seriesKey(title), title: title, year: year || "", season: m.season || 1, episode: m.episode } : null;
        }
        var mk = movieKey(title, year);
        return mk ? { kind: "movie", key: mk, ser: "", title: title, year: year || "", season: null, episode: null } : null;
    }
    /* Same, for an entry of the remote Browse model {kind:"ep|movie", title, year, season, episode}. */
    function fromEntry(e) {
        if (!e) return null;
        if (e.kind === "ep") { var k = episodeKey(e.title, e.season, e.episode); return k ? { kind: "ep", key: k, ser: seriesKey(e.title), title: e.title, year: e.year || "", season: e.season, episode: e.episode } : null; }
        if (e.kind === "movie") { var mk = movieKey(e.title, e.year); return mk ? { kind: "movie", key: mk, ser: "", title: e.title, year: e.year || "" } : null; }
        return null;
    }

    function api(name) {
        var args = Array.prototype.slice.call(arguments, 1);
        try {
            if (typeof callApi === "function") return Promise.resolve(callApi.apply(null, [name].concat(args))).catch(function () { return null; });
            var f = window.pywebview && window.pywebview.api && window.pywebview.api[name];
            return f ? Promise.resolve(f.apply(null, args)).catch(function () { return null; }) : Promise.resolve(null);
        } catch (e) { return Promise.resolve(null); }
    }

    /* Upgrade the resume key(s) of a play call: {resumeKey, playlist, legacy}. Only local-path keys change; anime:/tube:/watch:
       etc. and anything already canonical pass through untouched. */
    function canonPlay(url, title, resumeKey, playlist, index) {
        var out = { resumeKey: resumeKey, playlist: playlist, legacy: "" };
        try {
            var main = resumeKey || url;
            if (isPathKey(main)) { var f = fromFile(main, null, null); if (f) { out.legacy = main; out.resumeKey = f.key; } }
            if (playlist && playlist.length) {
                out.playlist = playlist.map(function (it) {
                    var k = it && (it.resumeKey || it.url);
                    if (it && isPathKey(k)) { var g = fromFile(k, null, null); if (g) { var c = {}; for (var p in it) c[p] = it[p]; c.resumeKey = g.key; return c; } }
                    return it;
                });
            }
        } catch (e) {}
        return out;
    }

    /* One-time copy legacy -> canonical (only when the canonical key has no state yet). Needs sync_state_apply to accept
       the mv:/tv: prefixes; on an older build it is a harmless no-op. Resolves always, never throws. */
    var migrated = {};
    function migrate(legacy, canon) {
        if (!legacy || !canon || legacy === canon || migrated[canon]) return Promise.resolve(false);
        return api("resume_states", [legacy, canon]).then(function (r) {
            var st = (r && r.states) || {}, a = st[legacy], b = st[canon];
            if (!a || b) { migrated[canon] = 1; return false; }
            var patch = {}; patch[canon] = { p: a.position || 0, d: a.duration || 0, w: a.watched ? 1 : 0, t: a.ts || Date.now() };
            return api("sync_state_apply", patch).then(function () { migrated[canon] = 1; return true; });
        }).catch(function () { return false; });
    }

    /* Library states keyed by file PATH, merging the canonical key (so a position made on the other device, or after the
       migration, shows) with the legacy path key. Newest wins; `watched` on either side counts. Legacy-only states are
       copied to the canonical key in ONE batched call (max 60 per load, each key once per session). */
    function libraryStates(files, statesFn) {
        var paths = [], canon = {}, keys = [];
        (files || []).forEach(function (f) {
            if (!f || !f.path) return;
            paths.push(f.path);
            var c = fromFile(f.path, f.name, f.folder);
            if (c) { canon[f.path] = c.key; keys.push(c.key); }
        });
        var all = paths.concat(keys.filter(function (k, i) { return keys.indexOf(k) === i; }));
        return Promise.resolve(statesFn ? statesFn(all) : api("resume_states", all).then(function (r) { return (r && r.states) || {}; })).then(function (st) {
            st = st || {};
            var out = {}, patch = {}, np = 0;
            paths.forEach(function (p) {
                var a = st[p], b = canon[p] ? st[canon[p]] : null, m = a || b;
                if (a && b) m = ((b.ts || 0) >= (a.ts || 0)) ? b : a;
                if (m) {
                    if ((a && a.watched) || (b && b.watched)) { m = Object.assign({}, m, { watched: true }); }
                    out[p] = m;
                }
                // legacy-only state: quietly copy it to the canonical key so the other device and native resume see it
                if (a && !b && canon[p] && !migrated[canon[p]] && np < 60) {
                    migrated[canon[p]] = 1; np++;
                    patch[canon[p]] = { p: a.position || 0, d: a.duration || 0, w: a.watched ? 1 : 0, t: a.ts || Date.now() };
                }
            });
            if (np) api("sync_state_apply", patch);
            return out;
        });
    }

    window.CapMedia = {
        norm: norm, movieKey: movieKey, episodeKey: episodeKey, seriesKey: seriesKey, parse: parse,
        isPathKey: isPathKey, fromFile: fromFile, fromEntry: fromEntry, canonPlay: canonPlay, migrate: migrate, libraryStates: libraryStates,
        SCHEME: SCHEME
    };
})();
