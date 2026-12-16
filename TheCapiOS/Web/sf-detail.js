/* =====================================================================================
   STUDY MODE FUSION — BOOK DETAIL sheet.  window.SFDetail.open(item)
   Board panel 7 "Book Detail": large cover + title + author + real description, a row of
   format pills (per-volume for manga), ONE dominant Download action + quiet Read & Save,
   and a single TRUTHFUL progress bar (Finding best copy / Connecting / Downloading NN% /
   Verifying / Ready offline) with the one-time gold verified glint.

   This file is SELF-CONTAINED and OWNED by this agent. It only READS the host contract on
   window.Books and degrades gracefully if any member is missing (feature-detect, never throw):
     Books.beginDownload(item, opts) -> Promise {ok, job}
     Books.onJob(job, cb)            -> cb({phase, pct, name, bookId, err, job})
     Books.mangaVolumes(item)        -> Promise [{vol, chapters:[{id}]}]
     Books.openReaderById(id,name,ext)
     Books.saveToggle(item)          -> bool
     Books.coverHtml(item)           -> cover markup
   Visuals reuse study-fusion.css tokens/materials; the sheet root carries class `sf` so the
   --hs-* tokens (and the ivory/white-edition flip) resolve.  Inline SVG icons only — no emoji.
   ===================================================================================== */
(function () {
  "use strict";
  var Books = window.Books || {};

  /* ---------- tiny helpers (no dependency on books.js internals) ---------- */
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function fn(x) { return typeof x === "function"; }

  /* ---------- inline SVG icons (HARD RULE: never emoji) ---------- */
  var ICON = {
    x: function (s) { return svg(s || 20, '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'); },
    star: function (s) { return svg(s || 15, '<path d="M12 3l2.6 5.6 6 .7-4.4 4.1 1.2 6-5.4-3-5.4 3 1.2-6L3.4 9.3l6-.7z" fill="currentColor"/>'); },
    down: function (s) { return svg(s || 18, '<path d="M12 3v11m0 0l-4-4m4 4l4-4M5 20h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'); },
    read: function (s) { return svg(s || 16, '<path d="M12 6c-2-1.4-4.5-1.6-7-1v12c2.5-.6 5-.4 7 1 2-1.4 4.5-1.6 7-1V5c-2.5-.6-5-.4-7 1zm0 0v13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'); },
    save: function (s) { return svg(s || 16, '<path d="M6 4h12v16l-6-4-6 4z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/>'); },
    saved: function (s) { return svg(s || 16, '<path d="M6 4h12v16l-6-4-6 4z" fill="currentColor"/>'); },
    check: function (s) { return svg(s || 16, '<path d="M5 12l4.5 4.5L19 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'); },
    retry: function (s) { return svg(s || 15, '<path d="M19 12a7 7 0 1 1-2.1-5M19 5v4h-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'); },
    book: function (s) { return svg(s || 40, '<path d="M5 5h9a4 4 0 0 1 4 4v10a3 3 0 0 0-3-3H5z" stroke="currentColor" stroke-width="1.6" fill="none"/>'); }
  };
  function svg(s, inner) { return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' + inner + "</svg>"; }

  /* ---------- offered formats (TRUTHFUL — never fabricate PDF/EPUB/etc.) ---------- */
  var FMT_ORDER = { pdf: 0, epub: 1, mobi: 2, azw3: 3, azw: 4, cbz: 5, cbr: 6, txt: 7, djvu: 8 };
  function fmtsOf(item) {
    var out = [], seen = {};
    function push(ext, size) { ext = String(ext || "").toLowerCase().replace(/^\./, ""); if (!ext || seen[ext]) return; seen[ext] = 1; out.push({ ext: ext, size: size }); }
    var raw = item.formats || item.fmts || item.availableFormats;
    if (Array.isArray(raw)) raw.forEach(function (f) { if (!f) return; if (typeof f === "string") push(f); else push(f.ext || f.format || f.type, f.size || f.bytes); });
    else if (raw && typeof raw === "object") Object.keys(raw).forEach(function (k) { var v = raw[k]; push(k, v && (v.size || v.bytes)); });
    if (!out.length && item.ext) push(item.ext);
    out.sort(function (a, b) { var x = FMT_ORDER[a.ext], y = FMT_ORDER[b.ext]; return (x == null ? 99 : x) - (y == null ? 99 : y); });
    return out;
  }
  function fmtSize(n) { n = Number(n); if (!n || n < 0) return ""; if (n < 1024) return n + " B"; var u = ["KB", "MB", "GB"], i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1); return (n < 10 ? n.toFixed(1) : Math.round(n)) + " " + u[i]; }

  /* ---------- cover ---------- */
  function coverMarkup(item) {
    try { if (fn(Books.coverHtml)) return Books.coverHtml(item); } catch (e) {}
    if (item.cover) return '<img src="' + esc(item.cover) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="">';
    return '<div class="sf-tile" style="background:linear-gradient(150deg,#2b2140,#4a2f6b)"><div class="sf-tile-t">' + esc(String(item.title || "").slice(0, 60)) + "</div>" + (item.author ? '<div class="sf-tile-a">' + esc(item.author) + "</div>" : "") + "</div>";
  }

  /* ---------- host bridges (all optional) ---------- */
  function hostBegin(item, opts) { if (!fn(Books.beginDownload)) return Promise.resolve(null); try { return Promise.resolve(Books.beginDownload(item, opts || {})); } catch (e) { return Promise.resolve(null); } }
  function hostReader(id, name, ext) { try { if (fn(Books.openReaderById)) { Books.openReaderById(id, name, ext); return true; } } catch (e) {} return false; }
  function hostSave(item) { try { if (fn(Books.saveToggle)) return !!Books.saveToggle(item); } catch (e) {} return null; }

  /* ========================= open ========================= */
  function open(item) {
    if (!item || typeof item !== "object") return;
    var isManga = item.media === "manga";
    var owned = item._owned || null;
    var lastFocus = document.activeElement;

    var scrim = el("div", "sfd-scrim sf");                // carries .sf so --hs-* tokens resolve
    scrim.setAttribute("role", "dialog");
    scrim.setAttribute("aria-modal", "true");
    scrim.setAttribute("aria-label", (item.title ? item.title + " — details" : "Book details"));

    var sheet = el("div", "sfd-sheet hs-stone");
    sheet.setAttribute("tabindex", "-1");

    // sub-line: real metadata only (format list / language / year), never invented
    var fmts = isManga ? [] : fmtsOf(item);
    var subBits = [];
    if (item.year) subBits.push(esc(item.year));
    if (item.lang) subBits.push(esc(String(item.lang).toUpperCase()));
    if (!isManga && fmts.length) subBits.push(fmts.map(function (f) { return f.ext.toUpperCase(); }).join(" · "));
    if (item.edition) subBits.push(esc(item.edition));

    var ratingHtml = "";
    if (item.rating != null && item.rating !== "") {
      ratingHtml = '<div class="sfd-rating">' + ICON.star(15) + "<span>" + esc(item.rating) + "</span>" +
        (item.ratingCount ? '<span class="sfd-rcount">(' + esc(item.ratingCount) + ")</span>" : "") + "</div>";
    }
    var tagsHtml = "";
    if (Array.isArray(item.tags) && item.tags.length) {
      tagsHtml = '<div class="sfd-tags">' + item.tags.slice(0, 4).map(function (t) { return '<span class="sfd-tag">' + esc(t) + "</span>"; }).join("") + "</div>";
    }

    sheet.innerHTML =
      '<div class="sfd-grip"></div>' +
      '<button class="sfd-x" aria-label="Close">' + ICON.x(20) + "</button>" +
      '<div class="sfd-scroll">' +
        '<div class="sfd-hero">' +
          '<div class="sfd-cover hs-card"><div class="sfd-cover-frame">' + coverMarkup(item) + "</div></div>" +
          '<div class="sfd-meta">' +
            '<h2 class="sfd-title">' + esc(item.title || "Untitled") + "</h2>" +
            (item.author ? '<div class="sfd-author">' + esc(item.author) + "</div>" : "") +
            (subBits.length ? '<div class="sfd-sub">' + subBits.join(" &middot; ") + "</div>" : "") +
            ratingHtml + tagsHtml +
          "</div>" +
        "</div>" +
        '<hr class="hs-engraved sfd-rule">' +
        (item.desc ? '<div class="sfd-desc sfd-clamp"><div class="sfd-sec-h">About this book</div><div class="sfd-desc-body">' + esc(item.desc) + "</div></div>" : "") +
        '<div class="sfd-fmts-host"></div>' +
        '<div class="sfd-actions"></div>' +
        '<div class="sfd-prog" hidden>' +
          '<div class="sfd-prog-bar"><div class="sfd-prog-fill"></div></div>' +
          '<div class="sfd-prog-row"><span class="sfd-prog-label"><span class="sfd-check">' + ICON.check(16) + "</span><span class=\"sfd-prog-text\">Starting&hellip;</span></span>" +
            '<button class="sfd-prog-retry">' + ICON.retry(15) + "Retry</button></div>" +
        "</div>" +
        '<div class="sfd-readnow"></div>' +
      "</div>";

    scrim.appendChild(sheet);
    document.body.appendChild(scrim);
    requestAnimationFrame(function () { scrim.classList.add("show"); });
    try { sheet.focus(); } catch (e) {}

    // "Read more" for long descriptions
    var descEl = sheet.querySelector(".sfd-desc");
    if (descEl) requestAnimationFrame(function () {
      var body = descEl.querySelector(".sfd-desc-body");
      if (body && body.scrollHeight - body.clientHeight > 4) {
        var mb = el("button", "sfd-more-btn", "Read more");
        descEl.appendChild(mb);
        mb.onclick = function () { var open = descEl.classList.toggle("sfd-clamp") === false; mb.textContent = open ? "Show less" : "Read more"; };
        descEl.classList.add("sfd-clamp");
      }
    });

    /* ----- progress machinery (shared by book + manga) ----- */
    var progWrap = sheet.querySelector(".sfd-prog");
    var bar = sheet.querySelector(".sfd-prog-bar");
    var fill = sheet.querySelector(".sfd-prog-fill");
    var label = sheet.querySelector(".sfd-prog-text");
    var retryBtn = sheet.querySelector(".sfd-prog-retry");
    var readnow = sheet.querySelector(".sfd-readnow");
    var actions = sheet.querySelector(".sfd-actions");
    var busy = false, completedBookId = null, lastReq = null, volButtons = [];

    function setBar(pct, indet) {
      bar.classList.toggle("sfd-indet", !!indet);
      bar.classList.remove("sfd-err");
      if (!indet) fill.style.width = Math.max(0, Math.min(100, pct)) + "%";
    }
    function enterProgress() {
      busy = true;
      progWrap.hidden = false;
      progWrap.classList.remove("sfd-done", "sfd-err");
      bar.classList.remove("is-verified", "sfd-err");
      retryBtn.style.display = "";
      if (actions) actions.style.display = "none";
      volButtons.forEach(function (b) { b.disabled = true; });
      setBar(0, true); label.textContent = "Starting…";
    }
    function onPhase(p, item) {
      if (!p) return;
      switch (p.phase) {
        case "searching": setBar(0, true); label.textContent = "Finding best copy…"; break;
        case "racing": setBar(0, true); label.textContent = "Connecting…"; break;
        case "downloading": { var pct = Math.max(0, Math.min(99, Math.round(p.pct || 0))); setBar(pct, false); label.textContent = "Downloading " + pct + "%"; break; }
        case "verifying": setBar(99, false); label.textContent = "Verifying…"; break;   // never 100 before done
        case "done": finishDone(p, item); break;
        case "error": finishError(p && p.err); break;
      }
    }
    function finishDone(p, item) {
      busy = false;
      setBar(100, false);
      label.textContent = "Ready offline";
      progWrap.classList.add("sfd-done");
      bar.classList.remove("is-verified"); void bar.offsetWidth; bar.classList.add("is-verified");   // one-time gold glint (spec §5)
      completedBookId = p && p.bookId || null;
      buildReadNow(item);
      enableReadButton();
      // Deliberately NO Books.flyToLibrary / Books.celebrate here: the host fly removes this
      // sheet's scrim and destroys the in-sheet verified "Ready offline" + "Read now" state that
      // IS our spec §5 destination. This sheet keeps its own completion — nothing else fires.
    }
    function finishError(err) {
      busy = false;
      bar.classList.add("sfd-err"); bar.classList.remove("sfd-indet");
      progWrap.classList.add("sfd-err");
      label.textContent = err ? String(err) : "Download failed";
      volButtons.forEach(function (b) { b.disabled = false; });
    }
    function buildReadNow(item) {
      readnow.innerHTML = "";
      if (!completedBookId && !owned) return;
      var b = el("button", "sfd-dl hs-gold-rim", ICON.read(17) + "<span>Read now</span>");
      b.onclick = function () { doRead(item); };
      readnow.appendChild(b);
    }
    retryBtn.onclick = function () { if (lastReq) { progWrap.classList.remove("sfd-err"); run(lastReq.item, lastReq.opts); } };

    function run(item, opts) {
      if (busy) return;
      lastReq = { item: item, opts: opts };
      enterProgress();
      hostBegin(item, opts).then(function (res) {
        if (!res || res.ok === false || !res.job) { finishError(res && res.err); return; }
        if (fn(Books.onJob)) Books.onJob(res.job, function (p) { onPhase(p, item); });
        else { label.textContent = "Downloading…"; }   // no event stream available; honest neutral state
      }, function () { finishError(); });
    }

    /* ----- Read / Save ----- */
    var readBtn, saveBtn;
    function doRead(item) {
      var id = completedBookId || (owned && owned.id);
      if (!id) return;
      var ext = item.ext || (owned && owned.ext) || "";
      if (!hostReader(id, item.title, ext)) label.textContent = "Reader unavailable";
    }
    function enableReadButton() { if (readBtn) { readBtn.disabled = !(completedBookId || owned); } }

    /* ----- actions: ONE dominant Download (+ manga per-volume), quiet Read & Save ----- */
    function buildActions() {
      actions.innerHTML = "";
      var secWrap = el("div", "sfd-secondary");
      readBtn = el("button", "sfd-sec-btn", ICON.read(16) + "<span>Read</span>");
      readBtn.disabled = !owned;
      readBtn.onclick = function () { doRead(item); };
      var savedState = null;
      var initSaved = false;
      try { initSaved = !!(window.Books && fn(Books.wishState) && Books.wishState(item)); } catch (e) {}
      saveBtn = el("button", "sfd-sec-btn" + (initSaved ? " on" : ""), (initSaved ? ICON.saved(16) : ICON.save(16)) + '<span class="sfd-save-l">' + (initSaved ? "In your list" : "Want to read") + "</span>");
      saveBtn.setAttribute("aria-pressed", initSaved ? "true" : "false");
      saveBtn.onclick = function () {
        var r = hostSave(item);                  // Books.saveToggle → Want-to-read wishlist
        if (r === null) return;                  // host didn't handle it — leave state untouched
        savedState = r;
        saveBtn.classList.toggle("on", !!r);
        saveBtn.setAttribute("aria-pressed", r ? "true" : "false");
        saveBtn.querySelector(".sfd-save-l").textContent = r ? "In your list" : "Want to read";
        saveBtn.firstChild.outerHTML = r ? ICON.saved(16) : ICON.save(16);
      };

      if (isManga) {
        var all = el("button", "sfd-dl hs-gold-rim", ICON.down(18) + "<span>Download all (English)</span>");
        all.onclick = function () { run(item, { chapterIds: [], volumeName: "", lang: item.lang || "en", ext: "cbz" }); };
        actions.appendChild(all);
      } else if (item.chapters) {
        /* NCERT: there is NO single whole-book PDF (ncert.nic.in publishes per-chapter PDFs only).
           Downloading is done per-chapter from the Chapters list above — so we deliberately do not
           render a single "Download" button that would fetch chapter 1 and mislabel it as the book
           (spec §7: represent editions accurately, never silently substitute). */
      } else {
        var dl = el("button", "sfd-dl hs-gold-rim", ICON.down(18) + "<span>Download</span>");
        dl.onclick = function () { run(item, chosenOpts()); };
        actions.appendChild(dl);
      }
      secWrap.appendChild(readBtn); secWrap.appendChild(saveBtn);
      actions.appendChild(secWrap);
    }

    /* ----- format pills (books) / volume list (manga) ----- */
    var fmtHost = sheet.querySelector(".sfd-fmts-host");
    var chosenFmt = fmts.length ? fmts[0].ext : null;
    function chosenOpts() { var o = {}; if (chosenFmt) { o.ext = chosenFmt; o.formats = [chosenFmt]; } return o; }

    function buildFormats() {
      if (isManga) { buildVolumes(); return; }
      if (item.chapters) { buildChapters(); return; }   // NCERT: per-chapter PDFs, no whole-book PDF
      if (!fmts.length) {
        fmtHost.innerHTML = '<div class="sfd-fmts-wrap"><div class="sfd-sec-h">Format</div><div class="sfd-fmts-note">Best available format is fetched automatically.</div></div>';
        return;
      }
      var wrap = el("div", "sfd-fmts-wrap");
      wrap.innerHTML = '<div class="sfd-sec-h">Format</div>';
      var row = el("div", "sfd-fmts");
      fmts.forEach(function (f, i) {
        var p = el("button", "sfd-pill" + (i === 0 ? " on" : ""), f.ext.toUpperCase() + (f.size ? '<span class="sfd-pill-sz">' + esc(fmtSize(f.size)) + "</span>" : ""));
        p.setAttribute("aria-pressed", i === 0 ? "true" : "false");
        p.onclick = function () {
          if (busy) return;
          chosenFmt = f.ext;
          Array.prototype.forEach.call(row.children, function (c) { c.classList.remove("on"); c.setAttribute("aria-pressed", "false"); });
          p.classList.add("on"); p.setAttribute("aria-pressed", "true");
        };
        row.appendChild(p);
      });
      wrap.appendChild(row); fmtHost.appendChild(wrap);
    }

    function buildVolumes() {
      if (!fn(Books.mangaVolumes)) return;
      var wrap = el("div", "sfd-fmts-wrap");
      wrap.innerHTML = '<div class="sfd-sec-h">Volumes</div><div class="sfd-vols"><div class="sfd-fmts-note">Loading volumes…</div></div>';
      fmtHost.appendChild(wrap);
      var list = wrap.querySelector(".sfd-vols");
      Promise.resolve(Books.mangaVolumes(item)).then(function (vols) {
        list.innerHTML = "";
        vols = vols || [];
        if (!vols.length) { list.innerHTML = '<div class="sfd-fmts-note">No English chapters found.</div>'; return; }
        // Long or volume-less series (One Piece 1190+ chapters): chunked per-chapter list with jump + order toggle.
        var total = 0, hasNamed = false;
        vols.forEach(function (v) { total += (v.chapters || []).length; if (v.vol && v.vol !== "none" && v.vol !== "null") hasNamed = true; });
        if (fn(Books.chapterList) && (total > 200 || !hasNamed)) {
          Books.chapterList(list, item, vols, item._chMeta, function (ids, name, b) {
            volButtons.push(b);
            run(item, { chapterIds: ids, volumeName: name, lang: item.lang || "en", ext: "cbz" });
          });
          return;
        }
        vols.forEach(function (v) {
          var ids = ((v.chapters || []).map(function (c) { return c && c.id; })).filter(Boolean);
          if (!ids.length) return;
          var named = v.vol && v.vol !== "none" && v.vol !== "null";
          var row = el("div", "sfd-vol");
          row.innerHTML = '<div class="sfd-vol-label">' + (named ? "Volume " + esc(v.vol) : "Chapters") + '<div class="sfd-vol-sub">' + ids.length + " chapter" + (ids.length > 1 ? "s" : "") + "</div></div>";
          var b = el("button", "sfd-vol-dl", ICON.down(16));
          b.setAttribute("aria-label", "Download " + (named ? "Volume " + v.vol : "chapters"));
          b.onclick = function () { run(item, { chapterIds: ids, volumeName: named ? "Vol " + v.vol : "", lang: item.lang || "en", ext: "cbz" }); };
          volButtons.push(b);
          row.appendChild(b); list.appendChild(row);
        });
        if (!list.children.length) list.innerHTML = '<div class="sfd-fmts-note">No downloadable chapters found.</div>';
      }, function () { list.innerHTML = '<div class="sfd-fmts-note">Couldn\'t load volumes.</div>'; });
    }

    /* ----- NCERT chapter list (honest whole-book handling) -----
       NCERT publishes per-chapter PDFs ({code}{NN}.pdf) and a whole-book .zip, but NO single
       readable whole-book PDF. SFData.ncertChapters(code) builds the real per-chapter URLs. Each
       row downloads one chapter through the SAME truthful progress machinery (run → Books.begin-
       Download on a per-chapter directUrl item), so a chapter reads correctly in the viewer and is
       never mislabeled as the full book. The exact chapter count isn't known from the WebView, so
       we cap sanely and warn that higher-numbered chapters may not exist for every book. */
    function buildChapters() {
      var SFD = window.SFData;
      var canList = SFD && fn(SFD.ncertChapters) && item.code;
      var wrap = el("div", "sfd-fmts-wrap");
      if (!canList) {
        // No chapter builder available — be truthful: only chapter 1 would be fetched.
        wrap.innerHTML = '<div class="sfd-sec-h">Chapters</div>' +
          '<div class="sfd-fmts-note">This NCERT title is published as separate chapter PDFs; a single whole-book PDF isn’t available. Only the first chapter can be fetched here.</div>';
        if (!item.directUrl) { fmtHost.appendChild(wrap); return; }
        var one = el("button", "sfd-dl hs-gold-rim", ICON.down(18) + "<span>Download Chapter 1</span>");
        one.onclick = function () { run({ media: "book", title: item.title + " — Chapter 1", author: item.author || "NCERT", directUrl: item.directUrl, ext: "pdf", cover: item.cover || "" }, { ext: "pdf", formats: ["pdf"] }); };
        wrap.appendChild(one);
        fmtHost.appendChild(wrap);
        return;
      }
      var chs = [];
      try { chs = SFD.ncertChapters(item.code, 14) || []; } catch (e) { chs = []; }
      if (!chs.length) { wrap.innerHTML = '<div class="sfd-sec-h">Chapters</div><div class="sfd-fmts-note">No chapters available.</div>'; fmtHost.appendChild(wrap); return; }
      wrap.innerHTML = '<div class="sfd-sec-h">Chapters</div>';
      var list = el("div", "sfd-vols");
      chs.forEach(function (c) {
        if (!c || !c.url) return;
        var row = el("div", "sfd-vol");
        row.innerHTML = '<div class="sfd-vol-label">' + esc(c.label || ("Chapter " + c.n)) + "</div>";
        var b = el("button", "sfd-vol-dl", ICON.down(18));
        b.setAttribute("aria-label", "Download " + (c.label || ("Chapter " + c.n)));
        b.onclick = function () {
          run({ media: "book", title: item.title + " — " + (c.label || ("Chapter " + c.n)), author: item.author || "NCERT", directUrl: c.url, ext: "pdf", cover: item.cover || "" }, { ext: "pdf", formats: ["pdf"] });
        };
        volButtons.push(b);            // disabled during a download, re-enabled on error (shared machinery)
        row.appendChild(b); list.appendChild(row);
      });
      wrap.appendChild(list);
      wrap.appendChild(el("div", "sfd-fmts-note sfd-chap-note", "Each chapter is a separate NCERT PDF. Higher-numbered chapters may not exist for every book."));
      fmtHost.appendChild(wrap);
    }

    buildFormats();
    buildActions();

    /* ----- close / focus trap ----- */
    function close() {
      scrim.classList.remove("show");
      document.removeEventListener("keydown", onKey, true);
      setTimeout(function () { try { scrim.remove(); } catch (e) {} try { if (lastFocus && lastFocus.focus) lastFocus.focus(); } catch (e) {} }, 320);
    }
    function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); close(); } }
    sheet.querySelector(".sfd-x").onclick = close;
    scrim.addEventListener("click", function (e) { if (e.target === scrim) close(); });
    document.addEventListener("keydown", onKey, true);

    return { close: close, el: scrim };
  }

  window.SFDetail = { open: open, _fmtsOf: fmtsOf };
})();
