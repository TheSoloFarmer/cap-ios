/* Hot World landing: the four illustrated cards (design handoff 2026-11-30).
   One component, one data source, phone and PC. The art ships only in the std edition's APK assets, so an install
   without it (White, or an older APK that got this over the air) simply keeps the previous plain cards. */
(function () {
    "use strict";
    var land = document.getElementById("hotLanding"), art = window.HOTWORLD_ART;
    if (!land || !art) return;
    // absolute on the phone: an OTA web folder never contains the art, the APK's assets do
    var BASE = location.protocol === "file:" ? "file:///android_asset/web/hotworld/" : "hotworld/";
    var CARDS = [
        { key: "scroll", title: "Hot Scroll", sub: "Endless reels", motes: [[7, 82], [13, 66], [19, 90], [80, 88], [87, 70], [93, 80], [10, 45], [90, 48]] },
        { key: "videos", title: "Hot Videos", sub: "Full-length", motes: [[8, 76], [22, 30], [88, 62], [93, 34]] },
        { key: "hentai", title: "Hentai", sub: "Animated", motes: [[9, 78], [18, 40], [82, 74], [91, 38], [72, 20]] },
        { key: "manga", title: "Manga", sub: "Comics", motes: [[10, 72], [24, 22], [78, 80], [92, 48], [66, 14]] }
    ];
    function el(tag, cls, parent) { var e = document.createElement(tag); e.className = cls; if (parent) parent.appendChild(e); return e; }
    function img(name, cls, parent) { var i = el("img", cls, parent); i.alt = ""; i.draggable = false; i.decoding = "async"; i.src = BASE + name + ".webp"; i.onerror = function () { i.remove(); }; return i; }
    function box(e, x, y, w, h) { e.style.left = x + "%"; e.style.top = y + "%"; if (w != null) e.style.width = w + "%"; if (h != null) e.style.height = h + "%"; }

    function build() {
        var grid = land.querySelector(".hl-grid"), head = land.querySelector(".hl-head");
        CARDS.forEach(function (c) {
            var d = art[c.key], btn = grid.querySelector('.hl-card[data-hot="' + c.key + '"]');
            if (!d || !btn) return;
            btn.textContent = "";   // the click handler sits on the button itself and stays
            btn.classList.add("hw-" + c.key);
            btn.setAttribute("aria-label", c.title + ", " + c.sub);
            btn.style.setProperty("--hw-ar", d.w + " / " + d.h);
            btn.style.setProperty("--hw-bw", d.w);
            var stage = el("span", "hw-art", btn);
            img(c.key, "hw-base", stage);
            d.glows.forEach(function (g) { img(g, "hw-glow hw-" + g, stage); });
            d.sprites.forEach(function (s) { box(img(s.n, "hw-sp hw-" + s.n, stage), s.x, s.y, s.w, s.h); });
            var f = d.frame, frame = el("span", "hw-frame", stage);   // clipped to the painted gold frame
            box(frame, f[0], f[1], f[2], f[3]);
            if (c.key === "scroll") { el("i", "hw-ember", frame); el("i", "hw-run hw-run-l", frame); el("i", "hw-run hw-run-r", frame); }
            if (c.key === "videos") el("i", "hw-sweep", frame);
            var e = d.emblem, emb = el("span", "hw-emb", stage);
            box(emb, e[0], e[1], e[2]);
            if (c.key === "hentai") { var orbit = el("span", "hw-orbit", emb); el("i", "", orbit); el("i", "", orbit); el("i", "", orbit); }
            c.motes.forEach(function (m, n) { var p = el("i", "hw-mote", stage); box(p, m[0], m[1]); p.style.setProperty("--n", n); });
            box(el("span", "hw-rim", btn), f[0], f[1], f[2], f[3]);
            var clip = el("span", "hw-ripple-clip", btn); box(clip, f[0], f[1], f[2], f[3]); el("i", "hw-ripple", clip);
            var t = el("span", "hl-title", btn); t.textContent = c.title; box(t, d.title[0], d.title[1]);
            var s = el("span", "hl-sub", btn); s.textContent = c.sub; box(s, d.sub[0], d.sub[1]);
            btn.addEventListener("pointerdown", function (ev) {
                var r = clip.getBoundingClientRect();
                clip.style.setProperty("--rx", (ev.clientX - r.left) + "px"); clip.style.setProperty("--ry", (ev.clientY - r.top) + "px");
            });
            btn.addEventListener("pointerdown", function (ev) { if (ev.pointerType !== "mouse") btn.classList.add("hw-down"); });   // instant touch feedback: :active lags a tap
            ["pointerup", "pointercancel", "pointerleave"].forEach(function (n) { btn.addEventListener(n, function () { btn.classList.remove("hw-down"); }); });
            btn.addEventListener("click", function () { clip.classList.remove("hw-go"); void clip.offsetWidth; clip.classList.add("hw-go"); });
        });
        if (head) {
            head.innerHTML = '<span class="hl-mark">' + (typeof capHotIcon === "function" ? capHotIcon(true) : "") + "</span><h1>Hot World</h1>";
        }
        land.classList.add("hw");
        pauses(grid);
    }

    // Loops run only while they can be seen: off-screen card, app in the background, or a section open on top.
    function pauses(grid) {
        var cards = Array.prototype.slice.call(grid.querySelectorAll(".hl-card"));
        if (window.IntersectionObserver) {
            var io = new IntersectionObserver(function (list) { list.forEach(function (x) { x.target.classList.toggle("hw-off", !x.isIntersecting); }); });
            cards.forEach(function (c) { io.observe(c); });
        }
        function check() {
            if (land.hidden || !land.offsetParent) return;
            var hide = document.hidden;
            if (!hide) {
                var r = land.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                hide = !!top && !land.contains(top);
            }
            land.classList.toggle("hw-paused", hide);
        }
        document.addEventListener("visibilitychange", check);
        setInterval(check, 700);
    }

    var probe = new Image();
    probe.onload = build;
    probe.src = BASE + "scroll.webp";
})();
