/* =====================================================================================
   STUDY MODE FUSION — REAL-DATA MODULE  (window.SFData)
   -------------------------------------------------------------------------------------
   Blends The Cap's existing CURATED study content into the Books-discovery surface so
   the Books UI (books.js sfCard / coverHtml) can render it with its own card. This file
   OWNS no UI and edits nothing else — it only exposes data producers that return arrays
   of the discovery-item shape books.js already understands:

       { media:"book", src, title, author, year, cover, directUrl?, ext?, ia?, key? }

   Spec rule honoured (Study Mode Fusion Dev Spec §2 + §7): REAL live data only. Nothing
   here fabricates ratings, counts, covers or placeholder records. A missing cover is left
   as "" (the host renders a generated tile — books.js tileFor / sfTile). Every app.js /
   courses.js / exams.js global is feature-detected with typeof and the producer degrades
   to [] rather than throwing.

   Globals REUSED (all optional — guarded):
     app.js    : jget(url)  (worker J-proxy; CORS-safe), EDU_NCERT, subjectBooksFor(subject),
                 subjectTag(subject), studyFocusCtx(), studyCourseSubjects(limit),
                 syllabusSubjects(exam), examById(id).   (STD_BOOKS is read via subjectBooksFor.)
     courses.js: window.STUDY_COURSES  (via studyCourseSubjects).
     exams.js  : window.EXAM_CATALOG   (via studyFocusCtx / examById).

   All network goes through the worker proxy pattern
       jget("https://get.capdeck-node.workers.dev/j?u=" + encodeURIComponent(<target>))
   which is CORS-safe. Results are cached in-memory per session (keyed by query) so the
   rails do not re-fetch on every tab switch.
   ===================================================================================== */
(function () {
  "use strict";
  if (window.SFData && window.SFData._real) return;   // idempotent
  var SFData = (window.SFData = window.SFData || {});
  SFData._real = true;

  var WORKER = "https://get.capdeck-node.workers.dev";
  var OL = "https://openlibrary.org/search.json";
  var OL_COVER = "https://covers.openlibrary.org/b/id/";
  var GUT = "https://gutendex.com/books";
  var NCERT_BASE = "https://ncert.nic.in/textbook/pdf/";   // {code}{NN}.pdf per chapter · {code}dd.zip whole book

  /* ---------- CORS-safe JSON GET through the worker proxy ----------
     We build the pre-wrapped proxy URL ourselves (the task's exact pattern). app.js's
     jget() guards against double-wrapping (it only wraps a URL that does NOT already start
     with the worker origin), so handing it a pre-wrapped URL is safe. Falls back to fetch
     if jget is absent. Never throws to the caller. */
  function jg(target) {
    var proxied = WORKER + "/j?u=" + encodeURIComponent(target);
    try { if (typeof jget === "function") return jget(proxied); } catch (e) {}
    if (typeof fetch === "function") return fetch(proxied).then(function (r) { if (!r || !r.ok) throw 0; return r.json(); });
    return Promise.reject(0);
  }

  /* ---------- in-memory session cache (keyed by query) ---------- */
  var CACHE = {};      // key -> resolved array
  var INFLIGHT = {};   // key -> in-flight promise (dedupes concurrent callers)
  function cached(key, producer) {
    if (CACHE[key]) return Promise.resolve(CACHE[key]);
    if (INFLIGHT[key]) return INFLIGHT[key];
    var p = Promise.resolve().then(producer).then(function (arr) {
      arr = Array.isArray(arr) ? arr : [];
      CACHE[key] = arr; delete INFLIGHT[key]; return arr;
    }).catch(function () { delete INFLIGHT[key]; return []; });
    INFLIGHT[key] = p; return p;
  }
  SFData.clearCache = function () { CACHE = {}; INFLIGHT = {}; };

  /* ---------- shared mappers (mirror books.js item shape exactly) ---------- */
  function olDoc(d) {
    return {
      media: "book", src: "openlibrary", title: d.title, author: (d.author_name || [])[0] || "",
      year: d.first_publish_year || "", key: d.key || "",
      cover: d.cover_i ? (OL_COVER + d.cover_i + "-M.jpg") : "",
      ia: (d.ia || [])[0] || "", ebook_access: d.ebook_access || "",
    };
  }
  function gutItems(j) {
    var out = [];
    ((j && j.results) || []).slice(0, 12).forEach(function (b) {
      var f = b.formats || {};
      var epub = f["application/epub+zip"], moby = f["application/x-mobipocket-ebook"], txt = f["text/plain; charset=utf-8"] || f["text/plain"];
      var url = epub || moby || txt; if (!url) return;
      out.push({
        media: "book", src: "gutenberg", title: b.title,
        author: ((b.authors || [])[0] && b.authors[0].name) || "",
        cover: f["image/jpeg"] || "", directUrl: url, ext: epub ? "epub" : (moby ? "mobi" : "txt"), year: "",
      });
    });
    return out;
  }

  /* ---------- focused-exam helpers (all guarded) ---------- */
  function safeCtx() {
    try { if (typeof studyFocusCtx === "function") { var c = studyFocusCtx(); if (c) return c; } } catch (e) {}
    return { name: "", q: "", tags: [], examId: "", picked: false };
  }
  // Prefer the rich course catalog's subjects; else synthesize from the focused exam's syllabus.
  function focusSubjects() {
    try {
      if (typeof studyCourseSubjects === "function") {
        var cs = studyCourseSubjects(0) || [];
        if (cs.length) return cs.map(function (x) { return x.subject; });
      }
    } catch (e) {}
    try {
      var ctx = safeCtx();
      if (ctx.examId && typeof examById === "function" && typeof syllabusSubjects === "function") {
        var e = examById(ctx.examId);
        if (e) return syllabusSubjects(e) || [];
      }
    } catch (e) {}
    return [];
  }

  /* STD_BOOKS entries are { t:"Title — Author", y:"edition/year" }. Split on the em-dash.
     A few carry "Publisher — Title" (NCERT / Bare Acts) — detect and swap so the cover lookup
     searches the real title, not the publisher. No data is invented; this is display parsing. */
  function parseStdBook(b) {
    var t = String((b && b.t) || "").trim();
    var y = String((b && b.y) || "").trim();
    var title = t, author = "";
    var idx = t.indexOf(" — ");                 // " — " (space em-dash space)
    if (idx < 0) idx = t.indexOf(" - ");             // tolerate hyphen variant
    if (idx > 0) {
      var sepLen = (t.charAt(idx + 1) === "—") ? 3 : 3;
      var left = t.slice(0, idx).trim(), right = t.slice(idx + sepLen).trim();
      if (/^NCERT\b/i.test(left) || /^Bare Acts/i.test(left)) { title = right; author = left; }
      else { title = left; author = right; }
    }
    return { title: title, author: author, year: y };
  }

  // Resolve ONE real Open Library cover per title (no fabricated ratings; cover "" stays if none).
  function resolveCovers(items) {
    return Promise.all(items.map(function (it) {
      if (it.cover || !it.title) return Promise.resolve();
      return jg(OL + "?title=" + encodeURIComponent(it.title) + "&fields=cover_i,author_name&limit=1")
        .then(function (j) {
          var d = (j && j.docs && j.docs[0]) || null;
          if (d && d.cover_i) it.cover = OL_COVER + d.cover_i + "-M.jpg";
          if (!it.author && d && d.author_name && d.author_name[0]) it.author = d.author_name[0];
        })
        .catch(function () {});
    })).then(function () { return items; });
  }

  /* ========================= PUBLIC API ========================= */

  /* examBooks() -> the focused exam's syllabus books from STD_BOOKS (via subjectBooksFor),
     each with a REAL Open Library cover resolved by title. [] when no exam is in focus. */
  SFData.examBooks = function () {
    var ctx = safeCtx();
    var key = "examBooks:" + (ctx.examId || ctx.name || "none");
    return cached(key, function () {
      if (typeof subjectBooksFor !== "function") return [];
      var subs = focusSubjects();
      if (!subs.length) return [];
      var raw = [], seen = {};
      subs.forEach(function (s) {
        var books = [];
        try { books = subjectBooksFor(s) || []; } catch (e) {}
        books.forEach(function (b) {
          var p = parseStdBook(b);
          var k = p.title.toLowerCase();
          if (!p.title || seen[k]) return; seen[k] = 1;
          raw.push({
            media: "book", src: "std-books", title: p.title, author: p.author,
            year: p.year || "", cover: "", subject: s.name || "", exam: ctx.name || "",
          });
        });
      });
      raw = raw.slice(0, 30);
      return resolveCovers(raw).then(function () { return raw; });
    });
  };

  /* ncert() -> official NCERT textbooks from EDU_NCERT (real govt codes).
     directUrl points at the readable chapter-1 PDF ({code}01.pdf, verified application/pdf).
     A single whole-book readable PDF does NOT exist (ncert.nic.in/.../{code}.pdf -> 404), so
     every item is flagged chapters:true and carries the whole-book archive url (zip). The host
     should present chapters (use SFData.ncertChapters(code)) or offer the zip; it must NOT
     claim a single PDF is the full book. ext:"pdf". Covers are "" (NCERT has no cover service
     -> host renders a generated tile). directUrl is the RAW ncert.nic.in URL: the book is pulled
     by NATIVE OkHttp (book_download_direct), not the worker proxy, so the proxy allowlist (which
     excludes ncert.nic.in) does not apply to the actual download. */
  SFData.ncert = function () {
    return cached("ncert", function () {
      if (typeof EDU_NCERT === "undefined" || !Array.isArray(EDU_NCERT)) return [];
      return EDU_NCERT.map(function (b) {
        var code = b.code;
        return {
          media: "book", src: "ncert",
          title: b.title, author: "NCERT", year: "", cover: "",
          directUrl: NCERT_BASE + code + "01.pdf",   // readable: chapter 1 PDF
          ext: "pdf",
          chapters: true,                            // per-chapter only — no single whole-book PDF
          zip: NCERT_BASE + code + "dd.zip",         // whole book = zip of chapter PDFs
          code: code, cls: b.cls, subject: b.subject,
          note: "NCERT · Class " + b.cls + " · " + b.subject,
        };
      });
    });
  };

  /* Build NCERT chapter PDF urls for a code (verified pattern {code}{ps|NN}.pdf).
     The exact chapter count is NOT known without scraping textbook.php, so the host should
     probe (HEAD) and stop on the first 404, or cap at maxN. These URLs follow the live-verified
     pattern — nothing fabricated. */
  SFData.ncertChapters = function (code, maxN) {
    var out = []; maxN = maxN || 20;
    if (!code) return out;
    out.push({ n: "ps", label: "Prelims", url: NCERT_BASE + code + "ps.pdf" });
    for (var i = 1; i <= maxN; i++) { var nn = (i < 10 ? "0" : "") + i; out.push({ n: nn, label: "Chapter " + i, url: NCERT_BASE + code + nn + ".pdf" }); }
    return out;
  };

  /* Optional one-shot live check of the NCERT pattern (cached). Resolves true | null.
     NOTE: the worker J-proxy allowlist does NOT include ncert.nic.in — it answers
     {"error":"host_not_allowed"} — and the WebView cannot fetch the PDF cross-origin. NCERT
     PDFs are fetched by NATIVE OkHttp at download time (book_download_direct), where CORS and
     the proxy allowlist don't apply, so a web-side verify is best-effort only: it returns true
     only if the proxy ever returns real content, else null (unverifiable from the WebView; the
     pattern itself is live-verified out of band — direct GET {code}01.pdf -> 200 application/pdf). */
  SFData.verifyNcert = function () {
    if (SFData._ncertOK !== undefined) return Promise.resolve(SFData._ncertOK);
    if (typeof fetch !== "function") return Promise.resolve((SFData._ncertOK = null));
    var url = WORKER + "/j?u=" + encodeURIComponent(NCERT_BASE + "jemh101.pdf");
    return fetch(url)
      .then(function (r) { return r.ok ? r.json().catch(function () { return { _bin: 1 }; }) : { _err: 1 }; })
      .then(function (j) { SFData._ncertOK = (j && (j.error || j._err)) ? null : true; return SFData._ncertOK; })
      .catch(function () { return (SFData._ncertOK = null); });
  };

  /* regional(langCode) -> popular books in an Indian language via Open Library language=<iso3>.
     Real covers (cover_i). Unknown codes -> []. */
  var REG_LANGS = { hin: 1, ben: 1, tam: 1, tel: 1, mar: 1, kan: 1, mal: 1, guj: 1, pan: 1, ori: 1, asm: 1, urd: 1 };
  SFData.regionalLangs = function () { return Object.keys(REG_LANGS); };
  SFData.regional = function (langCode) {
    var code = String(langCode || "").toLowerCase();
    if (!REG_LANGS[code]) return Promise.resolve([]);
    return cached("regional:" + code, function () {
      return jg(OL + "?q=" + encodeURIComponent("language:" + code) +
        "&sort=rating&limit=24&fields=title,author_name,cover_i,ia,ebook_access,first_publish_year,key")
        .then(function (j) {
          return ((j && j.docs) || []).map(function (d) {
            var it = olDoc(d); it.lang = code; return it;
          }).filter(function (x) { return x.title; });
        });
    });
  };

  /* reference() -> dictionaries / encyclopedias / general-knowledge reference.
     Open Library subject search (covers + metadata) + Project Gutenberg PD (direct epub/txt
     -> instantly downloadable). Merged + de-duped by src|title. */
  SFData.reference = function () {
    return cached("reference", function () {
      var tasks = [];
      ["dictionary", "encyclopedia", "general knowledge"].forEach(function (s) {
        tasks.push(jg(OL + "?q=" + encodeURIComponent("subject:" + s) +
          "&sort=rating&limit=8&fields=title,author_name,cover_i,ia,ebook_access,first_publish_year,key")
          .then(function (j) { return ((j && j.docs) || []).map(olDoc); })
          .catch(function () { return []; }));
      });
      ["dictionary", "encyclopedia"].forEach(function (q) {
        tasks.push(jg(GUT + "?search=" + encodeURIComponent(q))
          .then(function (j) { return gutItems(j); })
          .catch(function () { return []; }));
      });
      return Promise.all(tasks).then(function (rs) {
        var out = [], seen = {};
        rs.forEach(function (arr) {
          (arr || []).forEach(function (it) {
            var k = (it.src || "") + "|" + String(it.title || "").toLowerCase().trim();
            if (!it.title || seen[k]) return; seen[k] = 1; out.push(it);
          });
        });
        return out.slice(0, 40);
      });
    });
  };

  /* subjects() -> the focused exam's REAL subject list (courses.js / exams.js), each mapped to
     a real book-discovery query + its STD_BOOKS syllabus tag. Synchronous (no network): returns
     the array directly so the host can render subject category tiles immediately. [] if no exam. */
  SFData.subjects = function () {
    var ctx = safeCtx();
    var examName = ctx.name || "";
    var subs = focusSubjects();
    var out = [], seen = {};
    subs.forEach(function (s) {
      var name = (s && (s.name || s.key)) || ""; if (!name) return;
      var k = name.toLowerCase(); if (seen[k]) return; seen[k] = 1;
      var tag = ""; try { if (typeof subjectTag === "function") tag = subjectTag(s) || ""; } catch (e) {}
      var query = (name + " " + examName + " textbook").replace(/\s+/g, " ").trim();
      out.push({ key: (s && s.key) || k, name: name, query: query, tag: tag });
    });
    return out;
  };

})();
