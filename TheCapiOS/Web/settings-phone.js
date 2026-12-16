/* settings-phone.js - premium phone Settings layout (WS-D).
   Re-orders and decorates the nodes buildSettings() already made, so every handler, id and
   tutorial selector keeps working. PHONE ONLY (the PC has its own 8-page Settings). Flat top-level
   nodes except the Hot World zone. Safe to call again on each rebuild. */
(function () {
    "use strict";
    function isDesk() { return !!(window.__CAP_DESKTOP || window.__capDesktop || document.documentElement.classList.contains("desktop") ||
        document.body.classList.contains("desktop") || (window.pywebview && !window.AndroidApi)); }

    function Q(s, r) { return (r || document).querySelector(s); }
    function QA(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
    function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; }
    function buzz() { try { if (typeof hapticTap === "function") hapticTap(); } catch (e) {} }
    function svg(p, s) { return '<svg width="' + (s || 18) + '" height="' + (s || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; }

    var P = {
        home: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6 10v9h12v-9"/>',
        palette: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" opacity=".35"/>',
        bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
        spark: '<path d="M12 3.5l2.1 5.4 5.4 2.1-5.4 2.1L12 18.5l-2.1-5.4L4.5 11l5.4-2.1z"/>',
        broom: '<path d="M5 19h14"/><path d="M7 19l1.5-8h7L17 19"/><path d="M10 11V5h4v6"/>',
        sync: '<path d="M19 8a7.5 7.5 0 0 0-13-1.5L4.5 8"/><path d="M4.5 4v4h4"/><path d="M5 16a7.5 7.5 0 0 0 13 1.5l1.5-1.5"/><path d="M19.5 20v-4h-4"/>',
        user: '<circle cx="12" cy="8" r="3.4"/><path d="M5.5 19.5a6.5 6.5 0 0 1 13 0"/>',
        key: '<circle cx="8.5" cy="9" r="3.8"/><path d="M11.2 11.7L19 19.5"/><path d="M15.5 15.5l2-2"/>',
        lock: '<rect x="5.5" y="10.5" width="13" height="9" rx="2.4"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
        bolt: '<path d="M13 3.5L6 13.5h5l-1 7 7-10h-5z"/>',
        chat: '<path d="M5 6.5h14v9H11l-4 3.5v-3.5H5z"/>',
        wrench: '<path d="M14.5 6a4 4 0 0 0-5 5L4.5 16l3.5 3.5 5-5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z"/>',
        folder: '<path d="M4 7.5a1.5 1.5 0 0 1 1.5-1.5H10l2 2.2h6.5A1.5 1.5 0 0 1 20 9.7V17a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17z"/>',
        up: '<path d="M12 19V6"/><path d="M7 10.5l5-5 5 5"/>',
        down: '<path d="M12 5v13"/><path d="M7 13.5l5 5 5-5"/>',
        loop: '<path d="M17 4l3 3-3 3"/><path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H20"/><path d="M7 20l-3-3 3-3"/><path d="M20 13v1.5a2.5 2.5 0 0 1-2.5 2.5H4"/>',
        play: '<path d="M8.5 6v12l9.5-6z"/>',
        cc: '<rect x="3.5" y="6" width="17" height="12" rx="2.5"/><path d="M10.5 10.2a2.2 2.2 0 1 0 0 3.6"/><path d="M17 10.2a2.2 2.2 0 1 0 0 3.6"/>',
        ff: '<path d="M5 7v10l7-5z"/><path d="M12 7v10l7-5z"/>',
        book: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v14H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19"/>',
        info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><circle cx="12" cy="7.9" r=".9" fill="currentColor" stroke="none"/>',
        help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.6"/><circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"/>',
        gauge: '<path d="M4.5 16a7.5 7.5 0 1 1 15 0"/><path d="M12 16l4-5"/>',
        globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.6 2.8 2.6 14.2 0 17c-2.6-2.8-2.6-14.2 0-17z"/>',
        car: '<path d="M5 15.5V12l1.7-4.5h10.6L19 12v3.5"/><path d="M4 12h16"/><circle cx="8" cy="16" r="1.4"/><circle cx="16" cy="16" r="1.4"/>',
        share: '<circle cx="6" cy="12" r="2.3"/><circle cx="17" cy="6.5" r="2.3"/><circle cx="17" cy="17.5" r="2.3"/><path d="M8.1 11l6.8-3.4M8.1 13l6.8 3.4"/>',
        chev: '<path d="M7 10l5 5 5-5"/>',
        search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
        x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
        dot: '<circle cx="12" cy="12" r="3.2"/>'
    };
    var BYID = {
        setHome: "home", setTheme: "palette", setNotif: "bell", setTaste: "spark", setCacheSmart: "broom", setCacheClear: "broom", setCacheAuto: "sync",
        setSignOut: "user", setTmdb: "key", setGbooks: "key", setTpdb: "key", setOsKey: "key", setHotLock: "lock", setHsPreload: "bolt",
        setReddit: "chat", setRemoteDiag: "wrench", setOpenDir: "folder", setPickDir: "folder", setUl: "up", setRatio: "loop", setPlayer: "play",
        setSubLang: "cc", setPreloadNext: "ff", setGuide: "book", setCheckUpd: "down", setAutoUpd: "sync", aboutName: "info", ctHelpRow: "help",
        carSelfUpd: "down", carSelfUpdDirect: "down"
    };
    var SWITCHES = ["setHsPreload", "setPreloadNext", "setCacheAuto", "setAutoUpd", "setRemoteDiag", "clToggle"];
    var KW = {
        vaultWrap: "hot world adult 18+ lock unlock seal portal pin hide",
        carGroup: "car mode android auto pair screen drive", carVip: "18+ car premium",
        shareGroup: "share app qr send apk friend invite", whiteShareGroup: "white cap share clean family",
        langGroup: "language translate hindi spanish tamil", clSec: "cap link pc computer pair wifi devices sync",
        tasteGroup: "taste interests personalisation learned"
    };

    function iconFor(row) {
        for (var id in BYID) { if (row.querySelector("#" + id)) return BYID[id]; }
        if (row.id && BYID[row.id]) return BYID[row.id];
        var l = (row.textContent || "").toLowerCase();
        if (/download speed|speed/.test(l)) return "gauge";
        if (/language/.test(l)) return "globe";
        if (/signed in|account|profile/.test(l)) return "user";
        if (/pin|lock/.test(l)) return "lock";
        if (/name|device|pair|link/.test(l)) return "sync";
        return "dot";
    }

    /* ---------- enhance rows / switches (idempotent) ---------- */
    function labelOf(row) { var l = row.querySelector(".label, .cl-t"); return l ? l.textContent.replace(/\s+/g, " ").trim() : ""; }
    function paintSwitch(b) {
        var on = /^\s*on\s*$/i.test(b.textContent) || (b.classList.contains("primary") && !/^\s*off\s*$/i.test(b.textContent));
        b.setAttribute("aria-checked", on ? "true" : "false");
    }
    function makeSwitch(b) {
        if (!b || b.getAttribute("data-sp-sw")) return;
        b.setAttribute("data-sp-sw", "1"); b.classList.add("sp-sw"); b.setAttribute("role", "switch");
        var row = b.closest(".set-row, .cl-row"); var lab = row ? labelOf(row) : ""; if (lab) b.setAttribute("aria-label", lab);
        paintSwitch(b);
        try { new MutationObserver(function () { paintSwitch(b); }).observe(b, { childList: true, characterData: true, subtree: true }); } catch (e) {}
        b.addEventListener("click", function () { buzz(); setTimeout(function () { paintSwitch(b); }, 0); });
    }
    function arm(b, armedText) {   // two-step confirm for destructive buttons (WebView has no reliable confirm())
        if (!b || b.getAttribute("data-sp-danger")) return;
        b.setAttribute("data-sp-danger", "1"); b.classList.add("sp-danger");
        var t0 = b.textContent, timer = 0;
        b.addEventListener("click", function (e) {
            if (b.getAttribute("data-armed") === "1") { b.removeAttribute("data-armed"); clearTimeout(timer); b.textContent = t0; return; }   // 2nd tap: let the real handler run
            e.stopImmediatePropagation(); e.preventDefault(); buzz();
            t0 = b.textContent.replace(/\s*\?$/, ""); if (t0 === armedText) t0 = t0;
            b.setAttribute("data-armed", "1"); b.textContent = armedText;
            timer = setTimeout(function () { b.removeAttribute("data-armed"); b.textContent = t0; }, 3200);
        }, true);
    }
    function enhance(body) {
        QA(".set-row:not([data-sp]), .cl-row:not([data-sp])", body).forEach(function (row) {
            row.setAttribute("data-sp", "1");
            var ic = document.createElement("span"); ic.className = "sp-ic"; ic.setAttribute("aria-hidden", "true");
            ic.innerHTML = svg(P[iconFor(row)] || P.dot, 18);
            row.insertBefore(ic, row.firstChild);
            var ctl = QA("button,select,input", row);
            if (ctl.length > 1 || row.querySelector('input[type="text"]') || row.querySelector(".ct-acts2") || row.querySelector(".set-btns")) row.classList.add("sp-stack");
            if (row.querySelector('input[type="text"]') || row.querySelector(".ct-acts2")) row.classList.add("sp-field");
        });
        if (!body.getAttribute("data-sp-desc")) { body.setAttribute("data-sp-desc", "1"); body.addEventListener("click", function (e) { var d = e.target.closest && e.target.closest(".set-row .desc"); if (d && d.scrollHeight > d.clientHeight + 2 || d && d.classList.contains("sp-open")) d.classList.toggle("sp-open"); }); }
        SWITCHES.forEach(function (id) { var b = Q("#" + id, body); if (b) makeSwitch(b); });
        arm(Q("#setCacheClear", body), "Tap again to confirm");
        arm(Q("#setSignOut", body), "Tap again to sign out");
    }

    /* ---------- build ---------- */
    function head(icon, text, cls) {
        var h = document.createElement("div"); h.className = "set-sec-head sp-head" + (cls ? " " + cls : "");
        h.innerHTML = '<span class="ssh-ic">' + svg(P[icon] || P.dot, 15) + "</span><span>" + text + "</span>";
        return h;
    }
    function repairGroup() {   // the static Repair card moves INTO the scroll (it used to hang below it as a second scroller)
        var r = window.__spRep;
        if (!r) {
            var card = Q(".set-repair-wrap .set-repair"), res = Q("#repairResults"); if (!card) return null;
            var g = document.createElement("div"); g.className = "set-group sp-repair-grp"; g.id = "repairGroup";
            var row = document.createElement("div"); row.className = "set-row"; row.setAttribute("data-sp", "1");
            row.innerHTML = '<span class="sp-ic" aria-hidden="true">' + svg(P.wrench, 18) + '</span><div><div class="label">Repair</div><div class="desc">Something not working? Run a quick self-check. It restarts anything that stopped.</div></div>';
            var btn = card.querySelector("#repairBtn"); if (btn) row.appendChild(btn);
            g.appendChild(row); if (res) g.appendChild(res);
            r = window.__spRep = g;
        }
        var v = document.getElementById("view-settings"); if (v) v.classList.add("sp-view");
        return r;
    }
    function grp(el) { return el ? (el.closest(".set-group") || el) : null; }
    function direct(body, el) { while (el && el.parentNode !== body) el = el.parentNode; return el; }

    var errs = [];
    function S(fn, label, dflt) { try { return fn(); } catch (e) { errs.push(label + ": " + String((e && e.message) || e).slice(0, 90)); return dflt; } }   // one failing step never aborts the layout
    function arrange(body, opts) {
        if (!body || isDesk()) return;
        errs = []; if (window.CapSetPhone) window.CapSetPhone.err = "";
        try { arrangeInner(body, opts); } catch (e) { errs.push("arrange: " + String((e && e.message) || e).slice(0, 90)); }
        if (errs.length) { var m = errs.join(" ; "); try { window.CapSetPhone.err = m; console.warn("settings-phone", m); } catch (x) {} try { if (typeof diagEvent === "function") diagEvent("settings_arrange", "step_error", m, ""); } catch (x) {} }
    }
    function arrangeInner(body, opts) {
        opts = opts || {}; var white = !!opts.white;
        var kids = QA(":scope > *", body).filter(function (n) { return !n.classList.contains("sp-search"); });
        var used = [];
        function take(n) { n = direct(body, n); if (n && used.indexOf(n) < 0) used.push(n); return n; }
        var heads = {};
        QA(":scope > .set-sec-head", body).forEach(function (h) { heads[h.textContent.replace(/\s+/g, " ").trim().toLowerCase()] = h; });
        function H(k) { for (var t in heads) { if (t.indexOf(k) === 0) return heads[t]; } return null; }

        var nodes = {
            vault: Q("#vaultWrap", body), lib: grp(Q("#setHotLock", body)), pre: grp(Q("#setHsPreload", body)), red: Q("#redditGroup", body),
            diag: Q("#remoteDiagGroup", body), vip: Q(".carvip-wrap", body), taste: Q("#tasteGroup", body), car: Q("#carGroup", body),
            shareHead: H("share the app"), shareLead: Q(".share-lead", body), share: Q("#shareGroup", body), wshare: Q("#whiteShareGroup", body),
            langHead: H("language"), lang: Q(".lang-group", body), basics: grp(Q("#setHome", body)), storage: grp(Q("#setCacheSmart", body)),
            acctHead: H("account"), acct: Q("#profileGroup", body), keysHead: H("api keys"), keys: Q(".keys-group", body),
            dlHead: H("downloads"), dl: QA(".set-group", body).filter(function (g) { return g.matches('[data-page="downloads"]'); }),
            plHead: H("player"), pl: grp(Q("#setPlayer", body)), about: Q("#aboutGroup", body), help: Q("#helpGroup", body), upd: Q("#updGroup", body),
            carUpdHead: H("app updates") , carUpd: grp(Q("#carSelfUpd", body)), cl: Q("#clMount", body) || Q("#clSec", body)
        };
        if (nodes.cl) nodes.cl = direct(body, nodes.cl);

        var out = [];
        function add(n) { if (n && out.indexOf(n) < 0) out.push(n); }

        // 1. search (kept first)
        var search = S(function () { return Q(".sp-search", body) || buildSearch(body); }, "search", null);
        // 2. Hot World zone (std only)
        var zone = Q("#hotZone", body);
        if (!white && nodes.vault) {
            if (!zone) {
                zone = document.createElement("section"); zone.className = "hot-zone"; zone.id = "hotZone"; zone.setAttribute("aria-label", "Hot World");
                zone.innerHTML = '<div class="hz-label"><span class="hz-ic">' + svg(P.lock, 15) + '</span><span class="hz-t">Hot World</span><span class="hz-s">18+ &middot; everything for the hot side</span></div>';
            }
            [nodes.vault, nodes.lib, nodes.pre, nodes.red, nodes.taste, nodes.vip, nodes.diag].forEach(function (n) {
                if (n) { zone.appendChild(n); n.classList.add("in-hz"); }
            });
            add(zone);
        } else if (white && nodes.taste) { /* White: taste stays with the basics */ }
        if (white) { add(head("sliders", "General")); add(nodes.basics); if (nodes.taste) add(nodes.taste); }   // White: study-first basics lead
        // 3. car + car-app update, Cap Link, Share
        if (nodes.carUpd) { add(head("down", "App updates")); add(nodes.carUpd); }
        if (nodes.car) { add(head("car", "Car mode")); add(nodes.car); }
        if (nodes.cl) add(nodes.cl);
        if (nodes.shareHead) { nodes.shareHead.classList.add("sp-head"); add(nodes.shareHead); }
        [nodes.shareLead, Q("#shareHub", body), nodes.share, nodes.wshare].forEach(add);   // the 'send to a phone / PC' hub belongs inside Share
        // 4. language, general, account, keys (advanced), downloads, player, storage, updates, help, about
        if (nodes.langHead) { nodes.langHead.classList.add("sp-head"); add(nodes.langHead); }
        add(nodes.lang);
        if (!white) { add(head("sliders", "General")); add(nodes.basics); }
        if (nodes.acctHead) { nodes.acctHead.classList.add("sp-head"); add(nodes.acctHead); add(nodes.acct); }
        else if (nodes.acct) { add(head("user", "Account")); add(nodes.acct); }
        if (nodes.keysHead && nodes.keys) { nodes.keysHead.classList.add("sp-head", "sp-adv-head"); add(nodes.keysHead); add(nodes.keys); nodes.keys.classList.add("sp-adv-body"); }
        if (nodes.dlHead) { nodes.dlHead.classList.add("sp-head"); add(nodes.dlHead); }
        nodes.dl.forEach(add);
        if (nodes.plHead) { nodes.plHead.classList.add("sp-head"); add(nodes.plHead); }
        add(nodes.pl);
        add(head("broom", "Storage &amp; repair"));
        add(nodes.storage);
        var rep = S(repairGroup, "repair", null); if (rep) add(rep);
        add(head("down", "Updates"));
        add(nodes.upd);
        add(head("help", "Help &amp; about"));
        add(nodes.help); add(nodes.about);

        // anything unknown (future injections) stays, appended; drop the superseded old heads
        var drop = [H("general"), H("hot world"), H("about")];
        if (nodes.carUpd) drop.push(nodes.carUpdHead);
        kids.forEach(function (n) {
            if (out.indexOf(n) >= 0 || drop.indexOf(n) >= 0) return;
            if (zone && zone.contains(n)) return;
            if (n.classList.contains("sp-head")) return;
            out.push(n);
        });
        // drop stale generated heads from a previous arrange
        QA(":scope > .sp-head.sp-gen", body).forEach(function (h) { if (out.indexOf(h) < 0) h.remove(); });
        // keep Cap Link right before Share even if it mounts later: nothing to do (link.js anchors on the Share head)

        body.classList.add("sp");
        if (search) body.appendChild(search);
        out.forEach(function (n) { body.appendChild(n); });
        drop.forEach(function (h) { if (h && h.parentNode === body) h.remove(); });

        QA(".sp-head", body).forEach(function (h) { h.classList.add("sp-gen"); });
        S(function () { enhance(body); }, "enhance");
        S(function () { wireAdvanced(body); }, "advanced");
        S(function () { wireScroll(body); }, "scroll");
        S(function () { if (window.__spQuery) filter(body, window.__spQuery); }, "filter");
    }

    /* ---------- advanced (collapsible) ---------- */
    function wireAdvanced(body) {
        var h = Q(".sp-adv-head", body), g = Q(".sp-adv-body", body); if (!h || !g) return;
        var closed = ls("sp_adv_keys") !== "0";
        function paint() {
            g.classList.toggle("sp-closed", closed); h.setAttribute("aria-expanded", closed ? "false" : "true");
            if (!closed) { g.classList.remove("sp-in"); void g.offsetWidth; g.classList.add("sp-in"); }
        }
        if (!h.querySelector(".sp-chev")) {
            var c = document.createElement("span"); c.className = "sp-chev"; c.innerHTML = svg(P.chev, 16); h.appendChild(c);
            h.setAttribute("role", "button"); h.tabIndex = 0;
            var t = function () { closed = !closed; ls("sp_adv_keys", closed ? "1" : "0"); buzz(); paint(); };
            h.addEventListener("click", t);
            h.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); t(); } });
        }
        paint();
    }

    /* ---------- scroll memory ---------- */
    var scrollWired = false;
    function wireScroll(body) {
        if (!scrollWired) {
            scrollWired = true;
            var raf = 0;
            body.addEventListener("scroll", function () {
                if (raf) return; raf = requestAnimationFrame(function () { raf = 0; if (body.scrollTop > 0 || window.__spRestored) { window.__spScroll = body.scrollTop;  } });
            }, { passive: true });
        }
        if (Q("#capTut.on, #capTut:not([hidden])") && document.getElementById("capTut")) return;
        var y = window.__spScroll || 0;   // in-place rebuilds only (unlock/seal, language): leaving Settings resets it, so inset_audit still sees the page top
        window.__spRestored = false;
        if (y > 0) requestAnimationFrame(function () { requestAnimationFrame(function () { body.scrollTop = y; window.__spRestored = true; }); }); else window.__spRestored = true;
    }

    /* ---------- search ---------- */
    function buildSearch(body) {
        var s = document.createElement("div"); s.className = "sp-search";
        s.innerHTML = '<label class="sp-sf"><span class="sp-sf-ic">' + svg(P.search, 17) + '</span><input type="search" id="spSearch" placeholder="Search settings" aria-label="Search settings" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"><button type="button" class="sp-sf-x" aria-label="Clear search" hidden>' + svg(P.x, 15) + '</button></label>';
        var inp = s.querySelector("input"), x = s.querySelector(".sp-sf-x");
        inp.addEventListener("input", function () { window.__spQuery = inp.value; x.hidden = !inp.value; filter(body, inp.value); });
        x.addEventListener("click", function () { inp.value = ""; window.__spQuery = ""; x.hidden = true; filter(body, ""); inp.focus(); });
        return s;
    }
    function wordHas(txt, t) { var i = -1; while ((i = txt.indexOf(t, i + 1)) >= 0) { if (i === 0 || /[^a-z0-9]/.test(txt.charAt(i - 1))) return true; } return false; }
    function filter(body, q) {
        q = (q || "").toLowerCase().trim();
        var toks = q ? q.split(/\s+/) : [];
        body.classList.toggle("sp-searching", !!q);
        var inp = Q("#spSearch", body); if (inp && inp.value !== (window.__spQuery || "") && !inp.matches(":focus")) { inp.value = window.__spQuery || ""; var xb = Q(".sp-sf-x", body); if (xb) xb.hidden = !inp.value; }
        var units = QA(".set-row, .cl-row, .vault-wrap, .carvip-wrap, .car-group, .app-share-card, .share-lead, .lang-group, .upd-banner, .cl-sec", body);
        units.forEach(function (u) {
            // a unit nested in another matched container is judged by that container only when it is a pure block
            var txt = (u.textContent || "").toLowerCase() + " " + (u.id ? (KW[u.id] || "") : "") + " " + (u.classList.contains("lang-group") ? KW.langGroup : "") + " " + (u.classList.contains("carvip-wrap") ? KW.carVip : "");
            var ok = !toks.length || toks.every(function (t) { return wordHas(txt, t); });
            u.classList.toggle("sp-hide", !ok);
        });
        QA(".set-group, .cl-group", body).forEach(function (g) {
            var rows = QA(".set-row, .cl-row, .lang-grid, .upd-banner", g);
            if (g.classList.contains("lang-group")) return;
            g.classList.toggle("sp-hide", !!toks.length && !!rows.length && rows.every(function (r) { return r.classList.contains("sp-hide"); }));
        });
        function _unused(n) { return !n.classList.contains("sp-hide") && !n.closest(".sp-hide:not(.sp-head)") || (!n.classList.contains("sp-hide") && n.closest(".sp-hide:not(.sp-head)") === null); }
        var zone = Q("#hotZone", body);
        if (zone) zone.classList.toggle("sp-hide", !!toks.length && !QA(".set-row, .vault-wrap, .carvip-wrap", zone).some(function (n) { return !n.classList.contains("sp-hide") && !n.closest(".set-group.sp-hide"); }));
        // sections: a head plus everything after it up to the next head. Visible only if one of its real units still matches.
        var seq = QA(":scope > *", body), UN = ".set-row, .cl-row, .vault-wrap, .carvip-wrap, .car-group, .app-share-card, .share-lead, .lang-group, .set-group, .cl-sec";
        for (var i = 0; i < seq.length; i++) {
            var n = seq[i];
            if (!n.classList.contains("sp-head") && !n.classList.contains("set-sec-head")) continue;
            var sec = [], vis = false;
            for (var j = i + 1; j < seq.length; j++) {
                var m = seq[j];
                if (m.classList.contains("sp-head") || m.classList.contains("set-sec-head") || m.id === "hotZone") break;
                if (m.classList.contains("sp-search") || m.classList.contains("sp-empty")) continue;
                sec.push(m);
                var us = m.matches(UN) ? [m] : QA(UN, m);
                if (m.id === "clMount") us = QA(".cl-sec", m);
                if (us.some(function (u) { return !u.classList.contains("sp-hide") && !m.hidden; })) vis = true;
            }
            var hideSec = !!toks.length && !vis;
            n.classList.toggle("sp-hide", hideSec);
            sec.forEach(function (m) { if (hideSec) m.classList.add("sp-hide"); else if (!m.matches(UN) && m.id !== "clMount") m.classList.remove("sp-hide"); });
        }
        var emp = Q(".sp-empty", body);
        var visibleAny = !toks.length || QA(".set-row, .cl-row, .vault-wrap, .car-group, .app-share-card, .lang-group, .carvip-wrap", body).some(function (n) {
            if (n.classList.contains("sp-hide")) return false;
            var p = n.parentNode; while (p && p !== body) { if (p.classList && p.classList.contains("sp-hide")) return false; p = p.parentNode; }
            return true;
        });
        if (!visibleAny) {
            if (!emp) { emp = document.createElement("div"); emp.className = "sp-empty"; body.appendChild(emp); }
            emp.textContent = 'No settings match "' + q + '"'; emp.hidden = false;
        } else if (emp) emp.hidden = true;
    }

    /* ---------- late mounts (Cap Link, Help card) ---------- */
    var lateQ = false;
    function late() {
        var body = document.getElementById("settingsBody"); if (!body || !body.classList.contains("sp")) return;
        if (!Q(".set-row:not([data-sp]), .cl-row:not([data-sp]), #clToggle:not([data-sp-sw])", body)) return;
        enhance(body);
        if (window.__spQuery) filter(body, window.__spQuery);
    }
    try {
        new MutationObserver(function () { if (lateQ) return; lateQ = true; requestAnimationFrame(function () { lateQ = false; late(); }); })
            .observe(document.body, { childList: true, subtree: true });
    } catch (e) {}

    try { var sv = window.switchView; if (typeof sv === "function" && !sv.__sp) { var w = function (v) { if (v !== "settings") window.__spScroll = 0; return sv.apply(this, arguments); }; w.__sp = 1; window.switchView = w; } } catch (e) {}
    window.CapSetPhone = {
        arrange: arrange, filter: function (q) { var b = document.getElementById("settingsBody"); window.__spQuery = q || ""; if (b) filter(b, q || ""); },
        goto: function (id) { var el = document.getElementById(id), b = document.getElementById("settingsBody"); if (!el || !b) return false; window.__spScroll = 0; try { el.scrollIntoView({ block: "start" }); } catch (e) {} return true; }
    };
    P.sliders = '<line x1="4" y1="8" x2="20" y2="8"/><circle cx="9" cy="8" r="2.3"/><line x1="4" y1="16" x2="20" y2="16"/><circle cx="15" cy="16" r="2.3"/>';
    /* LOAD-ORDER RACE (alpha.1 bug): on a slow phone buildSettings() (started by app.js) can finish BEFORE this later script has run,
       so arrange() was skipped and the old layout stayed. If Settings is already built and not arranged, arrange it now. */
    try {
        var _b0 = document.getElementById("settingsBody");
        if (_b0 && !_b0.classList.contains("sp") && _b0.querySelector("#setHome")) arrange(_b0, { white: (typeof IS_WHITE !== "undefined") ? !!IS_WHITE : false });
    } catch (e) { try { window.CapSetPhone.err = "late: " + e.message; } catch (x) {} }
    window.addEventListener("load", function () {   // belt and braces: one more check once everything has loaded
        try { var b = document.getElementById("settingsBody"); if (b && !b.classList.contains("sp") && b.querySelector("#setHome")) arrange(b, { white: (typeof IS_WHITE !== "undefined") ? !!IS_WHITE : false }); } catch (e) {}
    });
})();
