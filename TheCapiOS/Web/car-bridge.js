/*
 * car-bridge.js — the Pirate Ship's networked replacement for android-bridge.js.
 *
 * On the phone, app.js talks to native Kotlin through window.pywebview.api (sync bridge) + an
 * async window.__thecap_push. On the CAR, the UI is served by the phone and this shim makes the
 * SAME contract work over the network, so app.js runs UNCHANGED:
 *   - window.pywebview.api.<name>(...args)  ->  POST <phone>/call {name,args}  -> JSON reply
 *   - WebSocket <phone>/ws                   ->  routes {event,payload} to __thecap_push,
 *                                                EXCEPT car_* events which go to the native layer
 *                                                (PirateNative) — play in VLC, immersive, open URL.
 *
 * Same-origin (everything is served by the phone) so there's no CORS/mixed-content issue. The
 * pairing token rides in the page URL (?t=...). This file targets a MODERN WebView (Tier 1);
 * a Proxy/fetch-free variant for KitKat (Tier 3) comes with the light build.
 */
(function () {
  "use strict";

  // Mark the document as the CAR so the UI can switch to a car-tuned layout (bigger art + tap
  // targets, actions kept above the fold, calmer nav) WITHOUT touching the phone's look. Set on
  // <html> before app.js boots so the first paint is already correct.
  try { document.documentElement.classList.add("car"); } catch (e) {}

  var BASE = location.origin; // http://<phone>:8099
  var TOKEN = (function () {
    try { return new URLSearchParams(location.search).get("t") || ""; }
    catch (e) { var m = /[?&]t=([^&]+)/.exec(location.search); return m ? decodeURIComponent(m[1]) : ""; }
  })();
  var HDRS = { "Content-Type": "application/json", "X-Cap-Token": TOKEN };

  // Slow phone calls (network) answer at once with {"__async":id}; the real result follows over the WebSocket
  // as the event "async_result" {id, r} (see android-bridge.js for the phone side of the same contract).
  var asyncWait = {}, asyncEarly = {};
  function asyncSettle(id, raw) {
    var w = asyncWait[id];
    if (!w) { asyncEarly[id] = raw; return; }
    delete asyncWait[id];
    try { w(raw ? JSON.parse(raw) : null); } catch (e) { w(null); }
  }
  function invoke(name, args) {
    return fetch(BASE + "/call", {
      method: "POST",
      headers: HDRS,
      body: JSON.stringify({ name: name, args: args || [] })
    }).then(function (r) { return r.text(); })
      .then(function (t) { return t ? JSON.parse(t) : null; })
      .then(function (v) {
        if (!(v && typeof v === "object" && v.__async != null)) return v;
        var id = v.__async;
        if (id in asyncEarly) { var raw = asyncEarly[id]; delete asyncEarly[id]; try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }
        return new Promise(function (resolve) {
          asyncWait[id] = resolve;
          setTimeout(function () { if (asyncWait[id]) { delete asyncWait[id]; resolve(null); } }, 45000);
        });
      })
      .catch(function () { return null; });
  }

  // Same shape as android-bridge.js: any api.<method>(...) becomes invoke("<method>", [...]).
  window.pywebview = window.pywebview || {};
  window.pywebview.api = new Proxy({}, {
    get: function (_t, prop) {
      return function () { return invoke(prop, Array.prototype.slice.call(arguments)); };
    }
  });

  function toStr(p) { return typeof p === "string" ? p : JSON.stringify(p); }

  // A lightweight "preparing for your screen" overlay shown on the CAR while the phone transcodes a
  // car-unfriendly file to H.264. Pure DOM so it needs no CSS; removed when playback starts.
  function carPrep(show, payload) {
    try {
      var el = document.getElementById("carPrep");
      if (!show) { if (el) el.remove(); return; }
      if (!el) {
        el = document.createElement("div"); el.id = "carPrep";
        el.style.cssText = "position:fixed;inset:0;z-index:99999;background:#06100e;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#eafff9;font-family:system-ui,sans-serif;gap:14px";
        el.innerHTML = '<div style="font-size:22px;font-weight:800">Preparing for your screen…</div>'
          + '<div id="carPrepT" style="font-size:14px;opacity:.75;max-width:80%;text-align:center"></div>'
          + '<div style="width:60%;max-width:420px;height:8px;background:rgba(255,255,255,.12);border-radius:99px;overflow:hidden"><div id="carPrepBar" style="height:100%;width:0;background:#3fd6bf;transition:width .3s"></div></div>'
          + '<div id="carPrepPct" style="font-size:13px;color:#3fd6bf;font-weight:700">0%</div>';
        document.body.appendChild(el);
      }
      var pct = Math.max(0, Math.min(100, (payload && payload.pct) || 0));
      var bar = document.getElementById("carPrepBar"); if (bar) bar.style.width = pct + "%";
      var pc = document.getElementById("carPrepPct"); if (pc) pc.textContent = pct + "%";
      var t = document.getElementById("carPrepT"); if (t && payload && payload.title) t.textContent = payload.title;
    } catch (e) {}
  }

  // Hand the payload to the car's NATIVE player (libVLC / system) — the fallback path.
  function nativePlay(payload) { try { var N = window.PirateNative; if (N && N.play) N.play(toStr(payload)); } catch (e) {} }

  // PRIMARY car playback = an HTML5 <video> in THIS WebView — the exact engine that already renders
  // YouTube here. On cheap head units libVLC often plays audio but never shows a video frame (its
  // video-output can't attach to the surface), while the WebView decodes H.264 fine (YouTube proves
  // it). The phone serves a car-safe H.264 stream via /media (transcoding when the source codec is
  // too heavy), so this <video> renders where libVLC went black. libVLC stays as the fallback if the
  // WebView genuinely can't play a given stream.
  // Lazy-load the bundled hls.js (served by the phone at /ui/hls.min.js — no CDN on the car link).
  function loadHls(cb) {
    try {
      if (window.Hls) { cb(); return; }
      var s = document.createElement("script");
      s.src = BASE + "/ui/hls.min.js";
      s.onload = function () { cb(); };
      s.onerror = function () { cb(); };   // cb re-checks window.Hls
      document.head.appendChild(s);
    } catch (e) { cb(); }
  }

  // Styles for the car player overlay (big touch targets, mini-player, scrubber). Injected once.
  function ensureCarPlayerStyle() {
    if (document.getElementById("cvStyle")) return;
    var st = document.createElement("style"); st.id = "cvStyle";
    st.textContent = [
      "#carVid{position:fixed;inset:0;z-index:99998;background:#000;touch-action:none;transition:transform .28s cubic-bezier(.2,.8,.2,1),opacity .2s,width .28s,height .28s,border-radius .28s;transform-origin:bottom right}",
      "#carVid video{width:100%;height:100%;background:#000;object-fit:contain;display:block}",
      "#carVid.mini{inset:auto;right:14px;bottom:14px;width:46%;max-width:440px;height:auto;aspect-ratio:16/9;border-radius:14px;overflow:hidden;box-shadow:0 12px 44px rgba(0,0,0,.6)}",
      "#carVid.mini .cv-ctl{display:none}",
      "#carVid.mini .cv-mini-close{display:flex}",
      ".cv-ctl{position:absolute;inset:0;z-index:3;opacity:0;transition:opacity .2s;pointer-events:none;background:linear-gradient(180deg,rgba(0,0,0,.55),transparent 22%,transparent 60%,rgba(0,0,0,.7))}",
      ".cv-ctl.show{opacity:1;pointer-events:auto}",
      ".cv-top{position:absolute;top:0;left:0;right:0;display:flex;align-items:center;gap:10px;padding:14px 16px}",
      ".cv-title{flex:1;color:#fff;font:700 18px system-ui,sans-serif;text-shadow:0 1px 6px rgba(0,0,0,.85);overflow:hidden;white-space:nowrap;text-overflow:ellipsis}",
      ".cv-btn{flex:0 0 auto;display:flex;align-items:center;justify-content:center;cursor:pointer;-webkit-tap-highlight-color:transparent}",
      ".cv-top .cv-btn{width:52px;height:52px;border-radius:50%;background:rgba(0,0,0,.5)}",
      ".cv-btn svg{width:26px;height:26px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}",
      ".cv-btn svg.f{fill:#fff;stroke:none}",
      ".cv-center{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:54px;pointer-events:none}",
      ".cv-center .cv-big{width:82px;height:82px;border-radius:50%;background:rgba(0,0,0,.4);pointer-events:auto}",
      ".cv-center .cv-big svg{width:40px;height:40px}",
      ".cv-bottom{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:12px;padding:10px 18px 18px}",
      ".cv-time{color:#fff;font:600 13px system-ui;font-variant-numeric:tabular-nums;min-width:46px;text-align:center;text-shadow:0 1px 4px #000}",
      ".cv-bar{flex:1;height:36px;display:flex;align-items:center;cursor:pointer;touch-action:none}",
      ".cv-track{position:relative;width:100%;height:5px;background:rgba(255,255,255,.3);border-radius:99px}",
      ".cv-fill{position:absolute;left:0;top:0;bottom:0;width:0;background:#3fd6bf;border-radius:99px}",
      ".cv-knob{position:absolute;top:50%;left:0;width:16px;height:16px;border-radius:50%;background:#3fd6bf;transform:translate(-50%,-50%);box-shadow:0 1px 4px rgba(0,0,0,.5)}",
      ".cv-flash{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);color:#fff;font:700 16px system-ui;background:rgba(0,0,0,.6);padding:10px 18px;border-radius:12px;opacity:0;transition:opacity .15s;pointer-events:none;z-index:4}",
      ".cv-mini-close{display:none;position:absolute;top:6px;right:6px;z-index:5;width:34px;height:34px;border-radius:50%;background:rgba(0,0,0,.6);align-items:center;justify-content:center;cursor:pointer}",
      ".cv-mini-close svg{width:18px;height:18px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round}"
    ].join("");
    document.head.appendChild(st);
  }

  function carWebPlayer(payload) {
    try {
      carPrep(false);
      var url = payload && payload.url; if (!url) return false;
      // PHASE 1: a CarStream progressive fragmented-MP4 arrives as "/stream?id=..." — a GROWING
      // stream served chunked by the phone. Resolve it against the phone origin (+ token).
      var isStream = url.indexOf("/stream?id=") === 0 || url.indexOf("/stream?id=") > 0;
      // CarFfmpeg on-demand HLS arrives as "/hls/<id>/index.m3u8" — resolve it like /stream (phone
      // origin + token) and let the hls.js branch below play it. The served playlist already carries
      // the token on each segment line, so hls.js's relative segment fetches stay authorized.
      var isHlsPath = url.indexOf("/hls/") === 0;
      // Loopback URLs (http://127.0.0.1…) only resolve on the phone → route them through the phone's
      // /media proxy (reachable from the car). A real remote URL is used as-is.
      var loopback = url.indexOf("127.0.0.1") >= 0 || url.indexOf("localhost") >= 0;
      var src;
      if (isStream || isHlsPath) {
        var sbase = (/^https?:\/\//i.test(url)) ? url : BASE + url;
        src = sbase + (sbase.indexOf("?") >= 0 ? "&" : "?") + "token=" + encodeURIComponent(TOKEN);
      } else if (/^https?:\/\//i.test(url) && !loopback) {
        src = url;
      } else {
        src = BASE + "/media?u=" + encodeURIComponent(url) + "&token=" + encodeURIComponent(TOKEN);
      }
      var isHls = /\.m3u8(\?|$)/i.test(src);
      ensureCarPlayerStyle();
      var old = document.getElementById("carVid"); if (old) old.remove();
      var wrap = document.createElement("div"); wrap.id = "carVid";
      var v = document.createElement("video");
      v.controls = false; v.autoplay = true;
      v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", "");
      wrap.appendChild(v);

      // Car-tuned control overlay (big touch targets, inline-SVG icons — NO emoji/glyphs).
      var ICON = {
        play: '<svg viewBox="0 0 24 24" class="f"><path d="M8 5v14l11-7z"/></svg>',
        pause: '<svg viewBox="0 0 24 24" class="f"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
        b10: '<svg viewBox="0 0 24 24"><path d="M11 6V2L5 7l6 5V8a6 6 0 1 1-6 6"/></svg>',
        f10: '<svg viewBox="0 0 24 24"><path d="M13 6V2l6 5-6 5V8a6 6 0 1 0 6 6"/></svg>',
        min: '<svg viewBox="0 0 24 24"><path d="M5 15h14"/></svg>',
        close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
      };
      var ctl = document.createElement("div"); ctl.className = "cv-ctl";
      ctl.innerHTML =
        '<div class="cv-top"><div class="cv-title"></div>'
        + '<div class="cv-btn cv-min" aria-label="Minimize">' + ICON.min + '</div>'
        + '<div class="cv-btn cv-close" aria-label="Close">' + ICON.close + '</div></div>'
        + '<div class="cv-center">'
        + '<div class="cv-btn cv-big cv-b10" aria-label="Back 10s">' + ICON.b10 + '</div>'
        + '<div class="cv-btn cv-big cv-pp" aria-label="Play/Pause">' + ICON.play + '</div>'
        + '<div class="cv-btn cv-big cv-f10" aria-label="Forward 10s">' + ICON.f10 + '</div></div>'
        + '<div class="cv-bottom"><div class="cv-time cv-cur">0:00</div>'
        + '<div class="cv-bar"><div class="cv-track"><div class="cv-fill"></div><div class="cv-knob"></div></div></div>'
        + '<div class="cv-time cv-dur">0:00</div></div>';
      wrap.appendChild(ctl);
      var flash = document.createElement("div"); flash.className = "cv-flash"; wrap.appendChild(flash);
      var miniClose = document.createElement("div"); miniClose.className = "cv-mini-close"; miniClose.innerHTML = ICON.close; wrap.appendChild(miniClose);
      document.body.appendChild(wrap);
      ctl.querySelector(".cv-title").textContent = (payload && payload.title) || "";

      // ---- control wiring ----
      function fmt(t) { t = Math.max(0, Math.floor(t || 0)); var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return (h > 0 ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (s < 10 ? "0" : "") + s; }
      var ppBtn = ctl.querySelector(".cv-pp");
      function syncPP() { ppBtn.innerHTML = v.paused ? ICON.play : ICON.pause; }
      function togglePlay() { try { if (v.paused) v.play(); else v.pause(); } catch (e) {} }
      v.addEventListener("play", syncPP); v.addEventListener("pause", syncPP);
      ppBtn.onclick = function (e) { e.stopPropagation(); togglePlay(); showCtl(); };
      var flashT = null;
      function showFlash(txt) { flash.textContent = txt; flash.style.opacity = "1"; clearTimeout(flashT); flashT = setTimeout(function () { flash.style.opacity = "0"; }, 500); }
      function seekBy(d) { try { var dur = v.duration; if (isFinite(dur) && dur > 0) v.currentTime = Math.max(0, Math.min(dur - 0.2, (v.currentTime || 0) + d)); else v.currentTime = Math.max(0, (v.currentTime || 0) + d); } catch (e) {} showFlash((d > 0 ? "+" : "") + d + "s"); }
      ctl.querySelector(".cv-b10").onclick = function (e) { e.stopPropagation(); seekBy(-10); showCtl(); };
      ctl.querySelector(".cv-f10").onclick = function (e) { e.stopPropagation(); seekBy(10); showCtl(); };

      // scrubber (draggable); shows LIVE for a non-seekable growing stream.
      var fill = ctl.querySelector(".cv-fill"), knob = ctl.querySelector(".cv-knob"), bar = ctl.querySelector(".cv-bar"),
          curEl = ctl.querySelector(".cv-cur"), durEl = ctl.querySelector(".cv-dur"); var scrubbing = false;
      function updateBar() { if (scrubbing) return; var d = v.duration; if (isFinite(d) && d > 0) { var p = (v.currentTime || 0) / d; fill.style.width = (p * 100) + "%"; knob.style.left = (p * 100) + "%"; curEl.textContent = fmt(v.currentTime); durEl.textContent = fmt(d); } else { durEl.textContent = "LIVE"; curEl.textContent = fmt(v.currentTime); } }
      v.addEventListener("timeupdate", updateBar); v.addEventListener("durationchange", updateBar);
      function barAt(x) { var r = bar.getBoundingClientRect(); var p = Math.max(0, Math.min(1, (x - r.left) / r.width)); fill.style.width = (p * 100) + "%"; knob.style.left = (p * 100) + "%"; if (isFinite(v.duration) && v.duration > 0) { curEl.textContent = fmt(p * v.duration); return p * v.duration; } return -1; }
      bar.addEventListener("pointerdown", function (e) { if (!isFinite(v.duration) || v.duration <= 0) return; scrubbing = true; try { bar.setPointerCapture(e.pointerId); } catch (_) {} barAt(e.clientX); e.stopPropagation(); showCtl(); });
      bar.addEventListener("pointermove", function (e) { if (scrubbing) { barAt(e.clientX); e.stopPropagation(); } });
      bar.addEventListener("pointerup", function (e) { if (scrubbing) { var t = barAt(e.clientX); if (t >= 0) { try { v.currentTime = t; } catch (_) {} } scrubbing = false; e.stopPropagation(); } });

      // minimize / close / show-hide
      function closePlayer() { try { v.pause(); } catch (e) {} try { carDiag("closed"); } catch (e) {} try { if (window.__carHls) { window.__carHls.destroy(); window.__carHls = null; } } catch (e) {} wrap.remove(); }
      function minimize() { wrap.classList.add("mini"); hideCtl(); }
      function expand() { wrap.classList.remove("mini"); showCtl(); }
      ctl.querySelector(".cv-min").onclick = function (e) { e.stopPropagation(); minimize(); };
      ctl.querySelector(".cv-close").onclick = function (e) { e.stopPropagation(); closePlayer(); };
      miniClose.onclick = function (e) { e.stopPropagation(); closePlayer(); };
      var ctlT = null;
      function showCtl() { ctl.classList.add("show"); clearTimeout(ctlT); if (!v.paused) ctlT = setTimeout(function () { ctl.classList.remove("show"); }, 3500); }
      function hideCtl() { ctl.classList.remove("show"); }
      function toggleCtl() { if (ctl.classList.contains("show")) hideCtl(); else showCtl(); }
      syncPP(); showCtl();

      // ---- gestures: flick DOWN from the video to minimize; tap = controls; double-tap sides = ±10s ----
      var gs = null, lastTap = 0, lastTapX = 0;
      wrap.addEventListener("pointerdown", function (e) { if (e.target.closest(".cv-bar") || e.target.closest(".cv-btn")) return; gs = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false, drag: false }; });
      wrap.addEventListener("pointermove", function (e) {
        if (!gs) return; var dy = e.clientY - gs.y, dx = e.clientX - gs.x;
        if (Math.abs(dy) > 10 || Math.abs(dx) > 10) gs.moved = true;
        if (!wrap.classList.contains("mini") && dy > 0 && Math.abs(dy) > Math.abs(dx) + 6) {
          gs.drag = true; var prog = Math.min(1, dy / 420);
          wrap.style.transform = "translateY(" + (dy * 0.55) + "px) scale(" + (1 - prog * 0.22) + ")";
          wrap.style.opacity = String(1 - prog * 0.3);
        }
      });
      wrap.addEventListener("pointerup", function (e) {
        if (!gs) return; var dy = e.clientY - gs.y, dt = Date.now() - gs.t;
        if (gs.drag) { wrap.style.transform = ""; wrap.style.opacity = ""; if (dy > 150) minimize(); }
        else if (!gs.moved && dt < 300) {
          if (wrap.classList.contains("mini")) { expand(); }
          else {
            var now = Date.now(), r = wrap.getBoundingClientRect(), zone = e.clientX - r.left;
            if (now - lastTap < 300 && Math.abs(e.clientX - lastTapX) < 90) {
              if (zone < r.width * 0.4) seekBy(-10); else if (zone > r.width * 0.6) seekBy(10); else togglePlay();
              lastTap = 0;
            } else { lastTap = now; lastTapX = e.clientX; (function (tapId) { setTimeout(function () { if (lastTap === tapId) toggleCtl(); }, 270); })(now); }
          }
        }
        gs = null;
      });
      // DIAGNOSTIC: tell the phone whether the car's <video> actually played, so a car problem is
      // visible in the tracking data (paired with the phone's car_serve event). Fire-and-forget.
      function carDiag(label, extra) {
        try {
          var me = (v.error && v.error.code) || 0;
          var m = { title: (payload && payload.title) || "", src: src.slice(0, 200),
                    err: me, net: v.networkState, ready: v.readyState, ct: v.currentTime };
          if (extra) for (var k in extra) m[k] = extra[k];
          invoke("car_diag", [label, JSON.stringify(m), Math.round(v.currentTime || 0)]);
        } catch (e) {}
      }
      var reported = false, fellBack = false;
      function toNative(label) {
        if (fellBack) return; fellBack = true;
        carDiag(label);
        try { wrap.remove(); } catch (e) {}
        nativePlay(payload);   // WebView couldn't play this one → let libVLC/system try
      }
      function startPlay() { try { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {} }

      // FALLBACK BRANCH: an HLS (.m3u8) source → hls.js over MSE (WebView has no native HLS).
      if (isHls) {
        loadHls(function () {
          try {
            if (window.Hls && window.Hls.isSupported()) {
              // VOD-tuned: buffer FAR ahead (preload like YouTube) and be patient with a segment that's
              // still being transcoded, so a slow segment doesn't fatal-error into the native fallback.
              var hls = new window.Hls({
                startPosition: 0,                 // always begin at the start (copy-mode playlist grows w/o ENDLIST → don't live-jump)
                startFragPrefetch: true,
                lowLatencyMode: false,
                maxBufferLength: 60,              // seconds of forward buffer (was 6 — the "loading every second" cause)
                maxMaxBufferLength: 300,
                maxBufferSize: 150 * 1000 * 1000,
                backBufferLength: 30,
                fragLoadingTimeOut: 90000,        // a fragment may be mid-transcode (default 20s → fatal errors)
                fragLoadingMaxRetry: 8,
                fragLoadingRetryDelay: 500,
                manifestLoadingTimeOut: 30000,
                manifestLoadingMaxRetry: 6,
                levelLoadingTimeOut: 30000,
                levelLoadingMaxRetry: 6
              });
              window.__carHls = hls;
              hls.loadSource(src); hls.attachMedia(v);
              v.addEventListener("playing", function () { if (!reported) { reported = true; carDiag("hls_ok"); } });
              hls.on(window.Hls.Events.ERROR, function (_e, data) {
                if (data && data.fatal) { try { hls.destroy(); } catch (e) {} toNative("hls_error"); }
              });
              startPlay();
            } else {
              toNative("hls_unsupported");   // no MSE → native player
            }
          } catch (e) { toNative("hls_exception"); }
        });
        return true;
      }

      v.src = src;

      if (isStream) {
        // GROWING fragmented-MP4: no forward seek, duration≈Infinity. The chunked connection can
        // drop or the growing tail can briefly starve the decoder → reconnect by re-assigning src
        // (restarts from the init segment — acceptable since the transcode is faster-than-realtime).
        var retries = 0, MAX_RETRIES = 4;
        function reconnect(reason) {
          if (fellBack) return;
          carDiag(reason);
          if (retries++ < MAX_RETRIES) { try { v.src = src; v.load(); startPlay(); } catch (e) {} }
          else { toNative("play_error"); }
        }
        v.addEventListener("playing", function () { if (!reported) { reported = true; carDiag("play_ok"); } });
        v.addEventListener("stalled", function () { reconnect("play_stall"); });
        v.addEventListener("error", function () { reconnect("play_error"); });
        v.addEventListener("ended", function () {
          // A genuine end after real playback → accept. A near-instant end = the growing stream was
          // cut before the transcode caught up → reconnect once more.
          if ((v.currentTime || 0) >= 3) { carDiag("play_done"); return; }
          reconnect("play_ended");
        });
        startPlay();
        return true;
      }

      // --- Non-stream (direct /media or remote URL): existing behavior, unchanged. ---
      v.addEventListener("playing", function () { if (!reported) { reported = true; carDiag("play_ok"); } });
      v.addEventListener("error", function () { toNative("play_error"); });
      // Loaded metadata but never advanced past the first frame within 8s = the classic "one clear
      // frame then stuck". Report it (the <video> won't fire 'error' for this — it just hangs).
      setTimeout(function () {
        try { if (!reported && !fellBack && v.readyState >= 1 && (v.currentTime || 0) < 0.3) carDiag("play_stall"); } catch (e) {}
      }, 8000);
      startPlay();
      return true;
    } catch (e) { return false; }
  }

  // Route one server->client push. car_* = a command for the car's own native layer.
  function routePush(msg) {
    var event = msg && msg.event, payload = msg && msg.payload;
    if (typeof event === "string" && event.indexOf("car_") === 0) {
      // These are handled in the WEB layer (work even before/without the native layer):
      if (event === "car_prep") { carPrep(true, payload); return; }
      if (event === "car_prep_done") { if (payload && payload.ok === false) carPrep(false); return; }
      if (event === "car_play") { if (!carWebPlayer(payload)) nativePlay(payload); return; }
      try {
        var N = window.PirateNative;
        if (!N) return;
        if (event === "car_update") { if (N.installUpdate) N.installUpdate(toStr(payload)); }
        else if (event === "car_immersive" && N.immersive) N.immersive(!!(payload && payload.on));
        else if (event === "car_openurl" && N.openUrl) N.openUrl((payload && payload.url) || "");
        else if (event === "car_connected") { /* host ack — nothing to do */ }
        else if (N.command) N.command(event, toStr(payload));
      } catch (e) {}
      return;
    }
    if (event === "async_result" && payload) { asyncSettle(payload.id, payload.r); return; }
    try { if (window.__thecap_push) window.__thecap_push(msg); } catch (e) {}
  }

  // --- push channel over WebSocket, with auto-reconnect ---
  var ws = null, wsTimer = null;
  function wsUrl() { return BASE.replace(/^http/, "ws") + "/ws?token=" + encodeURIComponent(TOKEN); }
  function scheduleReconnect() {
    if (wsTimer) return;
    wsTimer = setTimeout(function () { wsTimer = null; connectWs(); }, 2000);
  }
  function connectWs() {
    try { ws = new WebSocket(wsUrl()); }
    catch (e) { scheduleReconnect(); return; }
    ws.onopen = function () {
      try { if (window.PirateNative && PirateNative.onConnected) PirateNative.onConnected(); } catch (e) {}
      // Tell the phone which Pirate Ship build we run, so it can auto-push a newer staged APK (Tier 1).
      try {
        var cv = (window.PirateNative && PirateNative.version) ? PirateNative.version() : 0;
        fetch(BASE + "/car_hello?cv=" + cv, { headers: { "X-Cap-Token": TOKEN } });
      } catch (e) {}
    };
    ws.onmessage = function (ev) { var m = null; try { m = JSON.parse(ev.data); } catch (e) {} if (m) routePush(m); };
    ws.onclose = function () { try { if (window.PirateNative && PirateNative.onDisconnected) PirateNative.onDisconnected(); } catch (e) {} scheduleReconnect(); };
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
  }
  connectWs();

  // app.js boots on "pywebviewready" (same as the phone shim).
  setTimeout(function () {
    try { window.dispatchEvent(new Event("pywebviewready")); }
    catch (e) {
      var evt = document.createEvent("Event");
      evt.initEvent("pywebviewready", true, true);
      window.dispatchEvent(evt);
    }
  }, 60);
})();
