/* Universal "send to a friend" for every kind of content (additive layer; chat.js carries the card, this file builds, renders and opens it).
   A card is a small descriptor c = {k, ...}. Old clip messages have no k and stay clips (chat.js openClip). */
(function () {
    "use strict";
    var W = window;
    var LABEL = { clip: "Clip", movie: "Movie", tv: "Series", torrent: "Torrent", anime: "Anime", hanime: "18+ Anime", manga: "Manga", hmanga: "18+ Manga", hvideo: "Hot Video", star: "Star", tube: "Tube" };
    var ADULT = { clip: 1, hanime: 1, hmanga: 1, hvideo: 1, star: 1 };
    var ICON = {
        film: '<path d="M4 4h16v16H4z"/><path d="M8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4"/>',
        magnet: '<path d="M6 3v8a6 6 0 0 0 12 0V3h-4v8a2 2 0 0 1-4 0V3z"/>',
        book: '<path d="M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z"/>',
        user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
        play: '<path d="M8 5v14l11-7z" fill="currentColor"/>'
    };
    var KIND_ICON = { movie: "film", tv: "film", torrent: "magnet", anime: "play", hanime: "play", manga: "book", hmanga: "book", hvideo: "play", star: "user", tube: "play", clip: "play" };
    function svg(name) { return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[name] + "</svg>"; }
    var SEND_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2l-7 20-4-9-9-4z"/></svg>';

    function toast(m, bad) { try { W.toast(m, !!bad); } catch (e) {} }
    function str(v, n) { return v == null ? "" : String(v).slice(0, n || 200); }
    function url(v) { v = str(v, 600); return /^https:\/\/[^\s"'()<>\\]+$/i.test(v) ? v : ""; }
    function num(v) { v = parseInt(v, 10); return isFinite(v) ? v : 0; }
    function adultOK() { try { return typeof W.csOK === "function" ? !!W.csOK() : !(W.IS_WHITE || document.body.classList.contains("adult-hidden")); } catch (e) { return false; } }
    function chatOK() { try { return !!(W.ChatUI && W.ChatUI.canShare && W.ChatUI.canShare()); } catch (e) { return false; } }

    /* ---------- build (sender) ---------- */
    var BUILD = {
        movie: function (m) { return { k: m.media === "tv" ? "tv" : "movie", id: str(m.id, 40), src: str(m.source || "tmdb", 20), t: str(m.title, 140), y: str(m.year, 8), th: url(m.poster) }; },
        torrent: function (r) { return { k: "torrent", t: str(r.title, 200), mg: str(r.magnet, 1200), tu: url(r.torrent_url), sz: num(r.size), se: num(r.seeders), th: url(r.poster) }; },
        anime: function (a) { return { k: "anime", mal: str(a.malId, 20), id: str(a.id, 20), t: str(a.title, 140), th: url(a.cover), y: str(a.year, 8), ep: num(a.episodes) }; },
        hanime: function (a) { return { k: "hanime", b: str(a.base, 120), sl: str(a.slug, 160), t: str(a.title, 140), th: url(a.cover) }; },
        manga: function (it) { return { k: (it._adult || it.source === "hmanga") ? "hmanga" : "manga", id: str(it.id, 80), t: str(it.title, 140), th: url(it.cover), au: str(it.author, 80), y: str(it.year, 8) }; },
        hvideo: function (s) { return { k: "hvideo", id: str(s.id, 120), pg: url(s.page), src: str(s.source, 20), t: str(s.title, 160), nm: str(s.name, 80), th: url(s.thumb) }; },
        star: function (s) { return { k: "star", id: str(s.id, 40), nm: str(s.name, 80) }; },
        tube: function (v) { return { k: "tube", u: url(v.url), t: str(v.name || v.title, 160), th: url(v.thumb), up: str(v.uploader, 80) }; }
    };
    /* ---------- validate (receiver): never trust a card from the wire ---------- */
    function clean(c) {
        if (!c || typeof c !== "object" || !c.k || !LABEL[c.k] || c.k === "clip") return null;
        var k = c.k, o = { k: k };
        if (k === "movie" || k === "tv") { o.id = str(c.id, 40); o.src = str(c.src || "tmdb", 20); o.t = str(c.t, 140); o.y = str(c.y, 8); o.th = url(c.th); if (!/^[\w.-]{1,40}$/.test(o.id)) return null; }
        else if (k === "torrent") { o.t = str(c.t, 200); o.mg = /^magnet:\?[^\s]{10,1200}$/i.test(str(c.mg, 1300)) ? str(c.mg, 1200) : ""; o.tu = url(c.tu); o.sz = num(c.sz); o.se = num(c.se); o.th = url(c.th); if (!o.mg && !o.tu) return null; }
        else if (k === "anime") { o.mal = str(c.mal, 20); o.id = str(c.id, 20); o.t = str(c.t, 140); o.th = url(c.th); o.y = str(c.y, 8); o.ep = num(c.ep); if (!/^\d{1,9}$/.test(o.mal)) return null; }
        else if (k === "hanime") { o.b = str(c.b, 120); o.sl = str(c.sl, 160); o.t = str(c.t, 140); o.th = url(c.th); if (!/^[\w-]{1,120}$/.test(o.b)) return null; }
        else if (k === "manga" || k === "hmanga") { o.id = str(c.id, 80); o.t = str(c.t, 140); o.th = url(c.th); o.au = str(c.au, 80); o.y = str(c.y, 8); if (!/^[\w-]{1,80}$/.test(o.id)) return null; }
        else if (k === "hvideo") { o.id = str(c.id, 120); o.pg = url(c.pg); o.src = str(c.src, 20); o.t = str(c.t, 160); o.nm = str(c.nm, 80); o.th = url(c.th); if (!o.pg) return null; }
        else if (k === "star") { o.id = str(c.id, 40); o.nm = str(c.nm, 80); if (!o.nm) return null; }
        else if (k === "tube") { o.u = url(c.u); o.t = str(c.t, 160); o.th = url(c.th); o.up = str(c.up, 80); if (!/^https:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)\//i.test(o.u)) return null; }
        return o;
    }
    function label(c) { return LABEL[c && c.k] || "Item"; }
    function title(c) { return str(c.t || c.nm || "", 160) || label(c); }
    /* what the chat bubble shows */
    function view(c0) {
        var c = clean(c0); if (!c) return { label: "Item", title: "This item can't be shown in this version", sub: "Update The Cap to open it", thumb: "", icon: svg("film"), bad: true };
        var sub = "";
        if (c.k === "movie" || c.k === "tv") sub = c.y;
        else if (c.k === "torrent") sub = [c.se ? c.se + " seeders" : "", c.sz ? (c.sz / 1073741824 >= 1 ? (c.sz / 1073741824).toFixed(1) + " GB" : Math.round(c.sz / 1048576) + " MB") : ""].filter(Boolean).join(" · ");
        else if (c.k === "anime") sub = [c.y, c.ep ? c.ep + " ep" : ""].filter(Boolean).join(" · ");
        else if (c.k === "manga" || c.k === "hmanga") sub = [c.au, c.y].filter(Boolean).join(" · ");
        else if (c.k === "hvideo") sub = c.nm;
        else if (c.k === "tube") sub = c.up;
        return { label: LABEL[c.k], title: title(c), sub: (sub || "tap to open"), thumb: c.th || "", icon: svg(KIND_ICON[c.k] || "play"), adult: !!ADULT[c.k] };
    }
    /* plain text for people who are not chatting in the app (system share sheet) */
    function text(c0) {
        var c = clean(c0); if (!c) return "";
        var s = "The Cap · " + LABEL[c.k] + ": " + title(c) + (c.y ? " (" + c.y + ")" : "");
        if (c.k === "torrent" && c.mg) s += "\n" + c.mg;
        if (c.k === "tube" && c.u) s += "\n" + c.u;
        if (c.k === "hvideo" && c.pg) s += "\n" + c.pg;
        return s;
    }

    /* ---------- open (receiver): land in the right section ---------- */
    function sw(v) { try { if (typeof W.switchView === "function") W.switchView(v); } catch (e) {} }
    function settle(fn, ok, ready) { var t = [0, 900, 2000, 3500], i = 0; function run() { setTimeout(function () { if (i && ok && ok()) return; try { fn(); } catch (e) {} i++; if (ok && i < t.length) run(); }, t[i] - (t[i - 1] || 0)); } var w = 0; setTimeout(function poll() { if (ready && !ready() && w++ < 30) return setTimeout(poll, 200); run(); }, 400); }   // a slow phone finishes loading the section AFTER the item opened and hides it again: wait for the load, then re-open until it sticks
    function shown(sel) { return function () { var e = document.querySelector(sel); return !!(e && !e.hidden); }; }
    function call(fn, arg) { if (typeof W[fn] === "function") { W[fn](arg); return true; } return false; }
    function open(c0) {
        var c = clean(c0);
        if (!c) { toast("This item can't be opened in this version. Update The Cap.", true); return; }
        if (ADULT[c.k] && !adultOK()) { toast("Unlock The Cap's Hot world to open this", true); return; }
        try {
            if (c.k === "movie" || c.k === "tv") { sw("movies"); settle(function () { call("openMovie", { id: c.id, source: c.src, media: c.k === "tv" ? "tv" : "movie", title: c.t, year: c.y, poster: c.th }); }, shown("#movDetail"), function () { return typeof mov === "undefined" || !mov.loading; }); }
            else if (c.k === "torrent") { sw("search"); settle(function () { call("openPreview", { title: c.t, magnet: c.mg, torrent_url: c.tu, seeders: c.se, seeders_ok: c.se > 0, size: c.sz, category: "Shared", quality_score: 0, tags: [], sites: ["Shared by a friend"], poster: c.th, warnings: [] }); setTimeout(function () { document.querySelectorAll("#previewPanel .pv-stat").forEach(function (s) { var k = s.querySelector(".k"); if (k && /^quality$/i.test(k.textContent.trim())) s.parentNode.removeChild(s); }); }, 120); }, shown("#previewPanel")); }
            else if (c.k === "anime") { try { if (typeof W.enterAnimeHub === "function") W.enterAnimeHub(); } catch (e) {} settle(function () { call("openAnimeDetail", { id: c.id || c.mal, malId: c.mal, title: c.t, cover: c.th, year: c.y, episodes: c.ep, genres: [] }); }, shown(".an-sheet")); }
            else if (c.k === "hanime") { try { if (typeof W.enterHentaiAnimeHub === "function") W.enterHentaiAnimeHub(); } catch (e) {} settle(function () { call("openHentaiDetail", { base: c.b, slug: c.sl || (c.b + "-1"), title: c.t, cover: c.th }); }, shown(".an-sheet")); }
            else if (c.k === "manga" || c.k === "hmanga") {
                var adult = c.k === "hmanga", B = W.Books;
                try { if (B) { if (adult && B.enterHentaiHub) B.enterHentaiHub(); else if (B.enterMangaHub) B.enterMangaHub("normal"); } } catch (e) {}
                settle(function () { var it = { id: c.id, title: c.t, cover: c.th, author: c.au, year: c.y, media: "manga", source: adult ? "hmanga" : "mangadex" }; if (adult) it._adult = true; if (W.SFDetail && W.SFDetail.open) W.SFDetail.open(it); }, shown(".sfd-sheet"));
            }
            else if (c.k === "hvideo") { try { if (typeof W.enterVideosHub === "function") W.enterVideosHub(); } catch (e) {} setTimeout(function () { call("playFullVid", { id: c.id, page: c.pg, source: c.src, title: c.t, name: c.nm, thumb: c.th }); }, 350); }
            else if (c.k === "star") { sw("stars"); setTimeout(function () { if (typeof W.openStar === "function") W.openStar(c.id || "", c.nm); }, 300); }
            else if (c.k === "tube") { sw("tube"); settle(function () { call("openTubeDetail", { url: c.u, name: c.t, title: c.t, thumb: c.th, uploader: c.up }); }, shown(".tube-detail .an-sheet")); }
        } catch (e) { toast("Could not open it", true); }
    }

    /* ---------- send (sender) ---------- */
    function send(desc) {
        var c = clean(desc); if (!c) { toast("This can't be sent", true); return; }
        if (!chatOK()) { try { W.callApi("share_text", text(c)); } catch (e) { toast("Sharing isn't available here", true); } return; }
        W.ChatUI.send(c, LABEL[c.k]);
    }
    function btn(desc, cls) {
        var b = document.createElement("button"); b.type = "button"; b.className = "cs-send " + (cls || ""); b.setAttribute("aria-label", "Send to a friend"); b.title = "Send to a friend"; b.innerHTML = SEND_SVG;
        b.onclick = function (e) { e.stopPropagation(); e.preventDefault(); send(typeof desc === "function" ? desc() : desc); };
        return b;
    }

    /* ---------- wire the buttons into every section (wrap the openers; nothing in app.js changes) ---------- */
    function lastEl(sel) { var l = document.querySelectorAll(sel); return l.length ? l[l.length - 1] : null; }
    function wrap(obj, name, after) {
        var f = obj && obj[name]; if (typeof f !== "function" || f.__cs) return;
        var g = function () { var r = f.apply(this, arguments), a = arguments; try { Promise.resolve(r).then(function () { try { after.apply(null, a); } catch (e) {} }, function () {}); if (r === undefined) after.apply(null, a); } catch (e) {} return r; };
        g.__cs = 1; obj[name] = g;
    }
    function corner(sheetSel, desc) { var sh = lastEl(sheetSel); if (!sh || sh.querySelector(".cs-send")) return; sh.appendChild(btn(desc, "cs-corner")); }
    // a labelled pill inside the sheet's own action row (next to Save / Play), like every other app; falls back to the corner button
    function pill(sheetSel, desc) {
        var sh = lastEl(sheetSel); if (!sh || sh.querySelector(".cs-send")) return;
        var save = sh.querySelector(".an-actions .an-save"); if (!save) { corner(sheetSel, desc); return; }
        var b = btn(desc, "an-save cs-act"); b.insertAdjacentHTML("beforeend", "<span>Send</span>"); save.parentNode.insertBefore(b, save.nextSibling);
    }
    function wireAll() {
        wrap(W, "openAnimeDetail", function (a) { pill(".an-detail:not(.hh-ov):not(.tube-detail) .an-sheet", function () { return BUILD.anime(a); }); });
        wrap(W, "openHentaiDetail", function (a) { if (adultOK()) pill(".an-detail.hh-ov .an-sheet", function () { return BUILD.hanime(a); }); });
        wrap(W, "openTubeDetail", function (v) { pill(".an-detail.tube-detail .an-sheet", function () { return BUILD.tube(v); }); });
        wrap(W, "openPreview", function (r) { var ac = document.querySelector("#previewPanel .pv-actions"); if (ac && !ac.querySelector(".cs-send")) { var b = btn(function () { return BUILD.torrent(r); }, "cs-inline"); b.insertAdjacentHTML("beforeend", "<span>Send</span>"); b.className += " btn"; ac.appendChild(b); } });
        wrap(W, "onStarsPerf", function (p) {
            var d = document.getElementById("starDetail"), back = d && d.querySelector("#starBack"); if (!back || d.hidden || d.querySelector(".cs-send") || !adultOK() || !p || !p.name) return;
            var row = document.createElement("div"); row.className = "cs-toprow"; back.parentNode.insertBefore(row, back); row.appendChild(back);
            var b = btn(function () { return BUILD.star({ id: p.id || "", name: p.name }); }, "cs-pill btn");
            b.insertAdjacentHTML("beforeend", "<span>Send to a friend</span>"); row.appendChild(b);
        });
        wrap(W, "openMovie", function (m) { W.__csMovie = m; });
        wrap(W, "onMoviesDetail", function () {
            var d = document.getElementById("movDetail"), m = W.__csMovie || {}; if (!d || d.hidden || d.querySelector(".cs-send")) return;
            var wl = d.querySelector(".wl-actions"), host = wl ? wl.parentNode : d;   // sits under Want to watch / Watched, not wedged in the poster row
            var wrapper = document.createElement("div"); wrapper.className = "cs-movrow";
            var title = (d.querySelector("h2, .mov-title, .md-title") || {}).textContent || m.title || "";
            var b = btn(function () { var p = W.__csMovie || {}; return BUILD.movie({ id: p.id, source: p.source, media: p.media, title: title || p.title, year: p.year, poster: p.poster }); }, "cs-inline btn");
            b.insertAdjacentHTML("beforeend", "<span>Send to a friend</span>"); wrapper.appendChild(b); host.insertBefore(wrapper, wl ? wl.nextSibling : null);
        });
        if (W.SFDetail && W.SFDetail.open && !W.SFDetail.open.__cs) { var o = W.SFDetail.open; W.SFDetail.open = function (item) { var r = o.apply(this, arguments); try { if (item && item.media === "manga") corner(".sfd-sheet", function () { return BUILD.manga(item); }); } catch (e) {} return r; }; W.SFDetail.open.__cs = 1; }
        var vc = W.vidCard;   // returns the card element, so it is wrapped by hand (wrap() ignores return values)
        if (typeof vc === "function" && !vc.__cs2) { W.vidCard = function (s) { var el = vc.apply(this, arguments); try { if (el && el.appendChild && adultOK() && s && s.page) { var b = btn(function () { return BUILD.hvideo(s); }, "cs-mini"); var fr = el.querySelector(".sf-cv-frame") || el; fr.style.position = fr.style.position || "relative"; fr.appendChild(b); } } catch (e) {} return el; }; W.vidCard.__cs2 = 1; W.vidCard.__cs = 1; }
    }
    function css() {
        if (document.getElementById("csStyle")) return;
        var s = document.createElement("style"); s.id = "csStyle";
        s.textContent = ".cs-send{display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer}" +
            ".cs-act svg{width:17px;height:17px;flex:0 0 auto}" +
            ".cs-corner,.cs-mini{border:0;font:inherit}" +
            ".cs-corner{position:absolute;top:8px;right:64px;z-index:2;width:44px;height:44px;border-radius:10px;background:color-mix(in srgb,var(--hs-ink,var(--text,#222)) 10%,transparent);color:var(--hs-ink,var(--text,#222))}.cs-corner svg{width:22px;height:22px}" +
            ".an-sheet:has(.cs-corner) .an-meta h2,.sfd-sheet:has(.cs-corner) h2,.tube-detail .an-sheet:has(.cs-corner) h2{padding-right:116px}" +
            ".cs-toprow{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:2px 0 14px}.cs-pill{min-height:44px;padding:0 18px}" +
            ".cs-corner:active{transform:scale(.94)}" +
            ".cs-mini{position:absolute;right:6px;bottom:6px;z-index:3;width:32px;height:32px;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;border:0}" +
            ".cs-mini svg{width:15px;height:15px}.cs-mini:active{transform:scale(.92)}" +
            ".cs-movrow{margin-top:10px}.cs-movrow .cs-send{width:100%;min-height:48px;padding:0 16px}";
        document.head.appendChild(s);
    }
    W.CapShare = { build: BUILD, clean: clean, view: view, label: label, title: title, text: text, open: open, send: send, btn: btn, adultOK: adultOK, kinds: LABEL };
    function boot() { css(); wireAll(); setTimeout(wireAll, 1500); setTimeout(wireAll, 5000); }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
