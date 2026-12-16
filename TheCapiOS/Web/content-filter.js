/* Content filter: hides list items whose title/description/tags/channel mention DEI / political-activism
   THEMES (phrases only, never people). ON by default; the owner edits it in Settings > Content filter.
   Hooks: window.__thecap_push (app.js) calls scrubPush; callApi (app.js) calls scrub for DIRECT results.
   Persisted as {on, removed:[defaults removed], added:[own terms]} so a new default list still reaches users. */
(function () {
    "use strict";
    var KEY = "cap_filter_v1";
    // 'woke' alone would hide ordinary titles ("I woke up like this"), so it is matched only in its political phrases.
    var DEFAULTS = ["DEI", "diversity equity inclusion", "diversity, equity", "wokeness", "wokeism", "woke agenda",
        "woke culture", "woke ideology", "woke politics", "woke mind virus", "go woke go broke", "affirmative action",
        "social justice warrior", "critical race theory", "identity politics", "intersectionality", "reservation politics"];
    var PUSH = { search: 1, tube_list: 1, tube_channel: 1, tube_it_feed: 1, hotscroll: 1, hs_prefetch: 1, stars_dir: 1,
        stars_perf: 1, movies_list: 1, anime_catalog: 1, hentai_catalog: 1, fullvid_list: 1 };
    var DIRECT = { manga_search: 1, community_api: 1 };
    var FIELDS = ["title", "name", "desc", "description", "overview", "summary", "text", "label", "caption", "channel",
        "uploader", "author", "creator", "tags", "genres", "keywords", "category"];

    var st = null, rx = null;

    function load() {
        if (st) return st;
        st = { on: true, removed: [], added: [] };
        var raw = null;
        try { var r = (typeof _kvGet === "function") ? _kvGet(KEY) : null; if (r && r.supported && r.value) raw = r.value; } catch (e) {}
        if (raw == null) { try { raw = localStorage.getItem(KEY); } catch (e) {} }
        try {
            var o = raw ? JSON.parse(raw) : null;
            if (o) { st.on = o.on !== false; st.removed = o.removed || []; st.added = o.added || []; }
        } catch (e) {}
        return st;
    }
    function save() {
        var s = JSON.stringify(st);
        try { if (typeof _kvSet === "function") _kvSet(KEY, s); } catch (e) {}
        try { localStorage.setItem(KEY, s); } catch (e) {}
        rx = null;
    }
    function terms() { var s = load(); return DEFAULTS.filter(function (t) { return s.removed.indexOf(t) < 0; }).concat(s.added); }
    function setTerms(arr) {
        var s = load(), seen = {}, clean = [];
        (arr || []).forEach(function (t) { t = String(t || "").trim(); var k = t.toLowerCase(); if (t && !seen[k]) { seen[k] = 1; clean.push(t); } });
        s.removed = DEFAULTS.filter(function (d) { return clean.indexOf(d) < 0; });
        s.added = clean.filter(function (t) { return DEFAULTS.indexOf(t) < 0; });
        save();
    }
    function enabled() { return load().on; }
    function setEnabled(v) { load().on = !!v; save(); }

    function build() {
        if (rx) return rx;
        rx = terms().map(function (t) {
            var body = t.split(/[\s,&]+/).filter(Boolean).map(function (p) { return p.replace(/[.*+?^${}()|[\]\\\/-]/g, "\\$&"); }).join("[\\s,&/-]+");
            var acronym = /^[A-Z]{2,5}$/.test(t);   // 'DEI' only as an upper-case acronym, never 'Dei' or 'deity'
            return new RegExp("(?:^|[^A-Za-z0-9])" + body + "(?![A-Za-z0-9])", acronym ? "" : "i");
        });
        return rx;
    }
    function textOf(x) {
        if (x == null) return "";
        if (typeof x === "string") return x;
        if (typeof x !== "object") return String(x);
        var out = [];
        FIELDS.forEach(function (k) {
            var v = x[k];
            if (v == null) return;
            if (Array.isArray(v)) v.forEach(function (e) { out.push(typeof e === "object" && e ? (e.name || e.title || e.text || "") : String(e)); });
            else if (typeof v === "string" || typeof v === "number") out.push(String(v));
        });
        return out.join(" \n ");
    }
    function blocked(x) {
        if (!enabled()) return false;
        var t = textOf(x);
        if (!t) return false;
        var r = build();
        for (var i = 0; i < r.length; i++) if (r[i].test(t)) return true;
        return false;
    }
    function filterList(items, getter) {
        if (!Array.isArray(items) || !enabled()) return items;
        return items.filter(function (it) { return !(it && typeof it === "object" ? blocked(getter ? getter(it) : it) : false); });
    }
    function scrubObj(o, depth) {
        for (var k in o) {
            var v = o[k];
            if (Array.isArray(v)) {
                if (v.some(function (e) { return e && typeof e === "object"; })) { var f = filterList(v); if (f.length !== v.length) o[k] = f; }
            } else if (v && typeof v === "object" && depth < 2) scrubObj(v, depth + 1);
        }
    }
    function scrub(v) {
        try {
            if (!enabled() || !v || typeof v !== "object") return v;
            if (Array.isArray(v)) return filterList(v);
            scrubObj(v, 0);
        } catch (e) {}
        return v;
    }
    function scrubPush(event, payload) { if (PUSH[event]) scrub(payload); }
    function direct(name) { return !!DIRECT[name] && enabled(); }

    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
    var X = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    function settingsHtml() {
        return '<div class="set-group set-anim" id="cfGroup" data-page="general" data-sub="Content filter">' +
            '<div class="set-row"><div><div class="label">Content filter</div><div class="desc">Hides titles, tags, descriptions and channels that use the phrases below (diversity-equity-inclusion and political-activism wording) from search, Tube, movies, anime, community and Hot lists. It matches phrases only, never people. Turn it off or edit the list any time.</div></div>' +
            '<button class="btn small' + (enabled() ? " primary" : "") + '" id="cfToggle">' + (enabled() ? "On" : "Off") + '</button></div>' +
            '<div class="set-row" id="cfTermsRow"><div style="flex:1;min-width:0"><div class="label">Blocked phrases</div><div id="cfTerms" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"></div>' +
            '<div style="display:flex;gap:6px;margin-top:10px"><input type="text" id="cfNew" placeholder="Add a phrase" style="flex:1;min-width:0"><button class="btn small" id="cfAdd">Add</button></div>' +
            '<button class="btn small" id="cfReset" style="margin-top:8px">Reset to default</button></div></div></div>';
    }
    function bind(root) {
        var $ = function (id) { return (root || document).querySelector("#" + id); };
        var tg = $("cfToggle"); if (!tg) return;
        function paint() {
            tg.textContent = enabled() ? "On" : "Off"; tg.classList.toggle("primary", enabled());
            var box = $("cfTerms"); box.innerHTML = "";
            terms().forEach(function (t) {
                var b = document.createElement("button"); b.className = "btn small"; b.style.cssText = "display:inline-flex;align-items:center;gap:6px";
                b.innerHTML = esc(t) + X; b.setAttribute("aria-label", "Remove " + t);
                b.onclick = function () { setTerms(terms().filter(function (x) { return x !== t; })); paint(); };
                box.appendChild(b);
            });
            $("cfTermsRow").style.opacity = enabled() ? "" : "0.5";
        }
        tg.onclick = function () { setEnabled(!enabled()); paint(); };
        function add() { var i = $("cfNew"), v = (i.value || "").trim(); if (!v) return; setTerms(terms().concat([v])); i.value = ""; paint(); }
        $("cfAdd").onclick = add;
        $("cfNew").addEventListener("keydown", function (e) { if (e.key === "Enter") add(); });
        $("cfReset").onclick = function () { setTerms(DEFAULTS.slice()); paint(); };
        paint();
    }

    var CF = { blocked: blocked, filterList: filterList, terms: terms, setTerms: setTerms, enabled: enabled, setEnabled: setEnabled,
        scrub: scrub, scrubPush: scrubPush, direct: direct, settingsHtml: settingsHtml, bind: bind, DEFAULTS: DEFAULTS };
    if (typeof window !== "undefined") window.CapFilter = CF;
    if (typeof module !== "undefined" && module.exports) module.exports = CF;
})();
