/* Watch quick Year filter: a "Year v" pill at the front of the Watch quick row. Tapping it lifts the existing Year
   combobox (type a year or open the list; see setupMovYear in app.js) out of the Filters sheet into a small floating
   panel under the pill, and puts it back when it closes. No second combobox, so typing / keyboard / validation behave
   exactly like the one in Filters. */
(function () {
    "use strict";
    function $(s) { return document.querySelector(s); }
    function M() { try { return (0, eval)("mov"); } catch (e) { return null; } }
    var home = null, pop = null;

    function label() {
        var q = $("#movYearQ"); if (!q) return;
        var m = M(), y = (m && m.year) || "";
        var l = q.querySelector(".yq-l"); if (l) l.textContent = y || "Year";
        q.classList.toggle("has", !!y);
    }
    function isOpen() { return !!pop && !pop.hidden; }

    function close() {
        var q = $("#movYearQ"), box = $("#movYear");
        try { if (typeof window.movYearOpen === "function") window.movYearOpen(false); } catch (e) {}
        if (pop) pop.hidden = true;
        if (q) q.setAttribute("aria-expanded", "false");
        if (box && home && box.parentNode === pop) {                     // put the combobox back inside the Filters sheet
            if (home.next && home.next.parentNode === home.parent) home.parent.insertBefore(box, home.next); else home.parent.appendChild(box);
        }
    }
    function place() {
        var q = $("#movYearQ"); if (!q || !pop) return;
        var r = q.getBoundingClientRect(), w = Math.min(320, window.innerWidth - 24);
        pop.style.left = Math.max(12, Math.min(r.left, window.innerWidth - w - 12)) + "px";
        pop.style.top = Math.min(r.bottom + 8, window.innerHeight - 140) + "px";
    }
    function open() {
        var q = $("#movYearQ"), box = $("#movYear"); if (!q || !box) return;
        if (!pop) { pop = document.createElement("div"); pop.id = "movYearPop"; pop.hidden = true; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Year"); document.body.appendChild(pop); }
        if (!home || box.parentNode !== pop) home = { parent: box.parentNode, next: box.nextSibling };
        pop.appendChild(box);
        pop.hidden = false; place();
        q.setAttribute("aria-expanded", "true");
        try { if (typeof window.movYearOpen === "function") window.movYearOpen(true); } catch (e) {}
        var inp = $("#movYearInp");
        // on a phone do NOT pop the keyboard over the list: the field is still tappable to type; desktop focuses it
        if (inp && window.matchMedia && matchMedia("(pointer: fine)").matches) { try { inp.focus({ preventScroll: true }); } catch (e) {} }
    }

    function wire() {
        var q = $("#movYearQ"); if (!q || q.__yq) return; q.__yq = true;
        q.addEventListener("click", function (e) { e.stopPropagation(); if (isOpen()) close(); else open(); });
        document.addEventListener("pointerdown", function (e) {
            if (!isOpen()) return;
            var t = e.target; if (t && (pop.contains(t) || (q && q.contains(t)))) return;
            close();
        }, true);
        document.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen()) { e.preventDefault(); close(); } }, true);
        window.addEventListener("resize", function () { if (isOpen()) place(); });
        // keep the pill label and the popover in step with the app's own year handling (plain wrappers, no accessors)
        ["setMovYear", "movYearSync", "openMovFilters"].forEach(function (n) {
            var f = window[n]; if (typeof f !== "function" || f.__yq) return;
            var w = function () {
                if (n === "openMovFilters") close();                       // the sheet needs its combobox back first
                var r = f.apply(this, arguments);
                if (n === "setMovYear") close();
                label();
                return r;
            };
            w.__yq = true; window[n] = w;
        });
        label();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
    setTimeout(wire, 400); setTimeout(label, 1200);                         // the Watch view is built lazily
})();
