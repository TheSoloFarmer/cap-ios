/* =====================================================================================
   ANIME HUB v2 — real search + global sort + filters (loaded after app.js; replaces enterAnimeHub).
   Why: the old hub only had trending/"top rated = newest high-rated"/airing and a genre chip row, and its
   "search" was a bare 400 ms box. Owner: anime could not be sorted by year or by best of all time, and search
   felt like an afterthought.
   - SORT is server-side (AniList sort enums / Kitsu rank fields), so it is global across the whole catalog,
     not the loaded page, and paging follows the source's own hasNext.
   - FILTERS (year / decade / season / format / status / min score / genres) live in ONE bottom sheet with
     active chips under the search row.
   - SEARCH: debounced, stale responses dropped (cancellation by generation), alt titles (romaji / english /
     native / synonyms) shown + matched, typo rescue (Kitsu fuzzy search + per-word search, ranked locally),
     history + trending suggestions, honest empty / error states, last sort remembered.
   Conventions kept: buildSortControl (shared sort button), ratingBadge via animeCard, no emoji icons (inline SVG),
   same .an-ov / .sf-* look. Hot/hentai anime logic is untouched; White hides Ecchi exactly as before.
   ===================================================================================== */
(function () {
    "use strict";
    if (typeof window.animeCatalogAsync !== "function") return;   // app.js not loaded as expected → leave the old hub

    var SORTS = [["trending", "Trending"], ["toprated", "Top rated (all time)"], ["popular", "Most popular"], ["newest", "Newest first"], ["oldest", "Oldest first"], ["az", "A to Z"], ["airing", "New episodes"], ["seasonal", "This season"], ["library", "My Anime"]];
    var SORT_KEYS = SORTS.map(function (s) { return s[0]; });
    var MATCH = ["match", "Best match"];
    var DECADES = [2020, 2010, 2000, 1990, 1980, 1970];
    var SEASONS = [["WINTER", "Winter"], ["SPRING", "Spring"], ["SUMMER", "Summer"], ["FALL", "Fall"]];
    var FORMATS = [["TV", "TV"], ["MOVIE", "Movie"], ["OVA", "OVA"], ["ONA", "Web"], ["SPECIAL", "Special"]];
    var STATUSES = [["RELEASING", "Airing now"], ["FINISHED", "Finished"], ["NOT_YET_RELEASED", "Upcoming"]];
    var SCORES = [[0, "Any"], [60, "60+"], [70, "70+"], [80, "80+"]];
    var HIST_KEY = "an_hist";
    var SVG = {
        search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>',
        filter: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
        clock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
        x: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        back: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
        trend: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8M15 7h6v6"/></svg>',
        warn: '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></svg>'
    };
    function E(s) { return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function emptyF() { return { year: 0, decade: 0, season: "", formats: [], status: "", genres: [], minScore: 0 }; }
    function genreList() { return (typeof AN_GENRES !== "undefined" ? AN_GENRES : []); }

    /* ---------- fuzzy matching (typo rescue ranking + alt-title hints) ---------- */
    function norm(s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9぀-ヿ一-鿿]+/g, " ").trim(); }
    function lev(a, b) {
        if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
        var prev = [], cur = [], i, j;
        for (j = 0; j <= b.length; j++) prev[j] = j;
        for (i = 1; i <= a.length; i++) {
            cur[0] = i;
            for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
            var t = prev; prev = cur; cur = t;
        }
        return prev[b.length];
    }
    function sim(a, b) { var m = Math.max(a.length, b.length); return m ? 1 - lev(a, b) / m : 1; }
    // 0..1: how well query q matches ONE title string (token-wise so "atack on titan" ~ "attack on titan").
    function titleScore(q, t) {
        if (!q || !t) return 0;
        if (t.indexOf(q) >= 0) return 1 - Math.min(0.25, (t.length - q.length) / 200);
        var qt = q.split(" "), tt = t.split(" "), tot = 0;
        qt.forEach(function (w) { var best = 0; tt.forEach(function (x) { var s = sim(w, x); if (x.indexOf(w) === 0 && w.length >= 3) s = Math.max(s, 0.85); if (s > best) best = s; }); tot += best; });
        var tokenScore = tot / qt.length;
        return Math.max(tokenScore * 0.97, sim(q, t));
    }
    function animeScore(q, a) {
        var best = titleScore(q, norm(a.title));
        (a.alt || []).forEach(function (x) { var s = titleScore(q, norm(x)); if (s > best) best = s; });
        if (a.romaji) { var r = titleScore(q, norm(a.romaji)); if (r > best) best = r; }
        return best;
    }
    // If the query matches an alternate name better than the shown title, return that name ("also known as").
    function altHint(q, a) {
        var nq = norm(q); if (!nq) return "";
        var mainS = titleScore(nq, norm(a.title)), bestS = mainS, best = "";
        (a.alt || []).concat(a.romaji ? [a.romaji] : []).forEach(function (x) { var s = titleScore(nq, norm(x)); if (s > bestS + 0.05) { bestS = s; best = x; } });
        return best;
    }
    function key(a) { return String(a.malId || a.id || ""); }

    /* ---------- search history (durable native KV via app.js helpers) ---------- */
    function histGet() { try { var h = _anKV(HIST_KEY, []); return Array.isArray(h) ? h : []; } catch (e) { return []; } }
    function histPut(h) { try { _anKVset(HIST_KEY, h.slice(0, 10)); } catch (e) {} }
    function histAdd(q) { q = (q || "").trim(); if (q.length < 2) return; var h = histGet().filter(function (x) { return x.toLowerCase() !== q.toLowerCase(); }); h.unshift(q); histPut(h); }
    function histRemove(q) { histPut(histGet().filter(function (x) { return x !== q; })); }

    /* ---------- the hub ---------- */
    function enterAnimeHub2() {
        if (_anHubOpen) return; _anHubOpen = true;
        try { reconcilePlayerProgress(); } catch (e) {}
        try { track("anime_hub", ""); } catch (e) {}
        var ov = document.createElement("div"); ov.id = "animeOv"; ov.className = "an-ov sf";
        ov.innerHTML =
            '<div class="hh-top"><button class="sf-back" id="anBack" aria-label="Back"></button><h2 style="flex:1">Anime</h2></div>' +
            '<div class="tube-ptr" id="anPtr"><span class="tube-ptr-spin"></span></div>' +
            '<div class="sf-searchrow"><div class="sf-search" id="anSearchWrap">' + SVG.search + '<input id="anQ" type="search" enterkeyhint="search" placeholder="Search anime or any alt name" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="an-qx" id="anQx" aria-label="Clear search" hidden>' + SVG.x + '</button></div>' +
            '<div class="sf-sortslot" id="anSort"></div><button class="sf-sortbtn an-fbtn" id="anFbtn" aria-label="Filters">' + SVG.filter + '<span class="an-fbadge" id="anFbadge" hidden></span></button></div>' +
            '<div class="an-sug" id="anSug" hidden></div>' +
            '<div class="an-active" id="anActive" hidden></div>' +
            '<div id="anCont"></div>' +
            '<div class="an-note" id="anNote" hidden></div>' +
            '<div id="anGrid" class="sf-grid"></div>' +
            '<div id="anMore" class="an-more" hidden></div>';
        document.body.appendChild(ov);
        requestAnimationFrame(function () { ov.classList.add("show"); });
        var back = ov.querySelector("#anBack"); back.innerHTML = SVG.back; back.onclick = closeAnimeHub;
        var $ = function (s) { return ov.querySelector(s); };
        var grid = $("#anGrid"), sortEl = $("#anSort"), contEl = $("#anCont"), moreEl = $("#anMore"), noteEl = $("#anNote"),
            qIn = $("#anQ"), qx = $("#anQx"), sugEl = $("#anSug"), actEl = $("#anActive"), fBtn = $("#anFbtn"), fBadge = $("#anFbadge");

        var st = {
            sort: sortPref("anime", "trending", SORT_KEYS),   // remembered across launches
            q: "", searchSort: "match",
            f: emptyF(),
            gen: 0, page: 1, loading: false, done: false, chain: [], ci: 0, emptyRuns: 0, total: 0, legacyWarned: false
        };
        var seen = new Set(), franSeen = new Set();
        try { if (typeof preloadAnime === "function" && !(typeof anWarmGet === "function" && anWarmGet())) preloadAnime(false); } catch (e) {}   // feeds the Trending-now suggestions

        function nFilters() { var f = st.f; return (f.year || f.decade ? 1 : 0) + (f.season ? 1 : 0) + (f.formats.length ? 1 : 0) + (f.status ? 1 : 0) + (f.minScore ? 1 : 0) + f.genres.length; }
        function curSortKey() { return st.q ? st.searchSort : st.sort; }
        function optsFor(extra) {
            var f = st.f, o = {};
            if (f.year) o.year = f.year; else if (f.decade) o.decade = f.decade;
            if (f.season) o.season = f.season;
            if (f.formats.length) o.formats = f.formats.join(",");
            if (f.status) o.status = f.status;
            if (f.minScore) o.minScore = f.minScore;
            if (f.genres.length) o.genres = f.genres.join(",");
            return Object.assign(o, extra || {});
        }
        function fetchPage(sortKey, page, q, extra) {
            // old native builds know only trending/popular/seasonal/airing/search/toprated: map new sorts to the closest.
            return animeCatalogAsync(sortKey, page, q, "", optsFor(extra));
        }

        /* ----- sort control (rebuilt when entering/leaving search so "Best match" appears only while searching) ----- */
        function buildSort() {
            sortEl.innerHTML = "";
            var opts = st.q ? [MATCH].concat(SORTS.filter(function (s) { return s[0] !== "library" && s[0] !== "airing" && s[0] !== "seasonal"; })) : SORTS;
            sortEl.appendChild(buildSortControl(opts, curSortKey(), function (v) {
                if (st.q) { st.searchSort = v; } else { st.sort = v; setSortPref("anime", v); }
                reset();
            }));
        }

        /* ----- active filter chips ----- */
        function chipDefs() {
            var f = st.f, out = [];
            if (f.year) out.push(["" + f.year, function () { f.year = 0; }]);
            else if (f.decade) out.push([f.decade + "s", function () { f.decade = 0; }]);
            if (f.season) out.push([(SEASONS.filter(function (s) { return s[0] === f.season; })[0] || [0, f.season])[1], function () { f.season = ""; }]);
            f.formats.forEach(function (x) { out.push([(FORMATS.filter(function (s) { return s[0] === x; })[0] || [0, x])[1], function () { f.formats = f.formats.filter(function (y) { return y !== x; }); }]); });
            if (f.status) out.push([(STATUSES.filter(function (s) { return s[0] === f.status; })[0] || [0, f.status])[1], function () { f.status = ""; }]);
            if (f.minScore) out.push(["Score " + f.minScore + "+", function () { f.minScore = 0; }]);
            f.genres.forEach(function (g) { out.push([g, function () { f.genres = f.genres.filter(function (y) { return y !== g; }); }]); });
            return out;
        }
        function paintActive() {
            var n = nFilters();
            fBadge.hidden = !n; fBadge.textContent = n ? String(n) : "";
            fBtn.classList.toggle("on", n > 0);
            actEl.innerHTML = "";
            if (!n) { actEl.hidden = true; return; }
            actEl.hidden = false;
            chipDefs().forEach(function (c) {
                var b = document.createElement("button"); b.className = "an-achip"; b.innerHTML = '<span>' + E(c[0]) + '</span>' + SVG.x; b.setAttribute("aria-label", "Remove filter " + c[0]);
                b.onclick = function () { c[1](); reset(); };
                actEl.appendChild(b);
            });
            var clr = document.createElement("button"); clr.className = "an-aclear"; clr.textContent = "Clear all";
            clr.onclick = function () { st.f = emptyF(); reset(); };
            actEl.appendChild(clr);
        }

        /* ----- continue watching + library (same behaviour as the old hub) ----- */
        function renderContinue() {
            contEl.innerHTML = "";
            if (st.q || nFilters() || st.sort === "library") return;
            var cont = animeContinue(""); if (!cont.length) return;
            var sec = document.createElement("div"); sec.className = "an-cont-sec";
            sec.innerHTML = '<div class="an-sec" style="margin-left:2px">Continue watching</div>';
            var row = document.createElement("div"); row.className = "an-cont-row";
            cont.slice(0, 12).forEach(function (p) {
                var c = animeCard(p, "E" + p.ep); c.classList.add("an-cont-card");
                c.onclick = function () { watchAnime(p, p.ep, p.cat || "sub"); };
                attachCardManage(c, { title: p.title, removeLabel: "Remove from Continue watching", onRemove: function () { animeProgRemove(p); }, onOpen: function () { openAnimeDetail(p); }, after: renderContinue });
                row.appendChild(c);
            });
            sec.appendChild(row); contEl.appendChild(sec);
        }
        function renderLibrary() {
            grid.innerHTML = ""; moreEl.hidden = true; contEl.innerHTML = ""; noteEl.hidden = true;
            var cont = animeContinue(), saved = Object.values(animeSavedAll()).sort(function (a, b) { return b.ts - a.ts; });
            if (!cont.length && !saved.length) { grid.innerHTML = '<div class="sf-empty sf-empty-big"><p>Your anime library is empty.</p><p class="sf-empty-sub">Start an episode or tap the heart on a title and it shows up here.</p></div>'; return; }
            var frag = document.createElement("div");
            if (cont.length) { var h = document.createElement("div"); h.className = "an-sec"; h.textContent = "Continue watching"; frag.appendChild(h); var g = document.createElement("div"); g.className = "sf-grid"; cont.forEach(function (p) { var c = animeCard(p, "E" + p.ep); c.onclick = function () { watchAnime(p, p.ep, p.cat || "sub"); }; attachCardManage(c, { title: p.title, removeLabel: "Remove from Continue watching", onRemove: function () { animeProgRemove(p); }, onOpen: function () { openAnimeDetail(p); }, after: renderLibrary }); g.appendChild(c); }); frag.appendChild(g); }
            if (saved.length) { var h2 = document.createElement("div"); h2.className = "an-sec"; h2.textContent = "Saved"; frag.appendChild(h2); var g2 = document.createElement("div"); g2.className = "sf-grid"; saved.forEach(function (a) { var c = animeCard(a); attachCardManage(c, { title: a.title, removeLabel: "Remove from Saved", onRemove: function () { animeSavedRemove(a.id); }, onOpen: function () { openAnimeDetail(a); }, after: renderLibrary }); g2.appendChild(c); }); frag.appendChild(g2); }
            grid.appendChild(frag);
        }

        /* ----- paging chain ----- */
        function buildChain() {
            var sk = curSortKey();
            if (st.q) return [{ kind: sk }];
            if (sk === "airing") return [{ kind: "airing" }];
            // The default Trending view keeps its old endless feel: when trending runs dry, continue into popular + genres.
            if (sk === "trending" && !nFilters()) return [{ kind: "trending" }, { kind: "popular" }].concat(genreList().map(function (g) { return { kind: "popular", genre: g }; }));
            return [{ kind: sk }];
        }
        function showEmpty(kind) {
            moreEl.hidden = true; noteEl.hidden = true;
            var n = nFilters(), h;
            if (kind === "error") {
                h = '<div class="sf-empty sf-empty-big an-state">' + SVG.warn + '<p>Couldn\'t reach the anime catalog</p><p class="sf-empty-sub">' + (navigator.onLine === false ? 'You look offline. Check your connection and try again.' : 'The source may be busy. Try again in a moment.') + '</p><button class="an-statebtn" id="anRetry">Try again</button></div>';
            } else if (st.q) {
                h = '<div class="sf-empty sf-empty-big an-state">' + SVG.search.replace('width="18" height="18"', 'width="34" height="34"') + '<p>Nothing found for “' + E(st.q) + '”</p><p class="sf-empty-sub">Check the spelling, try the English or romaji name, or fewer words.' + (n ? ' Your filters may be hiding it.' : '') + '</p>' + (n ? '<button class="an-statebtn" id="anClearF">Clear filters</button>' : '') + '<button class="an-statebtn ghost" id="anClearQ">Clear search</button></div>';
            } else if (n) {
                h = '<div class="sf-empty sf-empty-big an-state">' + SVG.filter.replace('width="18" height="18"', 'width="34" height="34"') + '<p>No anime match these filters</p><p class="sf-empty-sub">Try a wider year range or remove a filter.</p><button class="an-statebtn" id="anClearF">Clear filters</button></div>';
            } else {
                h = '<div class="sf-empty sf-empty-big an-state">' + SVG.warn + '<p>Nothing to show yet</p><button class="an-statebtn" id="anRetry">Try again</button></div>';
            }
            grid.innerHTML = h;
            var r = grid.querySelector("#anRetry"); if (r) r.onclick = function () { reset(); };
            var cf = grid.querySelector("#anClearF"); if (cf) cf.onclick = function () { st.f = emptyF(); reset(); };
            var cq = grid.querySelector("#anClearQ"); if (cq) cq.onclick = function () { qIn.value = ""; setQuery("", true); };
        }
        function addCards(items, searching) {
            var added = 0;
            items.forEach(function (a) {
                if (!a) return; var k = key(a); if (!k || seen.has(k)) return; seen.add(k);
                // BROWSE collapses later seasons of a franchise into one poster (opening it lists every season). A search shows exactly what matched.
                var bN = searching ? "" : _animeNormT(animeBaseTitle(a.title || ""));
                if (bN && franSeen.has(bN)) return; if (bN) franSeen.add(bN);
                var c = animeCard(a, a.airedEp ? "E" + a.airedEp : "");
                if (searching) {
                    var hint = altHint(st.q, a);
                    if (hint) { var m = c.querySelector(".sf-cv-name"); if (m) { var d = document.createElement("div"); d.className = "sf-cv-meta an-alt"; d.textContent = "aka " + hint; m.insertAdjacentElement("afterend", d); } }
                    c.addEventListener("click", function () { histAdd(st.q); }, true);
                }
                grid.appendChild(c); added++;
            });
            return added;
        }
        function paintCount() {
            var f = nFilters();
            if ((st.q || f) && st.total > 0) { noteEl.hidden = false; noteEl.textContent = (st.total >= 5000 ? "5000+" : st.total.toLocaleString()) + " result" + (st.total === 1 ? "" : "s"); }
            else if (!st.rescued) noteEl.hidden = true;
        }

        /* ----- typo rescue: Kitsu's fuzzy text search + per-word AniList searches, ranked locally ----- */
        async function rescue(q, gen, have) {
            var nq = norm(q), toks = nq.split(" ").filter(function (w) { return w.length >= 3; }).sort(function (a, b) { return b.length - a.length; }).slice(0, 3);
            var jobs = [fetchPage("match", 1, q, { engine: "kitsu", perPage: 20 })];
            if (toks.length > 1) toks.forEach(function (w) { jobs.push(fetchPage("match", 1, w, { perPage: 20 })); });
            var res = await Promise.all(jobs);
            if (gen !== st.gen) return [];
            var pool = [], pk = new Set(have.map(key));
            res.forEach(function (r) { ((r && r.items) || []).forEach(function (a) { var k = key(a); if (k && !pk.has(k)) { pk.add(k); pool.push(a); } }); });
            pool.forEach(function (a) { a._sc = animeScore(nq, a); });
            return pool.filter(function (a) { return a._sc >= 0.6; }).sort(function (a, b) { return b._sc - a._sc; }).slice(0, 24);
        }

        async function loadMore() {
            if (st.loading || st.done) return;
            st.loading = true; var gen = st.gen; moreEl.hidden = false; moreEl.textContent = "Loading…"; moreEl.style.cursor = "";
            var added = 0, guard = 0, failed = false, searching = !!st.q;
            while (added === 0 && st.ci < st.chain.length && guard++ < 6) {
                var src = st.chain[st.ci], page = st.page;
                var r = await fetchPage(src.kind, page, st.q, src.genre ? { genres: src.genre } : null);
                if (gen !== st.gen) return;                       // a newer search/sort/filter superseded this request
                if (!r || r.ok === false) { failed = true; break; }
                if (r.v !== 2 && !st.legacyWarned && (nFilters() || ["newest", "oldest", "az"].indexOf(curSortKey()) >= 0)) {
                    st.legacyWarned = true; noteEl.hidden = false; noteEl.textContent = "Update The Cap to use sort and filters on this version.";
                }
                var items = (r.items || []);
                if (page === 1 && st.ci === 0) st.total = r.total || 0;
                // Typo rescue on the first page of a search that found (almost) nothing.
                if (searching && page === 1 && items.length < 3 && st.q.length >= 3) {
                    noteEl.hidden = false; noteEl.textContent = "Looking for close matches…";
                    var extra = await rescue(st.q, gen, items); if (gen !== st.gen) return;
                    if (extra.length) { items = items.concat(extra); st.rescued = true; noteEl.textContent = items.length === extra.length ? "No exact match for “" + st.q + "”. Closest matches:" : "Also close to “" + st.q + "”:"; }
                    else { noteEl.hidden = true; }
                    st.done = true; st.ci = st.chain.length;
                }
                added += addCards(items, searching);
                st.page = page + 1;
                var more = (r.v === 2) ? !!r.hasNext : (r.items || []).length >= 18;
                if (st.done) { /* rescue ended paging */ }
                else if (!more) { st.ci++; st.page = 1; st.emptyRuns = 0; }
                else if (items.length && !added && ++st.emptyRuns >= 3) { st.ci++; st.page = 1; st.emptyRuns = 0; }
            }
            if (st.ci >= st.chain.length) st.done = true;
            st.loading = false; moreEl.hidden = st.done;
            if (!searching || !st.rescued) paintCount();
            if (!grid.children.length) {
                if (failed) { showEmpty("error"); }
                else showEmpty(st.q || nFilters() ? "none" : "error");
            } else if (failed && !st.done) {
                moreEl.hidden = false; moreEl.textContent = "Couldn't load more. Tap to retry"; moreEl.style.cursor = "pointer";
                moreEl.onclick = function () { moreEl.onclick = null; moreEl.style.cursor = ""; loadMore(); };
            }
        }

        function reset() {
            st.gen++; st.loading = false; st.done = false; st.page = 1; st.ci = 0; st.emptyRuns = 0; st.total = 0; st.rescued = false; st.legacyWarned = false;
            seen.clear(); franSeen.clear(); grid.innerHTML = ""; noteEl.hidden = true; moreEl.hidden = true; moreEl.onclick = null;
            qx.hidden = !st.q;
            buildSort(); paintActive();
            if (!st.q && st.sort === "library") { renderLibrary(); return; }
            st.chain = buildChain();
            renderContinue();
            // Instant paint from the warm cache on the default Trending view (no cold wait), then top up fresh.
            if (!st.q && st.sort === "trending" && !nFilters()) {
                var w = anWarmGet();
                if (w && w.items && w.items.length) addCards(w.items, false);
            }
            loadMore();
        }
        function setQuery(q, immediate) {
            q = (q || "").trim();
            if (q === st.q && !immediate) return;
            var wasSearch = !!st.q;
            st.q = q; if (q) { st.searchSort = "match"; try { track("anime_search", q); } catch (e) {} }
            if (!q && wasSearch && st.sort === "library") { /* back to library */ }
            reset(); paintSug();
        }

        /* ----- suggestions / history panel (shown on focus while the box is empty) ----- */
        function paintSug() {
            var focused = document.activeElement === qIn;
            if (!focused || qIn.value.trim()) { sugEl.hidden = true; return; }
            var h = histGet(), w = (typeof anWarmGet === "function" ? anWarmGet() : null), tr = (w && w.items || []).slice(0, 8);
            if (!h.length && !tr.length) { sugEl.hidden = true; return; }
            var html = "";
            if (h.length) {
                html += '<div class="an-sug-h"><span>Recent searches</span><button class="an-sug-clear" id="anHClr">Clear</button></div>';
                h.forEach(function (x) { html += '<div class="an-sug-row" data-q="' + E(x) + '"><span class="an-sug-ic">' + SVG.clock + '</span><span class="an-sug-t">' + E(x) + '</span><button class="an-sug-x" data-rm="' + E(x) + '" aria-label="Remove ' + E(x) + '">' + SVG.x + '</button></div>'; });
            }
            if (tr.length) {
                html += '<div class="an-sug-h"><span>Trending now</span></div><div class="an-sug-chips">';
                tr.forEach(function (a) { html += '<button class="sf-sortchip" data-q="' + E(a.title) + '">' + SVG.trend + ' ' + E(a.title) + '</button>'; });
                html += '</div>';
            }
            sugEl.innerHTML = html; sugEl.hidden = false;
            sugEl.querySelectorAll("[data-q]").forEach(function (el) { el.onclick = function (ev) { if (ev.target.closest && ev.target.closest(".an-sug-x")) return; var q = el.getAttribute("data-q"); qIn.value = q; qIn.blur(); histAdd(q); setQuery(q, true); }; });
            sugEl.querySelectorAll("[data-rm]").forEach(function (el) { el.onclick = function (ev) { ev.stopPropagation(); histRemove(el.getAttribute("data-rm")); paintSug(); }; });
            var c = sugEl.querySelector("#anHClr"); if (c) c.onclick = function (ev) { ev.stopPropagation(); histPut([]); paintSug(); };
        }
        var typeTimer = null;
        qIn.addEventListener("focus", paintSug);
        qIn.addEventListener("blur", function () { setTimeout(function () { sugEl.hidden = true; }, 180); });
        qIn.addEventListener("input", function () {
            clearTimeout(typeTimer); qx.hidden = !qIn.value;
            if (!qIn.value.trim()) { setQuery("", false); paintSug(); return; }
            sugEl.hidden = true;
            typeTimer = setTimeout(function () { setQuery(qIn.value, false); }, 280);   // debounce; each setQuery bumps the generation so older responses are dropped
        });
        qIn.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); clearTimeout(typeTimer); histAdd(qIn.value); setQuery(qIn.value, true); qIn.blur(); } });
        qx.onclick = function () { qIn.value = ""; qx.hidden = true; setQuery("", false); qIn.focus(); };

        /* ----- filters bottom sheet ----- */
        fBtn.onclick = function () { openFilters(); };
        function openFilters() {
            if (document.querySelector(".an-fs-scrim")) return;
            var d = JSON.parse(JSON.stringify(st.f));
            var scrim = document.createElement("div"); scrim.className = "an-fs-scrim sf";
            var yearNow = new Date().getFullYear(), yOpts = '<option value="0">Any year</option>';
            for (var y = yearNow + 1; y >= 1960; y--) yOpts += '<option value="' + y + '">' + y + '</option>';
            scrim.innerHTML = '<div class="an-fs" role="dialog" aria-label="Filters"><div class="an-fs-grab"></div><div class="an-fs-head"><b>Filters</b><button class="an-fs-reset" id="fsReset">Reset</button></div><div class="an-fs-body" id="fsBody"></div>' +
                '<div class="an-fs-foot"><button class="an-fs-apply" id="fsApply">Show results</button></div></div>';
            document.body.appendChild(scrim);
            requestAnimationFrame(function () { scrim.classList.add("show"); });
            var body = scrim.querySelector("#fsBody");
            function sec(title, inner) { var s = document.createElement("div"); s.className = "an-fs-sec"; s.innerHTML = '<div class="an-fs-t">' + title + '</div>'; if (typeof inner === "string") { var w = document.createElement("div"); w.className = "an-fs-chips"; w.innerHTML = inner; s.appendChild(w); } else s.appendChild(inner); body.appendChild(s); return s; }
            function chip(label, on, attr) { return '<button class="sf-sortchip' + (on ? " on" : "") + '" ' + attr + '>' + E(label) + '</button>'; }
            function paint() {
                body.innerHTML = "";
                var decs = chip("Any", !d.decade && !d.year, 'data-dec="0"') + DECADES.map(function (x) { return chip(x + "s", d.decade === x && !d.year, 'data-dec="' + x + '"'); }).join("");
                var ys = sec("Year", decs);
                var sw = document.createElement("div"); sw.className = "an-fs-selrow"; sw.innerHTML = '<span>Or a specific year</span><select class="an-fs-sel" id="fsYear">' + yOpts + '</select>';
                ys.appendChild(sw); sw.querySelector("select").value = String(d.year || 0);
                sec("Season", chip("Any", !d.season, 'data-sea=""') + SEASONS.map(function (s) { return chip(s[1], d.season === s[0], 'data-sea="' + s[0] + '"'); }).join(""));
                sec("Format", FORMATS.map(function (s) { return chip(s[1], d.formats.indexOf(s[0]) >= 0, 'data-fmt="' + s[0] + '"'); }).join(""));
                sec("Status", chip("Any", !d.status, 'data-st=""') + STATUSES.map(function (s) { return chip(s[1], d.status === s[0], 'data-st="' + s[0] + '"'); }).join(""));
                sec("Minimum score", SCORES.map(function (s) { return chip(s[1], d.minScore === s[0], 'data-sc="' + s[0] + '"'); }).join(""));
                sec("Genres", genreList().map(function (g) { return chip(g, d.genres.indexOf(g) >= 0, 'data-g="' + E(g) + '"'); }).join(""));
                body.querySelectorAll("[data-dec]").forEach(function (b) { b.onclick = function () { d.decade = parseInt(b.getAttribute("data-dec"), 10) || 0; d.year = 0; paint(); }; });
                body.querySelector("#fsYear").onchange = function (e) { d.year = parseInt(e.target.value, 10) || 0; if (d.year) d.decade = 0; paint(); };
                body.querySelectorAll("[data-sea]").forEach(function (b) { b.onclick = function () { d.season = b.getAttribute("data-sea"); paint(); }; });
                body.querySelectorAll("[data-fmt]").forEach(function (b) { b.onclick = function () { var v = b.getAttribute("data-fmt"), i = d.formats.indexOf(v); if (i >= 0) d.formats.splice(i, 1); else d.formats.push(v); paint(); }; });
                body.querySelectorAll("[data-st]").forEach(function (b) { b.onclick = function () { d.status = b.getAttribute("data-st"); paint(); }; });
                body.querySelectorAll("[data-sc]").forEach(function (b) { b.onclick = function () { d.minScore = parseInt(b.getAttribute("data-sc"), 10) || 0; paint(); }; });
                body.querySelectorAll("[data-g]").forEach(function (b) { b.onclick = function () { var v = b.getAttribute("data-g"), i = d.genres.indexOf(v); if (i >= 0) d.genres.splice(i, 1); else d.genres.push(v); paint(); }; });
            }
            paint();
            function close() { scrim.classList.remove("show"); setTimeout(function () { try { scrim.remove(); } catch (e) {} }, 220); }
            window.anFsClose = close;
            scrim.addEventListener("click", function (e) { if (e.target === scrim) close(); });
            scrim.querySelector("#fsReset").onclick = function () { d = emptyF(); paint(); };
            scrim.querySelector("#fsApply").onclick = function () {
                st.f = d; close();
                if (st.sort === "library" && !st.q) { st.sort = "trending"; setSortPref("anime", "trending"); }   // filters apply to the catalog, not My Anime
                try { track("anime_filter", JSON.stringify(optsFor())); } catch (e) {}
                reset();
            };
        }

        /* ----- scroll paging + pull to refresh (as before) ----- */
        ov.addEventListener("scroll", function () { if (ov.scrollTop + ov.clientHeight >= ov.scrollHeight - 700) loadMore(); });
        (function () {
            var ptr = $("#anPtr"); if (!ptr) return;
            var sY = 0, pull = false, dist = 0, TH = 64;
            ov.addEventListener("touchstart", function (e) { if (ov.scrollTop <= 0 && !ptr.classList.contains("spin")) { sY = e.touches[0].clientY; pull = true; dist = 0; } else pull = false; }, { passive: true });
            ov.addEventListener("touchmove", function (e) { if (!pull) return; dist = e.touches[0].clientY - sY; if (dist > 0) { ptr.style.height = Math.min(dist * 0.5, 84) + "px"; ptr.classList.toggle("ready", dist * 0.5 >= TH * 0.5); } }, { passive: true });
            var end = function () { if (!pull) return; pull = false; var trig = dist * 0.5 >= TH * 0.5; ptr.style.height = ""; ptr.classList.remove("ready"); if (trig) { ptr.classList.add("spin"); try { track("anime_refresh", ""); } catch (e) {} try { _anWarm = null; } catch (e) {} reset(); setTimeout(function () { try { ptr.classList.remove("spin"); } catch (e) {} }, 800); } };
            ov.addEventListener("touchend", end, { passive: true });
            ov.addEventListener("touchcancel", end, { passive: true });
        })();

        window.__anHub = { st: st, reset: reset, setQuery: setQuery, openFilters: openFilters };   // test + debugging handle
        reset();
    }

    window.enterAnimeHub = enterAnimeHub2;
})();
