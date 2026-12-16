/* Cap Link front: the always-visible Link pill (status + on/off switch) and the connect sheet (QR pairing, scan,
   reconnect, firewall help). Shared by the phone app and the PC build; talks to the same link_* bridge calls as link.js.
   PC: pill in the sidebar, sheet shows a QR code.  Phone: bar at the top of Home (Search), sheet has Scan QR.
   The Library has NO bar: its header Cap Link icon (link.js) is the entry point there, so the user's own titles keep the top.
   Inline SVG icons only. */
(function () {
    "use strict";
    if (window.__capLinkFront) return;
    window.__capLinkFront = true;

    const L = window.CapLink, C = window.CapLinkCore;
    if (!L || !C || !L.on) return;
    const DESK = C.DESK, OTHER = C.OTHER, OTHERKEY = C.OTHERKEY, api = C.api, say = C.say, esc = C.esc, svg = C.svg;
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const $ = (sel, root) => (root || document).querySelector(sel);

    const IC = {
        link: C.IC.link,
        scan: (s) => svg('<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>', s),
        refresh: (s) => svg('<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/>', s),
        check: C.IC.check, x: C.IC.x, get: C.IC.get,
        alert: (s) => svg('<path d="M12 4 3 20h18L12 4z"/><path d="M12 10v4M12 17.2v.1"/>', s),
        plus: (s) => svg('<path d="M12 5v14M5 12h14"/>', s)
    };

    const F = { st: null, open: false, scrim: null, sheet: null, timer: null, starting: false, addMode: false, showCode: false,
        manual: false, err: "", ok: "", okUntil: 0, busy: "", prevOnline: null, sig: "", sheetSig: "" };

    /* ---------- derived state ---------- */
    function peers() { return (F.st && F.st.peers) || []; }
    function mainPeer() { const ps = peers(); return ps.find((p) => p.online) || ps.find((p) => p.kind === OTHERKEY) || ps[0] || null; }
    function view() {
        if (C.view) return C.view(F.st);                                          // same model as the Library icon + drawer strip
        const st = F.st;
        if (!st) return { key: "off", dot: "off", text: "Link off", sub: "" };
        const ps = peers(), p = mainPeer();
        if (!st.enabled) return { key: "off", dot: "off", text: "Off", sub: "" };
        if (!ps.length) return { key: "unpaired", dot: "warn", text: "Not paired", sub: "" };
        if (p.online) return { key: "on", dot: "on", text: "Connected", sub: p.name };
        if (p.state === "lost") return { key: "lost", dot: "bad", text: "Can't find " + p.name, sub: "Tap for help" };
        return { key: "search", dot: "warn", text: "Looking for " + p.name, sub: p.retry_in > 1 ? "Trying again in " + p.retry_in + "s" : "Trying now" };
    }

    /* ---------- the pill / bar ---------- */
    function pillHtml(v) {
        return `<button type="button" class="clf-main" data-clf="open" aria-label="Cap Link: ${esc(v.text)}"><span class="clf-ic">${IC.link(18)}<span class="clf-led clf-${v.dot}"></span></span>
            <span class="clf-txt"><b>${esc(cap(OTHER))} link</b><small>${esc(v.text)}${v.sub ? " · " + esc(v.sub) : ""}</small></span></button>
            <button type="button" class="clf-sw${F.st && F.st.enabled ? " on" : ""}" role="switch" aria-checked="${F.st && F.st.enabled ? "true" : "false"}" aria-label="Turn Cap Link on or off" data-clf="toggle"><i></i></button>`;
    }
    function makeRoot(cls) {
        const el = document.createElement("div");
        el.className = "clf-root " + cls;
        el.addEventListener("click", onClick);
        return el;
    }
    function hostList() {
        if (DESK) {
            const sb = document.querySelector(".sidebar");
            return sb ? [{ host: sb, cls: "clf-pill", place: (el) => {
                const cp = sb.querySelector(".conn-pill"), sp = sb.querySelector(".nav-spacer");
                if (cp && cp.parentNode) cp.parentNode.insertBefore(el, cp);
                else if (sp && sp.parentNode) sp.parentNode.insertBefore(el, sp.nextSibling);
                else sb.appendChild(el);
            } }] : [];
        }
        const out = [];
        const sh = document.querySelector("#view-search .search-header");
        if (sh) out.push({ host: sh, cls: "clf-bar", place: (el) => sh.insertBefore(el, sh.firstChild) });
        return out;
    }
    function mount() {
        if (!F.st) { document.querySelectorAll(".clf-root").forEach((n) => n.remove()); return; }
        document.querySelectorAll("#view-library > .clf-root").forEach((n) => n.remove());   // (an older build's Library bar)
        hostList().forEach((h) => {
            if (!h.host.querySelector(".clf-root")) { const el = makeRoot(h.cls); el.innerHTML = pillHtml(view()); h.place(el); }
        });
    }
    function paintRoots() {
        const v = view();
        const sig = JSON.stringify([v, F.st && F.st.enabled]);
        document.querySelectorAll(".clf-root").forEach((el) => {
            el.dataset.state = v.key;
            if (el.dataset.sig !== sig) { el.dataset.sig = sig; el.innerHTML = pillHtml(v); }
        });
    }

    async function toggle() {
        const on = !(F.st && F.st.enabled);
        await api("link_enable", on);
        await L.refresh();
        if (on && !peers().length) openSheet(true);
        else if (on) say("Cap Link is on");
        else say("Cap Link is off");
    }
    function onClick(e) {
        const t = e.target.closest("[data-clf]");
        if (!t) return;
        e.preventDefault();
        const k = t.getAttribute("data-clf");
        if (k === "toggle") toggle();
        else if (k === "open") openSheet(false);
    }

    /* ---------- the sheet ---------- */
    function ensureSheet() {
        if (F.sheet) return;
        const scrim = document.createElement("div"); scrim.className = "clf-scrim"; scrim.hidden = true;
        const sheet = document.createElement("div"); sheet.className = "clf-sheet" + (DESK ? " clf-desk" : ""); sheet.hidden = true;
        sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-label", "Cap Link");
        document.body.appendChild(scrim); document.body.appendChild(sheet);
        scrim.addEventListener("click", closeSheet);
        sheet.addEventListener("click", onSheetClick);
        F.scrim = scrim; F.sheet = sheet;
    }
    function openSheet(pair) {
        ensureSheet();
        F.open = true; F.err = ""; F.addMode = !!pair && peers().length > 0; F.showCode = false; F.manual = false; F.sheetSig = "";
        F.scrim.hidden = false; F.sheet.hidden = false;
        requestAnimationFrame(() => { F.scrim.classList.add("show"); F.sheet.classList.add("show"); });
        renderSheet();
        clearInterval(F.timer);
        F.timer = setInterval(() => { L.refresh(); }, 1500);
        L.refresh();
    }
    function closeSheet() {
        if (!F.open) return;
        F.open = false; clearInterval(F.timer);
        F.scrim.classList.remove("show"); F.sheet.classList.remove("show");
        setTimeout(() => { if (!F.open) { F.scrim.hidden = true; F.sheet.hidden = true; } }, 240);
        if (F.st && F.st.pairing && F.st.pairing.active) api("link_pair_cancel");
    }

    function wantPairing() {
        const st = F.st;
        if (!st || !st.enabled) return false;
        return DESK ? (!peers().length || F.addMode) : F.showCode;
    }
    function ensurePairing() {
        const st = F.st;
        if (!F.open || !wantPairing() || F.starting) return;
        const pr = st.pairing || {};
        const left = pr.active ? (pr.expires_in != null ? pr.expires_in - (Date.now() - (st._at || Date.now())) / 1000 : (pr.expires - Date.now()) / 1000) : 0;
        if (pr.active && left > 12) return;
        F.starting = true;
        api("link_pair_start").then(() => L.refresh()).finally(() => { F.starting = false; });
    }

    function stateLine(p) {
        if (p.online) return "Connected";
        if (p.state === "lost") return "Not found. Still trying in the background";
        return p.retry_in > 1 ? "Looking for it. Next try in " + p.retry_in + "s" : "Looking for it now";
    }
    function qrBlock(pr) {
        if (!pr || !pr.active) return `<div class="clf-qrbox clf-qr-wait"><span>Getting a code...</span></div>`;
        let src = "";
        try { src = window.capQrSrc ? window.capQrSrc(pr.uri || pr.code) : ""; } catch (e) {}
        const code = String(pr.code || "");
        return `<div class="clf-qrbox">${src ? `<img src="${src}" alt="Cap Link QR code" draggable="false">` : `<span>QR not available. Use the code below.</span>`}</div>
            <div class="clf-codeline">Or type this code on the other device: <b>${esc(code.slice(0, 4))}-${esc(code.slice(4))}</b></div>
            <div class="clf-sub">The code renews itself every couple of minutes.</div>`;
    }
    function pairSection() {
        const st = F.st, pr = st.pairing || {};
        let h = "";
        if (DESK) {
            h += `<div class="clf-pairbox"><div class="clf-pt">Scan with your phone</div>${qrBlock(pr)}
                <ol class="clf-steps"><li>Open The Cap on your phone (same Wi-Fi as this PC).</li><li>Tap the <b>PC link</b> bar at the top of Home.</li><li>Tap <b>Scan QR code</b> and point it here. Your phone's camera app works too.</li></ol></div>`;
        } else {
            h += `<div class="clf-pairbox"><div class="clf-pt">Connect to your PC</div>
                <p class="clf-lead">On your PC open The Cap, tap <b>Phone link</b> in the sidebar, then scan the QR code it shows.</p>
                <button type="button" class="btn primary clf-big" data-clf="scan">${IC.scan(20)}<span>Scan QR code</span></button>
                ${F.showCode ? `<div class="clf-or">or let another device scan this</div>${qrBlock(pr)}` :
                `<button type="button" class="clf-linkbtn" data-clf="showcode">Show a code on this phone instead</button>`}</div>`;
        }
        const disc = (st.discovered || []);
        h += `<details class="clf-more"${F.manual ? " open" : ""}><summary>Nearby devices and manual pairing</summary>`;
        if (disc.length) disc.forEach((d) => {
            h += `<div class="clf-disc"><span class="clf-pic">${C.kindIcon(d.kind, 18)}</span><div class="clf-pt"><b>${esc(d.name)}</b><small>${esc(d.addr)}</small></div>
                <input class="cl-input cl-code-in clf-dcode" data-for="${esc(d.id)}" placeholder="CODE" maxlength="9" autocapitalize="characters" autocomplete="off" spellcheck="false">
                <button type="button" class="btn small" data-clf="pairdisc" data-id="${esc(d.id)}">Pair</button></div>`;
        }); else h += `<div class="clf-sub" style="margin:8px 0">No devices found yet. <a href="#" data-clf="rescan">Search again</a></div>`;
        h += `<div class="clf-manual"><input class="cl-input" id="clfAddr" placeholder="${DESK ? "Phone address or pasted link" : "PC address or pasted link"}" autocapitalize="off" autocomplete="off" spellcheck="false">
            <input class="cl-input cl-code-in" id="clfCode" placeholder="CODE" maxlength="9" autocapitalize="characters" autocomplete="off" spellcheck="false">
            <button type="button" class="btn small primary" data-clf="pairaddr">Connect</button></div></details>`;
        return h;
    }
    function peerCard(p) {
        const acts = p.online
            ? `<button type="button" class="btn small primary" data-clf="browse" data-id="${esc(p.id)}">${IC.get(15)}<span>Browse</span></button>`
            : `<button type="button" class="btn small primary" data-clf="reconnect" data-id="${esc(p.id)}">${IC.refresh(15)}<span>${F.busy === p.id ? "Looking..." : "Reconnect"}</span></button>`;
        let h = `<div class="clf-peer clf-${p.online ? "on" : (p.state === "lost" ? "bad" : "warn")}"><span class="clf-pic">${C.kindIcon(p.kind, 22)}<span class="clf-led clf-${p.online ? "on" : (p.state === "lost" ? "bad" : "warn")}"></span></span>
            <div class="clf-pt"><b>${esc(p.name)}</b><small>${esc(stateLine(p))}</small></div><div class="clf-pa">${acts}</div></div>`;
        if (!p.online) {
            h += `<div class="clf-help"><b>${p.state === "lost" ? "Still can't find it" : "Reconnecting automatically"}</b>
                <ul><li>Open The Cap on your ${esc(OTHER)} and make sure <b>Link</b> is on.</li><li>Both must be on the same Wi-Fi, or connect to the other one's hotspot.</li>
                ${p.state === "lost" ? `<li>If it keeps failing, <a href="#" data-clf="addmode">pair again with a QR code</a>.</li>` : ""}</ul></div>`;
        }
        return h;
    }
    function sheetHtml() {
        const st = F.st, v = view();
        let h = `<div class="clf-grab"></div><div class="clf-head"><div class="clf-title">${IC.link(20)}<span>Cap Link</span></div>
            <button type="button" class="clf-sw${st && st.enabled ? " on" : ""}" role="switch" aria-checked="${st && st.enabled ? "true" : "false"}" aria-label="Turn Cap Link on or off" data-clf="toggle"><i></i></button>
            <button type="button" class="clf-x" data-clf="close" aria-label="Close">${IC.x(18)}</button></div>`;
        if (F.ok && Date.now() < F.okUntil) h += `<div class="clf-ok">${IC.check(18)}<span>${esc(F.ok)}</span></div>`;
        if (F.err) h += `<div class="clf-err">${esc(F.err)}</div>`;
        if (!st) return h + `<p class="clf-lead">Cap Link is not available here.</p>`;
        if (!st.enabled) {
            return h + `<p class="clf-lead">Link your ${esc(OTHER)} to move downloads across without downloading twice, play from it, and share your own settings. Both devices need the same Wi-Fi, or one on the other's hotspot. Everything stays between your own devices.</p>
                <button type="button" class="btn primary clf-big" data-clf="toggle">Turn on Cap Link</button>`;
        }
        if (st.firewall === "missing") {
            h += `<div class="clf-warn">${IC.alert(18)}<div><b>Windows may be blocking your phone</b><small>Allow Cap Link on this network. Windows asks for permission once.</small></div>
                <button type="button" class="btn small primary" data-clf="firewall">${F.busy === "fw" ? "Waiting..." : "Allow"}</button></div>`;
        }
        const ps = peers();
        if (ps.length) {
            h += `<div class="clf-status clf-${v.key}">${ps.map(peerCard).join("")}</div>`;
            if (!F.addMode) h += `<button type="button" class="clf-linkbtn clf-add" data-clf="addmode">${IC.plus(15)}<span>Pair another device</span></button>`;
            h += ps.map((p) => `<button type="button" class="clf-unpair" data-clf="unpair" data-id="${esc(p.id)}">Unpair ${esc(p.name)}</button>`).join("");
        }
        if (!ps.length || F.addMode) h += pairSection();
        return h;
    }
    function renderSheet() {
        if (!F.open || !F.sheet) return;
        const ae = document.activeElement;
        if (ae && F.sheet.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName)) return;     // never rebuild under the user's typing
        const html = sheetHtml();
        if (html === F.sheetSig) return;
        const sc = F.sheet.scrollTop;
        F.sheetSig = html; F.sheet.innerHTML = html; F.sheet.scrollTop = sc;
    }

    async function onSheetClick(e) {
        const t = e.target.closest("[data-clf]");
        if (!t) return;
        const k = t.getAttribute("data-clf"), id = t.getAttribute("data-id");
        if (k !== "rescan") e.preventDefault();
        if (k === "close") return closeSheet();
        if (k === "toggle") { await toggle(); F.sheetSig = ""; return renderSheet(); }
        if (k === "scan") {
            const r = await api("link_scan");
            if (!r || r.ok === false) { F.err = (r && r.error) || "Could not open the camera"; F.sheetSig = ""; renderSheet(); }
            return;
        }
        if (k === "showcode") { F.showCode = true; F.sheetSig = ""; renderSheet(); return ensurePairing(); }
        if (k === "addmode") { e.preventDefault(); F.addMode = true; F.sheetSig = ""; renderSheet(); return ensurePairing(); }
        if (k === "rescan") { e.preventDefault(); await api("link_discover"); setTimeout(L.refresh, 1500); say("Looking for devices..."); return; }
        if (k === "reconnect") {
            F.busy = id; F.sheetSig = ""; renderSheet();
            const r = await api("link_reconnect", id);
            F.busy = "";
            if (r && r.connected) say("Connected");
            await L.refresh(); F.sheetSig = ""; return renderSheet();
        }
        if (k === "browse") { closeSheet(); return L.open(id); }
        if (k === "unpair") {
            if (!window.confirm("Unpair this device? You can pair it again later.")) return;
            await api("link_unpair", id); F.addMode = false; await L.refresh(); F.sheetSig = ""; return renderSheet();
        }
        if (k === "firewall") {
            F.busy = "fw"; F.sheetSig = ""; renderSheet();
            const r = await api("link_firewall_fix");
            F.busy = "";
            if (!r || !r.ok) F.err = "Windows did not allow it. You can try again, or allow The Cap in Windows Firewall."; else { F.err = ""; say("Allowed"); }
            await L.refresh(); F.sheetSig = ""; return renderSheet();
        }
        if (k === "pairdisc") {
            const inp = F.sheet.querySelector('.clf-dcode[data-for="' + id + '"]');
            return doPair(id, inp ? inp.value : "", t);
        }
        if (k === "pairaddr") {
            return doPair(($("#clfAddr", F.sheet) || {}).value || "", ($("#clfCode", F.sheet) || {}).value || "", t);
        }
    }
    async function doPair(target, code, btn) {
        target = String(target || "").trim();
        if (!target) { F.err = "Enter the address or paste the link."; F.manual = true; F.sheetSig = ""; return renderSheet(); }
        const isUri = /^thecaplink:\/\//i.test(target);
        if (!isUri && !String(code || "").trim()) { F.err = "Enter the code shown on the other device."; F.manual = true; F.sheetSig = ""; return renderSheet(); }
        if (btn) { btn.disabled = true; btn.textContent = "Pairing..."; }
        const r = isUri ? await api("link_pair_uri", target) : await api("link_pair", target, code);
        if (r && r.ok) { F.err = ""; } else { F.err = (r && r.error) || "Could not pair"; F.manual = true; }
        await L.refresh(); F.sheetSig = ""; renderSheet();
    }

    /* ---------- events ---------- */
    function onLinkEvent(ev, p) {
        if (ev === "status") {
            F.st = p; p._at = Date.now();
            const p0 = mainPeer(), nowOn = !!(p0 && p0.online);
            if (F.prevOnline === false && nowOn && !F.open) say("Connected to " + p0.name);
            F.prevOnline = p.enabled && p0 ? nowOn : F.prevOnline;
            if (F.prevOnline === null && p0) F.prevOnline = nowOn;
            mount(); paintRoots();
            if (F.open) { ensurePairing(); renderSheet(); }
            return;
        }
        if (ev === "link_pair_result") {
            if (p && p.ok) {
                F.ok = "Connected" + (p.peer && p.peer.name ? " to " + p.peer.name : "");
                F.okUntil = Date.now() + 6000; F.err = ""; F.addMode = false; F.showCode = false; F.manual = false;
                setTimeout(() => { F.sheetSig = ""; renderSheet(); }, 6100);
            } else if (p && p.error) { F.err = p.error; F.manual = true; }
            F.sheetSig = ""; L.refresh().then(renderSheet);
        } else if (ev === "link_peer") {
            L.refresh();
        }
    }

    function boot() {
        L.on(onLinkEvent);
        new MutationObserver(() => { if (F.st) mount(); }).observe(document.body, { childList: true, subtree: true });
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && F.open) closeSheet(); });
        // Hardware/gesture Back closes the sheet before it leaves the screen the user is on.
        window.addEventListener("popstate", () => { if (F.open) closeSheet(); });
        setInterval(() => { if (F.st && !document.hidden) { mount(); paintRoots(); } }, 3000);
    }
    window.CapLinkFront = { open: openSheet, close: closeSheet, mount: mount, state: () => F };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
