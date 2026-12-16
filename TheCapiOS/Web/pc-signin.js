/* Phone side of "Sign in a PC": Settings > Account > Sign in a PC (scan the code a PC shows, type its number, approve) and the
   list of PCs signed in with this account (Remove = that PC is signed out within minutes). Native bridge: PcSignIn.kt
   (pcsignin_scan / _lookup / _approve / _deny / _list / _revoke; push event pcsignin_scanned). Cap only (the White edition has no PC). */
(function () {
    "use strict";
    if (window.__pcSignIn) return; window.__pcSignIn = 1;
    var CSS = '.pcs-row{display:flex;align-items:center;gap:10px}.pcs-list{margin:8px 0 2px;display:flex;flex-direction:column;gap:6px}' +
        '.pcs-pc{display:flex;align-items:center;gap:10px;padding:9px 11px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:12px;background:var(--bg-elev,rgba(255,255,255,.04))}' +
        '.pcs-pc svg{flex:none;color:var(--accent,#e8be55)}.pcs-pc .m{flex:1;min-width:0}.pcs-pc .n{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '.pcs-pc .s{font-size:12px;opacity:.65;margin-top:1px}.pcs-pc button{min-height:40px}' +
        '.pcs-sheet{position:fixed;left:0;right:0;bottom:0;z-index:99990;max-height:calc(100% - max(var(--safe-t,0px),var(--sat,0px),env(safe-area-inset-top,0px)) - 24px);overflow-y:auto;box-sizing:border-box;' +
        'padding:20px 18px calc(max(var(--safe-b,0px),var(--sab,0px),env(safe-area-inset-bottom,0px)) + 18px);background:var(--bg-elev,#1c1c1f);border-radius:22px 22px 0 0;box-shadow:0 -16px 50px rgba(0,0,0,.55);color:var(--text,#f5f5f7)}' +
        '.pcs-sheet.pcs-top{top:calc(max(var(--safe-t,0px),var(--sat,0px),env(safe-area-inset-top,0px)) + 10px);bottom:auto;left:10px;right:10px;padding-bottom:18px;border-radius:22px;box-shadow:0 12px 50px rgba(0,0,0,.55)}' +
        '.pcs-scrim{position:fixed;left:0;right:0;top:0;bottom:0;z-index:99980;background:rgba(0,0,0,.55)}' +
        '.pcs-sheet h3{margin:0 0 4px;font-size:19px}.pcs-sheet .pn{font-size:17px;font-weight:700;color:var(--accent,#e8be55);margin:10px 0 2px}.pcs-sheet .pl{opacity:.7;font-size:13px;margin-bottom:14px}' +
        '.pcs-sheet label{display:block;font-size:13px;opacity:.8;margin-bottom:6px}.pcs-code{width:100%;box-sizing:border-box;min-height:52px;font-size:26px;letter-spacing:8px;text-align:center;border-radius:12px;border:1px solid var(--border-strong,rgba(255,255,255,.2));background:var(--bg,#111);color:inherit}' +
        '.pcs-err{min-height:18px;color:var(--red,#ff453a);font-size:13px;margin:8px 0}.pcs-act{display:flex;gap:10px;margin-top:8px}.pcs-act button{flex:1;min-height:48px}' +
        '.pcs-warn{font-size:12px;opacity:.65;margin-top:10px;line-height:1.4}';
    var IC = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="14" height="10" rx="1.6"/><path d="M6.5 17.5h6M9.5 14v3.5"/><rect x="16.5" y="9" width="5" height="10" rx="1.4"/></svg>';
    function E(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function say(m, err) { try { if (typeof toast === "function") toast(m, !!err); } catch (e) {} }
    function api() { try { return window.callApi.apply(null, arguments); } catch (e) { return Promise.resolve(null); } }
    function css() { if (document.getElementById("pcsCss")) return; var s = document.createElement("style"); s.id = "pcsCss"; s.textContent = CSS; document.head.appendChild(s); }
    var ERR = { bad_code: "That number does not match the one on the PC.", locked: "Too many wrong numbers. Show a new code on the PC.", expired: "This code expired. Show a new one on the PC.",
        offline: "No connection. Try again.", auth: "Please sign in on this phone again.", rate: "Too many tries. Wait a minute.", mint_failed: "Could not sign in the PC. Try again." };
    function ago(sec) { var s = Math.max(0, Math.round(Date.now() / 1000 - sec)); return s < 120 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 172800 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " days ago"; }
    function place(p) { return [p.city, p.country].filter(Boolean).join(", "); }

    function closeSheet() { ["pcsSheet", "pcsScrim"].forEach(function (i) { var n = document.getElementById(i); if (n) n.remove(); }); }
    function openApprove(id) {
        css(); closeSheet();
        var sc = document.createElement("div"); sc.id = "pcsScrim"; sc.className = "pcs-scrim"; document.body.appendChild(sc);
        var sh = document.createElement("div"); sh.id = "pcsSheet"; sh.className = "pcs-sheet"; sh.setAttribute("role", "dialog"); sh.setAttribute("aria-modal", "true");
        sh.innerHTML = '<h3>Sign in a PC</h3><div class="pl">Checking the request...</div>'; document.body.appendChild(sh);
        sc.onclick = function () { closeSheet(); };
        api("pcsignin_lookup", id).then(function (r) {
            if (!r || !r.ok) { sh.innerHTML = '<h3>Sign in a PC</h3><div class="pcs-err">' + E(ERR[r && r.error] || ERR.expired) + '</div><div class="pcs-act"><button class="btn" id="pcsX">Close</button></div>'; sh.querySelector("#pcsX").onclick = closeSheet; return; }
            sh.innerHTML = '<h3>Sign in this PC?</h3><div class="pn">' + E(r.name || "Windows PC") + '</div>' +
                '<div class="pl">' + E(place(r) || "Location unknown") + (r.ip ? " &middot; " + E(r.ip) : "") + '</div>' +
                '<label for="pcsCode">Type the number shown on the PC screen</label><input class="pcs-code" id="pcsCode" inputmode="numeric" maxlength="7" autocomplete="one-time-code" placeholder="000 000">' +
                '<div class="pcs-err" id="pcsErr"></div><div class="pcs-act"><button class="btn" id="pcsNo">Not me</button><button class="btn primary" id="pcsYes">Approve</button></div>' +
                '<div class="pcs-warn">Only approve a PC that is in front of you. This signs it in to your account without a password.</div>';
            sh.classList.add("pcs-top");   /* top-anchored: the soft keyboard (not resized away on Android 15 edge-to-edge) never covers the code field or buttons */
            var inp = sh.querySelector("#pcsCode"), err = sh.querySelector("#pcsErr"), yes = sh.querySelector("#pcsYes");
            try { inp.focus(); } catch (e) {}
            sh.querySelector("#pcsNo").onclick = function () { api("pcsignin_deny", id); closeSheet(); };
            yes.onclick = function () {
                var code = inp.value.replace(/\D/g, "");
                if (code.length !== 6) { err.textContent = "Enter the 6 digits."; return; }
                yes.disabled = true; err.textContent = "";
                api("pcsignin_approve", id, code).then(function (a) {
                    if (a && a.ok) { closeSheet(); say("PC signed in"); return refresh(); }
                    yes.disabled = false; err.textContent = ERR[a && a.error] || "Something went wrong. Try again.";
                    if (a && (a.error === "locked" || a.error === "expired")) yes.style.display = "none";
                });
            };
        });
    }

    function pcRow(p) {
        return '<div class="pcs-pc" data-pc="' + E(p.pc_id) + '">' + IC + '<div class="m"><div class="n">' + E(p.name || "Windows PC") + '</div><div class="s">' +
            E(place(p) || "") + (place(p) ? " &middot; " : "") + "active " + E(ago(p.last_seen)) + '</div></div><button class="btn small" data-rm="1">Remove</button></div>';
    }
    function refresh() {
        var box = document.getElementById("pcsList"); if (!box) return Promise.resolve();
        return api("pcsignin_list").then(function (r) {
            box = document.getElementById("pcsList"); if (!box) return;
            var a = (r && r.pcs) || [];
            box.innerHTML = a.length ? a.map(pcRow).join("") : "";
            Array.prototype.forEach.call(box.querySelectorAll("[data-rm]"), function (b) {
                b.onclick = function () {
                    var id = b.parentNode.getAttribute("data-pc");
                    if (!window.confirm("Sign this PC out of your account?")) return;
                    b.disabled = true;
                    api("pcsignin_revoke", id).then(function (x) { say(x && x.ok ? "PC removed. It signs out within a few minutes." : "Could not remove it. Try again.", !(x && x.ok)); refresh(); });
                };
            });
        });
    }

    function inject() {
        var g = document.getElementById("profileGroup") || (function () { var b = document.getElementById("setSignOut"); return b && b.closest ? b.closest(".set-group") : null; })();
        if (!g || document.getElementById("pcsRow")) return;
        if (typeof IS_WHITE !== "undefined" && IS_WHITE) return;
        css();
        var d = document.createElement("div");
        d.id = "pcsRow";
        d.innerHTML = '<div class="set-row"><div><div class="label">Sign in a PC</div><div class="desc">Scan the code on your PC login screen. No password is typed on the PC.</div></div>' +
            '<button class="btn small primary" id="pcsScan">Scan code</button></div><div class="pcs-list" id="pcsList"></div>';
        g.appendChild(d);
        d.querySelector("#pcsScan").onclick = function () {
            api("pcsignin_scan").then(function (r) { if (!r || r.ok === false) say((r && r.error) || "Could not open the camera", true); });
        };
        refresh();
    }
    var t = 0;
    new MutationObserver(function () { if (t) return; t = setTimeout(function () { t = 0; inject(); }, 250); }).observe(document.documentElement, { childList: true, subtree: true });

    // scan result (this scanner is shared with Cap Link, so a sign-in code scanned anywhere lands here)
    var prev = window.__thecap_push;
    window.__thecap_push = function (msg) {
        try { if (msg && msg.event === "pcsignin_scanned") { var p = msg.payload || {}; if (p.ok && p.id) openApprove(p.id); else say("That is not a PC sign-in code.", true); return; } } catch (e) {}
        return prev ? prev.apply(this, arguments) : undefined;
    };
    window.PcSignIn = { open: openApprove, refresh: refresh };
})();
