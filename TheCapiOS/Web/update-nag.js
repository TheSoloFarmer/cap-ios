/* UN-fix: the DAILY front-door update prompt (phone: The Cap + The White Cap; the PC has its own in pc-update.js).
   While a newer version exists: once per day (on open, and when the app comes back to the front) show a calm sheet with
   "Update now" (gold) and "Later" (asks again tomorrow, a never-ending daily nudge until updated). Never blocks, unless the
   update is marked mandatory (then no "Later"). Not in the first 10 minutes after the app first ran this, not while Hot Scroll
   or a full-screen video is up (it waits). Also a small banner on Home with the same Update button, and a dot on Settings.
   Lives in the WEB layer on purpose: an OTA reaches every old install, so even old versions get nagged to update.
   Uses the existing bridge calls (check_update -> update_info push, download_update -> update_progress/update_result).
   The policy is the pure function due() below (tested in testing/update-nag). No emoji, inline SVG only. */
(function () {
    "use strict";
    var DAY = 24 * 3600e3, GRACE = 10 * 60e3, MAND_GAP = 30 * 60e3, INFO_TTL = 3 * 3600e3;

    /* o: {available, mandatory, now, firstSeen, lastNag, fullscreen} -> show the prompt now? */
    function due(o) {
        if (!o.available || o.fullscreen) return false;
        if (o.firstSeen && o.now - o.firstSeen < GRACE) return false;
        if (!o.lastNag || o.lastNag > o.now + 60e3) return true;          // never asked / clock set back: ask, never stall
        return o.now - o.lastNag >= (o.mandatory ? MAND_GAP : DAY);
    }
    if (typeof module !== "undefined" && module.exports) module.exports = { due: due, DAY: DAY, GRACE: GRACE };
    if (typeof window === "undefined" || window.__CAP_DESKTOP || !window.AndroidApi || window.__capUpdateNag) return;
    window.__capUpdateNag = true;

    var $ = function (s) { return document.querySelector(s); };
    var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    var S = { info: null, infoAt: 0, wantNag: false, dlg: null, dl: false, pct: 0, timer: null, ready: false };

    /* ---- durable bookkeeping (native KV; localStorage fallback) ---- */
    function kvGet(k) {
        try { if (typeof _kvGet === "function") { var r = _kvGet(k); if (r && r.supported && r.value != null) return +r.value || 0; } } catch (e) {}
        try { return +localStorage.getItem(k) || 0; } catch (e) { return 0; }
    }
    function kvSet(k, v) {
        try { if (typeof _kvSet === "function" && _kvSet(k, String(v))) return; } catch (e) {}
        try { localStorage.setItem(k, String(v)); } catch (e) {}
    }
    var K_LAST = "un_last_nag", K_FIRST = "un_first_seen";
    function firstSeen() { var f = kvGet(K_FIRST); if (!f) { f = Date.now(); kvSet(K_FIRST, f); } return f; }

    function fullscreen() {
        if (document.fullscreenElement) return true;
        var a = $("#view-hotscroll.active, #view-studyscroll.active");
        if (a) return true;
        var vs = document.querySelectorAll("video");
        for (var i = 0; i < vs.length; i++) { var v = vs[i]; if (!v.paused && !v.ended && v.offsetWidth >= innerWidth * 0.9 && v.offsetHeight >= innerHeight * 0.8) return true; }
        return false;
    }
    var avail = function () { return !!(S.info && S.info.ok && S.info.available && S.info.apkUrl); };
    var verTxt = function () { return S.info && S.info.versionName ? "v" + esc(S.info.versionName) : ""; };
    var ARROW = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';

    /* ---- styles ---- */
    (function () {
        var st = document.createElement("style");
        /* UB-fix: the banner sits BELOW the status bar / cutout (it used to start at top:8px, under the system bar: it overlapped the clock and its
           button centre fell in the system-owned status-bar strip, which swallows taps). Uses the same inset vars as every other header, and the
           search header gives its own top inset back while the banner carries it (no double gap). Min 44px touch target. */
        st.textContent = ".un-ban{display:flex;align-items:center;gap:10px;position:relative;z-index:3;margin:calc(8px + max(env(safe-area-inset-top,0px),var(--sat,0px))) calc(12px + max(env(safe-area-inset-right,0px),var(--sar,0px))) 2px calc(12px + max(env(safe-area-inset-left,0px),var(--sal,0px)));padding:8px 8px 8px 12px;min-height:56px;box-sizing:border-box;border-radius:14px;background:var(--bg-elev,#2c2c2e);border:1px solid rgba(232,190,85,.5);color:var(--text,#f5f5f7);cursor:pointer;-webkit-tap-highlight-color:transparent}" +
            "#view-search.un-on>.search-header{padding-top:6px}" +
            ".un-ban[hidden]{display:none}.un-ban .un-ic{color:var(--accent-fill,#e8be55);display:flex}.un-ban .un-t{flex:1;min-width:0;font-size:13.5px;line-height:1.3}.un-ban .un-t small{display:block;color:var(--text-dim,#a1a1a6);font-size:12px}" +
            ".un-btn{flex:none;border:0;border-radius:12px;min-height:44px;min-width:44px;padding:10px 16px;font-size:14px;touch-action:manipulation;font-weight:700;background:var(--accent-fill,#e8be55);color:var(--on-accent-fill,#241a00);cursor:pointer}.un-btn[disabled]{opacity:.75;pointer-events:none}" +
            ".un-btn.alt{background:transparent;color:var(--text-dim,#a1a1a6);font-weight:600}" +
            ".un-scrim{position:fixed;inset:0;z-index:99980;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center}" +
            ".un-sheet{width:100%;max-width:520px;box-sizing:border-box;padding:20px 18px calc(18px + max(env(safe-area-inset-bottom, 0px), var(--sab, 0px)));border-radius:22px 22px 0 0;background:var(--bg-elev,#2c2c2e);color:var(--text,#f5f5f7);box-shadow:0 -10px 40px rgba(0,0,0,.4)}" +
            ".un-sheet h3{margin:0 0 4px;font-size:18px}.un-sheet p{margin:0 0 10px;color:var(--text-dim,#a1a1a6);font-size:13.5px;line-height:1.4}" +
            ".un-sheet ul{margin:0 0 12px;padding-left:18px;font-size:13px;color:var(--text,#f5f5f7)}.un-sheet li{margin:2px 0}" +
            ".un-acts{display:flex;gap:10px;align-items:center}.un-acts .un-btn:first-child{flex:1;padding:13px 16px;font-size:15px}" +
            ".un-bar{height:5px;border-radius:3px;background:rgba(127,127,127,.3);overflow:hidden;margin:2px 0 12px}.un-bar i{display:block;height:100%;width:0;background:var(--accent-fill,#e8be55);transition:width .3s}@media (prefers-reduced-motion:reduce){.un-bar i{transition:none}}" +
            ".nav-item.un-dot{position:relative}.nav-item.un-dot::after{content:'';position:absolute;top:6px;right:calc(50% - 20px);width:9px;height:9px;border-radius:50%;background:var(--accent-fill,#e8be55);box-shadow:0 0 0 2px var(--bg,#000)}";
        document.head.appendChild(st);
    })();

    /* ---- Home banner + Settings dot ---- */
    function paintBanner() {
        var home = $("#view-search"), b = $("#unBan");
        var show = avail() || S.ready;
        var sn = $('.nav-item[data-view="settings"]'); if (sn) sn.classList.toggle("un-dot", show);
        if (home) home.classList.toggle("un-on", show && !!(b || home));
        if (!show) { if (b) b.hidden = true; if (home) home.classList.remove("un-on"); return; }
        if (!b && home) {
            b = document.createElement("div"); b.id = "unBan"; b.className = "un-ban";
            home.insertBefore(b, home.firstChild);
            b.addEventListener("click", function (e) { if (S.ready) { start(); return; } openSheet(!S.dl); });
        }
        if (!b) return;
        b.hidden = false;
        var busy = S.dl && !S.ready;   // 2.7.2: a finished download is never "busy" (a late 100% progress push used to leave the button dead)
        var perm = !busy && (S.waitPerm || S.needPerm);
        var label = busy ? "Downloading " + S.pct + "%" : perm ? "One tap left: allow installs, then it installs by itself" : S.ready ? "Downloaded — tap to install" : "Fresh fixes and speed-ups";
        var btn = busy ? S.pct + "%" : perm ? "Allow" : S.ready ? "Install now" : "Update now";
        b.innerHTML = '<span class="un-ic">' + ARROW + '</span><div class="un-t"><b>Update ' + verTxt() + ' is ready</b><small>' +
            label + '</small></div>' +
            '<button class="un-btn" data-un="go"' + (busy ? " disabled" : "") + '>' + btn + '</button>';
    }

    /* ---- the prompt sheet ---- */
    function closeSheet() { if (S.dlg) { S.dlg.remove(); S.dlg = null; } }
    function paintSheet(msg) {
        if (!S.dlg) return;
        var mand = !!(S.info && S.info.mandatory), notes = (S.info && Array.isArray(S.info.notes)) ? S.info.notes.slice(0, 3) : [];
        var busy = S.dl && !S.ready;
        S.dlg.querySelector(".un-sheet").innerHTML =
            '<h3>A fresh version is ready ' + (verTxt() ? "(" + verTxt() + ")" : "") + '</h3>' +
            '<p>' + esc(msg || (mand ? "Please update to keep going. It takes a minute." : "Update now for the latest fixes. It takes a minute and keeps going if you leave the app.")) + '</p>' +
            (notes.length && !busy ? '<ul>' + notes.map(function (n) { return '<li>' + esc(String(n).slice(0, 110)) + '</li>'; }).join("") + '</ul>' : "") +
            (busy ? '<div class="un-bar"><i style="width:' + S.pct + '%"></i></div>' : "") +
            '<div class="un-acts"><button class="un-btn" data-un="now"' + (busy ? " disabled" : "") + '>' + (busy ? "Downloading " + S.pct + "%" : "Update now") + '</button>' +
            (mand || busy ? "" : '<button class="un-btn alt" data-un="later">Later</button>') + '</div>';
    }
    function openSheet(autoStart) {
        if (!avail()) return;
        if (!S.dlg) {
            var d = document.createElement("div"); d.className = "un-scrim"; d.innerHTML = '<div class="un-sheet" role="dialog" aria-label="Update available"></div>';
            d.addEventListener("click", function (e) {
                var t = e.target.closest && e.target.closest("[data-un]");
                if (t) { var a = t.getAttribute("data-un"); if (a === "now") start(); else if (a === "later") closeSheet(); }
                else if (e.target === d && !(S.info && S.info.mandatory) && !S.dl) closeSheet();      // tap outside = Later
            });
            document.body.appendChild(d); S.dlg = d;
        }
        paintSheet();
        if (autoStart) start();
    }
    /* The update ALWAYS happens inside the app (download here, then the system installer). What differs is how much the installed
       app can do, so the flow adapts:
         level 3 (2.7.3+): knows update_permission -> the one-time "allow installs" step comes BEFORE the download, resumes by itself;
         level 2 (first 2.7.x): has get_update_state/install_update and resumes after Settings, but ignores a second install tap for 2 min;
         level 1 (2.5.x): only download_update; it forgets the install when the person detours through Settings, ignores a second
                          tap for 2 min and can only re-open the installer ONCE per run. We work with that instead of fighting it:
                          wait out the 2 min on screen with a countdown, then fire once, and say plainly what to do if it still does not open. */
    var GUARD = 125000;
    function caps() {
        try { var r = JSON.parse(String(window.AndroidApi.call("update_permission", "[]"))); if (r && typeof r.granted === "boolean") return { level: 3, granted: r.granted }; } catch (e) {}
        try { var s = JSON.parse(String(window.AndroidApi.call("get_update_state", "[]"))); if (s && typeof s.downloading === "boolean") return { level: 2, granted: true }; } catch (e) {}
        return { level: 1, granted: true };
    }
    function clearCountdown() { clearInterval(S.cdI); clearTimeout(S.cdT); S.cdI = S.cdT = null; clearTimeout(S.hintT); S.hintT = null; }
    /* levels 1-2: hand the finished download to the installer, no sooner than the app's own guard allows */
    function installLater(c) {
        if (!S.dlg) openSheet(false);                                     // always show what is happening (the banner tap does not open the sheet)
        if (S.cdT) return;                                                // already counting down
        var wait = Math.max(0, (S.tAttempt || 0) + GUARD - Date.now());
        if (wait <= 0) { fireInstall(c); return; }
        var end = Date.now() + wait;
        var tick = function () { var left = Math.max(0, Math.round((end - Date.now()) / 1000)); paintSheet("Getting the installer ready… " + Math.floor(left / 60) + ":" + ("0" + (left % 60)).slice(-2)); };
        tick(); S.cdI = setInterval(tick, 1000);
        S.cdT = setTimeout(function () { clearInterval(S.cdI); S.cdI = S.cdT = null; fireInstall(c); }, wait);
    }
    function fireInstall(c) {
        if (!S.dlg) openSheet(false);
        S.tAttempt = Date.now();
        if (c.level === 1) {
            if ((S.fast || 0) >= 1) { showHint(c); return; }              // that app can re-open the installer once per run: do not burn it twice
            S.fast = 1;
            try { callApi("download_update", S.info.apkUrl, S.info.versionCode || 0, S.info.versionName || ""); } catch (e) {}
        } else {
            try { window.AndroidApi.call("install_update", "[]"); } catch (e) {}
        }
        paintSheet("Opening the installer. If asked, tap Install.");
        clearTimeout(S.hintT); S.hintT = setTimeout(function () { showHint(c); }, 15000);
    }
    function showHint(c) {
        paintSheet(c.level === 1
            ? "If the installer did not open: allow “Install unknown apps” for The Cap in the settings page, come back, then close The Cap from your recent apps and open it again. The update continues from there."
            : "If the installer did not open, tap Update now again in a moment.");
    }
    function installNow() {
        var c = caps();
        S.needPerm = false; S.waitPerm = false;
        if (c.level === 3) {
            try { window.AndroidApi.call("install_update", "[]"); } catch (e) {}
            paintSheet("Opening the installer. Tap Install and you are done.");
            setTimeout(function () { closeSheet(); paintBanner(); }, 2500);
            return;
        }
        installLater(c);
    }
    /* the "allow installs" step must survive the app being restarted while the person is in Settings (the page is rebuilt on return) */
    var K_WAIT = "un_wait_perm";
    function recentWait() { var v = kvGet(K_WAIT); return !!v && Date.now() - v < 30 * 60e3; }
    function askPermission() {
        S.waitPerm = true; S.dl = false; kvSet(K_WAIT, Date.now());
        paintSheet("One quick step: switch on “Allow from this source”, then come back. The update installs by itself.");
        paintBanner();
        try { window.AndroidApi.call("open_install_settings", "[]"); } catch (e) {}
    }
    /* back from Settings: level 3 continues by itself; levels 1-2 continue the install (once) after a detour that followed an attempt */
    function resumeAfterPermission() {
        var c = caps();
        if (c.level === 3) {
            if (!S.waitPerm && !recentWait()) return;
            if (!avail()) return;
            if (c.granted) { S.waitPerm = false; S.needPerm = false; kvSet(K_WAIT, 0); if (!S.dlg) openSheet(false); start(); }
            else { S.waitPerm = true; if (!S.dlg) openSheet(false); paintSheet("Almost there: switch on “Allow from this source”, then come back."); }
            return;
        }
        if (S.ready && S.tAttempt && Date.now() - S.tAttempt < 600000 && !S.autoResumed) { S.autoResumed = true; if (!S.dlg) openSheet(false); installLater(c); }
    }
    function start() {
        if (!avail()) return;
        var c = caps();
        if (c.level === 3 && !c.granted) { askPermission(); return; }
        S.waitPerm = false; S.needPerm = false;
        if (S.ready) { installNow(); return; }
        if (S.dl) return;
        // If the APK is already on disk, skip download and install directly.
        try {
            var st = JSON.parse(String(window.AndroidApi.call("get_update_state", "[]")));
            if (st && st.ready) { S.ready = true; installNow(); return; }
        } catch (e) {}
        S.dl = true; S.pct = 0; paintSheet(); paintBanner();
        try { callApi("download_update", S.info.apkUrl, S.info.versionCode || 0, S.info.versionName || ""); }
        catch (e) { S.dl = false; paintSheet("Could not start. Try again."); paintBanner(); }
    }

    /* ---- decide + trigger ---- */
    function decide() {
        if (S.dlg || S.dl || !avail()) return;
        var now = Date.now();
        if (!due({ available: true, mandatory: !!S.info.mandatory, now: now, firstSeen: firstSeen(), lastNag: kvGet(K_LAST), fullscreen: fullscreen() })) return;
        kvSet(K_LAST, now);          // shown = prompted for today (Later keeps it; tomorrow it is back)
        openSheet(false);
    }
    function trigger() {
        if (document.hidden || S.dlg || S.dl) return;
        var now = Date.now(), fresh = S.info && now - S.infoAt < INFO_TTL;
        if (fresh) { decide(); return; }                   // answered recently: no network, just re-evaluate (cheap)
        if (S.wantNag) return;
        S.wantNag = true; clearTimeout(S.timer); S.timer = setTimeout(function () { S.wantNag = false; }, 30000);
        try { callApi("check_update"); } catch (e) { S.wantNag = false; }
    }

    /* ---- hook the existing update events (global handlers dispatched by name from app.js) ---- */
    function wrap(name, fn) { var o = window[name]; if (typeof o !== "function" || o.__un) return; var w = function () { var r = o.apply(this, arguments); try { fn.apply(null, arguments); } catch (e) {} return r; }; w.__un = 1; window[name] = w; }
    wrap("onUpdateInfo", function (p) {
        if (p && p.ok) { S.info = p; S.infoAt = Date.now(); }
        paintBanner();
        if (p && p.ok && p.available && recentWait()) setTimeout(resumeAfterPermission, 600);      // back from the permission page into a rebuilt page: carry on
        if (S.wantNag) { S.wantNag = false; clearTimeout(S.timer); decide(); }
    });
    wrap("onUpdateProgress", function (p) {
        S.pct = (p && typeof p.pct === "number") ? Math.max(0, Math.min(100, p.pct | 0)) : S.pct;
        if (!S.ready) S.dl = true;      // a progress push that arrives AFTER "done" must not undo "done"
        S.lastProg = Date.now();
        paintBanner(); if (S.dlg) paintSheet();
    });
    /* watchdog: a download that reached 100% (or went quiet at 99%+) with no "done" event is finished: let the user install it */
    setInterval(function () {
        if (S.dl && !S.ready && S.pct >= 99 && Date.now() - (S.lastProg || 0) > 6000) { S.ready = true; S.dl = false; paintBanner(); if (S.dlg) paintSheet(); }
    }, 2000);
    wrap("onUpdateResult", function (p) {
        S.dl = false;
        if (p && p.ok) { S.ready = true; S.tAttempt = Date.now(); S.autoResumed = false; paintBanner(); paintSheet("Opening the installer. Tap Install and you are done."); setTimeout(function () { if (!S.cdT) closeSheet(); paintBanner(); }, 2500); }   // the app hands the file to the installer itself right now
        else { paintSheet((p && p.error) ? p.error + ". Tap to try again." : "That did not finish. Tap to try again."); paintBanner(); }
    });
    wrap("onUpdateState", function (p) {
        if (!p) return;
        if (p.downloading) { S.dl = true; S.pct = p.pct || 0; }
        else if (p.ready) { S.dl = false; S.ready = true; }
        paintBanner(); if (S.dlg) paintSheet();
    });
    wrap("onUpdateNeedsPermission", function () {
        S.dl = false; S.ready = true; S.needPerm = true;      // the file IS downloaded; only the one-time permission is missing
        paintSheet("Allow installing updates in the settings, then come back. The install starts by itself.");
        paintBanner();
    });

    /* ---- schedule: shortly after open, whenever the app returns to the front, and a gentle tick (grace / fullscreen waits) ---- */
    window.capUpdateNag = { due: due, open: function () { openSheet(true); }, show: function () { openSheet(false); }, state: S };
    setTimeout(trigger, 8000);
    setInterval(trigger, 60e3);
    document.addEventListener("visibilitychange", function () { if (document.hidden) return; if (S.waitPerm || recentWait() || (S.ready && S.tAttempt)) setTimeout(resumeAfterPermission, 900); setTimeout(trigger, 1200); });
    window.addEventListener("focus", function () { if (S.waitPerm || recentWait() || (S.ready && S.tAttempt)) setTimeout(resumeAfterPermission, 900); });
})();
