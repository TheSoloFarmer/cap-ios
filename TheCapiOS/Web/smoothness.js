/* smoothness.js — premium motion runtime
   Pairs with smoothness.css. Hooks into DOM mutations to stagger card entries
   and fade images in on load. */
(function () {
    "use strict";
    if (window.__capSmooth) return;
    window.__capSmooth = 1;

    var CARD_SEL = ".mov-card, .scene-card, .download-card, .study-card";
    var IMG_SEL = ".mov-poster img, .an-poster img, .star-thumb img, .scene-thumb img, " +
        ".star-hero, .pv-poster, .bk-cover img, .study-card-thumb img";

    // ── 1. Stagger card indices via MutationObserver ──
    // When cards are added to any grid, set --ci for each new card.
    var mo = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
            var added = muts[i].addedNodes;
            if (!added || !added.length) continue;
            for (var j = 0; j < added.length; j++) {
                var n = added[j];
                if (n.nodeType !== 1) continue;
                // If it's a grid/container, index its children
                if (n.classList && (n.classList.contains("mov-grid") || n.classList.contains("scene-grid") ||
                    n.classList.contains("poster-grid") || n.classList.contains("an-grid"))) {
                    indexCards(n);
                }
                // If it's a card itself
                if (n.matches && n.matches(CARD_SEL)) {
                    var prev = n.previousElementSibling;
                    var idx = 0;
                    while (prev) { if (prev.matches(CARD_SEL)) idx++; prev = prev.previousElementSibling; }
                    n.style.setProperty("--ci", Math.min(idx, 15));
                    markCardNew(n);
                }
                // Index any card grids inside
                if (n.querySelectorAll) {
                    var grids = n.querySelectorAll(".mov-grid, .scene-grid, .poster-grid");
                    for (var g = 0; g < grids.length; g++) indexCards(grids[g]);
                }
            }
        }
    });

    function markCardNew(el) {
        el.classList.add("card-new");
        el.addEventListener("animationend", function () { el.classList.remove("card-new"); }, { once: true });
    }

    function indexCards(container) {
        var cards = container.querySelectorAll(CARD_SEL);
        for (var i = 0; i < cards.length; i++) {
            cards[i].style.setProperty("--ci", Math.min(i, 15));
            markCardNew(cards[i]);
        }
    }

    mo.observe(document.body, { childList: true, subtree: true });

    // Index existing cards on load
    document.querySelectorAll(".mov-grid, .scene-grid, .poster-grid, .an-grid").forEach(indexCards);

    // ── 2. Image fade-in ──
    // For cached images that are already loaded
    function markLoaded(img) {
        if (img.complete && img.naturalWidth > 0) img.classList.add("loaded");
    }

    // Observe new images
    var imgObs = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
            var added = muts[i].addedNodes;
            if (!added) continue;
            for (var j = 0; j < added.length; j++) {
                var n = added[j];
                if (n.nodeType !== 1) continue;
                if (n.tagName === "IMG" && n.matches(IMG_SEL)) wireImg(n);
                if (n.querySelectorAll) {
                    n.querySelectorAll(IMG_SEL).forEach(wireImg);
                }
            }
        }
    });

    function wireImg(img) {
        if (img._smoothWired) return;
        img._smoothWired = true;
        if (img.complete && img.naturalWidth > 0) {
            img.classList.add("loaded");
        } else {
            img.addEventListener("load", function () { img.classList.add("loaded"); }, { once: true });
            img.addEventListener("error", function () { img.classList.add("loaded"); }, { once: true });
        }
    }

    imgObs.observe(document.body, { childList: true, subtree: true });
    document.querySelectorAll(IMG_SEL).forEach(wireImg);

    // ── 3. Make all scroll listeners passive that aren't already ──
    // (This is handled at the browser level by Chrome — passive by default for touchstart/touchmove)

    // ── 4. Smooth scroll-to-top on nav re-tap ──
    document.addEventListener("click", function (e) {
        var navItem = e.target.closest(".nav-item");
        if (!navItem || !navItem.classList.contains("active")) return;
        // Already on this tab — scroll the view's body to top smoothly
        var viewId = navItem.dataset.view;
        if (!viewId) return;
        var view = document.getElementById("view-" + viewId);
        if (!view) return;
        var scrollable = view.querySelector(".settings-body, .downloads-body, #starsBody, #movBody, .lib-grid-wrap");
        if (scrollable && scrollable.scrollTop > 10) {
            scrollable.scrollTo({ top: 0, behavior: "smooth" });
            e.stopPropagation();
        }
    }, true);

})();
