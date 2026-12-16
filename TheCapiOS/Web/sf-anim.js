/* =====================================================================================
   sf-anim.js — Study Mode Fusion motion helpers (window.SFAnim)
   "Apple decides behavior; Hearthstone inspires feel."
   Authority: The_Cap_Study_Mode_Fusion_Developer_Spec.docx §5 timing table + §6, and
   docs/research/hearthstone-style-2026-10-19.md (§5 portal, §6 tap/focus/ripple, §7 light).

   Tiny, dependency-free, ES5-safe for Android WebView. Every helper:
     - no-ops safely if called with a missing / wrong element,
     - honors matchMedia('(prefers-reduced-motion: reduce)'),
     - animates transform/opacity/clip-path only and promotes will-change ONLY during,
     - never blocks routing/input (the portal overlay is pointer-events:none via CSS).
   The CSS classes it toggles (.hs-ripple, .hs-reveal, .is-verified, .hs-portal*) and the
   portal DOM contract live in study-fusion.css — this file does NOT redefine them.
   ===================================================================================== */
(function (w, d) {
  "use strict";

  function reduced() {
    try { return !!(w.matchMedia && w.matchMedia("(prefers-reduced-motion: reduce)").matches); }
    catch (e) { return false; }
  }

  function once(node, handler) {
    // animationend fires per-animation; callers guard on animationName where needed.
    try { node.addEventListener("animationend", handler); } catch (e) {}
  }

  /* --- §6.3 tap ripple: one bounded radial from the touch point, removed on end ---
     x,y are CLIENT coords (e.clientX / e.clientY). Omit them to ripple from centre. */
  function ripple(el, x, y) {
    if (!el || !el.appendChild || reduced()) return;
    try {
      // make the host bound the ripple (position:relative + overflow:hidden) once.
      if (el.classList) el.classList.add("hs-ripple-host");
      var r = el.getBoundingClientRect();
      var lx = (typeof x === "number") ? (x - r.left) : (r.width / 2);
      var ly = (typeof y === "number") ? (y - r.top) : (r.height / 2);
      var s = d.createElement("span");
      s.className = "hs-ripple";
      s.style.left = lx + "px";
      s.style.top = ly + "px";
      s.style.willChange = "transform, opacity"; // promoted only for this short-lived node
      el.appendChild(s);
      var kill = function () { try { s.remove(); } catch (e) {} };
      s.addEventListener("animationend", kill, { once: true });
      w.setTimeout(kill, 600); // safety net if animationend is missed
    } catch (e) {}
  }

  /* auto-attach a bounded tap ripple on pointerdown (idempotent per element). */
  function rippleOn(el) {
    if (!el || !el.addEventListener || el.__sfRipple) return;
    el.__sfRipple = true;
    if (el.classList) el.classList.add("hs-ripple-host");
    el.addEventListener("pointerdown", function (e) {
      ripple(el, e && e.clientX, e && e.clientY);
    });
  }

  /* --- §5 content reveal: reveal the GROUP once (opacity + short translate), not a
     per-item cascade. Promote will-change for the run, then drop it. The reduced-motion
     variant (short fade) is handled in CSS by .hs-reveal itself. --- */
  function reveal(container) {
    if (!container || !container.classList) return;
    try {
      if (!container.classList.contains("hs-reveal")) container.classList.add("hs-reveal");
      container.style.willChange = "transform, opacity";
      var clear = function () {
        try { container.style.willChange = ""; } catch (e) {}
        try { container.removeEventListener("animationend", clear); } catch (e) {}
      };
      once(container, clear);
      w.setTimeout(clear, 600); // drop the promotion even if animationend is missed
    } catch (e) {}
  }

  /* --- §7.3 verified-download glint: ONE gold rim glint, auto-removed on end. Safe to
     re-trigger (restarts via reflow). Under reduced motion the CSS sets a static ring and
     no animationend fires, so a timeout removes the class to keep behaviour consistent. --- */
  function verified(el) {
    if (!el || !el.classList) return;
    try {
      el.classList.remove("is-verified");
      void el.offsetWidth; // force reflow so the animation can replay
      el.classList.add("is-verified");
      var off = function () {
        try { el.classList.remove("is-verified"); } catch (e) {}
        try { el.removeEventListener("animationend", off); } catch (e) {}
      };
      once(el, off);
      w.setTimeout(off, 400); // covers reduced-motion (no animationend) + safety
    } catch (e) {}
  }

  /* --- §5 place-entry portal (OPTIONAL refinement of the host overlay) ---
     Keeps the existing .hs-portal DOM contract exactly:
       .hs-portal > .hs-portal__rim, __leaf--l, __leaf--r, __seam, __dest
     Routing fires IMMEDIATELY and is never awaited; the overlay is cosmetic,
     pointer-events:none (CSS), positioned to the tapped card's rect, and self-cleans on
     the crossfade's animationend (tighter than a fixed timeout) with a timeout fallback.
     Reduced motion: skip the overlay entirely, just navigate. Returns the overlay | null. */
  function portal(cardEl, nav) {
    var navFn = (typeof nav === "function") ? nav : null;
    if (!cardEl || !cardEl.getBoundingClientRect) { if (navFn) navFn(); return null; }
    if (reduced()) { if (navFn) navFn(); return null; }
    if (navFn) navFn(); // 1) ROUTE FIRES NOW — never gated on animation
    try {
      var r = cardEl.getBoundingClientRect();
      var p = d.createElement("div");
      p.className = "sf hs-portal";
      p.setAttribute("aria-hidden", "true");
      p.style.cssText = "left:" + r.left + "px;top:" + r.top + "px;width:" +
        r.width + "px;height:" + r.height + "px;padding:0;";
      p.innerHTML =
        '<div class="hs-portal__rim"></div>' +
        '<div class="hs-portal__leaf hs-portal__leaf--l"></div>' +
        '<div class="hs-portal__leaf hs-portal__leaf--r"></div>' +
        '<div class="hs-portal__seam"></div>' +
        '<div class="hs-portal__dest"></div>';
      d.body.appendChild(p); // 2) overlay plays on top while the destination mounts
      var done = false;
      var cleanup = function () { if (done) return; done = true; try { p.remove(); } catch (e) {} };
      p.addEventListener("animationend", function (e) {
        if (e && e.animationName === "hs-portal-crossfade") cleanup(); // 3) precise self-clean
      });
      w.setTimeout(cleanup, 480); // fallback: total sequence ≈ 320ms, clean by 480ms
      return p;
    } catch (e) { return null; }
  }

  w.SFAnim = {
    ripple: ripple,
    rippleOn: rippleOn,
    reveal: reveal,
    verified: verified,
    portal: portal,
    reducedMotion: reduced
  };
})(window, document);
