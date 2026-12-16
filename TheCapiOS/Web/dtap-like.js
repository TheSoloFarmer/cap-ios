/* Double tap to like (Hot Scroll short clips + creator/community views, and the centre zone of the long-video feed).
   Single tap = play/pause exactly as before (delayed by the 280 ms double-tap window); double tap on the video SETS the like
   (never unlikes: the heart button is the undo) with a heart burst (transform/opacity only; static fade under
   prefers-reduced-motion) + haptic. Moves > 14 px (scroll / drag) never count as a tap. The long feed keeps its left/right
   thirds for -10/+10 s seek (long-feed.js calls CapDTapLike.likeLong for the centre third). */
(function () {
    "use strict";
    if (window.CapDTapLike) return;
    var WIN = 280, MOVE = 14, DIST = 70;
    var down = null, first = null, tmr = 0;

    var css = document.createElement("style");
    css.textContent =
        ".dtl-heart{position:absolute;z-index:6;width:96px;height:96px;margin:-48px 0 0 -48px;pointer-events:none;color:#ff4d8d;opacity:0;will-change:transform,opacity;filter:drop-shadow(0 4px 14px rgba(0,0,0,.45))}" +
        ".dtl-heart svg{width:100%;height:100%;display:block}" +
        ".dtl-heart.go{animation:dtlPop .75s cubic-bezier(.2,.8,.2,1) forwards}" +
        "@keyframes dtlPop{0%{opacity:0;transform:scale(.4)}18%{opacity:1;transform:scale(1.18)}35%{transform:scale(.96)}70%{opacity:1;transform:scale(1.04) translateY(-6px)}100%{opacity:0;transform:scale(1.1) translateY(-26px)}}" +
        "@media (prefers-reduced-motion:reduce){.dtl-heart.go{animation:dtlFade .6s linear forwards}@keyframes dtlFade{0%{opacity:0}20%{opacity:1}80%{opacity:1}100%{opacity:0}}}";
    (document.head || document.documentElement).appendChild(css);

    var EYE = '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:#6fe3a1;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/></svg>';
    /* the brief "your input is recorded" mark: the app's flame for Hot, the ice crystal for Cold, an eye for Seen */
    var LABEL = { hot: "HOT", cold: "COLD", seen: "SEEN" };
    css.textContent += ".dtl-heart{position:fixed;left:50%;top:50%;z-index:9999;width:132px;height:132px;margin:-76px 0 0 -66px}.dtl-heart b{display:block;margin-top:2px;text-align:center;font:900 17px/1 system-ui,sans-serif;letter-spacing:.18em;padding-left:.18em;color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.7)}" +
        ".dtl-heart.hot{filter:drop-shadow(0 0 22px rgba(255,120,20,.75))}.dtl-heart.cold{filter:drop-shadow(0 0 22px rgba(90,190,255,.85))}" +
        ".dtl-heart.cold.go{animation:dtlIce .85s cubic-bezier(.2,.8,.2,1) forwards}@keyframes dtlIce{0%{opacity:0;transform:scale(.4) rotate(-70deg)}22%{opacity:1;transform:scale(1.14) rotate(0)}38%{transform:scale(.98)}75%{opacity:1;transform:scale(1.02) rotate(10deg)}100%{opacity:0;transform:scale(1.1) rotate(18deg) translateY(14px)}}" +
        "@media (prefers-reduced-motion:reduce){.dtl-heart.cold.go{animation:dtlFade .6s linear forwards}}";

    /* Which side likes? "rl" = right likes / left dislikes (default), "lr" = the mirror (left-handed), "any" = the old
       behaviour (a double tap anywhere likes, nothing dislikes). Saved like the other prefs: native KV with a localStorage mirror. */
    var MK = "hs_dtap", MODES = ["rl", "lr", "any"];
    function getMode() {
        var v = null;
        try { if (typeof _kvGet === "function") { var kv = _kvGet(MK); if (kv && kv.supported && kv.value) v = kv.value; } } catch (e) {}
        if (!v) { try { v = localStorage.getItem("thecap_" + MK); } catch (e) {} }
        return MODES.indexOf(v) >= 0 ? v : "rl";
    }
    function setMode(m) {
        if (MODES.indexOf(m) < 0) m = "rl";
        try { if (typeof _kvSet === "function") _kvSet(MK, m); } catch (e) {}
        try { localStorage.setItem("thecap_" + MK, m); } catch (e) {}
    }
    /* what a double tap on this side does: "like" | "dislike" */
    function actionFor(side) {
        var m = getMode();
        if (m === "any") return "like";
        if (m === "lr") return side === "left" ? "like" : "dislike";
        return side === "right" ? "like" : "dislike";
    }

    /* kind: "hot" | "cold" | "seen". Always in the MIDDLE OF THE SCREEN, wherever the finger was; on <body> so it
       stays while a Cold clip is removed. */
    function burst(card, x, y, kind) {
        if (!card) return;
        kind = kind || "hot";
        document.querySelectorAll(".dtl-heart").forEach(function (o) { o.remove(); });
        var h = document.createElement("div");
        h.className = "dtl-heart " + kind;
        var icon = kind === "seen" ? EYE : kind === "cold" ? capColdIcon(true) : capHotIcon(true);
        h.innerHTML = icon + "<b>" + LABEL[kind] + "</b>";
        document.body.appendChild(h);
        void h.offsetWidth; h.classList.add("go");
        setTimeout(function () { try { h.remove(); } catch (e) {} }, 900);
    }
    function haptic() { try { if (typeof hapticTap === "function") hapticTap(); else if (navigator.vibrate) navigator.vibrate(12); } catch (e) {} }

    /* short Hot Scroll clip: reuse the heart button's own path so the overlay state, Taste signal and the "like" event all match */
    function likeShort(card, x, y) {
        burst(card, x, y, "hot");
        haptic();
        try {
            if (card.dataset.liked !== "1" && typeof hsLikeCurrent === "function") hsLikeCurrent();
            else if (typeof updateHsOverlay === "function") updateHsOverlay(card);
        } catch (e) {}
    }

    /* short Hot Scroll clip, "not interested": same path as the thumbs-down button (Taste.notInterested + tracked "dislike" + never
       shown again). The card is removed a beat later so the thumb animation is seen. */
    function dislikeShort(card, x, y) {
        burst(card, x, y, "cold");
        haptic();
        try { if (typeof hsDislikeCurrent === "function") hsDislikeCurrent(card, 800); } catch (e) {}
    }
    /* triple tap: same path as the eye button. It only SETS "seen" (the green eye button is the undo). */
    function seenShort(card, x, y) {
        burst(card, x, y, "seen");
        haptic();
        try { if (card.dataset.seen !== "1" && typeof hsSeenCurrent === "function") hsSeenCurrent(); } catch (e) {}
    }
    function hintOnce() {
        try {
            if (localStorage.getItem("cap_dtap_hint")) return;
            localStorage.setItem("cap_dtap_hint", "1");
            var m = getMode();
            if (m !== "any" && typeof toast === "function") toast(m === "lr" ? "Double-tap left = Hot, right = Cold. Triple-tap = Seen" : "Double-tap right = Hot, left = Cold. Triple-tap = Seen");
        } catch (e) {}
    }

    /* long-video card (no heart button on the card): same signals, remembered per id so a second double tap only bursts */
    var LK = "cap_hsl_liked";
    function likedSet() { try { return JSON.parse(localStorage.getItem(LK) || "[]"); } catch (e) { return []; } }
    function likeLong(c, x, y) {
        if (!c) return;
        burst(c, x, y, "hot"); haptic();
        var s = c._scene || {}, id = String(s.id || c.dataset.id || "");
        if (!id) return;
        var ls = likedSet();
        if (ls.indexOf(id) >= 0 || c._liked) { c._liked = true; return; }
        c._liked = true;
        try { ls.push(id); if (ls.length > 500) ls = ls.slice(-500); localStorage.setItem(LK, JSON.stringify(ls)); } catch (e) {}
        var title = s.title || "";
        try { if (window.Taste) Taste.like({ keywords: title, id: id, url: s.page || "", primary: String(title).split(/\s+/)[0] || "" }, "clip"); } catch (e) {}
        try { if (typeof track === "function") track("like", title, 0, { id: id, long: 1 }); } catch (e) {}
        // the clip brain (Hot Scroll + Hot Videos ranking) must learn from long-video likes too, not only the old taste engine
        try { if (window.Brain && s.tags && s.tags.length && !(typeof hsIsPrivate === "function" && hsIsPrivate())) Brain.signal({ tags_csv: s.tags.join(","), creator: s.name || "" }, "hot"); } catch (e) {}
        try { if (typeof toast === "function") toast("Hot — more like this"); } catch (e) {}
    }

    function cardOf(t) {
        if (!t || !t.closest) return null;
        if (t.closest(".hsl-card")) return null;                    // long feed handles its own thirds
        if (t.closest(".hs-seek,.hs-overlay,.hs-act,button,a,input")) return null;
        var c = t.closest("#hsFeed .hs-card");
        if (!c || c.classList.contains("skel-clip-card")) return null;
        return t.tagName === "VIDEO" || t.classList.contains("hs-card") ? c : null;
    }
    function toggleVideo(card) {
        var v = card.querySelector("video"); if (!v) return;
        if (v.paused) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } else v.pause();
    }

    document.addEventListener("pointerdown", function (e) { down = { x: e.clientX, y: e.clientY, t: Date.now() }; }, true);
    document.addEventListener("click", function (e) {
        var card = cardOf(e.target);
        if (!card) return;
        var cur = typeof hsCurCard === "function" ? hsCurCard() : null;
        if (cur && card !== cur) return;                               // only the clip on screen
        if (down && (Math.abs(e.clientX - down.x) > MOVE || Math.abs(e.clientY - down.y) > MOVE || Date.now() - down.t > 600)) return;
        e.stopImmediatePropagation();                                  // the card's own pause toggle waits for the window
        var now = Date.now(), x = e.clientX, y = e.clientY;
        var more = first && first.card === card && now - first.t < WIN && Math.abs(x - first.x) < DIST && Math.abs(y - first.y) < DIST;
        var n = more ? first.n + 1 : 1;
        clearTimeout(tmr);
        if (n >= 3) { first = null; seenShort(card, x, y); return; }   // triple tap anywhere = "seen it"
        first = { card: card, t: now, x: x, y: y, n: n };
        // one and two taps wait out the window so a third tap can still turn them into "seen"
        tmr = setTimeout(function () {
            var f = first; first = null; if (!f) return;
            if (f.n === 1) { toggleVideo(f.card); return; }
            if (typeof hsCurCard === "function" && hsCurCard() !== f.card) return;
            var rc = f.card.getBoundingClientRect(), side = (f.x - rc.left) < rc.width / 2 ? "left" : "right";
            if (actionFor(side) === "dislike") dislikeShort(f.card, f.x, f.y);
            else likeShort(f.card, f.x, f.y);
            hintOnce();
        }, WIN);
    }, true);

    window.CapDTapLike = { likeLong: likeLong, likeShort: likeShort, dislikeShort: dislikeShort, burst: burst, getMode: getMode, setMode: setMode, actionFor: actionFor };
})();
