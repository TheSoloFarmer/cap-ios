/* Share hub: ONE universal Share section for every edition and platform.
   Each app (The Cap for Android, The White Cap, The Cap for PC) gets the same three ways to share:
   a QR code, a link, and "send the app". Shared by the phone UI and the PC UI (platform-neutral: bridge calls only).
   Replaces the two old per-edition share cards in Settings. */
(function () {
    "use strict";
    var DESKTOP = !!window.__CAP_DESKTOP;
    function isWhite() { try { return !!IS_WHITE; } catch (e) { return false; } }
    function G(name, dflt) { try { return (0, eval)(name); } catch (e) { return dflt; } }   // read app.js top-level consts
    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
    function toastMsg(m, err) { try { if (window.CapDesktop && CapDesktop.toast) return CapDesktop.toast(m, err); } catch (e) {} try { toast(m, err); } catch (e) {} }
    function call(name) {
        var args = Array.prototype.slice.call(arguments, 1);
        try { return window.pywebview.api[name].apply(null, args); } catch (e) { return Promise.resolve(null); }
    }
    function qr(url) { try { return window.capQrSrc ? window.capQrSrc(url) : ""; } catch (e) { return ""; } }
    function shortUrl(u) { return String(u || "").replace(/^https?:\/\//, "").replace(/\/$/, ""); }

    var SVG = {
        android: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.6 10.4a5.4 5.4 0 0 1 10.8 0z"/><path d="M8.9 5.3 7.7 3.3M15.1 5.3l1.2-2"/><circle cx="10" cy="7.9" r=".55" fill="currentColor" stroke="none"/><circle cx="14" cy="7.9" r=".55" fill="currentColor" stroke="none"/><path d="M6.6 12.1h10.8v5.9a1.7 1.7 0 0 1-1.7 1.7H8.3a1.7 1.7 0 0 1-1.7-1.7z"/><path d="M3.9 12.4v4.6M20.1 12.4v4.6M9.6 19.7v1.9M14.4 19.7v1.9"/></svg>',
        windows: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.6 5.4 11 4.4v7H3.6zM12.4 4.2 20.4 3.1v8.3h-8zM3.6 12.6H11v7l-7.4-1zM12.4 12.6h8v8.3l-8-1.1z"/></svg>',
        link: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11.5 4.5"/><path d="M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07L12.5 19.5"/></svg>',
        send: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/></svg>',
        phone: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/></svg>',
        pc: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>'
    };

    // Permanent public download of the Windows installer (a GitHub release tagged pc-latest that is replaced on every PC build).
    var PC_URL = "https://github.com/TheSoloFarmer/cap-releases/releases/download/pc-latest/TheCap-PC-Setup.exe";
    var state = { targets: null, info: {} };

    function targets() {
        var CAP_URL = G("CAP_URL", ""), WHITE_URL = G("WHITE_URL", "");
        var pcPublic = window.CAP_PC_URL || (state.info && state.info.public_pc_url) || PC_URL;
        var list = [];
        if (!isWhite()) {
            list.push({
                id: "cap", cls: "cap", name: "The Cap", platform: "android", platLabel: "Android", icon: SVG.android,
                badge: "18+ \u00b7 Everything", url: CAP_URL,
                pitch: "The whole world in one app: movies, series, study and the 18+ side. For the friends who will actually get it.",
                msg: "Get The Cap - movies, shows, anime & more on your phone:\n" + CAP_URL
            });
        }
        list.push({
            id: "white", cls: "white", name: "The White Cap", platform: "android", platLabel: "Android", icon: SVG.android,
            badge: "Clean \u00b7 Safe for anyone", url: WHITE_URL,
            pitch: "The clean half: Study and Movies only, hard-filtered. Made for family, students, a younger cousin.",
            msg: "Try The White Cap - a clean, family-safe Study & Movies app:\n" + WHITE_URL
        });
        if (!isWhite()) {
            list.push({
                id: "pc", cls: "cap", name: "The Cap", platform: "windows", platLabel: "Windows", icon: SVG.windows,
                badge: "Everything \u00b7 Big screen", url: pcPublic || (DESKTOP ? (state.info.lan_url || "") : ""),
                local: !pcPublic,
                pitch: "The same app laid out for a computer: bigger screen, keyboard shortcuts, and it links with your phone.",
                msg: "Get The Cap for Windows:\n" + (pcPublic || state.info.lan_url || "")
            });
        }
        return list;
    }

    function cardHtml(t) {
        var hasUrl = !!t.url;
        var qrHtml = hasUrl
            ? '<div class="sh-qr"><img alt="QR" data-qr="' + esc(t.url) + '"><div class="sh-qr-cap">' + esc(t.local ? "Scan on the same Wi-Fi" : "Scan to install") + '</div><div class="sh-qr-link">' + esc(shortUrl(t.url)) + '</div></div>'
            : '<div class="sh-qr sh-qr-empty"><div class="sh-qr-cap">' + esc(DESKTOP ? "Getting a link ready..." : "No public link yet. Use Send app, or pair a computer in Cap Link.") + '</div></div>';
        return '<div class="app-share-card ' + t.cls + ' sh-card" data-sh="' + t.id + '">'
            + '<div class="asc-glow" aria-hidden="true"></div>'
            + '<div class="asc-head"><div class="app-tile ' + t.cls + ' sh-tile"><img src="assets/hat-256.png" alt=""></div>'
            + '<div class="asc-id"><div class="asc-name">' + esc(t.name) + '</div>'
            + '<div class="sh-plat sh-plat-' + t.platform + '">' + t.icon + '<span>For ' + esc(t.platLabel) + '</span></div></div>'
            + '<div class="sh-logo sh-logo-' + t.platform + '" aria-hidden="true">' + t.icon + '</div></div>'
            + '<span class="asc-badge ' + (t.id === "white" ? "clean" : "adult") + '">' + esc(t.badge) + '</span>'
            + '<p class="asc-pitch">' + esc(t.pitch) + '</p>'
            + qrHtml
            + '<div class="share-actions sh-actions">'
            + '<button class="btn share-btn" data-act="link"' + (hasUrl ? "" : " disabled") + '>' + SVG.link + '<span>' + (DESKTOP ? "Copy link" : "Share link") + '</span></button>'
            + '<button class="btn share-btn ghost" data-act="send">' + SVG.send + '<span>Send app</span></button>'
            + '</div></div>';
    }

    function doAct(t, kind) {
        if (kind === "link") {
            call("share_text", t.msg);
            if (DESKTOP) toastMsg("Link copied");
            return;
        }
        // send the app itself
        if (t.platform === "windows") {
            if (DESKTOP) { call("share_app_apk", "pc").then(function (r) { if (!r || r.ok === false) toastMsg("Could not start sharing", true); else toastMsg("Share page opened. Scan its QR from the other device."); }); }
            else {
                call("link_apps").then(function (r) {
                    var has = !!(r && r.ok && (r.apps || []).some(function (a) { return a.platform === "windows" && a.available; }));
                    if (has) call("link_app_share", "windows"); else toastMsg("Pair your computer in Cap Link, then tap Get The Cap for PC there first.", true);
                });
            }
            return;
        }
        // Android app
        call("share_app_apk", t.id === "white" ? "white" : "cap").then(function (r) {
            if (r && r.ok === false && !DESKTOP) toastMsg("Share the link instead: that app file is not on this phone.", true);
            else if (DESKTOP && r && r.ok) toastMsg("Share page opened. Scan its QR from the phone.");
        });
    }

    // The app never carries another platform's installer. "Send app" first checks whether the file is on this
    // device; if not it is fetched once (cached, clearable), with live progress, and then shared.
    var waiting = {};     // app id -> true while a prepare is running
    function sendBtn(id) { return document.querySelector('#shareHub [data-sh="' + id + '"] button[data-act="send"]'); }
    function setBusy(id, label) {
        var b = sendBtn(id); if (!b) return;
        var sp = b.querySelector("span");
        if (label) { b.setAttribute("data-busy", "1"); b.disabled = true; if (sp) sp.textContent = label; }
        else { b.removeAttribute("data-busy"); b.disabled = false; if (sp) sp.textContent = "Send app"; }
    }
    function act(t, kind) {
        if (kind !== "send") return doAct(t, kind);
        if (t.platform === "windows" && !DESKTOP && PC_URL) return doAct(t, "link");
        if (waiting[t.id]) return;
        call("share_app_status", t.id).then(function (s) {
            if (!s || s.ok === false || s.state === "ready") return doAct(t, "send");
            var mb = s.size ? Math.max(1, Math.round(s.size / 1048576)) + " MB" : "the app file";
            toastMsg("Getting " + mb + " once so it can be shared. It is kept so you will not need to download it again.");
            waiting[t.id] = true; setBusy(t.id, "Preparing...");
            call("share_app_prepare", t.id).then(function (r) {
                if (!r || r.ok === false) { waiting[t.id] = false; setBusy(t.id, ""); toastMsg("Could not get the app file", true); }
                else if (r.ready) { waiting[t.id] = false; setBusy(t.id, ""); doAct(t, "send"); }
            });
        });
    }
    function onPrep(p) {
        if (!p || !p.id) return;
        var t = targets().filter(function (x) { return x.id === p.id; })[0];
        if (p.state === "running") {
            var pct = p.total ? Math.min(99, Math.round(p.done * 100 / p.total)) : 0;
            setBusy(p.id, p.total ? "Preparing " + pct + "%" : "Preparing...");
        } else if (p.state === "done") {
            waiting[p.id] = false; setBusy(p.id, "");
            if (t) doAct(t, "send");
        } else if (p.state === "error") {
            waiting[p.id] = false; setBusy(p.id, "");
            toastMsg("Could not get the app file: " + (p.error || "try again"), true);
        }
    }
    (function hookPush() {
        // plain, one-shot wrap of the app's push channel (never an accessor: a getter/setter here recurses forever
        // as soon as another script wraps __thecap_push too, which silently killed every push event)
        var prev = window.__thecap_push;
        if (prev && prev.__hub) return;
        var wrapped = function (m) {
            try { if (m && m.event === "share_prep") onPrep(m.payload); } catch (e) {}
            return prev ? prev.apply(this, arguments) : undefined;
        };
        wrapped.__hub = true;
        window.__thecap_push = wrapped;
    })();

    function build(host) {
        var wrap = document.createElement("div");
        wrap.className = "sh-hub";
        wrap.id = "shareHub";
        var ts = targets();
        var groups = [
            { p: "android", title: "For Android phones", sub: "Install on any Android phone or tablet.", icon: SVG.android },
            { p: "windows", title: "For Windows computers", sub: "Install on any Windows PC or laptop.", icon: SVG.windows }
        ];
        wrap.innerHTML = groups.map(function (g) {
            var items = ts.filter(function (x) { return x.platform === g.p; });
            if (!items.length) return "";
            return '<section class="sh-group sh-group-' + g.p + '"><header class="sh-group-head"><span class="sh-group-logo">' + g.icon + '</span>'
                + '<span class="sh-group-txt"><b>' + g.title + '</b><i>' + g.sub + '</i></span></header>'
                + '<div class="sh-grid">' + items.map(cardHtml).join("") + '</div></section>';
        }).join("");
        wrap.addEventListener("click", function (e) {
            var b = e.target.closest("button[data-act]"); if (!b) return;
            var card = b.closest("[data-sh]"); var id = card && card.getAttribute("data-sh");
            var t = targets().filter(function (x) { return x.id === id; })[0]; if (t) act(t, b.getAttribute("data-act"));
        });
        fillQr(wrap);
        return wrap;
    }

    function fillQr(root) {
        function go(tries) {
            [].forEach.call(root.querySelectorAll("img[data-qr]"), function (im) {
                if (im.getAttribute("src")) return;
                var s = qr(im.getAttribute("data-qr"));
                if (s) im.setAttribute("src", s);
            });
            if (tries > 0 && root.querySelector("img[data-qr]:not([src])")) setTimeout(function () { go(tries - 1); }, 400);
        }
        go(6);
    }

    function install() {
        var old1 = document.getElementById("shareGroup"), old2 = document.getElementById("whiteShareGroup");
        if (!old1 || document.getElementById("shareHub")) return;
        var hub = build();
        old1.parentNode.insertBefore(hub, old1);
        old1.remove(); if (old2) old2.remove();
        if (!state.asked && DESKTOP && window.IntersectionObserver) {   // start the LAN share page only once the Share section is actually on screen
            var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { state.asked = true; io.disconnect(); refreshInfo(); } });
            io.observe(hub);
        }
    }

    function refreshInfo() {
        // desktop: ask the host for its LAN share page so the PC card has a real QR/link even before a public one exists
        if (!DESKTOP) return Promise.resolve();
        return call("share_targets").then(function (r) { if (r && r.ok) { state.info = r; var h = document.getElementById("shareHub"); if (h) { var p = h.parentNode; h.remove(); p.insertBefore(build(), p.firstChild); install(); } } });
    }

    var scheduled = false;
    var mo = new MutationObserver(function () {
        if (scheduled) return; scheduled = true;
        requestAnimationFrame(function () { scheduled = false; try { install(); } catch (e) {} });
    });
    function start() {
        mo.observe(document.body, { childList: true, subtree: true });
        try { install(); } catch (e) {}
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
    window.CapShareHub = { refresh: refreshInfo };
})();

