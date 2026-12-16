/* Cap Link UI: pair a phone and a PC, see what each has, send/get downloads, sync API keys, hand over the app.
   Shared by the phone app and the PC build (platform-neutral: bridge calls only; window.__CAP_DESKTOP picks wording).
   Protocol and bridge API: LINK_SPEC.md. Inline SVG icons only. */
(function () {
    "use strict";
    if (window.__capLinkLoaded) return;
    window.__capLinkLoaded = true;

    const DESK = !!window.__CAP_DESKTOP;
    const SELF = DESK ? "PC" : "phone";
    const OTHER = DESK ? "phone" : "PC";
    const SELFKEY = DESK ? "pc" : "phone";
    const OTHERKEY = DESK ? "phone" : "pc";

    const LISTEN = [];   // link-front.js (front pill + pairing sheet) subscribes through window.CapLink.on
    const S = { st: null, off: false, avail: { items: [] }, tx: new Map(), mount: null, drawer: null, tab: "tx",
        pairTarget: null, pairErr: "", busy: false, mineCache: null, peerCache: new Map(), sel: new Set(), br: null, epn: new Map() };

    /* ---------- helpers ---------- */
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const $ = (sel, root) => (root || document).querySelector(sel);
    function api(name) {
        const args = Array.prototype.slice.call(arguments, 1);
        try {
            const f = window.pywebview && window.pywebview.api && window.pywebview.api[name];
            if (!f) return Promise.resolve(null);
            return Promise.resolve(f.apply(null, args)).catch(() => null);
        } catch (e) { return Promise.resolve(null); }
    }
    function say(msg, isErr) {
        try { if (typeof window.toast === "function") return window.toast(msg, !!isErr); } catch (e) {}
        try { if (window.CapDesktop && window.CapDesktop.toast) return window.CapDesktop.toast(msg, !!isErr); } catch (e) {}
    }
    function fmtSize(n) {
        n = Number(n) || 0;
        if (n >= 1073741824) return (n / 1073741824).toFixed(1) + " GB";
        if (n >= 1048576) return Math.round(n / 1048576) + " MB";
        if (n >= 1024) return Math.round(n / 1024) + " KB";
        return n + " B";
    }
    function ago(ms) {
        if (!ms) return "never";
        const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
        if (s < 60) return "just now";
        if (s < 3600) return Math.round(s / 60) + " min ago";
        if (s < 86400) return Math.round(s / 3600) + " h ago";
        return Math.round(s / 86400) + " d ago";
    }
    const svg = (p, sz) => `<svg viewBox="0 0 24 24" width="${sz || 18}" height="${sz || 18}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
    const IC = {
        link: (s) => svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', s),
        phone: (s) => svg('<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>', s),
        pc: (s) => svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', s),
        send: (s) => svg('<path d="M5 12h14M13 6l6 6-6 6"/>', s),
        get: (s) => svg('<path d="M12 4v12M6 11l6 6 6-6M5 20h14"/>', s),
        check: (s) => svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', s),
        x: (s) => svg('<path d="M6 6l12 12M18 6L6 18"/>', s),
        play: (s) => `<svg viewBox="0 0 24 24" width="${s || 18}" height="${s || 18}" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>`
    };
    const kindIcon = (k, s) => (k === "pc" ? IC.pc(s) : IC.phone(s));
    const kindWord = (k) => (k === "pc" ? "PC" : "Phone");

    /* ---------- state ---------- */
    function peers() { return (S.st && S.st.peers) || []; }
    function targetPeer() {
        const on = peers().filter((p) => p.online);
        return on.find((p) => p.kind === OTHERKEY) || null;
    }
    function activeTx() { let n = 0; S.tx.forEach((t) => { if (t.state === "running" || t.state === "queued") n++; }); return n; }
    /* One connection-state model for every Cap Link surface (header icon, drawer strip, link-front pill/bar). */
    function linkView(st) {
        if (!st) return { key: "off", dot: "off", text: "Link off", sub: "" };
        const ps = st.peers || [], p = ps.find((x) => x.online) || ps.find((x) => x.kind === OTHERKEY) || ps[0] || null;
        if (!st.enabled) return { key: "off", dot: "off", text: "Off", sub: "" };
        if (!ps.length) return { key: "unpaired", dot: "warn", text: "Not paired", sub: "" };
        if (p.online) return { key: "on", dot: "on", text: "Connected", sub: p.name };
        if (p.state === "lost") return { key: "lost", dot: "bad", text: "Can't find " + p.name, sub: "Tap for help" };
        return { key: "search", dot: "warn", text: "Looking for " + p.name, sub: p.retry_in > 1 ? "Trying again in " + p.retry_in + "s" : "Trying now" };
    }

    async function refreshStatus() {
        const r = await api("link_status");
        if (!r || r.ok === false || r.available === false) { S.off = true; S.st = null; teardownUi(); return null; }
        S.off = false; S.st = r; S.stAt = Date.now();
        LISTEN.forEach((f) => { try { f("status", r); } catch (e) {} });
        const sig = JSON.stringify([r.enabled, r.running, r.name, r.keys_auto, r.keys_share, r.keys_off, r.address, (r.peers || []).map((p) => [p.id, p.name, p.online, !!(p.keys_synced || []).length]),
            r.pairing && r.pairing.active ? r.pairing.code : 0, (r.discovered || []).map((d) => d.id + d.addr)]);
        if (sig !== S.sig || !S.mountedOnce) { S.sig = sig; renderSection(); }
        updateHeaderBtn(); renderDrawer();
        return r;
    }
    let availBusy = false;
    async function refreshAvail() {
        if (availBusy || S.off || !S.st || !S.st.enabled) return;
        if (!peers().some((p) => p.online)) { S.avail = S.availLast || { items: [] }; decorate(); return; }
        availBusy = true;
        try {
            const r = await api("link_availability");
            if (r && r.ok !== false && Array.isArray(r.items)) { S.avail = r; S.availLast = r; S.mineCache = null; decorate(); }
        } finally { availBusy = false; }
    }

    /* ---------- push events (wrap the app's push handler; works if it is replaced later too) ---------- */
    function onEvent(ev, p) {
        if (!ev || ev.indexOf("link_") !== 0) return;
        LISTEN.forEach((f) => { try { f(ev, p); } catch (e) {} });
        try { if (window.CapLinkLib && window.CapLinkLib.onEvent) window.CapLinkLib.onEvent(ev, p); } catch (e) {}
        if (ev === "link_transfer" && p && p.id) {
            const prev = S.tx.get(p.id);
            S.tx.set(p.id, p);
            if (p.state === "done" && p.dir === "in" && p.shelf && p.paths && typeof window.linkAdoptShelf === "function" && (!prev || prev.state !== "done")) { try { window.linkAdoptShelf(p.paths, p.shelf); } catch (e) {} }
            if (p.state === "done" && (!prev || prev.state !== "done")) {
                say(p.already ? "Already on your " + (p.dir === "out" ? OTHER : SELF) + ": " + p.name
                    : (p.dir === "out" ? "Sent: " : "Received: ") + p.name + (p.verified ? " (checked)" : "") + (p.adopted === false && p.dir === "in" ? " (in your Library)" : ""));
                setTimeout(refreshAvail, 800);
                refreshBrowseSoon();
            } else if (p.state === "error" && (!prev || prev.state !== "error")) say((p.error || "Transfer failed") + ": " + p.name, true);
            updateHeaderBtn(); renderDrawer(); decorate();
        } else if (ev === "link_peer") {
            refreshStatus().then(() => setTimeout(refreshAvail, 300));
        } else if (ev === "link_pair_result") {
            if (p && p.ok) say("Paired" + (p.peer && p.peer.name ? " with " + p.peer.name : ""));
            else if (p && p.error) say(p.error, true);
            S.pairTarget = null; refreshStatus().then(refreshAvail);
        } else if (ev === "link_app") {
            say("Installer saved");
        }
    }
    function hookPush() {
        const wrap = () => {
            const prev = window.__thecap_push;
            if (prev && prev.__capLink) return;
            const fn = function (msg) {
                try { if (msg && msg.event) onEvent(msg.event, msg.payload); } catch (e) {}
                return prev ? prev.apply(this, arguments) : undefined;
            };
            fn.__capLink = true;
            window.__thecap_push = fn;
        };
        wrap();
        window.addEventListener("caplink", (e) => { try { onEvent(e.detail.event, e.detail.payload); } catch (x) {} });
    }

    /* ---------- Settings section ---------- */
    function sectionHtml() {
        const st = S.st;
        const en = !!st.enabled;
        const ps = st.peers || [];
        const pr = st.pairing || {};
        let h = `<div class="cl-sec" id="clSec">
            <div class="set-sec-head"><span class="ssh-ic">${IC.link(15)}</span><span>Cap Link</span></div>
            <p class="cl-lead">Connect your ${OTHER} to this ${SELF}. Both need to be on the same Wi-Fi${DESK ? ", or connect this PC to your phone's hotspot" : ", or connect your PC to this phone's hotspot"}. Then you can move downloads across without downloading them twice, share your own API keys and pass the app along. Everything stays between your own devices.</p>
            <div class="cl-group">
                <div class="cl-row"><div class="cl-l"><div class="cl-t">Cap Link</div><div class="cl-d">${en ? (st.running ? "On. Visible to your paired devices" + (st.address ? " at " + esc(st.address) : "") : "Starting...") : "Off. Turn on to find and pair your " + OTHER + "."}</div></div>
                    <div class="cl-act"><button class="btn small${en ? " primary" : ""}" id="clToggle">${en ? "On" : "Off"}</button></div></div>`;
        if (en) {
            h += `<div class="cl-row"><div class="cl-l"><div class="cl-t">This ${SELF}'s name</div><div class="cl-d">Shown on your ${OTHER}.</div></div>
                    <div class="cl-act" style="flex:1;max-width:210px"><input class="cl-input" id="clName" maxlength="40" value="${esc(st.name)}"></div></div>
                <div class="cl-row"><div class="cl-l"><div class="cl-t">Pair a device</div><div class="cl-d">${DESK ? "Shows a QR code. On your phone open The Cap, tap the Link bar and choose Scan. No typing." : "Scan the QR code your PC shows, or show a code to type there."}</div></div>
                    <div class="cl-act"><button class="btn small primary" id="clPair">${window.CapLinkFront ? (DESK ? "Show QR" : "Scan QR") : (pr.active ? "New code" : "Show code")}</button></div></div>`;
            if (pr.active) {
                h += `<div class="cl-code"><b id="clCode">${esc(pr.code)}</b><span>Expires in <span id="clCount">--</span>. <a href="#" id="clPairCancel" style="color:var(--accent)">Cancel</a></span></div>`;
            }
            h += `</div>`;
            // nearby devices
            const disc = st.discovered || [];
            h += `<div class="cl-group"><div class="cl-row" style="padding-bottom:6px"><div class="cl-l"><div class="cl-t">Nearby devices</div><div class="cl-d">Devices running Cap Link on this network.</div></div>
                    <div class="cl-act"><button class="btn small" id="clScan">Refresh</button></div></div>`;
            if (!disc.length) h += `<div class="cl-empty">None found yet. Make sure Cap Link is on at your ${OTHER} and both are on the same Wi-Fi, or enter its address below.</div>`;
            disc.forEach((d) => {
                h += `<div class="cl-row" data-disc="${esc(d.id)}"><div class="cl-l cl-name"><span class="cl-kicon">${kindIcon(d.kind, 20)}</span><div><div class="cl-t">${esc(d.name)}</div><div class="cl-d">${kindWord(d.kind)} · ${esc(d.addr)}</div></div></div>
                    <div class="cl-act"><button class="btn small" data-pair="${esc(d.id)}">Pair</button></div></div>`;
                if (S.pairTarget === d.id) h += pairForm(d.id);
            });
            h += `<div class="cl-row" style="flex-direction:column;align-items:stretch;gap:8px"><div class="cl-t" style="font-size:13px">Enter an address</div>
                    <div class="cl-inline"><input class="cl-input" id="clAddr" placeholder="${DESK ? "Phone address, e.g. 192.168.1.20" : "PC address, e.g. 192.168.1.6"}" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(S.addrVal || "")}">
                    <input class="cl-input cl-code-in" id="clAddrCode" placeholder="CODE" maxlength="9" autocapitalize="characters" autocomplete="off" spellcheck="false" style="max-width:130px"></div>
                    <button class="btn small primary" id="clAddrGo">Connect</button>${S.pairTarget === "_addr" && S.pairErr ? `<div class="cl-err" style="padding:0">${esc(S.pairErr)}</div>` : ""}</div>`;
            h += `</div>`;
            // paired devices
            h += `<div class="cl-group"><div class="cl-row" style="padding-bottom:6px"><div class="cl-l"><div class="cl-t">Your devices</div></div></div>`;
            if (!ps.length) h += `<div class="cl-empty">Nothing paired yet.</div>`;
            ps.forEach((p) => {
                h += `<div class="cl-row" data-peer="${esc(p.id)}"><div class="cl-l cl-name"><span class="cl-dot${p.online ? " on" : ""}"></span><span class="cl-kicon">${kindIcon(p.kind, 20)}</span>
                    <div style="min-width:0"><div class="cl-t">${esc(p.name)}</div><div class="cl-d">${p.online ? "Connected" : "Last seen " + ago(p.last_seen)}${p.keys_synced && p.keys_synced.length ? " · keys synced" : ""}</div></div></div>
                    <div class="cl-act">${p.online ? `<button class="btn small primary" data-browse="${esc(p.id)}">Browse</button>` : ""}<button class="btn small" data-unpair="${esc(p.id)}">Unpair</button></div></div>`;
            });
            h += `</div>`;
            h += `<div class="cl-group">
                <div class="cl-row"><div class="cl-l"><div class="cl-t">Share my API keys</div><div class="cl-d">Lets your paired devices copy the keys you typed yourself into their empty slots. Never replaces a key that is already there.</div></div>
                    <div class="cl-act"><button class="btn small${st.keys_share !== false ? " primary" : ""}" id="clKShare">${st.keys_share !== false ? "On" : "Off"}</button></div></div>
                <div class="cl-row"><div class="cl-l"><div class="cl-t">Fill my empty keys from my ${OTHER}</div><div class="cl-d">Picks up keys your ${OTHER} already has when you connect.</div></div>
                    <div class="cl-act"><button class="btn small${st.keys_auto !== false ? " primary" : ""}" id="clKeys">${st.keys_auto !== false ? "On" : "Off"}</button></div></div>
                <div class="cl-row" style="flex-direction:column;align-items:stretch;gap:8px"><div class="cl-d">Per key</div><div class="cl-chips" style="margin:0">${[["tmdb", "Movies"], ["tpdb", "Directory"], ["opensubs", "Subtitles"], ["gbooks", "Books"]].map((k) => {
                    const off = (st.keys_off || []).indexOf(k[0]) >= 0;
                    return `<button class="cl-chip${off ? "" : " act"}" data-kslot="${k[0]}" data-off="${off ? 1 : 0}">${esc(k[1])}: ${off ? "off" : "on"}</button>`;
                }).join("")}</div></div>
                <div class="cl-row"><div class="cl-l"><div class="cl-t">${DESK ? "Get The Cap for phone" : "Get The Cap for PC"}</div><div class="cl-d">${DESK ? "Saves the phone app from your paired phone, so you can hand it to another phone." : "Saves the Windows installer from your paired PC, so you can hand it to another computer."}</div></div>
                    <div class="cl-act"><button class="btn small" id="clApp">Get</button></div></div>
                </div>`;
        } else h += `</div>`;
        return h + `</div>`;
    }
    function pairForm(id) {
        return `<div class="cl-row" style="flex-direction:column;align-items:stretch;gap:8px"><div class="cl-d">Type the code shown on that ${OTHER}.</div>
            <div class="cl-inline"><input class="cl-input cl-code-in" id="clDiscCode" placeholder="CODE" maxlength="9" autocapitalize="characters" autocomplete="off" spellcheck="false">
            <button class="btn small primary" data-pairgo="${esc(id)}">Connect</button></div>${S.pairErr ? `<div class="cl-err" style="padding:0">${esc(S.pairErr)}</div>` : ""}</div>`;
    }

    let countTimer = null;
    function renderSection() {
        const el = S.mount;
        if (!el) return;
        if (!el.isConnected) { S.mount = null; return; }
        if (!S.st) { el.innerHTML = ""; return; }
        const ae = document.activeElement;
        if (ae && el.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && S.mountedOnce) return;
        el.innerHTML = sectionHtml();
        S.mountedOnce = true;
        bindSection(el);
        clearInterval(countTimer);
        const pr = S.st.pairing || {};
        if (pr.active) {
            const tick = () => {
                const c = $("#clCount", el); if (!c) { clearInterval(countTimer); return; }
                const left = Math.max(0, Math.round(pr.expires_in != null ? pr.expires_in - (Date.now() - S.stAt) / 1000 : (pr.expires - Date.now()) / 1000));
                c.textContent = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
                if (left <= 0) { clearInterval(countTimer); refreshStatus(); }
            };
            tick(); countTimer = setInterval(tick, 1000);
        }
    }
    function bindSection(el) {
        const on = (sel, fn) => { const n = $(sel, el); if (n) n.onclick = fn; };
        on("#clToggle", async () => { await api("link_enable", !S.st.enabled); S.mountedOnce = false; await refreshStatus(); setTimeout(refreshStatus, 1500); });
        const nm = $("#clName", el);
        if (nm) nm.onchange = async () => { await api("link_set_name", nm.value.trim()); say("Name saved"); refreshStatus(); };
        on("#clPair", async () => { if (window.CapLinkFront) return window.CapLinkFront.open(true); S.mountedOnce = false; const r = await api("link_pair_start"); if (!r || r.ok === false) say("Could not start pairing", true); await refreshStatus(); });
        on("#clPairCancel", async (e) => { e.preventDefault(); await api("link_pair_cancel"); S.mountedOnce = false; refreshStatus(); });
        on("#clScan", async () => { await api("link_discover"); setTimeout(refreshStatus, 1500); say("Looking for devices..."); });
        el.querySelectorAll("[data-pair]").forEach((b) => b.onclick = () => { S.pairTarget = b.getAttribute("data-pair"); S.pairErr = ""; S.mountedOnce = false; renderSection(); const i = $("#clDiscCode", el); if (i) i.focus(); });
        el.querySelectorAll("[data-pairgo]").forEach((b) => b.onclick = async () => {
            const code = ($("#clDiscCode", el) || {}).value || "";
            b.disabled = true; b.textContent = "Pairing...";
            const r = await api("link_pair", b.getAttribute("data-pairgo"), code);
            if (r && r.ok) { S.pairTarget = null; S.pairErr = ""; say("Paired"); } else S.pairErr = (r && r.error) || "Could not pair";
            S.mountedOnce = false; await refreshStatus(); refreshAvail();
        });
        on("#clAddrGo", async () => {
            const a = ($("#clAddr", el) || {}).value || "", c = ($("#clAddrCode", el) || {}).value || "";
            S.addrVal = a;
            if (!a.trim() || !c.trim()) { S.pairTarget = "_addr"; S.pairErr = "Enter the address and the code"; S.mountedOnce = false; renderSection(); return; }
            const r = await api("link_pair", a.trim(), c);
            if (r && r.ok) { S.pairTarget = null; S.pairErr = ""; S.addrVal = ""; say("Paired"); } else { S.pairTarget = "_addr"; S.pairErr = (r && r.error) || "Could not pair"; }
            S.mountedOnce = false; await refreshStatus(); refreshAvail();
        });
        el.querySelectorAll("[data-unpair]").forEach((b) => b.onclick = async () => {
            if (!window.confirm("Unpair this device? You can pair it again later.")) return;
            await api("link_unpair", b.getAttribute("data-unpair")); S.mountedOnce = false; refreshStatus();
        });
        el.querySelectorAll("[data-browse]").forEach((b) => b.onclick = () => openDrawer(b.getAttribute("data-browse")));
        on("#clKeys", async () => { const nv = !(S.st.keys_auto !== false); await api("link_set_option", "keys_auto", nv); S.mountedOnce = false; refreshStatus();
            if (nv) { const r = await api("link_keys_sync"); if (r && r.filled && r.filled.length) say("Filled " + r.filled.length + " empty key" + (r.filled.length > 1 ? "s" : "")); } });
        on("#clKShare", async () => { await api("link_set_option", "keys_share", !(S.st.keys_share !== false)); S.mountedOnce = false; refreshStatus(); });
        el.querySelectorAll("[data-kslot]").forEach((b) => b.onclick = async () => {
            await api("link_set_option", "keys_slot:" + b.getAttribute("data-kslot"), b.getAttribute("data-off") === "1"); S.mountedOnce = false; refreshStatus(); });
        on("#clApp", async () => {
            const p = peers().find((x) => x.online && x.kind === OTHERKEY) || peers().find((x) => x.online);
            if (!p) { say("Pair and connect your " + OTHER + " first", true); return; }
            const r = await api("link_app_fetch", p.id, DESK ? "android" : "windows");
            if (r && r.ok === false) say(r.error || "Not available", true); else openDrawer("tx");
        });
    }

    function mountSettings() {
        if (S.off || DESK && window.CapDesktop && window.CapDesktop.registerSettingsSection) return;
        const body = document.getElementById("settingsBody");
        if (!body || body.querySelector("#clSec")) return;
        const wrap = document.createElement("div");
        wrap.id = "clMount";
        let anchor = null;
        body.querySelectorAll(".set-sec-head").forEach((h) => { if (!anchor && /share the app/i.test(h.textContent)) anchor = h; });
        if (anchor) body.insertBefore(wrap, anchor); else body.appendChild(wrap);
        S.mount = wrap; S.mountedOnce = false;
        if (S.st) renderSection(); else refreshStatus();
    }

    /* ---------- header button + drawer ----------
       The Library header's Cap Link icon is THE entry point on the Library (no status bar there any more): shown whenever
       Cap Link exists on this build (on or off), with a status dot (green connected / amber looking or not paired / red
       can't find / grey off) and the active-transfer badge. Tap = the drawer, which also holds on/off, pairing and state. */
    function updateHeaderBtn() {
        const can = !S.off && !!S.st;
        let b = document.getElementById("clLibBtn");
        if (!can) { if (b) b.remove(); return; }
        if (!b) {
            const host = document.querySelector("#view-library .head-actions");
            if (!host) return;
            b = document.createElement("button");
            b.id = "clLibBtn"; b.className = "lib-iconbtn cl-hbtn";
            b.innerHTML = IC.link(18) + `<span class="cl-hled"></span><span class="cl-badge" hidden></span>`;
            b.onclick = () => openDrawer();
            host.insertBefore(b, host.firstChild);
        }
        const v = linkView(S.st), lbl = "Cap Link: " + v.text + (v.sub && v.key === "on" ? " to " + v.sub : "");
        if (b.dataset.state !== v.key || b.title !== lbl) {
            b.dataset.state = v.key; b.title = lbl; b.setAttribute("aria-label", lbl);
            const led = $(".cl-hled", b); if (led) led.className = "cl-hled cl-hled-" + v.dot;
        }
        const n = activeTx(), bd = $(".cl-badge", b);
        if (bd) { bd.hidden = !n; bd.textContent = n; }
    }

    function ensureDrawer() {
        if (S.drawer) return S.drawer;
        const scrim = document.createElement("div"); scrim.className = "cl-scrim"; scrim.hidden = true;
        const d = document.createElement("div"); d.className = "cl-drawer"; d.hidden = true; d.setAttribute("role", "dialog"); d.setAttribute("aria-label", "Cap Link");
        document.body.appendChild(scrim); document.body.appendChild(d);
        scrim.onclick = closeDrawer;
        S.drawer = { scrim, d, open: false };
        return S.drawer;
    }
    function openDrawer(tab) {
        const dr = ensureDrawer();
        S.tab = tab || (activeTx() || !peers().some((p) => p.online) ? "tx" : "mine");
        S.sel = new Set();
        dr.scrim.hidden = false; dr.d.hidden = false;
        requestAnimationFrame(() => { dr.scrim.classList.add("show"); dr.d.classList.add("show"); });
        dr.open = true; renderDrawer(true);
    }
    function closeDrawer() {
        const dr = S.drawer; if (!dr) return;
        dr.open = false; dr.scrim.classList.remove("show"); dr.d.classList.remove("show");
        setTimeout(() => { if (!dr.open) { dr.scrim.hidden = true; dr.d.hidden = true; } }, 240);
    }

    function keySet(arr) { const s = new Set(); (arr || []).forEach((i) => s.add(i.key)); return s; }

    /* Connection strip at the top of the drawer: what the Library's old status bar showed (state + device), plus Pair.
       Tapping the state opens the connect sheet (reconnect help, unpair, QR) from link-front.js. */
    const PLUS = (s) => svg('<path d="M12 5v14M5 12h14"/>', s);
    const CHEV = (s) => svg('<path d="M9 6l6 6-6 6"/>', s);
    function dstatHtml() {
        const st = S.st, v = linkView(st), en = !!(st && st.enabled), ps = peers();
        const sub = v.text + (v.sub ? " · " + v.sub : "");
        const pairBtn = en ? `<button type="button" class="btn small${ps.length ? "" : " primary"} cl-dst-pair" data-dst="pair">${PLUS(14)}<span>Pair</span></button>` : "";
        return `<button type="button" class="cl-dst-main" data-dst="manage" aria-label="Connection: ${esc(sub)}"><span class="cl-dst-ic">${kindIcon(OTHERKEY, 20)}<span class="cl-hled cl-hled-${v.dot}"></span></span>
            <span class="cl-dst-tx"><b>${esc(OTHER === "PC" ? "PC" : "Phone")} link</b><small>${esc(sub)}</small></span>${en ? `<span class="cl-dst-go">${CHEV(16)}</span>` : ""}</button>${pairBtn}`;
    }
    function paintDstat() {
        const dr = S.drawer; if (!dr) return;
        const host = $("#clDStat", dr.d), sw = $("#clDSw", dr.d);
        if (host) { const h = dstatHtml(); if (host.dataset.sig !== h) { host.dataset.sig = h; host.innerHTML = h; } }
        if (sw) { const en = !!(S.st && S.st.enabled); sw.classList.toggle("on", en); sw.setAttribute("aria-checked", en ? "true" : "false"); }
    }
    async function drawerToggle() {
        const on = !(S.st && S.st.enabled);
        await api("link_enable", on);
        S.mountedOnce = false;
        await refreshStatus();
        say(on ? "Cap Link is on" : "Cap Link is off");
        renderDrawer(true);
        if (on && !peers().length && window.CapLinkFront) window.CapLinkFront.open(true);
    }
    function onDstatClick(e) {
        const t = e.target.closest("[data-dst]"); if (!t) return;
        const k = t.getAttribute("data-dst");
        if (k === "toggle") return drawerToggle();
        if (!window.CapLinkFront) return;
        if (k === "pair") window.CapLinkFront.open(true);
        else if (k === "manage") { if (S.st && S.st.enabled) window.CapLinkFront.open(false); else drawerToggle(); }
    }

    async function renderDrawer(full) {
        const dr = S.drawer;
        if (!dr || !dr.open) return;
        const st = S.st;
        if (!st) return;
        const en = !!st.enabled;
        const on = peers().filter((p) => p.online);
        const tabs = en ? [{ id: "tx", label: "Transfers" + (activeTx() ? " (" + activeTx() + ")" : "") }, { id: "mine", label: "On this " + SELF }]
            .concat(on.map((p) => ({ id: p.id, label: "On " + p.name }))) : [];
        if (en && !tabs.some((t) => t.id === S.tab)) S.tab = "tx";
        const struct = JSON.stringify([en, tabs.map((t) => t.id)]);
        let h = `<div class="cl-dh"><h3>Cap Link</h3>
            <button type="button" class="clf-sw cl-dsw${en ? " on" : ""}" id="clDSw" role="switch" aria-checked="${en ? "true" : "false"}" aria-label="Turn Cap Link on or off" data-dst="toggle"><i></i></button>
            <button class="lib-iconbtn" id="clClose" aria-label="Close">${IC.x(18)}</button></div>
            <div class="cl-dstat" id="clDStat"></div>
            ${en ? `<div class="cl-tabs">${tabs.map((t) => `<button class="cl-tab${t.id === S.tab ? " on" : ""}" data-tab="${esc(t.id)}">${esc(t.label)}</button>`).join("")}</div>` : ""}
            <div class="cl-body" id="clBody"></div><div class="cl-foot" id="clFoot" hidden></div>`;
        if (full || dr.d.dataset.tab !== S.tab || dr.d.dataset.struct !== struct) {
            dr.d.innerHTML = h; dr.d.dataset.tab = S.tab; dr.d.dataset.struct = struct;
            $("#clClose", dr.d).onclick = closeDrawer;
            dr.d.querySelector(".cl-dh").addEventListener("click", onDstatClick);
            $("#clDStat", dr.d).addEventListener("click", onDstatClick);
            dr.d.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { S.tab = b.getAttribute("data-tab"); S.sel = new Set(); renderDrawer(true); });
            paintDstat();
            await fillBody();
        } else {
            paintDstat();
            tabs.forEach((t) => { const b = dr.d.querySelector(`.cl-tab[data-tab="${t.id.replace(/["\\]/g, "")}"]`); if (b && b.textContent !== t.label) b.textContent = t.label; });
            if (en && S.tab === "tx") await fillBody();
        }
    }

    async function fillBody() {
        const dr = S.drawer, body = $("#clBody", dr.d), foot = $("#clFoot", dr.d);
        if (!body) return;
        foot.hidden = true;
        if (!S.st || !S.st.enabled) {
            body.innerHTML = `<p class="cl-lead cl-doff">Link your ${esc(OTHER)} to move downloads across without downloading twice, and play what is on it from here. Both devices need the same Wi-Fi, or one on the other's hotspot. Everything stays between your own devices.</p>
                <button type="button" class="btn primary cl-don" data-dst="toggle">Turn on Cap Link</button>`;
            body.onclick = onDstatClick;
            return;
        }
        body.onclick = null;
        if (S.tab === "tx") {
            const list = Array.from(S.tx.values()).sort((a, b) => (b.ts || 0) - (a.ts || 0));
            if (!list.length) { body.dataset.txsig = ""; body.innerHTML = `<div class="cl-empty">No transfers yet. Pick something in the other tabs.</div>`; return; }
            const txInfo = (t) => {
                const pct = t.total > 0 ? Math.min(100, Math.round((t.done / t.total) * 100)) : (t.state === "done" ? 100 : 0);
                const run = t.state === "running" || t.state === "queued" || t.state === "waiting" || t.state === "verifying";
                const prog = pct + "% · " + fmtSize(t.done) + (t.total ? " of " + fmtSize(t.total) : "");
                const txt = t.state === "done" ? (t.already ? "Already on your " + (t.dir === "out" ? OTHER : SELF) : t.verified ? "Done and checked" : "Done")
                    : t.state === "error" ? (t.error || "Failed") : (t.state === "canceled" || t.state === "cancelled") ? "Canceled"
                    : t.state === "paused" ? "Paused · " + prog : t.state === "waiting" ? "Waiting for your " + OTHER + " to come back · " + prog
                    : t.state === "verifying" ? "Checking the copy" : prog;
                return { pct: pct, run: run, paused: t.state === "paused", sub: (t.dir === "out" ? "Sending to your " + OTHER : "Receiving from your " + OTHER) + " · " + txt };
            };
            const structSig = list.map((t) => t.id + ":" + t.state + (t.already ? "a" : "") + (t.verified ? "v" : "")).join(",");
            if (body.dataset.txsig === structSig && body.querySelector(".cl-item")) {        // same set of transfers: progress ticks update in place, nothing is rebuilt
                list.forEach((t) => {
                    const row = body.querySelector('.cl-item[data-id="' + String(t.id).replace(/[\"]/g, "") + '"]'); if (!row) return;
                    const i = txInfo(t), sub = row.querySelector(".cl-i-sub"), bar = row.querySelector(".cl-bar i");
                    if (sub && sub.textContent !== i.sub) sub.textContent = i.sub;
                    if (bar) bar.style.width = i.pct + "%";
                });
                return;
            }
            body.dataset.txsig = structSig;
            body.innerHTML = list.map((t) => {
                const i = txInfo(t);
                return `<div class="cl-item" data-id="${esc(t.id)}"><span class="cl-kicon">${t.dir === "out" ? IC.send(18) : IC.get(18)}</span><div class="cl-i-main"><div class="cl-i-name">${esc(t.name)}</div>
                    <div class="cl-i-sub${t.state === "error" ? " cl-tx-err" : ""}">${esc(i.sub)}</div>${i.run ? `<div class="cl-bar"><i style="width:${i.pct}%"></i></div>` : ""}</div>
                    ${i.run ? `<button class="btn small" data-pause="${esc(t.id)}">Pause</button>` : ""}${i.paused ? `<button class="btn small primary" data-resume="${esc(t.id)}">Resume</button>` : ""}
                    ${i.run || i.paused ? `<button class="btn small" data-cancel="${esc(t.id)}">Cancel</button>` : ""}</div>`;
            }).join("");
            body.querySelectorAll("[data-cancel]").forEach((b) => b.onclick = () => api("link_cancel", b.getAttribute("data-cancel")));
            body.querySelectorAll("[data-pause]").forEach((b) => b.onclick = () => api("link_pause", b.getAttribute("data-pause")));
            body.querySelectorAll("[data-resume]").forEach((b) => b.onclick = () => api("link_resume", b.getAttribute("data-resume")));
            return;
        }
        body.dataset.txsig = "";
        return fillBrowse(body, foot);
    }

    /* ---------- Browse: the other device's content as poster cards (same look/grouping as the Library) ----------
       Items -> entries (one per video file) -> cards: a season (across items AND files of a season pack) is ONE card,
       a movie is one card, anything else a clean title card. Title/season parsing and the grouping key come from the
       Library (parseMediaName, seriesTitleFromPath, "tv:"/"mv:" keys on the normalised title). */
    const VID_RE = /\.(mkv|mp4|m4v|avi|webm|mov|ts|wmv|mpg|mpeg|flv)$/i;
    const baseName = (p) => String(p || "").split(/[\\/]+/).pop();
    const alnum = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    const stripExt = (s) => String(s || "").replace(/\.[a-z0-9]{2,4}$/i, "");
    const cleanTitle = (s) => stripExt(s).replace(/[._]+/g, " ").replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
    function pName(n) {
        try { if (typeof parseMediaName === "function") return parseMediaName(n); } catch (e) {}
        return { title: cleanTitle(n), year: "", season: null, episode: null, isSeries: false };
    }
    function videoFiles(item) {
        const files = (item.files && item.files.length) ? item.files : [{ path: item.name, size: item.size }];
        let v = files.map((f, i) => ({ i: i, name: baseName(f.path), path: String(f.path || ""), size: Number(f.size) || 0 })).filter((x) => VID_RE.test(x.name));
        if (v.length > 1) { const real = v.filter((x) => !/\bsample\b/i.test(x.name)); if (real.length) v = real; }
        return v;
    }
    function quality(name) {
        const m = String(name).match(/\b(2160p|4k|1080p|720p|480p)\b/i);
        const src = String(name).match(/\b(web[ .-]?dl|webrip|blu[ .-]?ray|bdrip|hdtv|dvdrip|remux)\b/i);
        return [m ? m[1].toLowerCase() : "", src ? src[1].replace(/[ .-]/g, "").toUpperCase().replace("WEBDL", "WEB-DL").replace("BLURAY", "BluRay") : ""].filter(Boolean).join(" ");
    }
    function entriesOf(item) {
        const vids = videoFiles(item);
        if (!vids.length) return [{ kind: "other", item: item, idx: -1, title: cleanTitle(item.name) || "Untitled", year: "", size: Number(item.size) || 0, fname: item.name || "" }];
        const im = pName(item.name || "");
        return vids.map((v, n) => {
            const m = pName(v.name);
            let title = m.title, year = m.year, season = m.season, ep = m.episode, series = m.isSeries, forced = false;
            if (!series && vids.length > 1 && im.season != null) { series = true; season = im.season; forced = true; }
            if (series) {
                if (forced || !title || title.length < 2) {
                    let der = null;
                    try { if (typeof seriesTitleFromPath === "function") der = seriesTitleFromPath(v.path, item.name); } catch (e) {}
                    if (forced && im.title && im.title.length >= 2) { title = im.title; year = year || im.year; }
                    else if (der && der.title) { title = der.title; year = year || der.year; }
                    else if (im.title) title = im.title;
                }
                if (ep == null) {
                    const em = v.name.match(/(?:^|[^a-z0-9])(?:e|ep|episode)[ ._-]?(\d{1,3})(?!\d)/i) || v.name.match(/^\D{0,3}(\d{1,3})(?=\D|$)/);
                    ep = em ? +em[1] : n + 1;
                }
                if (!title) title = cleanTitle(item.name) || cleanTitle(v.name) || "Untitled";
                return { kind: "ep", item: item, idx: v.i, title: title, year: year || "", season: season == null ? 1 : season, episode: ep, size: v.size, fname: v.name };
            }
            if (!title) title = cleanTitle(v.name) || cleanTitle(item.name) || "Untitled";
            return { kind: "movie", item: item, idx: v.i, title: title, year: year || im.year || "", size: v.size, fname: v.name };
        });
    }
    const epId = (e) => alnum(e.title) + "|" + e.season + "|" + e.episode;
    const mvId = (e) => "mv:" + alnum(e.title) + "|" + (e.year || "");
    function gkeyOf(e) {
        if (e.kind === "ep") return "tv:" + alnum(e.title) + "|s" + e.season;
        if (e.kind === "movie") return mvId(e);
        return "ot:" + (alnum(e.title) || e.item.key);
    }
    /* Items the OTHER device put on its Hot shelf are shown only inside the Hot Library (behind its PIN), never in this
       general Browse list: otherwise the Hot lock could be bypassed from here. Study/normal items are unaffected. */
    function noHot(items) { return (items || []).filter((it) => !(it && it.shelf === "hot")); }
    function buildCards(items) {
        const cards = new Map();
        items.forEach((it) => entriesOf(it).forEach((e) => {
            const k = gkeyOf(e);
            let c = cards.get(k);
            if (!c) { c = { gkey: k, kind: e.kind, title: e.title, year: e.year || "", season: e.season, entries: [], size: 0 }; cards.set(k, c); }
            if (e.kind === "ep" && c.entries.some((x) => x.episode === e.episode)) return;   // same episode twice -> one
            c.entries.push(e); c.size += e.size;
            if (!c.year && e.year) c.year = e.year;
        }));
        const arr = Array.from(cards.values());
        arr.forEach((c) => { if (c.kind === "ep") c.entries.sort((a, b) => a.episode - b.episode); });
        arr.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || ((a.season || 0) - (b.season || 0)) || (a.kind < b.kind ? -1 : 1));
        return arr;
    }
    function presence(items) {
        const ix = { keys: new Set(), ep: new Set(), mv: new Set(), ot: new Set() };
        (items || []).forEach((it) => { ix.keys.add(it.key); entriesOf(it).forEach((e) => { if (e.kind === "ep") ix.ep.add(epId(e)); else if (e.kind === "movie") ix.mv.add(mvId(e)); else ix.ot.add(alnum(e.title)); }); });
        return ix;
    }
    function hasEntry(ix, e) {
        if (!ix) return false;
        if (ix.keys.has(e.item.key)) return true;
        return e.kind === "ep" ? ix.ep.has(epId(e)) : e.kind === "movie" ? ix.mv.has(mvId(e)) : ix.ot.has(alnum(e.title));
    }
    function epRanges(c) {
        const n = c.entries.map((e) => e.episode).sort((a, b) => a - b);
        const out = []; let a = n[0], b = n[0];
        for (let i = 1; i <= n.length; i++) {
            if (i < n.length && n[i] === b + 1) { b = n[i]; continue; }
            out.push(a === b ? "E" + a : "E" + a + "-E" + b); a = n[i]; b = n[i];
        }
        return out.join(", ");
    }
    const seasonLabel = (c) => c.season === 0 ? "Specials" : "Season " + c.season;
    function cardMeta(c) {
        if (c.kind === "ep") { const n = c.entries.length; return [seasonLabel(c) + " · " + n + " episode" + (n === 1 ? "" : "s"), fmtSize(c.size) + " · " + epRanges(c)]; }
        if (c.kind === "movie") return [c.year || "Movie", fmtSize(c.size)];
        const n = (c.entries[0].item.files || []).length;
        return [({ book: "Book", music: "Music", software: "App" }[c.entries[0].item.media] || "File") + (n > 1 ? " · " + n + " files" : ""), fmtSize(c.size)];
    }

    /* ----- poster lookup: lazy (on screen only), cached, 2 at a time with a gap, failures never loop ----- */
    const ART = { map: new Map(), fly: new Map(), q: [], run: 0, lastStart: 0, ls: null };
    function artLs() {
        if (ART.ls) return ART.ls;
        try { ART.ls = JSON.parse(localStorage.getItem("thecap_linkart") || "{}") || {}; } catch (e) { ART.ls = {}; }
        return ART.ls;
    }
    function artSave(k, hit) {
        try {
            const o = artLs(); o[k] = { poster: hit.poster || "", title: hit.title || "", rating: hit.rating || "", id: hit.id || "", ts: Date.now() };
            const ks = Object.keys(o); if (ks.length > 250) ks.sort((a, b) => o[a].ts - o[b].ts).slice(0, 50).forEach((x) => delete o[x]);
            localStorage.setItem("thecap_linkart", JSON.stringify(o));
        } catch (e) {}
    }
    const artKeyFor = (c) => (c.kind === "ep" ? "tv:" : "mv:") + c.title.toLowerCase() + ":" + (c.year || "");
    const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
    async function lookupPoster(c) {
        const isTv = c.kind === "ep", key = artKeyFor(c);
        try { if (typeof libMatchCache !== "undefined") { const h = libMatchCache.get(key); if (h && (h.poster || h.id)) return h; } } catch (e) {}
        const cached = artLs()[key]; if (cached && (cached.poster || cached.id)) return cached;
        let hit = null;
        try {
            const bound = typeof artLookup === "function" ? artLookup(c.title, c.year, isTv) : null;
            if (bound && bound.id && typeof libDetailById === "function") hit = await withTimeout(libDetailById(bound.id, bound.media), 13000);
            if (!hit && bound && bound.poster) hit = { title: bound.title || c.title, poster: bound.poster, rating: bound.rating || "", year: bound.year || "" };
            if (!hit && typeof libSearchOne === "function") {
                const nh = await withTimeout(libSearchOne(c.title, isTv ? "tv" : "movie", c.year), 13000);
                if (nh && (typeof artConfident !== "function" || artConfident(c.title, c.year, nh, isTv))) hit = nh;
            }
        } catch (e) { hit = null; }
        if (hit && (hit.poster || hit.id)) { artSave(key, hit); try { if (typeof libMatchCache !== "undefined") libMatchCache.set(key, hit); } catch (e) {} return hit; }
        return null;
    }
    function wantPoster(c, cb) {
        if (c.kind === "other") return;                                           // books/music/apps: no film artwork lookup
        const key = artKeyFor(c), got = ART.map.get(key);
        if (got && got.hit) return cb(got.hit);
        if (got && Date.now() - got.fail < 300000) return;                       // failed lately: keep the placeholder, no retry storm
        if (c.entries.some((e) => /^https?:\/\//.test(e.item.poster || ""))) { const h = { poster: c.entries.find((e) => /^https?:\/\//.test(e.item.poster || "")).item.poster }; ART.map.set(key, { hit: h }); return cb(h); }
        let waiters = ART.fly.get(key);
        if (waiters) { waiters.push(cb); return; }
        ART.fly.set(key, [cb]);
        ART.q.push({ c: c, key: key });
        pumpArt();
    }
    function pumpArt() {
        while (ART.run < 2 && ART.q.length) {
            const wait = ART.lastStart + 300 - Date.now();
            if (wait > 0) { setTimeout(pumpArt, wait); return; }
            const job = ART.q.shift(); ART.run++; ART.lastStart = Date.now();
            lookupPoster(job.c).then((hit) => {
                ART.run--;
                ART.map.set(job.key, hit ? { hit: hit } : { fail: Date.now() });
                const w = ART.fly.get(job.key) || []; ART.fly.delete(job.key);
                if (hit) w.forEach((f) => { try { f(hit); } catch (e) {} });
                pumpArt();
            });
        }
    }
    const placeholderHtml = (c) => `<div class="cl-ph">${c.kind === "ep" ? svg('<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/>', 34) : c.kind === "movie" ? svg('<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7 4.5v15M17 4.5v15M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/>', 34) : svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>', 34)}${c.kind === "ep" ? `<b>${c.season === 0 ? "SP" : "S" + c.season}</b>` : ""}</div>`;
    function paintPoster(host, c, hit) {
        if (!hit || !hit.poster || !host.isConnected) return;
        const img = new Image();
        img.referrerPolicy = "no-referrer"; img.decoding = "async"; img.alt = "";
        img.onload = () => { if (host.isConnected) { const ph = host.querySelector(".cl-ph"); if (ph) ph.remove(); host.insertBefore(img, host.firstChild); img.className = "cl-pimg"; } };
        img.onerror = () => {};                                                    // keep the placeholder, never a broken image
        img.src = hit.poster;
        if (hit.rating && typeof ratingBadge === "function" && !host.querySelector(".cl-rate")) {
            try { const r = ratingBadge(hit.rating); if (r) host.insertAdjacentHTML("beforeend", `<span class="cl-rate">${r}</span>`); } catch (e) {}
        }
    }
    let artObs = null;
    function observePosters(root) {
        if (artObs) artObs.disconnect();
        const hosts = root.querySelectorAll("[data-gk] .cl-poster");
        const byKey = new Map(S.br.cards.map((c) => [c.gkey, c]));
        const go = (host) => { const c = byKey.get(host.closest("[data-gk]").getAttribute("data-gk")); if (c) wantPoster(c, (hit) => paintPoster(host, c, hit)); };
        if (typeof IntersectionObserver !== "function") { hosts.forEach(go); return; }
        artObs = new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) { artObs.unobserve(en.target); go(en.target); } }), { root: $("#clBody"), rootMargin: "240px 0px" });
        hosts.forEach((h) => artObs.observe(h));
    }

    /* ----- state, render ----- */
    function cardState(c, ix) {
        const have = c.entries.filter((e) => hasEntry(ix, e)).length;
        return { have: have, total: c.entries.length, all: have === c.entries.length, none: have === 0 };
    }
    function chipHtml(c, st) {
        const send = S.br.mode === "send";
        let txt, cls = "";
        if (st.all) { txt = "On both"; cls = " both"; }
        else if (st.none) txt = send ? "Only on this " + SELF : "On your " + OTHER;
        else { txt = st.have + " of " + st.total + " on both"; cls = " part"; }
        return `<span class="cl-chip cl-state${cls}">${st.all ? IC.check(12) : ""}<span>${esc(txt)}</span></span>`;
    }
    function actLabel(c, st) {
        const send = S.br.mode === "send", w = send ? "Send" : "Get";
        const left = st.total - st.have;
        if (c.kind === "ep") return st.have ? `${w} remaining ${left}` : (st.total === 1 ? w + " episode" : `${w} all ${st.total}`);
        return w;
    }
    function renderBrowse() {
        const B = S.br, body = $("#clBody", S.drawer.d);
        if (!body) return;
        if (B.open) return renderDetail(body);
        const kinds = new Set(B.cards.map((c) => (c.kind === "ep" ? "s" : c.kind === "movie" ? "m" : "o")));
        let cards = B.cards.filter((c) => B.filter === "all" || (B.filter === "s" ? c.kind === "ep" : B.filter === "m" ? c.kind === "movie" : c.kind === "other"));
        const f = (id, l) => `<button class="cl-fchip${B.filter === id ? " on" : ""}" data-f="${id}">${l}</button>`;
        const nS = B.cards.filter((c) => c.kind === "ep").length, nM = B.cards.filter((c) => c.kind === "movie").length, nO = B.cards.filter((c) => c.kind === "other").length;
        let h = kinds.size > 1 ? `<div class="cl-filters">${f("all", "All " + B.cards.length)}${nS ? f("s", "Series " + nS) : ""}${nM ? f("m", "Movies " + nM) : ""}${nO ? f("o", "Other " + nO) : ""}</div>` : "";
        h += `<div class="cl-grid">` + cards.map((c) => {
            const st = cardState(c, B.ix), meta = cardMeta(c), badge = c.kind === "ep" ? (c.season === 0 ? "SPECIALS" : "SEASON " + c.season) : c.kind === "movie" ? "MOVIE" : "FILE";
            return `<div class="cl-card" data-gk="${esc(c.gkey)}"><div class="cl-poster" data-open="1">${placeholderHtml(c)}<span class="cl-kind">${badge}</span><div class="cl-pstate">${chipHtml(c, st)}</div></div>
                <div class="cl-ctitle" data-open="1">${esc(c.title)}</div><div class="cl-cmeta">${esc(meta[0])}</div><div class="cl-cmeta">${esc(meta[1])}</div>
                ${st.all ? "" : `<button class="btn small primary cl-cact" data-act="1">${(B.mode === "send" ? IC.send(13) : IC.get(13))}<span>${esc(actLabel(c, st))}</span></button>`}</div>`;
        }).join("") + `</div>`;
        body.innerHTML = h;
        body.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { B.filter = b.getAttribute("data-f"); renderBrowse(); });
        body.querySelectorAll(".cl-card").forEach((el) => {
            const c = B.cards.find((x) => x.gkey === el.getAttribute("data-gk"));
            el.querySelectorAll("[data-open]").forEach((n) => n.onclick = () => { B.open = c.gkey; B.scroll = body.scrollTop; renderBrowse(); body.scrollTop = 0; });
            const a = el.querySelector("[data-act]");
            if (a) a.onclick = (ev) => { ev.stopPropagation(); runPlan(c.entries.filter((e) => !hasEntry(B.ix, e)), a, true); };
        });
        observePosters(body);
    }
    function detailEpName(c, e) {
        const k = (B_hit(c) || {}).id; if (!k) return null;
        const m = S.epn.get(k + ":" + c.season); return m ? m[e.episode] : null;
    }
    function B_hit(c) { const g = ART.map.get(artKeyFor(c)); return g && g.hit; }
    function renderDetail(body) {
        const B = S.br, c = B.cards.find((x) => x.gkey === B.open);
        if (!c) { B.open = null; return renderBrowse(); }
        const st = cardState(c, B.ix), meta = cardMeta(c), send = B.mode === "send";
        const rows = c.entries.map((e) => {
            const have = hasEntry(B.ix, e);
            const single = videoFiles(e.item).length <= 1;
            const can = !have && (!send || single);                                    // sending a single episode out of a pack is not offered
            const nm = c.kind === "ep" ? detailEpName(c, e) : null;
            const q = quality(e.fname);
            const label = c.kind === "ep" ? `<b>${e.episode}</b>` : "";
            return `<div class="cl-ep" data-idx="${e.idx}" data-ik="${esc(e.item.key)}"><div class="cl-epn">${label || IC.check(14)}</div>
                <div class="cl-epm"><div class="cl-ept">${c.kind === "ep" ? esc(nm ? "Episode " + e.episode + ". " + nm : "Episode " + e.episode) : esc(c.title)}</div>
                <div class="cl-eps2">${fmtSize(e.size)}${q ? " · " + esc(q) : ""}${send && !have && !single ? " · part of a pack" : ""}</div></div>
                ${have ? `<span class="cl-chip both">${IC.check(12)}<span>On both</span></span>` : can ? `${!send && S.br.canPlay && e.idx >= 0 ? `<button class="btn small primary cl-epbtn" data-play="1" aria-label="Play">${IC.play(13)}<span>Play</span></button>` : ""}<button class="btn small cl-epbtn" data-one="1">${send ? IC.send(13) : IC.get(13)}<span>${send ? "Send" : "Get"}</span></button>` : ""}</div>`;
        }).join("");
        body.innerHTML = `<div class="cl-det"><button class="btn small" id="clBack">${svg('<path d="M19 12H5M11 6l-6 6 6 6"/>', 15)} Back</button>
            <div class="cl-dhead"><div class="cl-poster cl-dposter">${placeholderHtml(c)}</div>
            <div class="cl-dinfo"><h4>${esc(c.title)}${c.kind === "movie" && c.year ? ` <span>(${esc(c.year)})</span>` : ""}</h4>
            <div class="cl-cmeta">${esc(meta[0])}</div><div class="cl-cmeta">${esc(meta[1])}</div><div style="margin-top:8px">${chipHtml(c, st)}</div>
            ${st.all ? "" : `<button class="btn primary cl-dall" id="clAll">${send ? IC.send(14) : IC.get(14)}<span>${esc(actLabel(c, st))}</span></button>`}</div></div>
            <div class="cl-eplist">${rows}</div></div>`;
        $("#clBack", body).onclick = () => { B.open = null; renderBrowse(); const b = $("#clBody", S.drawer.d); if (b && B.scroll) b.scrollTop = B.scroll; };
        const all = $("#clAll", body);
        if (all) all.onclick = () => runPlan(c.entries.filter((e) => !hasEntry(B.ix, e)), all, true);
        body.querySelectorAll(".cl-ep").forEach((row) => {
            const btn = row.querySelector("[data-one]"); if (!btn) return;
            const e = c.entries.find((x) => String(x.idx) === row.getAttribute("data-idx") && x.item.key === row.getAttribute("data-ik"));
            btn.onclick = () => runPlan([e], btn, false);
            const pb = row.querySelector("[data-play]");
            if (pb) pb.onclick = () => { if (window.CapLinkLib) window.CapLinkLib.playCard(B.peerId, c, e, pb); };
        });
        wantPoster(c, (hit) => { paintPoster($(".cl-dposter", body), c, hit); if (hit.id && c.kind === "ep") loadEpNames(c, hit); });
    }
    async function loadEpNames(c, hit) {
        const k = hit.id + ":" + c.season;
        if (S.epn.has(k) || typeof libFetchSeason !== "function") return;
        S.epn.set(k, {});
        const d = await libFetchSeason(hit.id, c.season);
        if (!d || !d.episodes) return;
        const m = {}; d.episodes.forEach((e) => { if (e.name) m[e.episode_number] = e.name; });
        S.epn.set(k, m);
        if (S.br && S.br.open === c.gkey && S.drawer && S.drawer.open) {
            const body = $("#clBody", S.drawer.d);
            body.querySelectorAll(".cl-ep").forEach((row) => {
                const n = +(row.querySelector(".cl-epn b") || {}).textContent;
                if (m[n]) row.querySelector(".cl-ept").textContent = "Episode " + n + ". " + m[n];
            });
        }
    }
    /* Turn entries into the fewest transfers: a whole item when every video of it is wanted, else a file-index subset. */
    function planOf(entries) {
        const by = new Map();
        entries.forEach((e) => { const a = by.get(e.item.key) || { item: e.item, idx: [] }; a.idx.push(e.idx); by.set(e.item.key, a); });
        return Array.from(by.values()).map((a) => {
            const total = videoFiles(a.item).length;
            const whole = a.idx.indexOf(-1) >= 0 || a.idx.length >= total;
            return { key: a.item.key, only: whole ? "" : a.idx.slice().sort((x, y) => x - y).join(",") };
        });
    }
    async function runPlan(entries, btn, toTx) {
        const B = S.br;
        if (!entries.length) return;
        const plan = planOf(entries);
        if (btn) { btn.disabled = true; btn.classList.add("busy"); }
        let bad = 0;
        for (const p of plan) {
            const r = B.mode === "send" ? await api("link_send", B.peerId, p.key)
                : (p.only ? await api("link_get", B.peerId, p.key, p.only) : await api("link_get", B.peerId, p.key));
            if (!r || r.ok === false) { bad++; say((r && r.error) || "Could not start", true); }
        }
        const ok = plan.length - bad;
        if (ok > 0) {
            const n = entries.length;
            say((B.mode === "send" ? "Sending " : "Getting ") + (n > 1 ? n + " episodes" : "1 item") + (B.mode === "send" ? " to your " : " from your ") + OTHER);
            if (toTx) { S.tab = "tx"; renderDrawer(true); }
            else if (btn) { btn.querySelector("span").textContent = "Queued"; btn.classList.remove("busy"); }
        } else if (btn) { btn.disabled = false; btn.classList.remove("busy"); }
    }
    async function loadBrowseData() {
        const sendMode = S.tab === "mine";
        const target = sendMode ? (targetPeer() || peers().find((p) => p.online)) : peers().find((p) => p.id === S.tab);
        if (!target) return { error: sendMode ? "Connect your " + OTHER + " first (Settings, Cap Link)." : "Not reachable" };
        const m = await api("link_mine"); S.mineCache = (m && m.items) || [];
        const r = await api("link_manifest", target.id);
        if (!r || r.ok === false) {
            if (!sendMode) return { error: (r && r.error) || "Not reachable" };
        }
        const theirs = ((r && r.items) || []).filter((i) => i.done), mine = S.mineCache.filter((i) => i.done);
        return { target: target, mode: sendMode ? "send" : "get", items: sendMode ? mine : theirs, ix: presence(sendMode ? theirs : mine) };
    }
    async function fillBrowse(body, foot) {
        const keepOpen = S.br && S.br.tab === S.tab ? S.br.open : null;
        body.innerHTML = `<div class="cl-empty">Loading...</div>`;
        const d = await loadBrowseData();
        if (!S.drawer || !S.drawer.open || !$("#clBody", S.drawer.d)) return;
        if (d.error) { body.innerHTML = `<div class="cl-empty">${esc(d.error)}</div>`; return; }
        if (!d.items.length) { body.innerHTML = `<div class="cl-empty">${S.tab === "mine" ? "Nothing finished on this " + SELF + " yet." : "Nothing finished on that device yet."}</div>`; return; }
        S.br = { tab: S.tab, mode: d.mode, peerId: d.target.id, items: d.items, cards: buildCards(noHot(d.items)), ix: d.ix, open: null, filter: "all", scroll: 0, canPlay: d.mode === "get" };
        const want = S.openWanted; S.openWanted = null;
        if (want && S.br.cards.some((c) => c.gkey === want)) S.br.open = want;
        else if (keepOpen && S.br.cards.some((c) => c.gkey === keepOpen)) S.br.open = keepOpen;
        renderBrowse();
    }
    let brTimer = null;
    function refreshBrowseSoon() {
        clearTimeout(brTimer);
        brTimer = setTimeout(async () => {
            const dr = S.drawer;
            if (!dr || !dr.open || !S.br || S.tab === "tx" || S.br.tab !== S.tab) return;
            const d = await loadBrowseData();
            if (!d || d.error || !S.br || S.br.tab !== S.tab) return;
            S.br.ix = d.ix; S.br.items = d.items; S.br.cards = buildCards(noHot(d.items));
            if (S.br.open && !S.br.cards.some((c) => c.gkey === S.br.open)) S.br.open = null;
            const body = $("#clBody", dr.d); const sc = body ? body.scrollTop : 0;
            renderBrowse(); if (body) body.scrollTop = sc;
        }, 1500);
    }

    /* ---------- availability chips on Library + download cards ---------- */
    const norm = (s) => String(s || "").toLowerCase().replace(/\.[a-z0-9]{2,4}$/, "").replace(/[^a-z0-9]+/g, "");
    function txProgress(keys, dir) {
        let best = null;
        S.tx.forEach((t) => { if (t.dir === dir && keys.indexOf(t.key) >= 0 && (t.state === "running" || t.state === "queued")) { if (!best || (t.done || 0) > (best.done || 0)) best = t; } });
        if (!best) return null;
        return best.total > 0 ? Math.min(99, Math.round((best.done || 0) / best.total * 100)) : 0;
    }
    /* The Send half of the Send/Get pair. Shown whenever a device is paired: reachable = a button that sends, otherwise the SAME
       button that says why it cannot and starts a reconnect (never absent, never silently dead). */
    function chipsFor(matches) {
        if (!matches.length) return null;
        const tp = targetPeer(), paired = tp || peers().find((p) => p.kind === OTHERKEY);
        if (!paired) return null;
        const here = matches.filter((m) => m.done && m.done[SELFKEY]);
        if (!here.length) return null;
        const missing = here.filter((m) => (m.where || []).indexOf(OTHERKEY) < 0);
        if (!missing.length) return { text: "On both", act: false, keys: [] };
        const keys = missing.map((m) => m.key), prog = txProgress(keys, "out");
        return { text: "Send to " + OTHER + (missing.length > 1 ? " (" + missing.length + ")" : ""), act: true, keys: keys, peer: paired.id, pname: paired.name || ("your " + OTHER), off: !tp, prog: prog };
    }
    function applyChip(host, info, onTop) {
        let box = host.querySelector(":scope > .cl-chips");
        const sig = info ? info.text + "|" + info.keys.join(",") + "|" + (info.off ? 1 : 0) + "|" + (info.prog != null ? 1 : 0) : "";
        if (!info) { if (box) box.remove(); return; }
        if (box && box.dataset.sig === sig) {                                             // same chip: progress ticks update the text IN PLACE
            const sp = box.querySelector("span"); const t = info.prog != null ? "Sending to your " + OTHER + " " + info.prog + "%" : info.text;
            if (sp && sp.textContent !== t) sp.textContent = t;
            return;
        }
        if (box) box.remove();
        box = document.createElement("div"); box.className = "cl-chips"; box.dataset.sig = sig;
        const c = document.createElement(info.act ? "button" : "span");
        c.className = "cl-chip" + (info.act ? " act" : "") + (info.off ? " off" : ""); c.type = "button";
        const label = info.prog != null ? "Sending to your " + OTHER + " " + info.prog + "%" : info.text;
        c.innerHTML = (info.act ? IC.send(12) : IC.check(12)) + `<span>${esc(label)}</span>`;
        if (info.act) c.onclick = async (e) => {
            e.stopPropagation(); e.preventDefault();
            if (info.prog != null) { openDrawer("tx"); return; }
            if (info.off) { say("Your " + OTHER + " is offline. Open The Cap on it, on the same Wi-Fi. Trying to reconnect now.", true); api("link_reconnect", info.peer); return; }
            c.disabled = true;
            let bad = 0;
            for (const k of info.keys) { const r = await api("link_send", info.peer, k); if (!r || r.ok === false) { bad++; say((r && r.error) || "Could not send", true); } }
            if (info.keys.length - bad > 0) { say("Sending to " + (info.pname || "your " + OTHER)); openDrawer("tx"); }
            else c.disabled = false;
        };
        box.appendChild(c); host.appendChild(box);
    }
    let decTimer = null;
    function decorate() {
        clearTimeout(decTimer);
        decTimer = setTimeout(decorateNow, 200);
    }
    function decorateNow() {
        if (S.off) return;
        const items = (S.avail && S.avail.items) || [];
        // download cards (keyed by infohash)
        try {
            if (typeof dlCards !== "undefined" && dlCards && dlCards.forEach) {
                dlCards.forEach((card, id) => {
                    const host = card.querySelector(".dl-headinfo") || card;
                    const m = items.filter((a) => a.key === id || a.key === String(id).toLowerCase());
                    applyChip(host, chipsFor(m));
                });
            }
        } catch (e) {}
        // library cards (matched by title)
        document.querySelectorAll("#libList .mov-card").forEach((card) => {
            const t = norm((card.querySelector(".mov-title") || {}).textContent);
            // the Library's own group key carries the title parsed from the FILE name; the shown title may be the TMDB one
            const t2 = norm(String(card.dataset.gkey || "").replace(/^(tv|mv):/, "").split("|")[0]);
            const host = card.querySelector(".mov-poster");
            if (!host) return;
            if (t.length < 4 && t2.length < 4) { applyChip(host, null); return; }
            const m = items.filter((a) => { const n = norm(a.name); return (t.length >= 4 && n.indexOf(t) >= 0) || (t2.length >= 4 && n.indexOf(t2) >= 0); });
            applyChip(host, chipsFor(m));
        });
    }

    /* ---------- lifecycle ---------- */
    function teardownUi() {
        const b = document.getElementById("clLibBtn"); if (b) b.remove();
        document.querySelectorAll(".cl-chips").forEach((n) => n.remove());
        const m = document.getElementById("clMount"); if (m) m.remove();
        S.mount = null;
    }
    let obsQueued = false;
    function onDomChange() {
        if (obsQueued) return; obsQueued = true;
        requestAnimationFrame(() => {
            obsQueued = false;
            if (S.off) return;
            const body = document.getElementById("settingsBody");
            if (body && !body.querySelector("#clSec") && !(S.mount && S.mount.isConnected && body.contains(S.mount))) mountSettings();
            updateHeaderBtn();
            if (S.avail.items.length) decorate();
        });
    }

    function registerDesktop() {
        const cd = window.CapDesktop;
        if (!DESK || !cd) return;
        try {
            if (cd.registerSettingsSection) cd.registerSettingsSection({
                id: "caplink", title: "Cap Link", icon_svg: IC.link(18),
                render: (el) => { S.mount = el; S.mountedOnce = false; if (S.st) renderSection(); else refreshStatus(); }
            });
            if (cd.registerCommands) cd.registerCommands([
                { id: "caplink.open", title: "Cap Link: transfers and devices", hint: "phone", run: () => openDrawer() },
                { id: "caplink.pair", title: "Cap Link: pair a phone", hint: "pair", run: async () => { await api("link_pair_start"); await refreshStatus(); say("Open Settings, Cap Link to see the code"); } }
            ]);
        } catch (e) {}
    }

    function boot() {
        hookPush();
        if (DESK && window.CapDesktop && window.CapDesktop.ready) window.CapDesktop.ready(registerDesktop); else registerDesktop();
        new MutationObserver(onDomChange).observe(document.body, { childList: true, subtree: true });
        let tries = 0;
        const first = async () => {
            const r = await refreshStatus();
            if (!r && !S.off && tries++ < 15) return setTimeout(first, 1000);
            if (r) { mountSettings(); refreshAvail(); }
        };
        first();
        setInterval(() => { if (!document.hidden && !S.off) { refreshStatus(); } }, 5000);
        setInterval(() => { if (!document.hidden && !S.off) refreshAvail(); }, 15000);
        // keep any transfer list current (also catches transfers started before this page loaded)
        setInterval(async () => {
            if (S.off || !S.st || !S.st.enabled || document.hidden) return;
            const r = await api("link_transfers");
            if (r && r.transfers) { r.transfers.forEach((t) => S.tx.set(t.id, Object.assign({}, S.tx.get(t.id) || {}, t))); updateHeaderBtn(); }
        }, 4000);
    }
    /* ---------- Send: the other half of Get. One engine for cards, detail pages and the multi-select bar ---------- */
    const normP = (p) => String(p || "").replace(/\\/g, "/").toLowerCase();
    function sendPeer() { return targetPeer() || null; }
    function pairedPeer() { return peers().find((p) => p.kind === OTHERKEY) || null; }
    function sendLabel() { return pairedPeer() ? "Send to " + OTHER : null; }
    async function keysForPaths(paths) {
        const m = await api("link_mine");
        const items = ((m && m.items) || []).filter((i) => i.done);
        const suf = new Set();
        paths.forEach((p) => { const seg = normP(p).split("/").filter(Boolean); for (let i = 0; i < seg.length && i < 8; i++) suf.add(seg.slice(i).join("/")); });
        const keys = new Map();
        items.forEach((it) => { const fl = it.files || []; for (let i = 0; i < fl.length; i++) { const rel = normP(fl[i].path); if (rel && suf.has(rel)) { keys.set(it.key, it); break; } } });
        return keys;
    }
    async function sendPaths(paths, label) {
        const pp = pairedPeer();
        if (!pp) { say("Pair your " + OTHER + " first (Settings, Cap Link).", true); return { ok: false }; }
        const tp = sendPeer();
        if (!tp) { say("Your " + OTHER + " is offline. Open The Cap on it, on the same Wi-Fi. Trying to reconnect now.", true); api("link_reconnect", pp.id); return { ok: false, offline: true }; }
        const keys = await keysForPaths(paths);
        if (!keys.size) { say("Nothing here can be sent yet. It may still be downloading.", true); return { ok: false }; }
        const list = Array.from(keys.keys());
        let sent = 0, already = 0, fail = 0, why = "", at = 0;
        const worker = async () => {
            while (at < list.length) {
                const k = list[at++];
                const r = await api("link_send", tp.id, k);
                if (r && r.ok !== false) { if (r.already) already++; else sent++; }
                else { fail++; if (!why) why = (r && r.error) || "Could not send"; }
            }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
        const nm = tp.name || ("your " + OTHER), n = list.length;
        let msg = sent ? "Sending " + (n > 1 ? sent + " of " + n + " items" : "1 item") + " to " + nm : "";
        if (already) msg += (msg ? ". " : "") + (already === 1 && n === 1 ? "Already on your " + OTHER : already + " already on your " + OTHER);
        if (fail) msg += (msg ? ". " : "") + fail + " could not be sent: " + why;
        say(msg || "Nothing to send", fail > 0 && !sent);
        if (sent) { try { refreshAvail(); } catch (e) {} }
        return { ok: sent > 0 || already > 0, sent: sent, already: already, fail: fail, why: why };
    }
    /* A "Send to PC" button on a detail page / action row (hidden until a device is paired). */
    function mountSend(host, paths, label) {
        if (!host) return;
        const old = host.querySelector(".cl-sendbtn"); if (old) old.remove();
        const lb = sendLabel(); if (!lb) return;
        const b = document.createElement("button");
        b.type = "button"; b.className = "btn ghost cl-sendbtn" + (sendPeer() ? "" : " off");
        b.innerHTML = IC.send(15) + "<span>" + esc(lb) + "</span>";
        b.onclick = async () => { if (b.disabled) return; b.disabled = true; try { await sendPaths(paths, label); } finally { b.disabled = false; } };
        host.appendChild(b);
    }
    window.CapLinkSend = { sendPaths: sendPaths, mountSend: mountSend, label: sendLabel, online: () => !!sendPeer() };

    window.CapLink = { open: openDrawer, close: closeDrawer, isOpen: () => !!(S.drawer && S.drawer.open), refresh: refreshStatus, on: (f) => { LISTEN.push(f); if (S.st) { try { f("status", S.st); } catch (e) {} } } };
    /* Shared helpers for link-library.js (Library "On your phone/PC" section + streaming): the SAME grouping, poster and
       entry code as Browse, exported instead of duplicated. */
    window.CapLinkCore = { S: S, DESK: DESK, SELF: SELF, OTHER: OTHER, SELFKEY: SELFKEY, OTHERKEY: OTHERKEY, api: api, say: say, esc: esc, svg: svg, IC: IC,
        fmtSize: fmtSize, peers: peers, targetPeer: targetPeer, view: linkView, refreshStatus: refreshStatus, entriesOf: entriesOf, videoFiles: videoFiles,
        buildCards: buildCards, cardMeta: cardMeta, placeholderHtml: placeholderHtml, wantPoster: wantPoster, paintPoster: paintPoster,
        presence: presence, hasEntry: hasEntry, planOf: planOf, quality: quality, epId: epId, mvId: mvId, alnum: alnum, kindWord: kindWord, kindIcon: kindIcon,
        openCard: function (peerId, gkey) { S.openWanted = gkey; S.tab = peerId; openDrawer(peerId); } };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
