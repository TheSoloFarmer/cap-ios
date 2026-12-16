/* SAFE-UI: one source of truth for "nothing may sit under the Android status bar, navigation bar, gesture area or cutout".
   The app is edge-to-edge (native setDecorFitsSystemWindows(false)); the WebView reports env(safe-area-inset-*) as 0, so the REAL insets
   come from native as --sat/--sab/--sal/--sar (CSS px). This file:
   1) defines the shared tokens --safe-t/-b/-l/-r = max(env(), var(--sa*)) that every overlay/sheet/banner/toast must use;
   2) runs a small runtime GUARD: any NEW or changed position:fixed overlay (sheet, toast, banner, drawer, FAB, popover, PIN/auth card) whose
      text/buttons would fall inside an inset zone is nudged into the safe area (top/bottom/left/right moved by exactly the overlap; a full-screen
      overlay gets padding instead). So a feature that forgets the tokens still cannot cover or sit under system UI.
   Feature-detecting: on an APK/OTA where --sat is missing nothing is moved (no-op), on PC (no system bars) it never runs.
   Opt out for intentional edge-to-edge media: data-sg-ok on the element. window.__sgOff = true disables (used by tools/inset_audit.js). */
(function () {
    "use strict";
    if (typeof window === "undefined" || window.__capSafeUi || window.__CAP_DESKTOP || !window.AndroidApi) return;
    window.__capSafeUi = true;
    var st = document.createElement("style");
    st.textContent = ":root{--safe-t:max(env(safe-area-inset-top,0px),var(--sat,0px));--safe-b:max(env(safe-area-inset-bottom,0px),var(--sab,0px));--safe-l:max(env(safe-area-inset-left,0px),var(--sal,0px));--safe-r:max(env(safe-area-inset-right,0px),var(--sar,0px))}" +
        "#app{box-sizing:border-box;padding-left:var(--safe-l);padding-right:var(--safe-r)}" +
        /* headers keep clear of the status bar / cutout in EVERY layout (mobile.css only covers narrow widths: landscape is wide) */
        ".search-header,.view-head,.ent-top{padding-top:calc(10px + var(--safe-t))}" +
        /* full-screen fixed layers (Study Scroll) and the fixed side nav in landscape */
        "body.ss-active .ss-topbar{padding-left:calc(16px + var(--safe-l));padding-right:calc(16px + var(--safe-r))}body.ss-active .sreel-info{left:calc(14px + var(--safe-l))}body.ss-active .sreel-actions{right:calc(12px + var(--safe-r))}" +
        ".study-loader{padding-left:var(--safe-l);padding-right:var(--safe-r)}" +
        "@media (min-width:721px){.sidebar{padding-left:calc(12px + var(--safe-l))}}";      /* landscape: side cutout / right-hand nav bar */
    document.head.appendChild(st);

    var MEDIA = /^(VIDEO|CANVAS|IFRAME|IMG|SVG|PICTURE)$/;
    var LEAF = "button,a,input,select,textarea,[role=button],[onclick],label,h1,h2,h3,h4,p,span,small,b,li";
    function ins() {
        var cs = getComputedStyle(document.documentElement);
        function g(n) { return parseFloat(cs.getPropertyValue(n)) || 0; }
        return { t: g("--sat"), b: g("--sab"), l: g("--sal"), r: g("--sar") };
    }
    function immersive() {
        var c = document.body && document.body.classList;
        return !!(document.fullscreenElement || (c && (c.contains("hs-immersive") || c.contains("ss-immersive"))));
    }
    function hasOwnText(el) {
        for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && n.nodeValue.trim()) return true;
        return false;
    }
    /* intersect a leaf rect with every overflow-clipping ancestor up to (not including) the overlay: scrolled-away chips/cards are not "content" */
    function clip(c, top, r) {
        var l = r.left, t = r.top, rt = r.right, bt = r.bottom, p = c.parentElement, q, cs, pr;
        while (p && p !== top) {
            cs = getComputedStyle(p);
            if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
                pr = p.getBoundingClientRect();
                if (cs.overflowX !== "visible") { l = Math.max(l, pr.left); rt = Math.min(rt, pr.right); }
                if (cs.overflowY !== "visible") { t = Math.max(t, pr.top); bt = Math.min(bt, pr.bottom); }
                if (rt - l < 2 || bt - t < 2) return null;
            }
            p = p.parentElement;
        }
        return { top: t, bottom: bt, left: l, right: rt };
    }
    /* leaf rect extremes of the visible text/interactive content inside e: {top,bottom,left,right} or null */
    function content(e) {
        var res = null, W = innerWidth, H = innerHeight, list = e.querySelectorAll(LEAF), i, c, r, cs;
        var all = [e].concat([].slice.call(list, 0, 80));
        for (i = 0; i < all.length; i++) {
            c = all[i];
            if (MEDIA.test(c.tagName) || c.hasAttribute("data-sg-ok")) continue;
            if (!(/^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(c.tagName) || c.getAttribute("role") === "button" || hasOwnText(c))) continue;
            r = c.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
            cs = getComputedStyle(c); if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) continue;
            if (r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) continue;       // off-screen (slid out / not shown)
            r = clip(c, e, r); if (!r) continue;      // a chip row / carousel that scrolls sideways is clipped by its own box: only the visible part counts
            if (!res) res = { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
            else { res.top = Math.min(res.top, r.top); res.bottom = Math.max(res.bottom, r.bottom); res.left = Math.min(res.left, r.left); res.right = Math.max(res.right, r.right); }
        }
        return res;
    }
    /* The guard NEVER changes an element's size or anchoring (no top/bottom/left/right writes: a computed top is never "auto" for
       position:fixed, so writing the opposite edge stretched bottom-anchored chips into giant capsules). It only moves a box with the
       individual CSS `translate` property, and reverts if the element's width/height changed at all. Full-screen overlays get padding
       (size unchanged, verified the same way). Elements positioned by their own layout code are exempt. */
    var EXEMPT = "[data-sg-ok],#hsCreatorChip,#hsCommChip,.hs-flare,#hsOverlay,#view-hotscroll,.hs-scroll,.hsl-layer,.sidebar,.nav-bar,#bottomNav";
    function restore(e) {
        var o = e.__sg; if (!o) return;
        e.style.removeProperty("translate"); if (o.tr) e.style.setProperty("translate", o.tr);
        ["paddingTop", "paddingBottom", "paddingLeft", "paddingRight"].forEach(function (k) { e.style[k] = o[k] || ""; });
        e.__sg = null; e.removeAttribute("data-sg");
    }
    function fix(e, I) {
        if (window.__sgOff || MEDIA.test(e.tagName) || (e.closest && e.closest(EXEMPT))) return;
        var bc = document.body.classList; if (bc.contains("hs-active")) return;      // Hot Scroll owns its layout (csFitPlace)
        if (e.__sg) restore(e);
        var cs = getComputedStyle(e);
        if (cs.position !== "fixed" || cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) return;
        var R = e.getBoundingClientRect(), W = innerWidth, H = innerHeight;
        if (R.width < 2 || R.height < 2) return;
        var c = content(e); if (!c) return;
        var dT = I.t - c.top, dB = c.bottom - (H - I.b), dL = I.l > 0 ? I.l - c.left : 0, dR = I.r > 0 ? c.right - (W - I.r) : 0;      // sideways only when a side inset exists
        if (dT <= 1 && dB <= 1 && dL <= 1 && dR <= 1) return;
        var full = R.width >= W * 0.85 && R.height >= H * 0.85;
        var o = { tr: e.style.getPropertyValue("translate"), paddingTop: e.style.paddingTop, paddingBottom: e.style.paddingBottom, paddingLeft: e.style.paddingLeft, paddingRight: e.style.paddingRight };
        function px(v) { return parseFloat(v) || 0; }
        if (full) {
            if (/^view-/.test(e.id) || e.classList.contains("view")) return;               // app pages pad themselves (audited)
            if (dT > 1) e.style.setProperty("padding-top", (px(cs.paddingTop) + dT) + "px", "important");
            if (dB > 1) e.style.setProperty("padding-bottom", (px(cs.paddingBottom) + dB) + "px", "important");
            if (dL > 1) e.style.setProperty("padding-left", (px(cs.paddingLeft) + dL) + "px", "important");
            if (dR > 1) e.style.setProperty("padding-right", (px(cs.paddingRight) + dR) + "px", "important");
        } else {
            if (cs.translate && cs.translate !== "none") return;                           // already positioned with translate: leave it
            /* move away from whichever zone is hit; if both opposite zones are hit the box cannot fit: leave it (never shrink/stretch) */
            var dy = 0, dx = 0;
            if (dB > 1 && dT <= 1) dy = -dB; else if (dT > 1 && dB <= 1) dy = dT;
            if (dR > 1 && dL <= 1) dx = -dR; else if (dL > 1 && dR <= 1) dx = dL;
            if (!dx && !dy) return;
            e.style.setProperty("translate", dx + "px " + dy + "px", "important");
        }
        var R2 = e.getBoundingClientRect();
        if (Math.abs(R2.width - R.width) > 0.5 || Math.abs(R2.height - R.height) > 0.5) { e.__sg = o; restore(e); return; }      // size changed: undo, never keep
        e.__sg = o; e.setAttribute("data-sg", "1");
    }
    function candidates(root, out, depth, budget) {
        if (!root || root.nodeType !== 1 || budget.n-- <= 0) return;
        var cs = getComputedStyle(root);
        if (cs.position === "fixed") { out.push(root); return; }          // a fixed overlay is judged as a whole (its content is measured)
        if (depth <= 0) return;
        var k = root.children, i;
        for (i = 0; i < k.length && out.length < 120; i++) candidates(k[i], out, depth - 1, budget);
    }
    var queued = false, pending = [], fullScan = false;
    function run() {
        queued = false;
        if (window.__sgOff || immersive()) { pending = []; fullScan = false; return; }
        var I = ins(); if (!I.t && !I.b && !I.l && !I.r) { pending = []; fullScan = false; return; }     // insets unknown: never guess
        var list = [], i;
        if (fullScan) { var kids = document.body.children; for (i = 0; i < kids.length; i++) candidates(kids[i], list, 3, { n: 400 }); fullScan = false; var adj = document.querySelectorAll("[data-sg]"); for (i = 0; i < adj.length; i++) list.push(adj[i]); }
        for (i = 0; i < pending.length; i++) candidates(pending[i], list, 6, { n: 300 });
        pending = [];
        var seen = [];
        for (i = 0; i < list.length; i++) { if (seen.indexOf(list[i]) < 0) { seen.push(list[i]); try { fix(list[i], I); } catch (e) {} } }
    }
    function queue(node, full) {
        if (node) pending.push(node); if (full) fullScan = true;
        if (!queued) { queued = true; (window.requestAnimationFrame || setTimeout)(function () { setTimeout(run, 40); }); }
    }
    try {
        new MutationObserver(function (ms) {
            for (var i = 0; i < ms.length; i++) {
                var m = ms[i];
                if (m.target === document.documentElement) { queue(null, true); continue; }            // insets changed
                if (m.type === "childList") { for (var j = 0; j < m.addedNodes.length; j++) queue(m.addedNodes[j]); }
                else if (m.target && m.target.nodeType === 1 && !m.target.__sgBusy && m.target.getAttribute && m.target.getAttribute("data-sg") === null) queue(m.target);
            }
        }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    } catch (e) {}
    window.addEventListener("resize", function () { queue(null, true); });
    window.addEventListener("orientationchange", function () { setTimeout(function () { queue(null, true); }, 300); });
    setInterval(function () { queue(null, true); }, 4000);          // cheap safety net: body children + adjusted nodes only
    window.capSafeUi = { run: function () { fullScan = true; run(); }, ins: ins };
})();
