/* The Cap Chats. Friends-only end-to-end encrypted messenger.
   Crypto: chat-crypto.js (X3DH + Double Ratchet). Storage: sealed by the Android Keystore (chat_seal/chat_open), split into a small
   "core" blob (keys, sessions, outbox) plus one blob per chat, so sending never re-encrypts the whole history.
   Server (cap-chat Worker) only holds ciphertext and PUBLIC prekeys. Profile pictures: chat-avatars.js. No emoji icons anywhere. */
(function () {
    "use strict";
    if (!window.ChatCrypto) return;
    var C = window.ChatCrypto, KEY = "cc_chat_v1", MKEY = "cc_chat_m_", API = function () { return window.pywebview && window.pywebview.api; };
    var win = {}, WIN0 = 120, DB = null, root = null, view = { s: "list" }, pollT = 0, kickT = 0, busyPoll = false, again = false, replyTo = null, ed = null, pend = null, wasNear = true;
    var TIMERS = [[0, "Off"], [3600, "1 hour"], [86400, "1 day"], [604800, "7 days"]];
    var THEMES = { midnight: "Midnight", ember: "Ember", rose: "Rosé", ocean: "Ocean", ivory: "Ivory" };
    var WALLS = { none: "Plain", aurora: "Aurora", dots: "Dots", silk: "Silk", grid: "Grid", noir: "Noir" };
    var HELLOS = ["Hey", "What's up?", "Check this out"];

    /* ---------- helpers ---------- */
    function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
    function u8b64(s) { return btoa(unescape(encodeURIComponent(s))); }
    function b64u8(b) { return decodeURIComponent(escape(atob(b))); }
    var NOTIF = { mode: "generic", lock: false };
    function loadNotif() { try { Promise.resolve(API().chat_notif()).then(function (r) { if (r && r.mode) NOTIF = r; }); } catch (e) {} }
    var RT = { on: false };   // "Instant alerts": native socket service (Cap Android only; stays off elsewhere)
    function loadRt() { try { Promise.resolve(API().chat_rt()).then(function (r) { if (r && typeof r.on === "boolean") { RT.on = r.on; RT.ok = true; } }); } catch (e) {} }
    function setRt(on) { RT.on = !!on; try { API().chat_rt(!!on); } catch (e) {} }
    function setNotif(mode, lock) { NOTIF = { mode: mode, lock: !!lock }; try { API().chat_notif(mode, !!lock); } catch (e) {} }
    function inAppNote(uid) { if (NOTIF.mode === "off") return; toast(NOTIF.mode === "sender" ? "New message from " + name(uid) : "New message"); }
    function shareName() { var s = "Add me on The Cap chat: " + DB.handle; try { if (navigator.share) { navigator.share({ text: s }).catch(function () {}); return; } } catch (e) {} try { navigator.clipboard.writeText(s); toast("Copied. Paste it to your friend"); } catch (e) { toast(s); } }
    function toast(m, e) { try { window.toast(m, !!e); } catch (x) {} }
    function now() { return Date.now(); }
    function rid() { return C.rand(9).replace(/[^A-Za-z0-9_-]/g, "x"); }
    function net(path, body) {
        return Promise.resolve(API().chat_http(path, JSON.stringify(body || {}))).then(function (r) { return r || { error: "offline" }; });
    }
    function priv() { try { return window.hsIsPrivate && window.hsIsPrivate(); } catch (e) { return false; } }
    function allowed() { var b = document.body; return !(b.classList.contains("white-edition") || b.classList.contains("adult-hidden")); }
    function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function lset(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
    function AVR(spec, sz, nm) { return window.ChatAvatars ? window.ChatAvatars.render(spec, sz, nm) : '<span class="cav0" style="width:' + sz + 'px;height:' + sz + 'px">' + esc((nm || "?").charAt(0).toUpperCase()) + "</span>"; }
    function AVN(spec) { return window.ChatAvatars ? window.ChatAvatars.norm(spec) : null; }

    /* ---------- sealed store: core + one blob per chat ---------- */
    var dirtyCore = false, dirtyM = {}, saveT = 0, migrating = false, savingP = Promise.resolve();
    function sealStr(str) { return Promise.resolve(API().chat_seal(u8b64(str))).then(function (r) { return r && r.v ? r.v : null; }); }
    function openStr(raw) { return Promise.resolve(API().chat_open(raw)).then(function (r) { if (!r || !r.v) return null; try { return b64u8(r.v); } catch (e) { return null; } }); }
    function coreOf() { var o = {}; Object.keys(DB).forEach(function (k) { if (k !== "msgs") o[k] = DB[k]; }); return o; }
    function defaults(d) {
        d.peers = d.peers || {}; d.msgs = d.msgs || {}; d.after = d.after | 0; d.outbox = d.outbox || []; d.unread = d.unread || {}; d.blocked = d.blocked || {};
        d.prefs = d.prefs || {}; var p = d.prefs;
        if (!THEMES[p.theme]) p.theme = "midnight"; if (!WALLS[p.wp]) p.wp = "aurora"; if (["s", "m", "l"].indexOf(p.fs) < 0) p.fs = "m"; if (["round", "soft"].indexOf(p.bub) < 0) p.bub = "round"; if (p.rcpt !== false) p.rcpt = true;
        d.me = d.me || { av: null }; return d;
    }
    function load() {
        var raw = ls(KEY); if (!raw) return Promise.resolve(null);
        return openStr(raw).then(function (s) {
            if (!s) return null; var d; try { d = JSON.parse(s); } catch (e) { return null; }
            var legacy = !!d.msgs; d.msgs = d.msgs || {};
            return Promise.all(Object.keys(d.peers || {}).map(function (u) {
                var r = legacy ? null : ls(MKEY + u); if (!r) return null;
                return openStr(r).then(function (t) { try { d.msgs[u] = JSON.parse(t) || []; } catch (e) {} });
            })).then(function () {
                defaults(d);
                if (legacy) { migrating = true; dirtyCore = true; Object.keys(d.msgs).forEach(function (u) { dirtyM[u] = 1; }); }   // old single-blob layout: rewrite split, chats first
                return d;
            });
        });
    }
    function writeNow() {
        if (!DB) return Promise.resolve();
        var core = dirtyCore, ms = Object.keys(dirtyM); dirtyCore = false; dirtyM = {};
        var threads = ms.map(function (u) { return sealStr(JSON.stringify(DB.msgs[u] || [])).then(function (v) { if (v) lset(MKEY + u, v); }); });
        var coreP = function () { return core ? sealStr(JSON.stringify(coreOf())).then(function (v) { if (v) lset(KEY, v); }) : null; };
        var go = migrating ? Promise.all(threads).then(function () { migrating = false; return coreP(); }) : Promise.all(threads.concat([coreP()]));
        return go;
    }
    /* core=true when keys/sessions/outbox/prefs changed; uid when that chat's history changed. now_=true waits for the seal. */
    function save(now_, uid, core) {
        if (!DB) return Promise.resolve();
        if (core !== false) dirtyCore = true; if (uid) dirtyM[uid] = 1;
        clearTimeout(saveT);
        if (now_) { savingP = savingP.then(writeNow, writeNow); return savingP; }
        saveT = setTimeout(function () { savingP = savingP.then(writeNow, writeNow); }, 250); return Promise.resolve();
    }
    document.addEventListener("visibilitychange", function () { if (document.hidden) { clearTimeout(saveT); savingP = savingP.then(writeNow, writeNow); } else kick(0); beat(); markSeen(view.uid); });
    window.addEventListener("online", function () { kick(300); });

    function peer(uid) { return DB.peers[uid] || (DB.peers[uid] = { handle: "?", state: "none", sess: null, timer: 0, done: [] }); }
    function thread(uid) { return DB.msgs[uid] || (DB.msgs[uid] = []); }
    function addMsg(uid, m) { var t = thread(uid); if (t.some(function (x) { return x.id === m.id; })) return false; t.push(m); t.sort(function (a, b) { return a.t - b.t; }); return true; }
    function sweep() {
        if (!DB) return false; var ch = false, n = now();
        Object.keys(DB.msgs).forEach(function (u) {
            var a = DB.msgs[u], b = a.filter(function (m) { return !m.exp || m.exp > n; });
            if (b.length !== a.length) { DB.msgs[u] = b; save(false, u, false); ch = true; }
        });
        if (ch && root) render();
        return ch;
    }
    setInterval(sweep, 15000);

    /* ---------- account / keys ---------- */
    function register(handle) {
        var id = DB && DB.id ? DB.id : C.newIdentity();
        var sp = C.newSignedPrekey(id), opks = C.newOneTimePrekeys(id, 25);
        return net("/register", { handle: handle, ikx: id.ikxPub, iks: id.iksPub, spk: sp.spk, spk_sig: sp.spk_sig, opks: opks }).then(function (r) {
            if (r.error) return r;
            DB = DB || defaults({ v: 2 });
            DB.id = id; DB.handle = r.handle; return save(true).then(function () { return r; });
        });
    }
    function topUpKeys() {
        if (!DB || !DB.id || Object.keys(DB.id.opks).length >= 8) return Promise.resolve();
        return register(DB.handle);
    }

    /* ---------- friends ---------- */
    function refreshFriends() {
        return net("/friends").then(function (r) {
            if (!r.friends) return;
            var seen = {};
            r.friends.forEach(function (f) {
                seen[f.uid] = 1; var p = peer(f.uid); p.handle = f.handle;
                p.state = f.state === "ok" ? "ok" : (f.mine ? "out" : "in");
            });
            Object.keys(DB.peers).forEach(function (u) { if (!seen[u]) { DB.peers[u].state = "gone"; } });
            save();
        });
    }
    function findHandle(h) { return net("/find?handle=" + encodeURIComponent(String(h || "").toLowerCase().replace(/^@/, ""))); }
    function requestFriend(uid, hello) { return net("/fr", { to: uid, hello: hello || "" }).then(function (r) { return refreshFriends().then(function () { return r; }); }); }
    function declineFriend(uid) { return net("/fr/decline", { from: uid }).then(function () { delete DB.peers[uid]; save(); }); }
    function acceptFriend(uid) {
        return net("/fr/accept", { from: uid }).then(function (r) {
            if (r.error) return r;
            peer(uid).state = "ok";
            // The ACCEPTER starts the encrypted session (no two-sided race): fetch the friend's public prekey bundle, then say hello.
            return startSession(uid).then(function () { return sendPayload(uid, { t: "hello" }, "ctl"); }).then(function () { sendProf(uid); return r; });
        });
    }
    function startSession(uid) {
        return net("/bundle?uid=" + encodeURIComponent(uid)).then(function (b) {
            if (b.error) throw new Error(b.error);
            var ini = C.x3dhInitiate(DB.id, { ikx: b.ikx, iks: b.iks, spk: b.spk, spk_sig: b.spk_sig, opk: b.opk });
            var p = peer(uid); p.ik = b.ikx; p.handle = b.handle || p.handle;
            p.sess = C.ratchetInitInitiator(ini.sk, ini.ad, ini.peerSpk); p.init = ini.init;
        });
    }
    function removeFriend(uid, block) {
        var hn = (DB.peers[uid] || {}).handle || "friend"; return net(block ? "/block" : "/unfriend", { uid: uid }).then(function () { if (block) { DB.blocked = DB.blocked || {}; DB.blocked[uid] = hn; } delete DB.peers[uid]; delete DB.msgs[uid]; try { localStorage.removeItem(MKEY + uid); } catch (e) {} delete dirtyM[uid]; return save(true); });
    }

    /* ---------- sending (one flight at a time, so two triggers can never drop a queued message) ---------- */
    function sendPayload(uid, obj, kind, wireId) {
        var p = peer(uid); if (!p.sess) return Promise.reject(new Error("no_session"));
        var wire = C.encrypt(p.sess, JSON.stringify(obj), p.init || undefined); p.init = null;   // init header rides on every message until the peer answers
        var item = { to: uid, id: wireId || rid(), ct: wire, kind: kind || "msg" };
        DB.outbox.push(item); return save(true, kind === "msg" ? uid : null).then(flush);
    }
    var flushing = false, flushMore = false;
    function flush() {
        if (!DB) return Promise.resolve();
        if (flushing) { flushMore = true; return Promise.resolve(); }
        flushing = true;
        function step() {
            if (!DB || !DB.outbox.length) return Promise.resolve();
            var first = DB.outbox[0];
            return net("/send", { to: first.to, id: first.id, ct: first.ct, kind: first.kind }).then(function (r) {
                if (r.error === "offline" || r.error === "signed_out" || r._code >= 500) return;   // keep it queued, retry on the next poll / network
                if (DB.outbox[0] && DB.outbox[0].id === first.id) DB.outbox.shift();   // delivered, or refused for good (not_friends): either way do not loop
                var th = DB.msgs[first.to] || [];
                th.forEach(function (m) { if (m.id === first.id && m.st !== "dlv") m.st = r.error ? "fail" : "sent"; });
                save(false, first.to); if (root) render();
                return step();
            });
        }
        return step().catch(function () {}).then(function () { flushing = false; if (flushMore) { flushMore = false; return flush(); } });
    }
    function sendText(uid, text, clip) {
        text = String(text || "").trim().slice(0, 4000); if (!text && !clip) return Promise.resolve();
        var p = peer(uid), ttl = p.timer || 0, id = rid();
        var m = { id: id, dir: "out", t: now(), x: text, c: clip || null, r: replyTo ? { id: replyTo.id, x: replyTo.preview } : null, exp: ttl ? now() + ttl * 1000 : 0, st: "queued" };
        // Older app versions only read x, so a card travels with a plain-text line they can show; new versions hide it behind the card.
        var fb = (!text && clip && clip.k && clip.k !== "clip" && window.CapShare) ? (window.CapShare.title(clip) + " (" + window.CapShare.label(clip) + ", shared via The Cap)").slice(0, 300) : text;
        var payload = { t: "m", id: id, x: fb, c: clip || null, r: m.r, ttl: ttl };
        replyTo = null;
        addMsg(uid, m); if (root) render();
        return sendPayload(uid, payload, "msg", id).catch(function () { m.st = "fail"; save(false, uid); if (root) render(); });
    }
    function sendProf(uid) {
        var p = DB.peers[uid]; if (!p || !p.sess || !DB.me || !DB.me.av) return Promise.resolve();
        p.profSent = 1; save(); return sendPayload(uid, { t: "prof", a: DB.me.av }, "ctl").catch(function () {});
    }
    function broadcastProf() { Object.keys(DB.peers).forEach(function (u) { var p = DB.peers[u]; if (p.state === "ok" && p.sess) sendProf(u); }); }
    var rq = {}, rqT = 0;
    function queueRcpt(uid, id) {
        if (!DB.prefs.rcpt) return; (rq[uid] = rq[uid] || []).push(id);
        clearTimeout(rqT); rqT = setTimeout(function () { var q = rq; rq = {}; Object.keys(q).forEach(function (u) { if (DB.peers[u] && DB.peers[u].sess) sendPayload(u, { t: "rcpt", ids: q[u].slice(0, 50) }, "ctl").catch(function () {}); }); }, 500);
    }
    function deleteForMe(uid, id) { DB.msgs[uid] = thread(uid).filter(function (m) { return m.id !== id; }); save(true, uid, false); render(); }
    function deleteForAll(uid, id) {
        var m = thread(uid).filter(function (x) { return x.id === id; })[0];
        deleteForMe(uid, id); if (!m || m.dir !== "out") return Promise.resolve();
        net("/retract", { to: uid, id: id });   // not yet fetched by the friend: the server copy disappears too
        return sendPayload(uid, { t: "del", id: id }, "ctl").catch(function () {});
    }
    function setTimer(uid, secs) {
        peer(uid).timer = secs; save();
        addSys(uid, secs ? "Messages disappear after " + TIMERS.filter(function (x) { return x[0] === secs; })[0][1] : "Disappearing messages are off");
        render(); return sendPayload(uid, { t: "timer", s: secs }, "ctl").catch(function () {});
    }
    function clearChat(uid) { DB.msgs[uid] = []; save(true, uid, false); render(); }
    function addSys(uid, text) { addMsg(uid, { id: "s" + rid(), dir: "sys", t: now(), x: text, exp: 0 }); save(false, uid, false); }

    /* ---------- receiving ---------- */
    function handleIncoming(m) {
        var uid = m.frm, p = peer(uid);
        if (m.kind === "fr") { var o = {}; try { o = JSON.parse(m.ct); } catch (e) {} p.handle = o.handle || p.handle; p.state = "in"; p.hello = o.hello || ""; DB.unread[uid] = (DB.unread[uid] || 0) + 1; inAppNote(uid); return; }
        if (m.kind === "fra") { p.state = "ok"; return; }
        if (m.kind === "unf") { p.state = "gone"; return; }
        if (p.done.indexOf(m.id) >= 0) return;
        var w; try { w = C.parse(m.ct); } catch (e) { return; }
        try {
            if (w.init && (!p.sess || p.sessInit !== w.init.ek)) {   // peer started a (new) session: derive ours from our private prekeys
                var r = C.x3dhRespond(DB.id, w.init); p.sess = C.ratchetInitResponder(r.sk, r.ad, r.spkSk, r.spkPk); p.sessInit = w.init.ek; p.ik = w.init.ik; p.init = null; p.profSent = 0;
            }
            if (!p.sess) throw new Error("no session");
            var pl = JSON.parse(C.decrypt(p.sess, w));
            p.done.push(m.id); if (p.done.length > 400) p.done.shift();
            apply(uid, pl, m);
        } catch (e) {
            if (p.done.indexOf(m.id) < 0) { p.done.push(m.id); addSys(uid, "A message could not be read (the session was reset on one side)"); }
        }
    }
    function apply(uid, pl, m) {
        var p = peer(uid);
        if (pl.t === "m") {
            var ttl = Math.min(pl.ttl | 0, 31 * 86400);
            var cc = pl.c ? clean(pl.c) : null, isCard = !!(cc && cc.k && cc.k !== "clip");
            var ok = addMsg(uid, { id: pl.id, dir: "in", t: now(), x: isCard ? "" : String(pl.x || "").slice(0, 4000), c: cc, r: pl.r || null, exp: ttl ? now() + ttl * 1000 : 0 });
            if (ok) {
                save(false, uid); queueRcpt(uid, pl.id);
                if (!p.profSent) sendProf(uid);
                if (!(root && view.s === "thread" && view.uid === uid && !document.hidden)) { DB.unread[uid] = (DB.unread[uid] || 0) + 1; inAppNote(uid); }
            }
        } else if (pl.t === "del") {   // delete for everyone: only the original SENDER may remove a message, and only their own
            DB.msgs[uid] = thread(uid).filter(function (x) { return !(x.id === pl.id && x.dir === "in"); }); save(false, uid, false);
        } else if (pl.t === "timer") {
            var s = pl.s | 0; if ([0, 3600, 86400, 604800].indexOf(s) >= 0) { p.timer = s; addSys(uid, s ? "Messages now disappear after " + TIMERS.filter(function (x) { return x[0] === s; })[0][1] : "Disappearing messages turned off"); }
        } else if (pl.t === "hello") { if (!p.profSent) sendProf(uid);
        } else if (pl.t === "prof") { var a = AVN(pl.a); if (a) { p.av = a; save(); }
        } else if (pl.t === "rcpt" && Array.isArray(pl.ids)) {   // the friend's phone received these: only OUR outgoing messages can be ticked
            var set = {}; pl.ids.slice(0, 50).forEach(function (i) { if (typeof i === "string" && i.length < 41) set[i] = 1; });
            thread(uid).forEach(function (x) { if (x.dir === "out" && set[x.id] && x.st !== "read") x.st = "dlv"; }); save(false, uid, false);
        } else if (pl.t === "seen" && Array.isArray(pl.ids)) {   // the friend actually opened the thread and saw these: upgrade dlv -> read
            var set2 = {}; pl.ids.slice(0, 50).forEach(function (i) { if (typeof i === "string" && i.length < 41) set2[i] = 1; });
            thread(uid).forEach(function (x) { if (x.dir === "out" && set2[x.id]) x.st = "read"; }); save(false, uid, false);
        }
    }
    function clean(c) {
        if (c && c.k && c.k !== "clip") { try { return window.CapShare ? window.CapShare.clean(c) : null; } catch (e) { return null; } }   // movies, torrents, anime, manga, tube, stars... (strictly validated)
        var u = String(c.url || ""); if (!/^https:\/\/media\.redgifs\.com\/[A-Za-z0-9_-]+\.mp4/i.test(u)) return null;   // only known clip hosts ever become playable links
        return { url: u, thumb: /^https:\/\//.test(c.thumb || "") ? c.thumb : "", title: String(c.title || "").slice(0, 120), tags: String(c.tags || "").slice(0, 200), creator: String(c.creator || "").slice(0, 60) };
    }
    function poll() {
        if (!DB || !DB.id) return Promise.resolve();
        if (busyPoll) { again = true; return Promise.resolve(); }
        busyPoll = true;
        return net("/pull?after=" + (DB.after | 0)).then(function (r) {
            if (!r.msgs) return;
            var last = DB.after | 0; r.msgs.forEach(function (m) { try { handleIncoming(m); } catch (e) {} last = Math.max(last, m.seq); });
            if (r.msgs.length) { DB.after = last; return save(true).then(function () { return net("/ack", { upto: last }); }).then(function () { sweep(); updateBadge(); if (root) render(); }); }
        }).then(flush).then(function () { return topUpKeys(); }).catch(function () {}).then(function () { busyPoll = false; if (again) { again = false; return poll(); } });
    }
    /* Poll cadence follows what the person is doing: fast inside a chat, relaxed in the list, lazy when closed, none when hidden.
       kick() polls now (after a send, on resume, on reconnect, and when the native socket nudges us). */
    function pollDelay() { return document.hidden ? 30000 : root ? (view.s === "thread" ? 2500 : 5000) : 20000; }
    function schedulePoll() { clearTimeout(pollT); pollT = setTimeout(function () { poll().then(schedulePoll); }, pollDelay()); }
    function kick(d) { clearTimeout(kickT); kickT = setTimeout(function () { if (!DB || !DB.id) return; poll().then(schedulePoll); }, d || 0); }
    window.__chatNudge = function () { kick(0); };

    /* ---------- presence: online (foregrounded) / away (open but backgrounded) / offline (no recent heartbeat) ---------- */
    var PR = {}, prT = 0;
    function beat() { if (DB && DB.id && root) net("/presence", { fg: !document.hidden }).catch(function () {}); }
    function presenceOf(uid) { var r = PR[uid]; if (!r || now() - r.ts * 1000 > 35000) return "off"; return r.fg ? "on" : "away"; }
    function fetchPresence() {
        if (!DB || !root) return;
        var ids = Object.keys(DB.peers).filter(function (u) { return DB.peers[u].state === "ok"; }); if (!ids.length) return;
        net("/presence/bulk", { uids: ids }).then(function (r) { if (!r || !r.p) return; PR = r.p; paintPresence(); });
    }
    function paintPresence() { if (root) root.querySelectorAll("[data-pr]").forEach(function (el) { el.className = "ch-pdot " + presenceOf(el.getAttribute("data-pr")); }); }
    function schedulePresence() { clearTimeout(prT); if (!root) return; prT = setTimeout(function () { beat(); fetchPresence(); schedulePresence(); }, document.hidden ? 25000 : 9000); }

    /* ---------- read receipts: "seen" fires only while the thread is actually open and visible; gated by the same rcpt setting as delivered ---------- */
    var sq = {}, sqT = 0;
    function markSeen(uid) {
        if (!(DB && root && view.s === "thread" && view.uid === uid && !document.hidden)) return;
        var ids = thread(uid).filter(function (m) { return m.dir === "in" && !m.seenSent; }).map(function (m) { m.seenSent = 1; return m.id; });
        if (!ids.length) return; save(false, uid, false);
        if (!DB.prefs.rcpt) return;
        (sq[uid] = sq[uid] || []).push.apply(sq[uid], ids);
        clearTimeout(sqT); sqT = setTimeout(function () { var q = sq; sq = {}; Object.keys(q).forEach(function (u) { if (DB.peers[u] && DB.peers[u].sess) sendPayload(u, { t: "seen", ids: q[u].slice(0, 50) }, "ctl").catch(function () {}); }); }, 500);
    }

    /* ---------- icons ---------- */
    var P = {
        back: '<path d="M15 5l-7 7 7 7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
        addp: '<circle cx="9.500" cy="8" r="3.600"/><path d="M2.800 20c.4-3.600 3.100-5.600 6.700-5.600 1.400 0 2.600.3 3.600.9"/><path d="M18 9v6M15 12h6"/>',
        gear: '<circle cx="12" cy="12" r="3"/><path d="M19.400 15a1.700 1.700 0 0 0 .3 1.800l.1.1a2 2 0 1 1-2.800 2.800l-.1-.1a1.700 1.700 0 0 0-1.800-.3 1.700 1.700 0 0 0-1 1.500V21a2 2 0 1 1-4 0v-.1a1.700 1.700 0 0 0-1.100-1.500 1.700 1.700 0 0 0-1.800.3l-.1.1a2 2 0 1 1-2.800-2.800l.1-.1a1.700 1.700 0 0 0 .3-1.800 1.700 1.700 0 0 0-1.500-1H3a2 2 0 1 1 0-4h.1a1.700 1.700 0 0 0 1.500-1.100 1.700 1.700 0 0 0-.3-1.800l-.1-.1a2 2 0 1 1 2.800-2.800l.1.1a1.700 1.700 0 0 0 1.800.3H9a1.700 1.700 0 0 0 1-1.500V3a2 2 0 1 1 4 0v.1a1.700 1.700 0 0 0 1 1.500 1.700 1.700 0 0 0 1.800-.3l.1-.1a2 2 0 1 1 2.800 2.800l-.1.1a1.700 1.700 0 0 0-.3 1.800V9a1.700 1.700 0 0 0 1.500 1H21a2 2 0 1 1 0 4h-.1a1.700 1.700 0 0 0-1.500 1Z"/>',
        send: '<path d="M5 12l15-8-5 17-3.500-7z"/><path d="M11.500 14 20 4"/>', more: '<circle cx="5" cy="12" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="19" cy="12" r="1.500"/>',
        check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>', check2: '<path d="M2.500 12.500l4.500 4.500L16 7.500"/><path d="M12 15l1.500 1.500L21.500 7.500"/>',
        clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>', reply: '<path d="M9 7 4 12l5 5"/><path d="M4 12h9a7 7 0 0 1 7 7"/>',
        copy: '<rect x="8.500" y="8.500" width="11" height="11" rx="2.500"/><path d="M5.500 15.500v-9a2 2 0 0 1 2-2h9"/>',
        trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12.500A1.500 1.500 0 0 0 8.500 21h7a1.500 1.500 0 0 0 1.500-1.500L18 7M9 7V4.500h6V7"/>',
        lock: '<rect x="5" y="11" width="14" height="10" rx="2.500"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15Z"/><path d="M10 21a2.200 2.200 0 0 0 4 0"/>', bolt: '<path d="M13 3 5 13.500h6L10 21l8-10.500h-6Z"/>',
        palette: '<path d="M12 3a9 9 0 1 0 0 18c1.500 0 2-1 1.500-2.200-.6-1.300.2-2.800 1.700-2.800H17a4 4 0 0 0 4-4C21 6.500 17 3 12 3Z"/><circle cx="7.500" cy="11" r="1"/><circle cx="10.500" cy="7" r="1"/><circle cx="15.500" cy="7.500" r="1"/>',
        shield: '<path d="M12 3l7 3v5.500c0 4.500-3 7.600-7 9.500-4-1.900-7-5-7-9.500V6Z"/><path d="M9 12l2.200 2.200L15.500 10"/>', chev: '<path d="M9 5l7 7-7 7"/>',
        pen: '<path d="M4 20h4L19 9a2.800 2.800 0 0 0-4-4L4 16Z"/><path d="M13.500 6.500l4 4"/>', timer: '<circle cx="12" cy="13" r="7.500"/><path d="M12 9v4l2.500 1.500M9.500 3h5"/>',
        image: '<rect x="3.500" y="4.500" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.800"/><path d="M4 17l5-4.500 4 3.500 3-2.500 4.500 3.500"/>', type: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
        ban: '<circle cx="12" cy="12" r="8.500"/><path d="M6 6l12 12"/>', share: '<path d="M12 4v11M7.500 8.500 12 4l4.500 4.500M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>',
        down: '<path d="M12 5v14M6 13l6 6 6-6"/>', play: '<path d="M7 4v16l13-8z" fill="currentColor"/>',
        bubble: '<path d="M21 12a8 8 0 0 1-11.600 7.100L3 21l1.900-5.600A8 8 0 1 1 21 12z"/>', key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>'
    };
    function ic(n, sz, sw) { var s = sz || 22; /* inline style: style.css forces every svg to 20px / 1.9 stroke */ return '<svg class="ic" style="width:' + s + 'px;height:' + s + 'px;stroke-width:' + (sw || 1.9) + '" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.9) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + P[n] + "</svg>"; }
    var IC = { lock: ic("lock", 12, 2.300), play: ic("play", 28), bubble: ic("bubble", 56, 1.500) };

    /* ---------- theme + styles ---------- */
    var CSS = `
#chatRoot{--bg0:#0d0d10;--bg1:#17171c;--sf:#1d1d23;--sf2:#26262e;--ln:rgba(255,255,255,.09);--tx:#f4f4f6;--dim:#a2a2ad;--ac:#e8be55;--acx:#241a00;--in:#26262e;--intx:#f4f4f6;--out1:#f3d070;--out2:#d9a63a;--outtx:#241a00;--glow:rgba(232,190,85,.16);--dng:#ff6b5e;--fsz:16px;--rad:20px;--tick:#2a7a55;--pr-on:#3ad66b;--pr-away:#f0b429;--tick-rd:#4fa8ff;
position:fixed;inset:0;z-index:9000;display:flex;flex-direction:column;align-items:stretch;background:linear-gradient(180deg,var(--bg1),var(--bg0));color:var(--tx);font-family:var(--font,system-ui,-apple-system,"Segoe UI",sans-serif);padding-top:var(--sat,0px);padding-bottom:max(var(--sab,0px),var(--kb,0px));-webkit-font-smoothing:antialiased}
#chatRoot[data-th=ember]{--bg0:#120b09;--bg1:#1d120e;--sf:#241813;--sf2:#32211a;--ac:#ff8a4c;--acx:#2a0f00;--in:#2f201a;--out1:#ff9d62;--out2:#e8542a;--outtx:#fff;--glow:rgba(255,138,76,.16)}
#chatRoot[data-th=rose]{--bg0:#130a10;--bg1:#1f0f1a;--sf:#271420;--sf2:#37202e;--ac:#ff7aa8;--acx:#2c0014;--in:#35202d;--out1:#ff86b0;--out2:#d63384;--outtx:#fff;--glow:rgba(255,122,168,.16)}
#chatRoot[data-th=ocean]{--bg0:#070f16;--bg1:#0d1b26;--sf:#12222f;--sf2:#1b3242;--ac:#5eead4;--acx:#00231f;--in:#193040;--out1:#58e0cb;--out2:#0f9aa8;--outtx:#00231f;--glow:rgba(94,234,212,.15)}
#chatRoot[data-th=ivory]{--bg0:#f1eee7;--bg1:#f8f6f1;--sf:#fff;--sf2:#ece8df;--ln:rgba(0,0,0,.09);--tx:#1d1d1f;--dim:#6a6a70;--ac:#9a6f0b;--acx:#fff;--in:#fff;--intx:#1d1d1f;--out1:#f4d57e;--out2:#e0ad3a;--outtx:#2a1f00;--glow:rgba(154,111,11,.12);--dng:#d92d20}
#chatRoot[data-fs=s]{--fsz:14.5px}#chatRoot[data-fs=l]{--fsz:18px}#chatRoot[data-bub=soft]{--rad:14px}
#chatRoot *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}:where(#chatRoot) button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}
#chatRoot .ic{display:block;flex:none}.cav{display:block;border-radius:50%;flex:none}.cav0{display:grid;place-items:center;border-radius:50%;background:var(--sf2);font-weight:700}
.ch-shell{flex:1;min-height:0;display:flex;flex-direction:column;width:100%;max-width:780px;margin:0 auto;position:relative}
.ch-top{display:flex;align-items:center;gap:6px;padding:10px 10px 8px;min-height:60px;background:color-mix(in srgb,var(--bg1) 88%,transparent);backdrop-filter:blur(14px);border-bottom:1px solid var(--ln);position:relative;z-index:3}
.ch-top h2{margin:0;font-size:22px;font-weight:800;letter-spacing:-.3px;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ch-top .ch-ttl{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;line-height:1.15;text-align:left}.ch-ttl b{font-size:17px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ch-ttl small{font-size:12px;color:var(--dim);display:flex;align-items:center;gap:4px}
.ch-ib{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;color:var(--tx);transition:background .15s,transform .12s}.ch-ib:active{transform:scale(.92);background:var(--sf2)}.ch-ib.ac{color:var(--ac)}
.ch-pf{border-radius:50%;padding:0;display:grid;place-items:center;width:44px;height:44px;position:relative}.ch-pf:active{transform:scale(.94)}
.ch-body{flex:1;overflow:auto;padding:12px 14px 18px;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
.ch-sec{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);margin:18px 4px 8px}
.ch-row{display:flex;align-items:center;gap:13px;padding:11px 12px;margin-bottom:8px;border-radius:18px;background:var(--sf);border:1px solid var(--ln);transition:transform .12s,background .15s;text-align:left;width:100%}
.ch-row[data-a]:active{transform:scale(.985);background:var(--sf2)}
.ch-mid{flex:1;min-width:0}.ch-name{font-weight:700;font-size:16.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ch-sub{font-size:13.5px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.ch-side{display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex:none}.ch-when{font-size:12px;color:var(--dim)}
.ch-dot{min-width:22px;height:22px;border-radius:11px;background:var(--ac);color:var(--acx);font-weight:800;font-size:12.5px;display:grid;place-items:center;padding:0 7px}
.ch-btn{min-height:44px;border-radius:14px;padding:0 18px;background:linear-gradient(180deg,var(--out1),var(--out2));color:var(--outtx)!important;font-weight:750;font-size:15px;box-shadow:0 6px 18px var(--glow);transition:transform .12s,filter .15s;display:inline-flex;align-items:center;justify-content:center;gap:8px}
.ch-btn:active{transform:scale(.97)}.ch-btn.alt{background:var(--sf2);color:var(--tx)!important;box-shadow:none}.ch-btn.sm{min-height:38px;padding:0 14px;font-size:14px;border-radius:12px}.ch-btn.danger{background:none;color:var(--dng)!important;box-shadow:none;border:1px solid color-mix(in srgb,var(--dng) 45%,transparent)}.ch-btn:disabled{opacity:.45;box-shadow:none}.ch-btn.wide{width:100%}
.ch-empty{text-align:center;color:var(--dim);padding:44px 24px 20px}.ch-empty .ic{margin:0 auto 14px;color:var(--ac);opacity:.9}.ch-empty h3{margin:0 0 8px;color:var(--tx);font-size:20px}.ch-empty p{margin:0 auto 18px;max-width:320px;line-height:1.45;font-size:14.5px}.ch-empty .ch-acts{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.ch-wall{position:absolute;inset:0;z-index:0;pointer-events:none;opacity:1}
[data-wp=aurora]{background:radial-gradient(60% 40% at 15% 10%,var(--glow),transparent 70%),radial-gradient(50% 40% at 90% 85%,var(--glow),transparent 70%)}
[data-wp=dots]{background-image:radial-gradient(color-mix(in srgb,var(--tx) 11%,transparent) 1.1px,transparent 1.4px);background-size:20px 20px}
[data-wp=silk]{background:linear-gradient(115deg,transparent 30%,var(--glow) 48%,transparent 62%),linear-gradient(60deg,transparent 40%,color-mix(in srgb,var(--tx) 4%,transparent) 55%,transparent 70%)}
[data-wp=grid]{background-image:linear-gradient(color-mix(in srgb,var(--tx) 6%,transparent) 1px,transparent 1px),linear-gradient(90deg,color-mix(in srgb,var(--tx) 6%,transparent) 1px,transparent 1px);background-size:28px 28px}
[data-wp=noir]{background:radial-gradient(90% 70% at 50% 40%,transparent 40%,rgba(0,0,0,.45))}
.ch-tbody{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}.ch-tbody .ch-body{position:relative;z-index:1}
.ch-msgs{display:flex;flex-direction:column;gap:3px;font-size:var(--fsz)}
.ch-day{align-self:center;margin:12px 0 6px;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:600;color:var(--dim);background:color-mix(in srgb,var(--sf) 85%,transparent);border:1px solid var(--ln)}
.ch-sys{align-self:center;max-width:90%;font-size:12.5px;color:var(--dim);background:color-mix(in srgb,var(--sf) 85%,transparent);border-radius:12px;padding:6px 12px;text-align:center;margin:6px 0;display:flex;gap:6px;align-items:center;justify-content:center;line-height:1.35}
.ch-b{max-width:80%;padding:8px 12px 6px;border-radius:var(--rad);line-height:1.38;word-wrap:break-word;overflow-wrap:anywhere;white-space:pre-wrap;position:relative;margin-top:0}
.ch-b.first{margin-top:7px}
.ch-b.in{align-self:flex-start;background:var(--in);color:var(--intx);border:1px solid var(--ln)}.ch-b.out{align-self:flex-end;background:linear-gradient(160deg,var(--out1),var(--out2));color:var(--outtx);box-shadow:0 3px 12px var(--glow)}
.ch-b.in:not(.first){border-top-left-radius:6px}.ch-b.in:not(.last){border-bottom-left-radius:6px}.ch-b.out:not(.first){border-top-right-radius:6px}.ch-b.out:not(.last){border-bottom-right-radius:6px}
.ch-meta{font-size:11px;opacity:.72;margin-top:2px;display:flex;gap:4px;justify-content:flex-end;align-items:center;white-space:nowrap;font-variant-numeric:tabular-nums}.ch-meta .ic{width:15px;height:15px;opacity:.6}.ch-meta .dl .ic{opacity:1}.ch-meta .bad{color:var(--dng);font-weight:700;opacity:1}.ch-b.out .ch-meta .bad{color:#b42318}.ch-meta .dl.rd{color:var(--tick-rd)}.ch-meta .dl.rd .ic{opacity:1}
.ch-pdot{position:absolute;right:-1px;bottom:-1px;border-radius:50%;border:2px solid var(--bg1);background:transparent;box-sizing:content-box}.ch-pdot.on{background:var(--pr-on)}.ch-pdot.away{background:var(--pr-away)}
.ch-q{border-left:3px solid currentColor;padding:2px 8px;margin:0 0 6px;font-size:13px;opacity:.8;background:rgba(0,0,0,.12);border-radius:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ch-clip{display:flex;gap:10px;align-items:center;margin:2px 0 4px;padding:8px;border-radius:14px;background:rgba(0,0,0,.2);border:1px solid rgba(255,255,255,.14);color:inherit;cursor:pointer}
.ch-b.out .ch-clip{background:rgba(255,255,255,.28);border-color:rgba(0,0,0,.12)}
.ch-clip .th{width:64px;height:84px;border-radius:10px;background:#000 center/cover;display:grid;place-items:center;flex:none;color:#fff}.ch-clip .th svg{width:30px;height:30px;fill:#fff}
.ch-clip b{display:block;font-size:14px}.ch-clip small{opacity:.8}
.ch-viewer{position:fixed;inset:0;z-index:2147483000;background:#000;opacity:0;transform:scale(.94);transition:opacity .3s cubic-bezier(.32,.72,0,1),transform .38s cubic-bezier(.32,.72,0,1);touch-action:none;overflow:hidden}.ch-viewer.in{opacity:1;transform:none}.ch-viewer.out{opacity:0;transform:scale(.94)}.ch-viewer video{width:100%;height:100%;object-fit:contain;background:#000}
.ch-vb{position:absolute;left:calc(12px + env(safe-area-inset-left,0px));top:calc(12px + var(--sat,0px));width:42px;height:42px;border-radius:21px;border:0;background:#0009;color:#fff;display:grid;place-items:center;backdrop-filter:blur(10px)}.ch-vb svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.ch-vinfo{position:absolute;left:16px;right:16px;bottom:calc(24px + var(--sab,0px));display:flex;align-items:center;gap:12px;color:#fff;text-shadow:0 1px 6px #000}.ch-vn{flex:1;min-width:0;font:600 17px -apple-system,system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ch-vf{border:0;border-radius:18px;padding:9px 18px;font:600 14px -apple-system,system-ui,sans-serif;background:#fff;color:#000;transition:transform .15s}.ch-vf:active{transform:scale(.94)}.ch-vf.on{background:#ffffff33;color:#fff}
.ch-kind{display:inline-block;margin-bottom:3px;padding:1px 8px;border-radius:9px;background:rgba(0,0,0,.22);color:inherit;font-size:10px;letter-spacing:.06em;text-transform:uppercase;font-family:system-ui,sans-serif;font-weight:700}.ch-card.bad{opacity:.7}.ch-card .th svg{color:#fff;filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}
.ch-pick-card{margin:0 0 6px;padding:10px 12px;border-radius:12px;background:var(--sf2)}.ch-pick-card b{display:block;font-size:14px}.ch-pick-card small{opacity:.7}
.ch-in{display:flex;gap:8px;padding:8px 10px 10px;align-items:flex-end;background:color-mix(in srgb,var(--bg0) 86%,transparent);backdrop-filter:blur(12px);border-top:1px solid var(--ln);position:relative;z-index:3}
.ch-in textarea{flex:1;resize:none;max-height:130px;min-height:46px;border-radius:23px;border:1px solid var(--ln);background:var(--sf);color:var(--tx);padding:12px 16px;font:var(--fsz)/1.3 var(--font,system-ui,sans-serif);outline:none;transition:border-color .15s,box-shadow .15s}.ch-in textarea:focus{border-color:var(--ac);box-shadow:0 0 0 3px var(--glow)}.ch-in textarea::placeholder{color:var(--dim)}
.ch-send{width:46px;height:46px;border-radius:50%;background:var(--sf2);color:var(--dim);display:grid;place-items:center;transition:background .18s,color .18s,transform .15s,box-shadow .18s;flex:none}.ch-send.on{background:linear-gradient(160deg,var(--out1),var(--out2));color:var(--outtx);box-shadow:0 6px 16px var(--glow)}.ch-send:active{transform:scale(.9)}.ch-send .ic{margin-left:-2px}
.ch-reply{display:flex;align-items:center;gap:10px;padding:8px 14px;background:var(--sf);border-top:1px solid var(--ln);font-size:13.5px;position:relative;z-index:3}.ch-reply span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dim)}.ch-reply b{color:var(--ac)}
.ch-fab{position:absolute;right:14px;bottom:12px;z-index:4;min-width:44px;height:44px;border-radius:22px;background:var(--sf);border:1px solid var(--ln);box-shadow:0 6px 20px rgba(0,0,0,.35);display:none;place-items:center;padding:0 12px;gap:6px;color:var(--tx)}.ch-fab.on{display:flex}.ch-fab i{font-style:normal;font-weight:800;font-size:12px;background:var(--ac);color:var(--acx);border-radius:10px;padding:1px 7px}
.ch-hellos{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:14px}.ch-chip{min-height:38px;padding:0 14px;border-radius:19px;background:var(--sf);border:1px solid var(--ln);font-size:14px}.ch-chip:active{background:var(--sf2)}
.ch-sheet{position:absolute;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:flex-end;justify-content:center;z-index:6;animation:chfade .18s ease}
.ch-sheet>div{width:100%;max-width:560px;padding:10px 12px calc(12px + var(--sab,0px));background:var(--sf);border-radius:24px 24px 0 0;border-top:1px solid var(--ln);display:flex;flex-direction:column;gap:6px;max-height:86%;overflow:auto;animation:chup .24s cubic-bezier(.22,.9,.3,1)}
.ch-sheet .grab{width:40px;height:4px;border-radius:2px;background:var(--ln);margin:2px auto 8px;flex:none}.ch-sheet h3{margin:2px 6px 6px;font-size:15px;color:var(--dim);font-weight:650}
.ch-act{display:flex;align-items:center;gap:14px;min-height:50px;padding:0 14px;border-radius:14px;background:var(--sf2);font-size:16px;font-weight:600;text-align:left;width:100%}.ch-act:active{filter:brightness(1.12)}.ch-act.danger{color:var(--dng)}.ch-act small{display:block;font-weight:500;color:var(--dim);font-size:12.5px;white-space:normal}.ch-act .ic{color:var(--ac)}.ch-act.danger .ic{color:var(--dng)}.ch-act.cancel{justify-content:center;background:none;color:var(--dim)}
@keyframes chfade{from{opacity:0}to{opacity:1}}@keyframes chup{from{transform:translateY(40px);opacity:.6}to{transform:none;opacity:1}}
.ch-field{width:100%;min-height:50px;border-radius:14px;border:1px solid var(--ln);background:var(--sf);color:var(--tx);padding:0 16px;font:17px var(--font,system-ui,sans-serif);outline:none;transition:border-color .15s,box-shadow .15s}.ch-field:focus{border-color:var(--ac);box-shadow:0 0 0 3px var(--glow)}
.ch-note{font-size:13.5px;color:var(--dim);line-height:1.45}.ch-err{color:var(--dng);font-size:14px;min-height:20px;margin-top:6px}
.ch-card0{background:var(--sf);border:1px solid var(--ln);border-radius:20px;padding:6px;margin-bottom:6px}.ch-card0 .ch-set{margin:0}
.ch-set{display:flex;align-items:center;gap:14px;min-height:56px;padding:6px 12px;width:100%;text-align:left;border-radius:14px}button.ch-set:active{background:var(--sf2)}.ch-set>.ic:first-child{color:var(--ac)}.ch-set .ch-mid .ch-sub{margin-top:1px;white-space:normal;line-height:1.35}.ch-set .val{color:var(--dim);font-size:14px;flex:none}.ch-set .chev{color:var(--dim)}.ch-set+.ch-set{border-top:1px solid var(--ln);border-radius:0 0 14px 14px}
.ch-sw{width:50px;height:30px;border-radius:15px;background:var(--sf2);border:1px solid var(--ln);position:relative;flex:none;transition:background .2s}.ch-sw::after{content:"";position:absolute;top:2px;left:2px;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.4);transition:transform .2s cubic-bezier(.22,.9,.3,1)}.ch-sw.on{background:var(--ac)}.ch-sw.on::after{transform:translateX(20px)}
.ch-seg{display:flex;background:var(--sf2);border-radius:12px;padding:3px;gap:2px;flex:none}.ch-seg button{min-height:34px;padding:0 13px;border-radius:9px;font-size:14px;font-weight:600;color:var(--dim)}.ch-seg button.on{background:var(--sf);color:var(--tx);box-shadow:0 1px 4px rgba(0,0,0,.25)}
.ch-themes{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;padding:6px}.ch-th{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px;color:var(--dim);min-height:44px}.ch-th i{display:block;width:100%;aspect-ratio:1;max-width:58px;border-radius:16px;border:2px solid transparent;position:relative;overflow:hidden}.ch-th.on i{border-color:var(--ac);box-shadow:0 0 0 2px var(--glow)}.ch-th.on{color:var(--tx);font-weight:700}
.ch-th i::before{content:"";position:absolute;left:18%;top:20%;width:52%;height:22%;border-radius:8px 8px 8px 3px;background:var(--b1)}.ch-th i::after{content:"";position:absolute;right:18%;bottom:20%;width:52%;height:22%;border-radius:8px 8px 3px 8px;background:var(--b2)}
.ch-walls{display:flex;gap:8px;overflow-x:auto;padding:6px;scrollbar-width:none}.ch-walls::-webkit-scrollbar{display:none}.ch-wp{flex:none;width:68px;min-height:44px;display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px;color:var(--dim)}.ch-wp i{display:block;width:68px;height:88px;border-radius:14px;border:2px solid var(--ln);background-color:var(--bg0);position:relative;overflow:hidden}.ch-wp.on i{border-color:var(--ac)}.ch-wp.on{color:var(--tx);font-weight:700}
.ch-wp i[data-wp=dots],.ch-wp i[data-wp=grid]{background-size:14px 14px}
.ch-who{display:flex;align-items:center;gap:10px;flex:1;min-width:0;min-height:44px;text-align:left;border-radius:12px}.ch-who:active{opacity:.8}
.ch-hero{display:flex;flex-direction:column;align-items:center;gap:10px;padding:18px 10px 8px;text-align:center}.ch-hero .ch-name{font-size:21px}
.ch-ed{position:relative}.ch-ed .ch-pen{position:absolute;right:-2px;bottom:-2px;width:34px;height:34px;border-radius:50%;background:var(--ac);color:var(--acx);display:grid;place-items:center;border:3px solid var(--bg1)}
.dp-prev{display:flex;justify-content:center;padding:14px 0 6px}
.dp-tabs{display:flex;gap:6px;margin:8px 0 10px;overflow-x:auto;scrollbar-width:none}.dp-tabs::-webkit-scrollbar{display:none}.dp-tab{flex:none;min-height:40px;padding:0 16px;border-radius:20px;background:var(--sf);border:1px solid var(--ln);font-size:14px;font-weight:650;color:var(--dim)}.dp-tab.on{background:var(--ac);color:var(--acx);border-color:transparent}.dp-tab small{font-size:10px;opacity:.75;margin-left:5px;font-weight:700}
.dp-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:10px}.dp-opt{aspect-ratio:1;border-radius:18px;background:var(--sf);border:2px solid transparent;display:grid;place-items:center;min-height:56px;transition:transform .12s}.dp-opt:active{transform:scale(.92)}.dp-opt.on{border-color:var(--ac);box-shadow:0 0 0 3px var(--glow)}
.dp-pal{display:flex;gap:10px;overflow-x:auto;padding:4px 2px 8px;scrollbar-width:none}.dp-pal::-webkit-scrollbar{display:none}.dp-sw{flex:none;width:44px;height:44px;border-radius:50%;border:3px solid transparent;background-clip:padding-box}.dp-sw.on{border-color:var(--ac)}
.dp-rings{display:flex;gap:8px;flex-wrap:wrap}.dp-ring{min-height:40px;padding:0 14px;border-radius:20px;background:var(--sf);border:1px solid var(--ln);font-size:13.5px;font-weight:600;color:var(--dim)}.dp-ring.on{border-color:var(--ac);color:var(--tx);background:var(--sf2)}
.dp-save{position:sticky;bottom:0;padding:12px 0 4px;background:linear-gradient(transparent,var(--bg1) 35%)}
.ch-warn{font-size:12.5px;color:var(--dim);display:flex;gap:8px;align-items:flex-start;line-height:1.4;margin-top:8px}
.nav-item.nav-chat{position:relative}.ch-badge{position:absolute;top:2px;right:6px;min-width:16px;height:16px;border-radius:8px;background:#e8be55;color:#2a1a0d;font:800 11px sans-serif;display:none;place-items:center;padding:0 4px}
@media (prefers-reduced-motion:reduce){#chatRoot *{animation:none!important;transition:none!important}}
`;
    function applyTheme() {
        if (!root || !DB) return; var p = DB.prefs;
        root.setAttribute("data-th", p.theme); root.setAttribute("data-fs", p.fs); root.setAttribute("data-bub", p.bub);
    }
    function ensureRoot() {
        if (root) return;
        if (!document.getElementById("chatCss")) { var st = document.createElement("style"); st.id = "chatCss"; st.textContent = CSS; document.head.appendChild(st); }
        root = document.createElement("div"); root.id = "chatRoot"; document.body.appendChild(root);
        root.addEventListener("click", onClick);
        root.addEventListener("input", function (e) { if (e.target.tagName === "TEXTAREA") { e.target.style.height = "auto"; e.target.style.height = Math.min(130, e.target.scrollHeight) + "px"; syncSend(); } });
        applyTheme();
    }

    /* ---------- small view helpers ---------- */
    function name(uid) { var p = DB.peers[uid]; return p ? p.handle : "?"; }
    function pav(uid, sz) {
        var p = DB.peers[uid], av = AVR(p && p.av, sz, p ? p.handle : "?"); if (!p || p.state !== "ok") return av;
        var d = Math.max(10, Math.round(sz * 0.3));
        return '<span style="position:relative;display:inline-block;width:' + sz + 'px;height:' + sz + 'px">' + av + '<i class="ch-pdot ' + presenceOf(uid) + '" data-pr="' + uid + '" style="width:' + d + 'px;height:' + d + 'px"></i></span>';
    }
    function hm(t) { var d = new Date(t), h = d.getHours(), m = d.getMinutes(); return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m; }
    function dayKey(t) { var d = new Date(t); return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate(); }
    function dayLabel(t) {
        var k = dayKey(t), n = now(); if (k === dayKey(n)) return "Today"; if (k === dayKey(n - 86400000)) return "Yesterday";
        var d = new Date(t); return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()] + " " + d.getDate() + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];
    }
    function when(t) { if (!t) return ""; var k = dayKey(t), n = now(); if (k === dayKey(n)) return hm(t); if (k === dayKey(n - 86400000)) return "Yesterday"; var d = new Date(t); return d.getDate() + "/" + (d.getMonth() + 1); }
    function cardView(c) { return c && c.k && c.k !== "clip" && window.CapShare ? window.CapShare.view(c) : null; }
    function preview(m) { if (!m) return ""; if (m.c) { var v = cardView(m.c); return v ? v.label + ": " + v.title : "Clip: " + (m.c.title || m.c.creator || "shared clip"); } return m.x; }
    function ib(act, icon, label, extra) { return '<button class="ch-ib ' + (extra || "") + '" data-a="' + act + '" aria-label="' + label + '">' + ic(icon, 23) + "</button>"; }
    function topbar(left, mid, right) { return '<div class="ch-top">' + left + mid + right + "</div>"; }
    function shell(inner) { return '<div class="ch-shell">' + inner + "</div>"; }
    function setRow(icon, title, sub, right, act, data) {
        var body = (icon ? ic(icon, 22) : "") + '<div class="ch-mid"><div class="ch-name" style="font-size:16px;font-weight:600">' + title + "</div>" + (sub ? '<div class="ch-sub">' + sub + "</div>" : "") + "</div>" + (right || "");
        return act ? '<button class="ch-set" data-a="' + act + '" ' + (data || "") + ">" + body + "</button>" : '<div class="ch-set">' + body + "</div>";
    }
    function tog(k, on) { return '<span class="ch-sw' + (on ? " on" : "") + '" role="switch" aria-checked="' + (!!on) + '" data-k="' + k + '"></span>'; }
    function seg(k, opts, cur) { return '<div class="ch-seg" data-k="' + k + '">' + opts.map(function (o) { return '<button data-a="seg" data-k="' + k + '" data-v="' + o[0] + '" class="' + (o[0] === cur ? "on" : "") + '">' + o[1] + "</button>"; }).join("") + "</div>"; }

    /* ---------- screens ---------- */
    function render() {
        if (!root) return; applyTheme();
        if (priv()) { root.innerHTML = shell(topbar(ib("close", "close", "Close"), "<h2>Chats</h2>", "") + "<div class='ch-body'><div class='ch-empty'>" + ic("lock", 56, 1.500) + "<p>Chats are hidden while Private Browse is on.</p></div></div>"); root.dataset.v = "priv"; return; }
        if (!DB || !DB.id) { if (view.s === "dp") renderDp(); else renderSetup(); return; }
        if (view.s === "thread") { if (root.dataset.v === "thread" && root.dataset.uid === view.uid) updateThread(); else renderThread(); }
        else { var keep = root.querySelector(".ch-body") ? root.querySelector(".ch-body").scrollTop : 0; if (view.s === "add") renderAdd(); else if (view.s === "set") renderSettings(); else if (view.s === "dp") renderDp(); else if (view.s === "info") renderInfo(); else renderList(); var bd = root.querySelector(".ch-body"); if (bd && root.dataset.v === root.dataset.pv) bd.scrollTop = keep; root.dataset.pv = root.dataset.v; }
    }
    function renderSetup() {
        root.dataset.v = "setup"; pend = pend || { handle: "", av: { k: "c", id: "mask", c: 0, r: 1 } };
        var hv = root.querySelector("#chHandle") ? root.querySelector("#chHandle").value : pend.handle;
        root.innerHTML = shell(topbar(ib("close", "close", "Close"), "<h2>Chats</h2>", "") + "<div class='ch-body'><div class='ch-hero'>" +
            '<button class="ch-ed" data-a="pickdp" aria-label="Choose your picture">' + AVR(pend.av, 112, hv || "?") + '<span class="ch-pen">' + ic("pen", 17, 2.200) + "</span></button>" +
            "<h3 style='margin:6px 0 0;font-size:22px'>Set up your chat</h3><p class='ch-note' style='max-width:330px'>Pick a name and a picture. Friends find you by this name. Messages are end-to-end encrypted: only you and your friend can read them, not even The Cap. Chats live on this phone only.</p></div>" +
            "<input id='chHandle' class='ch-field' maxlength='20' placeholder='Your chat name, e.g. night_owl' autocapitalize='none' autocomplete='off' spellcheck='false' value='" + esc(hv || "") + "'><div class='ch-err' id='chErr'></div>" +
            "<button class='ch-btn wide' data-a='create' style='margin-top:6px'>Start chatting</button></div>");
    }
    function renderList() {
        root.dataset.v = "list";
        var ids = Object.keys(DB.peers), reqIn = ids.filter(function (u) { return DB.peers[u].state === "in"; }), out = ids.filter(function (u) { return DB.peers[u].state === "out"; }), fr = ids.filter(function (u) { return DB.peers[u].state === "ok"; });
        fr.sort(function (a, b) { var x = thread(a), y = thread(b); return ((y[y.length - 1] || {}).t || 0) - ((x[x.length - 1] || {}).t || 0); });
        var h = topbar('<button class="ch-pf" data-a="profile" aria-label="My profile">' + AVR(DB.me.av, 40, DB.handle) + "</button>", "<h2>Chats</h2>", ib("addfriend", "addp", "Add a friend") + ib("settings", "gear", "Settings")) + '<div class="ch-body">';
        if (reqIn.length) { h += '<div class="ch-sec" style="margin-top:6px">Friend requests</div>'; reqIn.forEach(function (u) { h += '<div class="ch-row">' + pav(u, 48) + '<div class="ch-mid"><div class="ch-name">' + esc(name(u)) + '</div><div class="ch-sub">' + esc(DB.peers[u].hello || "wants to be your friend") + '</div></div><button class="ch-btn sm" data-a="accept" data-u="' + u + '">Accept</button><button class="ch-btn sm alt" data-a="decline" data-u="' + u + '">Decline</button></div>'; }); }
        if (fr.length) h += '<div class="ch-sec"' + (reqIn.length ? "" : ' style="margin-top:6px"') + ">Friends</div>";
        if (!fr.length) h += '<div class="ch-empty">' + IC.bubble + "<h3>" + (reqIn.length ? "Accept a request to start" : out.length ? "Waiting for a reply" : "Your chats live here") + "</h3><p>" + (reqIn.length ? "Tap Accept above, or add someone else." : out.length ? "You can add more friends meanwhile." : "Add a friend by their chat name. They must accept before anything can be sent.") + "</p><div class='ch-acts'><button class='ch-btn' data-a='addfriend'>" + ic("addp", 20) + "Add a friend</button><button class='ch-btn alt' data-a='sharename'>" + ic("share", 20) + "Share my name</button></div></div>";
        fr.forEach(function (u) { var t = thread(u), last = t.filter(function (m) { return m.dir !== "sys"; }).slice(-1)[0], un = DB.unread[u] || 0; h += '<button class="ch-row" data-a="open" data-u="' + u + '">' + pav(u, 52) + '<div class="ch-mid"><div class="ch-name">' + esc(name(u)) + '</div><div class="ch-sub" style="' + (un ? "color:var(--tx);font-weight:600" : "") + '">' + (last ? (last.dir === "out" ? "You: " : "") + esc(preview(last)) : DB.peers[u].sess || DB.peers[u].ik ? "Say hello" : "Setting up the secure link...") + '</div></div><div class="ch-side"><span class="ch-when">' + (last ? when(last.t) : "") + "</span>" + (un ? '<span class="ch-dot">' + un + "</span>" : "") + "</div></button>"; });
        if (out.length) { h += '<div class="ch-sec">Waiting for them to accept</div>'; out.forEach(function (u) { h += '<div class="ch-row">' + pav(u, 48) + '<div class="ch-mid"><div class="ch-name">' + esc(name(u)) + '</div><div class="ch-sub">Request sent</div></div></div>'; }); }
        root.innerHTML = shell(h + "</div>"); paintPresence();
    }
    function renderAdd() {
        root.dataset.v = "add";
        root.innerHTML = shell(topbar(ib("tolist", "back", "Back"), "<h2>Add a friend</h2>", "") + "<div class='ch-body'><p class='ch-note'>Type your friend's exact chat name. They get a request and must accept it before you can chat.</p><input id='chFind' class='ch-field' maxlength='21' placeholder='Their chat name' autocapitalize='none' autocomplete='off' spellcheck='false'><div class='ch-err' id='chErr'></div><button class='ch-btn wide' data-a='find'>Find</button><div id='chFound'></div>" +
            "<div class='ch-sec'>Invite someone</div><div class='ch-card0'>" + setRow("share", "Share my chat name", "Send it by any app", ic("chev", 18), "sharename") + "</div><p class='ch-note' style='margin-top:14px;text-align:center'>Your name: <b style='color:var(--ac)'>" + esc(DB.handle) + "</b></p></div>");
    }
    function groupMsgs(t) {
        var out = [], prevDay = 0;
        t.forEach(function (m, i) {
            var dk = dayKey(m.t); if (dk !== prevDay) { out.push('<div class="ch-day">' + dayLabel(m.t) + "</div>"); prevDay = dk; }
            if (m.dir === "sys") { out.push('<div class="ch-sys">' + esc(m.x) + "</div>"); return; }
            var p = t[i - 1], n = t[i + 1];
            var first = !p || p.dir !== m.dir || dayKey(p.t) !== dk || m.t - p.t > 240000, last = !n || n.dir !== m.dir || dayKey(n.t) !== dk || n.t - m.t > 240000;
            out.push(bubble(m, first, last));
        });
        return out.join("");
    }
    function tick(m) {
        if (m.dir !== "out") return "";
        if (m.st === "fail") return '<span class="bad">Not sent</span>';
        if (m.st === "queued" || !m.st) return ic("clock", 15, 2.200);
        if (m.st === "read" && DB.prefs.rcpt) return '<span class="dl rd">' + ic("check2", 15, 2.300) + "</span>";
        if (m.st === "dlv" || m.st === "read") return '<span class="dl">' + ic("check2", 15, 2.300) + "</span>";
        return ic("check", 15, 2.300);
    }
    function bubble(m, first, last) {
        var q = m.r ? '<div class="ch-q">' + esc(m.r.x || "") + "</div>" : "";
        var cv = m.c ? cardView(m.c) : null;
        var c = cv ? '<div class="ch-clip ch-card' + (cv.bad ? " bad" : "") + '" data-a="playclip" data-id="' + m.id + '"><div class="th"' + (cv.thumb ? ' style="background-image:url(' + esc(cv.thumb) + ')"' : "") + ">" + cv.icon + '</div><div><span class="ch-kind">' + esc(cv.label) + "</span><b>" + esc(cv.title) + "</b><small>" + esc(cv.sub) + "</small></div></div>"
            : m.c ? '<div class="ch-clip" data-a="playclip" data-id="' + m.id + '"><div class="th"' + (m.c.thumb ? ' style="background-image:url(' + esc(m.c.thumb) + ')"' : "") + ">" + IC.play + '</div><div><b>' + esc(m.c.title || "Shared clip") + "</b><small>" + esc(m.c.creator || m.c.tags || "tap to watch") + "</small></div></div>" : "";
        var left = m.exp ? m.exp - now() : 0, tm = m.exp ? ic("timer", 12, 2.200) + (left > 86400000 ? Math.round(left / 86400000) + "d" : left > 3600000 ? Math.round(left / 3600000) + "h" : Math.max(1, Math.round(left / 60000)) + "m") : "";
        return '<div class="ch-b ' + m.dir + (first ? " first" : "") + (last ? " last" : "") + '" data-a="msgmenu" data-id="' + m.id + '">' + q + c + (m.x ? esc(m.x) : "") + '<div class="ch-meta">' + tm + "<span>" + hm(m.t) + "</span>" + tick(m) + "</div></div>";
    }
    function wallOf(uid) { var p = DB.peers[uid]; return (p && p.wp && WALLS[p.wp]) ? p.wp : DB.prefs.wp; }
    function threadHtml(uid) {
        var p = DB.peers[uid], ready = !!p.sess, all = thread(uid), real = all.filter(function (m) { return m.dir !== "sys"; });
        var n = win[uid] || WIN0, t = all.length > n ? all.slice(-n) : all, hid = all.length - t.length;   // only the latest messages are drawn, so a huge history never slows a send
        var h = '<div class="ch-msgs"><div class="ch-sys">' + IC.lock + " Messages are end-to-end encrypted</div>" + (hid > 0 ? '<button class="ch-chip" data-a="earlier" style="align-self:center;margin:6px 0">Show earlier messages ('  + hid + ")</button>" : "") + groupMsgs(t);
        if (!real.length && ready) h += '<div class="ch-hellos">' + HELLOS.map(function (x, i) { return '<button class="ch-chip" data-a="hello" data-i="' + i + '">' + esc(x) + "</button>"; }).join("") + "</div>";
        if (!ready) h += '<div class="ch-sys">Waiting for your friend to open the secure link...</div>';
        return h + "</div>";
    }
    function subtitle(uid) { var p = DB.peers[uid]; return p.timer ? ic("timer", 13, 2.200) + "Disappears after " + TIMERS.filter(function (x) { return x[0] === p.timer; })[0][1] : ic("lock", 12, 2.300) + "End-to-end encrypted"; }
    function renderThread() {
        var uid = view.uid, p = DB.peers[uid]; if (!p) { view = { s: "list" }; return renderList(); }
        root.dataset.v = "thread"; root.dataset.uid = uid; delete win[uid]; DB.unread[uid] = 0; updateBadge(); save(false, null);
        var ready = !!p.sess;
        var h = topbar(ib("tolist", "back", "Back"), '<button class="ch-who" data-a="info" aria-label="Chat info">' + pav(uid, 40) + '<span class="ch-ttl"><b>' + esc(p.handle) + "</b><small>" + subtitle(uid) + "</small></span></button>", ib("chatmenu", "more", "Chat options"));
        h += '<div class="ch-tbody"><div class="ch-wall" data-wp="' + wallOf(uid) + '"></div><div class="ch-body" id="chBody">' + threadHtml(uid) + '</div><button class="ch-fab" data-a="tobottom" aria-label="Jump to latest">' + ic("down", 20, 2.200) + "</button></div>";
        if (replyTo) h += replyBar();
        h += '<div class="ch-in"><textarea id="chText" rows="1" placeholder="' + (ready ? "Message" : "Not ready yet") + '"' + (ready ? "" : " disabled") + '></textarea><button class="ch-send" data-a="send" aria-label="Send"' + (ready ? "" : " disabled") + ">" + ic("send", 22, 2) + "</button></div>";
        root.innerHTML = shell(h);
        var bd = root.querySelector("#chBody"); bd.scrollTop = bd.scrollHeight; wasNear = true;
        bd.addEventListener("scroll", function () { wasNear = bd.scrollHeight - bd.scrollTop - bd.clientHeight < 140; var f = root.querySelector(".ch-fab"); if (f) { f.classList.toggle("on", !wasNear); if (wasNear) { var i = f.querySelector("i"); if (i) i.remove(); } } }, { passive: true });
        paintPresence(); markSeen(uid);
    }
    function replyBar() { return '<div class="ch-reply"><span><b>Replying</b> ' + esc(replyTo.preview) + "</span>" + ib("cancelreply", "close", "Cancel reply").replace("ch-ib", "ch-ib\" style=\"width:34px;height:34px") + "</div>"; }
    /* Messages changed: swap only the message list (never the composer), so the keyboard and the draft survive an incoming message. */
    function updateThread() {
        var uid = view.uid, p = DB.peers[uid]; if (!p) { view = { s: "list" }; return renderList(); }
        var bd = root.querySelector("#chBody"); if (!bd) return renderThread();
        var before = bd.scrollHeight, near = wasNear; DB.unread[uid] = 0;
        bd.innerHTML = threadHtml(uid);
        var sb = root.querySelector(".ch-ttl small"); if (sb) sb.innerHTML = subtitle(uid);
        if (near) bd.scrollTop = bd.scrollHeight; else { var f = root.querySelector(".ch-fab"); if (f) { f.classList.add("on"); } }
        var rep = root.querySelector(".ch-reply"), want = !!replyTo; if (!!rep !== want) { var inn = root.querySelector(".ch-in"); if (rep) rep.remove(); if (want) inn.insertAdjacentHTML("beforebegin", replyBar()); }
        syncSend(); updateBadge(); paintPresence(); markSeen(uid);
    }
    function syncSend() { var b = root && root.querySelector(".ch-send"), t = root && root.querySelector("#chText"); if (b && t) b.classList.toggle("on", !!t.value.trim() && !b.disabled); }

    function renderSettings() {
        root.dataset.v = "set"; var p = DB.prefs, nm = { off: "Off", generic: "Hide details", sender: "Show friend's name" }[NOTIF.mode] || "Hide details";
        var th = Object.keys(THEMES).map(function (k) { var t = themeSwatch(k); return '<button class="ch-th' + (p.theme === k ? " on" : "") + '" data-a="theme" data-v="' + k + '"><i style="background:' + t[0] + ";--b1:" + t[1] + ";--b2:" + t[2] + '"></i>' + THEMES[k] + "</button>"; }).join("");
        var wl = Object.keys(WALLS).map(function (k) { return '<button class="ch-wp' + (p.wp === k ? " on" : "") + '" data-a="wall" data-v="' + k + '"><i data-wp="' + k + '"></i>' + WALLS[k] + "</button>"; }).join("");
        var h = topbar(ib("tolist", "back", "Back"), "<h2>Settings</h2>", "") + '<div class="ch-body">' +
            '<div class="ch-hero"><button class="ch-ed" data-a="profile" aria-label="Edit my picture">' + AVR(DB.me.av, 96, DB.handle) + '<span class="ch-pen">' + ic("pen", 17, 2.200) + '</span></button><div class="ch-name">' + esc(DB.handle) + '</div><div class="ch-note">Tap the picture to change how friends see you</div></div>' +
            '<div class="ch-sec">Appearance</div><div class="ch-card0"><div class="ch-themes">' + th + '</div></div>' +
            '<div class="ch-card0"><div class="ch-sec" style="margin:10px 10px 2px">Chat background</div><div class="ch-walls">' + wl + "</div></div>" +
            '<div class="ch-card0">' + setRow("type", "Text size", "", seg("fs", [["s", "Small"], ["m", "Medium"], ["l", "Large"]], p.fs)) + setRow("bubble", "Bubble shape", "", seg("bub", [["round", "Round"], ["soft", "Soft"]], p.bub)) + "</div>" +
            '<div class="ch-sec">Notifications</div><div class="ch-card0">' + setRow("bell", "What shows", "On the notification bar", '<span class="val">' + nm + "</span>" + ic("chev", 18), "notifmode") + setRow("lock", "Show on lock screen", "", tog("lock", NOTIF.lock), "toglock") + (RT.ok ? setRow("bolt", "Instant alerts", "Know the moment a message arrives. Shows a small quiet icon while on", tog("rt", RT.on), "togrt") : "") + "</div>" +
            (RT.ok ? '<p class="ch-note" style="padding:0 6px">' + (RT.on ? "Instant alerts are on: new messages arrive within a second or two, even with the app closed." : "Without Instant alerts, messages are checked in the background every so often, so they can arrive late.") + "</p>" : "") +
            '<div class="ch-sec">Privacy</div><div class="ch-card0">' + setRow("check2", "Delivery ticks", "Tell friends when their message reached this phone", tog("rcpt", p.rcpt), "tograc") + setRow("ban", "Blocked people", Object.keys(DB.blocked || {}).length ? Object.keys(DB.blocked).length + " blocked" : "No one", ic("chev", 18), "blocked") + setRow("shield", "What the server keeps", "Only your name, friend list and public keys", ic("chev", 18), "serverinfo") + "</div>" +
            '<div class="ch-sec">Invite</div><div class="ch-card0">' + setRow("share", "Share my chat name", "", ic("chev", 18), "sharename") + "</div></div>";
        root.innerHTML = shell(h);
    }
    function themeSwatch(k) { return { midnight: ["#17171c", "#26262e", "#f3d070"], ember: ["#1d120e", "#32211a", "#ff9d62"], rose: ["#1f0f1a", "#37202e", "#ff86b0"], ocean: ["#0d1b26", "#1b3242", "#58e0cb"], ivory: ["#f8f6f1", "#ffffff", "#f4d57e"] }[k]; }
    function renderInfo() {
        var uid = view.uid, p = DB.peers[uid]; if (!p) { view = { s: "list" }; return renderList(); }
        root.dataset.v = "info"; var cur = p.wp && WALLS[p.wp] ? p.wp : "";
        var wl = '<button class="ch-wp' + (!cur ? " on" : "") + '" data-a="chatwall" data-v=""><i data-wp="' + DB.prefs.wp + '"></i>Default</button>' + Object.keys(WALLS).map(function (k) { return '<button class="ch-wp' + (cur === k ? " on" : "") + '" data-a="chatwall" data-v="' + k + '"><i data-wp="' + k + '"></i>' + WALLS[k] + "</button>"; }).join("");
        var h = topbar(ib("tothread", "back", "Back"), "<h2>Chat info</h2>", "") + '<div class="ch-body"><div class="ch-hero">' + pav(uid, 104) + '<div class="ch-name">' + esc(p.handle) + '</div><div class="ch-note" style="display:flex;gap:6px;align-items:center">' + IC.lock + " End-to-end encrypted</div></div>" +
            '<div class="ch-card0">' + setRow("timer", "Disappearing messages", "New messages vanish after the time you pick", '<span class="val">' + TIMERS.filter(function (x) { return x[0] === (p.timer || 0); })[0][1] + "</span>" + ic("chev", 18), "timerpick") + setRow("key", "Safety number", "Compare it with your friend to be sure it is really them", ic("chev", 18), "safety") + "</div>" +
            '<div class="ch-card0"><div class="ch-sec" style="margin:10px 10px 2px">Background for this chat</div><div class="ch-walls">' + wl + "</div></div>" +
            '<div class="ch-card0">' + setRow("trash", "Clear this chat", "Removes messages on this phone only", "", "clearchat") + "</div>" +
            '<div class="ch-sec">Danger zone</div><button class="ch-btn danger wide" data-a="unfriend" style="margin-bottom:10px">Unfriend</button><button class="ch-btn danger wide" data-a="blockfriend">Block</button></div>';
        root.innerHTML = shell(h);
    }

    /* ---------- profile picture editor ---------- */
    function openDp(mode) {
        var a = (mode === "setup" ? (pend && pend.av) : (DB.me && DB.me.av)) || { k: "c", id: "mask", c: 0, r: 1 };
        ed = { mode: mode, k: a.k, id: a.id, c: a.c, r: a.r }; view = { s: "dp" }; render();
    }
    function dpSpec() { return { k: ed.k, id: ed.id, c: ed.c, r: ed.r }; }
    function dpFill() {
        var A = window.ChatAvatars; if (!A) return;
        var nm = (DB && DB.handle) || (pend && pend.handle) || "?";
        root.querySelector("#dpPrev").innerHTML = AVR(dpSpec(), 132, nm);
        root.querySelectorAll(".dp-tab").forEach(function (b) { b.classList.toggle("on", b.dataset.k === ed.k); });
        root.querySelector("#dpGrid").innerHTML = A.ids(ed.k).map(function (id) { return '<button class="dp-opt' + (id === ed.id ? " on" : "") + '" data-a="dpid" data-v="' + id + '" aria-label="' + esc(id) + '">' + AVR({ k: ed.k, id: id, c: ed.c, r: 0 }, 50, nm) + "</button>"; }).join("");
        root.querySelector("#dpPal").innerHTML = A.pal.map(function (p, i) { return '<button class="dp-sw' + (i === ed.c ? " on" : "") + '" data-a="dpc" data-v="' + i + '" aria-label="Colour ' + (i + 1) + '" style="background:linear-gradient(135deg,' + p[0] + "," + p[1] + ') border-box"></button>'; }).join("");
        root.querySelector("#dpRings").innerHTML = A.rings.map(function (n, i) { return '<button class="dp-ring' + (i === ed.r ? " on" : "") + '" data-a="dpr" data-v="' + i + '">' + n + "</button>"; }).join("");
        var w = root.querySelector("#dpWarn"); if (w) w.style.display = ed.k === "c" ? "none" : "flex";
    }
    function renderDp() {
        var A = window.ChatAvatars; if (!ed) ed = { mode: "me", k: "c", id: "mask", c: 0, r: 1 };
        root.dataset.v = "dp"; var keep = root.querySelector(".ch-body") ? root.querySelector(".ch-body").scrollTop : 0;
        var tabs = A.sets.map(function (k) { return '<button class="dp-tab' + (k === ed.k ? " on" : "") + '" data-a="dpset" data-k="' + k + '">' + A.names[k] + (k === "c" ? "" : "<small>18+</small>") + "</button>"; }).join("");
        root.innerHTML = shell(topbar(ib("dpback", "back", "Back"), "<h2>Your picture</h2>", "") + '<div class="ch-body"><div class="dp-prev" id="dpPrev"></div><div class="dp-tabs">' + tabs + '</div><div class="dp-grid" id="dpGrid"></div>' +
            '<div class="ch-warn" id="dpWarn">' + ic("shield", 18, 2) + "<span>Sensual art is stylised and never explicit. It is drawn for adults and only shows inside The Cap's chat.</span></div>" +
            '<div class="ch-sec">Colour</div><div class="dp-pal" id="dpPal"></div><div class="ch-sec">Ring</div><div class="dp-rings" id="dpRings"></div>' +
            '<p class="ch-note" style="margin-top:14px">Only your friends see this, and it travels end-to-end encrypted.</p><div class="dp-save"><button class="ch-btn wide" data-a="dpsave">Save picture</button></div></div>');
        dpFill(); var bd = root.querySelector(".ch-body"); if (bd) bd.scrollTop = keep;
    }

    /* ---------- sheets ---------- */
    function sheet(title, rows, sub) {
        var s = document.createElement("div"); s.className = "ch-sheet";
        s.innerHTML = '<div><span class="grab"></span>' + (title ? "<h3>" + esc(title) + "</h3>" : "") + (sub || "") + rows.map(function (r, i) { return '<button class="ch-act' + (r.danger ? " danger" : "") + '" data-i="' + i + '">' + (r.icon ? ic(r.icon, 22) : "") + "<span>" + esc(r.label) + (r.sub ? "<small>" + esc(r.sub) + "</small>" : "") + "</span></button>"; }).join("") + '<button class="ch-act cancel" data-i="x">Cancel</button></div>';
        s.addEventListener("click", function (e) { var b = e.target.closest("button"); if (e.target === s || (b && b.dataset.i === "x")) { s.remove(); return; } if (b) { s.remove(); rows[+b.dataset.i].fn(); } });
        (root || document.body).appendChild(s); return s;
    }
    var lpT = null;
    document.addEventListener("touchstart", function (e) { var c = e.target.closest && e.target.closest(".ch-clip"); if (!c) return; lpT = setTimeout(function () { lpT = null; window.__chLP = 1; try { c.parentNode.click(); } catch (x) {} window.__chLP = 0; c.__lp = 1; }, 450); }, { passive: true });
    document.addEventListener("touchend", function () { if (lpT) { clearTimeout(lpT); lpT = null; } }, true);
    document.addEventListener("touchmove", function () { if (lpT) { clearTimeout(lpT); lpT = null; } }, { passive: true });
    function toList() { view = { s: "list" }; replyTo = null; render(); }
    function onClick(e) {
        var el = e.target.closest("[data-a]"); if (!el) return; var a = el.dataset.a, u = el.dataset.u || view.uid, v = el.dataset.v;
        if (a === "close") close();
        else if (a === "create") {
            var hv = (root.querySelector("#chHandle").value || "").trim().toLowerCase(), er = root.querySelector("#chErr");
            if (!/^[a-z0-9_]{3,20}$/.test(hv)) { er.textContent = "3-20 letters, numbers or _"; return; }
            pend = pend || {}; pend.handle = hv; er.textContent = "Creating your keys..."; el.disabled = true;
            register(hv).then(function (r) {
                el.disabled = false;
                if (r.error === "handle_taken") er.textContent = "That name is taken"; else if (r.error) er.textContent = r.error === "offline" ? "No connection" : "Could not create (" + r.error + ")";
                else { DB.me.av = pend.av; save(true); pend = null; view = { s: "list" }; render(); refreshFriends().then(poll).then(render); schedulePoll(); }
            });
        }
        else if (a === "pickdp") { var hh = root.querySelector("#chHandle"); if (pend && hh) pend.handle = hh.value; openDp("setup"); }
        else if (a === "profile") openDp("me");
        else if (a === "dpback") { if (ed && ed.mode === "setup") { view = { s: "list" }; ed = null; render(); } else { view = { s: DB && DB.id ? "set" : "list" }; ed = null; render(); } }
        else if (a === "dpset") { ed.k = el.dataset.k; var ids = window.ChatAvatars.ids(ed.k); if (ids.indexOf(ed.id) < 0) ed.id = ids[0]; dpFill(); }
        else if (a === "dpid") { ed.id = v; dpFill(); } else if (a === "dpc") { ed.c = +v; dpFill(); } else if (a === "dpr") { ed.r = +v; dpFill(); }
        else if (a === "dpsave") {
            var spec = window.ChatAvatars.norm(dpSpec()); if (!spec) return;
            if (ed.mode === "setup") { pend.av = spec; ed = null; view = { s: "list" }; render(); }
            else { DB.me.av = spec; DB.peers && Object.keys(DB.peers).forEach(function (x) { DB.peers[x].profSent = 0; }); save(true); broadcastProf(); ed = null; view = { s: "set" }; render(); toast("Picture saved"); }
        }
        else if (a === "sharename") shareName();
        else if (a === "settings") { view = { s: "set" }; render(); }
        else if (a === "theme") { DB.prefs.theme = v; save(); render(); }
        else if (a === "wall") { DB.prefs.wp = v; save(); render(); }
        else if (a === "seg") { DB.prefs[el.dataset.k] = v; save(); render(); }
        else if (a === "tograc") { DB.prefs.rcpt = !DB.prefs.rcpt; save(); render(); }
        else if (a === "toglock") { setNotif(NOTIF.mode, !NOTIF.lock); render(); }
        else if (a === "togrt") { setRt(!RT.on); render(); }
        else if (a === "notifmode") sheet("Notification bar shows", [{ label: "Nothing", sub: "Notifications off", icon: "ban", fn: function () { setNotif("off", NOTIF.lock); render(); } }, { label: "Just 'New message'", sub: "Hides who it is from", icon: "lock", fn: function () { setNotif("generic", NOTIF.lock); render(); } }, { label: "'New message from' the friend's name", icon: "user", fn: function () { setNotif("sender", NOTIF.lock); render(); } }]);
        else if (a === "blocked") { var ids2 = Object.keys(DB.blocked || {}); if (!ids2.length) { toast("No one is blocked"); return; } sheet("Tap to unblock", ids2.map(function (x) { return { label: "Unblock " + DB.blocked[x], icon: "ban", fn: function () { net("/block", { uid: x, on: false }).then(function () { delete DB.blocked[x]; save(true); render(); toast("Unblocked. Send a new request to chat again."); }); } }; })); }
        else if (a === "serverinfo") sheet("What the server keeps", [{ label: "Only your chat name, friend list and public keys.", sub: "Messages pass through as unreadable data and are deleted the moment your friend's phone receives them (or after 7 days). Chats are stored only on your phone.", icon: "shield", fn: function () {} }]);
        else if (a === "addfriend") { view = { s: "add" }; render(); }
        else if (a === "tolist") { if (view.s === "info") { view = { s: "thread", uid: view.uid }; render(); } else toList(); }
        else if (a === "tothread") { view = { s: "thread", uid: view.uid }; render(); }
        else if (a === "find") { var q = root.querySelector("#chFind").value.trim().replace(/^@/, "").toLowerCase(), er2 = root.querySelector("#chErr"); er2.textContent = ""; findHandle(q).then(function (r) { var f = root.querySelector("#chFound"); if (!f) return; if (r.error || !r.handle) { er2.textContent = "No one with that name"; f.innerHTML = ""; return; } if (DB && r.uid === DB.id) { er2.textContent = "That is your own chat name"; f.innerHTML = ""; return; } f.innerHTML = '<div class="ch-row" style="margin-top:14px">' + AVR(null, 48, r.handle) + '<div class="ch-mid"><div class="ch-name">' + esc(r.handle) + '</div></div><button class="ch-btn sm" data-a="sendreq" data-u="' + r.uid + '">Send request</button></div>'; }); }
        else if (a === "sendreq") { requestFriend(u, "").then(function (r) { toast(r.error ? "Could not send" : "Request sent", !!r.error); toList(); }); }
        else if (a === "accept") { acceptFriend(u).then(function (r) { if (r && r.error) toast("Could not accept", true); render(); }).catch(function () { toast("Accepted. The secure link finishes when you are online"); render(); }); }
        else if (a === "decline") { declineFriend(u).then(render); }
        else if (a === "open") { view = { s: "thread", uid: u }; replyTo = null; render(); kick(400); }
        else if (a === "info") { view = { s: "info", uid: view.uid }; render(); }
        else if (a === "hello") { sendText(view.uid, HELLOS[+el.dataset.i] || "Hey"); }
        else if (a === "send") { var ta = root.querySelector("#chText"), tx = ta.value; if (!tx.trim()) return; ta.value = ""; ta.style.height = "auto"; syncSend(); wasNear = true; sendText(view.uid, tx); ta.focus(); }
        else if (a === "cancelreply") { replyTo = null; render(); }
        else if (a === "earlier") { var bd0 = root.querySelector("#chBody"), h0 = bd0.scrollHeight; win[view.uid] = (win[view.uid] || WIN0) + 150; wasNear = false; render(); bd0 = root.querySelector("#chBody"); bd0.scrollTop += bd0.scrollHeight - h0; }
        else if (a === "tobottom") { var bd = root.querySelector("#chBody"); if (bd) bd.scrollTo({ top: bd.scrollHeight, behavior: "smooth" }); }
        else if (a === "playclip") { if (el.__lp) { el.__lp = 0; return; } var m = thread(view.uid).filter(function (x) { return x.id === el.dataset.id; })[0]; if (m && m.c) { if (cardView(m.c)) { close(); window.CapShare.open(m.c); } else openClip(m.c); } }
        else if (a === "msgmenu") {
            if (e.target.closest(".ch-clip") && !window.__chLP) return; var mid = el.dataset.id, mm = thread(view.uid).filter(function (x) { return x.id === mid; })[0]; if (!mm) return;
            var rows = [{ label: "Reply", icon: "reply", fn: function () { replyTo = { id: mm.id, preview: (preview(mm) || "").slice(0, 80) }; render(); var t = root.querySelector("#chText"); if (t) t.focus(); } }];
            if (mm.x) rows.push({ label: "Copy text", icon: "copy", fn: function () { try { navigator.clipboard.writeText(mm.x); toast("Copied"); } catch (x) { toast("Could not copy", true); } } });
            if (mm.c && mm.c.creator) rows.push({ label: "Follow " + mm.c.creator, icon: "addp", fn: function () { try { window.followAddCreator([mm.c.creator]); toast("Following"); } catch (x) { toast("Could not follow", true); } } });
            rows.push({ label: "Delete for me", icon: "trash", danger: true, fn: function () { deleteForMe(view.uid, mid); } }); if (mm.dir === "out") rows.push({ label: "Delete for everyone", icon: "trash", danger: true, fn: function () { deleteForAll(view.uid, mid); } });
            sheet("Message", rows);
        }
        else if (a === "chatmenu") { var uid = view.uid; sheet(name(uid), [{ label: "Chat info", icon: "user", fn: function () { view = { s: "info", uid: uid }; render(); } }, { label: "Disappearing messages", icon: "timer", fn: timerSheet }, { label: "Clear this chat", sub: "Me only", icon: "trash", danger: true, fn: function () { clearChat(uid); } }]); }
        else if (a === "timerpick") timerSheet();
        else if (a === "chatwall") { var pp = DB.peers[view.uid]; if (v) pp.wp = v; else delete pp.wp; save(); render(); }
        else if (a === "safety") { var p2 = DB.peers[view.uid]; sheet("Safety number", [{ label: p2.ik ? C.safetyNumber(DB.id.ikxPub, p2.ik) : "Not set up yet", sub: "If this matches the number on your friend's phone, nobody is in between.", icon: "key", fn: function () {} }]); }
        else if (a === "clearchat") { clearChat(view.uid); toast("Chat cleared"); }
        else if (a === "unfriend") { sheet("Unfriend " + name(view.uid) + "?", [{ label: "Unfriend", icon: "trash", danger: true, fn: function () { removeFriend(view.uid, false).then(toList); } }]); }
        else if (a === "blockfriend") { sheet("Block " + name(view.uid) + "?", [{ label: "Block", sub: "They can't message you or send a new request until you unblock them", icon: "ban", danger: true, fn: function () { removeFriend(view.uid, true).then(toList); } }]); }
    }
    function timerSheet() { var uid = view.uid; sheet("Messages disappear after", TIMERS.map(function (t) { return { label: t[1], icon: "timer", fn: function () { setTimer(uid, t[0]); } }; })); }
    var viewer = null;
    function closeViewer() { if (!viewer) return; var v = viewer; viewer = null; try { v.querySelector("video").pause(); } catch (e) {} v.classList.remove("in"); v.classList.add("out"); setTimeout(function () { v.remove(); }, 320); }
    function openClip(c) {
        if (viewer) return;
        var name = (c.creator || "").trim();
        var v = document.createElement("div"); v.className = "ch-viewer";
        v.innerHTML = '<video playsinline loop autoplay></video><button class="ch-vb" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>' + (name ? '<div class="ch-vinfo"><div class="ch-vn">' + esc(name) + '</div><button class="ch-vf"></button></div>' : "");
        document.body.appendChild(v); viewer = v;
        var vid = v.querySelector("video"), fb = v.querySelector(".ch-vf");
        function native() { closeViewer(); try { window.playNative(c.url, c.title || "Shared clip", {}); } catch (e) { toast("Could not open the player", true); } }
        function fol() { try { return window.followHasName(name); } catch (e) { return false; } }
        function lab() { if (!fb) return; var f = fol(); fb.textContent = f ? "Following" : "Follow"; fb.classList.toggle("on", f); }
        lab();
        if (fb) fb.onclick = function (e) { e.stopPropagation(); try { if (fol()) window.followRemoveName(name); else window.followAddCreator([name]); } catch (x) { toast("Could not follow", true); } lab(); };
        v.querySelector(".ch-vb").onclick = function (e) { e.stopPropagation(); closeViewer(); };
        vid.addEventListener("loadedmetadata", function () { if (vid.videoWidth > vid.videoHeight * 1.1) native(); });   // wide clip (Hot Videos): native landscape player
        vid.addEventListener("error", native);
        vid.src = c.url;
        vid.onclick = function () { if (vid.paused) vid.play(); else vid.pause(); };
        var y0 = null, dy = 0;
        v.addEventListener("touchstart", function (e) { if (e.target.closest("button")) return; y0 = e.touches[0].clientY; dy = 0; v.style.transition = "none"; }, { passive: true });
        v.addEventListener("touchmove", function (e) { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); v.style.transform = "translateY(" + dy + "px) scale(" + (1 - Math.min(dy, 600) / 2400) + ")"; v.style.borderRadius = Math.min(dy / 6, 28) + "px"; }, { passive: true });
        v.addEventListener("touchend", function () { if (y0 === null) return; y0 = null; v.style.transition = ""; if (dy > 110) { v.style.transform = ""; v.style.borderRadius = ""; closeViewer(); } else { v.style.transform = ""; v.style.borderRadius = ""; } });
        requestAnimationFrame(function () { requestAnimationFrame(function () { v.classList.add("in"); }); });
    }
    function updateBadge() {
        var n = DB ? Object.keys(DB.unread).reduce(function (s, k) { return s + (DB.unread[k] || 0); }, 0) + Object.keys(DB.peers || {}).filter(function (u) { return DB.peers[u].state === "in"; }).length : 0, b = document.querySelector(".ch-badge");
        if (b) { b.textContent = n > 9 ? "9+" : n; b.style.display = n ? "grid" : "none"; }
    }

    /* ---------- open/close + entry points ---------- */
    function open() {
        if (!allowed()) return; ensureRoot(); root.style.display = "flex";
        Promise.resolve(DB ? 0 : load().then(function (d) { DB = d; if (DB && migrating) save(true); })).then(function () {
            applyTheme(); render(); if (DB && DB.id) { refreshFriends().then(poll).then(function () { render(); }); schedulePoll(); beat(); fetchPresence(); schedulePresence(); }
        });
    }
    function close() { if (root) { root.remove(); root = null; } view = { s: "list" }; replyTo = null; ed = null; updateBadge(); schedulePoll(); clearTimeout(prT); net("/presence", { fg: false }).catch(function () {}); }
    function pickFriend(clip, what) {
        if (!allowed()) return; ensureRoot();
        var cv = cardView(clip), txt = cv && window.CapShare ? window.CapShare.text(clip) : "";
        Promise.resolve(DB ? 0 : load().then(function (d) { DB = d; if (DB && migrating) save(true); })).then(function () {
            applyTheme();
            if (!DB || !DB.id) { toast("Open Chats once to create your chat name"); close(); open(); return; }
            var fr = Object.keys(DB.peers).filter(function (u) { return DB.peers[u].state === "ok" && DB.peers[u].sess; });
            if (!fr.length) { toast("No friends ready yet. Add one in Chats"); close(); return; }
            root.style.background = "transparent"; root.style.pointerEvents = "none";
            var rows = fr.map(function (x) { return { label: name(x), icon: null, fn: function () { sendText(x, "", clip).then(function () { toast("Sent to " + name(x)); }); close(); }, uid: x }; });
            if (txt) rows.push({ label: "Share as text (other apps)", icon: "share", fn: function () { close(); try { window.callApi("share_text", txt); } catch (x) { toast("Could not share", true); } } });
            var s = sheet("Send " + (what ? "this " + what.toLowerCase() : "this clip") + " to", rows, cv ? '<div class="ch-pick-card"><b>' + esc(cv.title) + "</b><small>" + esc(cv.label) + "</small></div>" : "");
            s.style.pointerEvents = "auto";
            s.querySelectorAll(".ch-act[data-i]").forEach(function (b) { var r = rows[+b.dataset.i]; if (r && r.uid) b.insertAdjacentHTML("afterbegin", '<span style="display:block">' + pav(r.uid, 34) + "</span>"); });
            s.addEventListener("click", function (e) { if (e.target === s || e.target.closest('[data-i="x"]')) close(); });
        });
    }

    /* ---------- hardware BACK: step back inside chat instead of leaving the app ---------- */
    function chatBack() {
        if (!root) return false;
        var sh = root.querySelector(".ch-sheet"); if (sh) { sh.remove(); return true; }
        if (viewer) { closeViewer(); return true; }
        if (view.s === "dp") { if (ed && ed.mode === "setup") { view = { s: "list" }; ed = null; render(); } else { view = { s: DB && DB.id ? "set" : "list" }; ed = null; render(); } return true; }
        if (view.s === "info") { view = { s: "thread", uid: view.uid }; render(); return true; }
        if (view.s === "thread" || view.s === "add" || view.s === "set") { view = { s: "list" }; replyTo = null; render(); return true; }
        close(); return true;
    }
    function hookBack() {
        var cur = window.__thecap_back;
        if (cur && cur.__chat) return;
        var w = function () { if (chatBack()) return true; return cur ? cur.apply(this, arguments) : false; };
        w.__chat = true; window.__thecap_back = w;
    }
    setInterval(hookBack, 2000);
    window.ChatUI = {
        open: open, close: close, poll: poll, kick: kick,
        canShare: allowed, send: function (c, what) { pickFriend(c, what); },
        shareCurrentClip: function () {
            var card = window.hsCurCard && window.hsCurCard(); if (!card) return;
            var v = card.querySelector("video"), url = (v && (v.currentSrc || v.src || v.dataset.src)) || card.dataset.url || "";
            if (!/^https:\/\/media\.redgifs\.com\//i.test(url)) { toast("This clip can't be sent", true); return; }
            pickFriend({ url: url.split("?")[0], thumb: card.dataset.thumb || "", title: card.dataset.title || "", tags: card.dataset.tags || "", creator: card.dataset.name || card.dataset.creator || "" });
        },
        _debug: function () { return DB; },
        _api: { sendText: function (u, x, c) { return sendText(u, x, c); }, deleteForAll: deleteForAll, deleteForMe: deleteForMe, setTimer: setTimer, sweep: sweep, thread: function (u) { return thread(u); }, setReply: function (r) { replyTo = r; }, flush: flush, find: findHandle, request: requestFriend, accept: acceptFriend, remove: removeFriend, refresh: function () { return refreshFriends().then(poll); }, view: function (v) { view = v; if (root) render(); }, save: function () { return save(true); }, writeNow: writeNow }
    };

    /* nav entry: a speech-bubble button next to Settings (no data-view, so the normal view switcher ignores it) */
    function mountNav() {
        var items = document.querySelector(".nav-items"); if (!items || document.getElementById("navChatBtn")) return;
        var b = document.createElement("button"); b.className = "nav-item nav-chat"; b.id = "navChatBtn";
        b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.600 7.100L3 21l1.900-5.600A8 8 0 1 1 21 12z"/></svg><span>Chats</span><i class="ch-badge"></i>';
        b.addEventListener("click", open);
        var set = items.querySelector('[data-view="settings"]'); items.insertBefore(b, set || null);
        if (!document.getElementById("chatCss")) { var st = document.createElement("style"); st.id = "chatCss"; st.textContent = CSS; document.head.appendChild(st); }
        if (!allowed()) b.style.display = "none";
        new MutationObserver(function () { b.style.display = allowed() ? "" : "none"; }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }
    document.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target && e.target.id === "chFind") { e.preventDefault(); var b = document.querySelector("[data-a=find]"); if (b) b.click(); } if (e.key === "Enter" && !e.shiftKey && e.target && e.target.id === "chText" && window.matchMedia && window.matchMedia("(hover:hover)").matches) { e.preventDefault(); var s = document.querySelector("[data-a=send]"); if (s) s.click(); } });
    function boot() {
        mountNav(); loadNotif(); loadRt();
        if (!allowed()) return;
        load().then(function (d) { DB = d; if (DB && migrating) save(true); updateBadge(); if (DB && DB.id) { poll().then(schedulePoll); } });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(boot, 1500); }); else setTimeout(boot, 1500);
})();
