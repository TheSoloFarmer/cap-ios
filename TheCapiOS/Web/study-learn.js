/* =====================================================================================
   STUDY > LEARN  (global, topic-first)
   - Search ANY topic (courses + lectures), no exam seed bias.
   - Pick a region/country + an exam or a university subject or a skill, and BUILD A COURSE: the topic outline is
     searched on YouTube (native engine), the best lesson per topic is chosen (length, views, level, language) and the
     result is saved as a course with progress, Continue and resume (same course view as playlists).
   - Free of any region default: "World" is the default. Indian exams live in the optional India region (legacy tabs).
   Globals used from app.js: $, esc, toast, tubeListAsync, tubeVidId, studyOpenCourse, studyPlayLessons, _anKV, _anKVset,
   _fmtDur, track, iconBack. Nothing here runs unless the Learn tab is open.
   ===================================================================================== */
(function () {
  "use strict";
  var REGIONS = [
    ["world", "World"], ["us", "United States"], ["uk", "United Kingdom"], ["ca", "Canada"], ["au", "Australia"],
    ["eu", "Europe"], ["in", "India"], ["other", "Other"]
  ];
  // [id, name, regions(all = every region), category, topics[]]
  var CATALOG = [
    ["sat", "SAT", ["us", "world"], "Admissions", ["Reading comprehension", "Grammar and writing conventions", "Linear equations", "Advanced math functions", "Problem solving and data analysis", "Geometry and trigonometry", "SAT practice test walkthrough"]],
    ["act", "ACT", ["us"], "Admissions", ["English grammar and usage", "Pre-algebra and algebra", "Geometry and trigonometry", "Reading strategies", "Science reasoning", "ACT practice test walkthrough"]],
    ["ap-calc", "AP Calculus AB/BC", ["us"], "AP", ["Limits and continuity", "Derivatives", "Applications of derivatives", "Integrals", "Applications of integrals", "Differential equations", "Series (BC)"]],
    ["ap-bio", "AP Biology", ["us"], "AP", ["Chemistry of life", "Cell structure and function", "Cellular energetics", "Heredity", "Gene expression", "Natural selection", "Ecology"]],
    ["ap-phys", "AP Physics 1", ["us"], "AP", ["Kinematics", "Forces and Newton's laws", "Work energy power", "Momentum", "Rotation", "Oscillations", "Electric charge and fields"]],
    ["ap-hist", "AP US History", ["us"], "AP", ["Colonial America", "Revolution and early republic", "Civil War and Reconstruction", "Gilded Age", "Great Depression and WWII", "Cold War", "Modern America"]],
    ["gre", "GRE", ["us", "world"], "Graduate", ["Verbal reasoning", "Vocabulary", "Quantitative arithmetic and algebra", "Geometry and data analysis", "Analytical writing"]],
    ["gmat", "GMAT", ["us", "world"], "Graduate", ["Data sufficiency", "Problem solving", "Critical reasoning", "Reading comprehension", "Integrated reasoning"]],
    ["lsat", "LSAT", ["us", "ca"], "Graduate", ["Logical reasoning", "Logic games", "Reading comprehension"]],
    ["mcat", "MCAT", ["us", "ca"], "Medical", ["Biochemistry", "General chemistry", "Organic chemistry", "Physics", "Psychology and sociology", "CARS strategies"]],
    ["usmle1", "USMLE Step 1", ["us"], "Medical", ["Pathology", "Physiology", "Pharmacology", "Microbiology", "Biochemistry", "Immunology", "Anatomy"]],
    ["nclex", "NCLEX-RN", ["us"], "Medical", ["Fundamentals of nursing", "Pharmacology", "Medical-surgical nursing", "Maternal and pediatric nursing", "Mental health nursing", "Prioritization and delegation"]],
    ["cpa", "CPA Exam", ["us"], "Professional", ["Financial accounting and reporting", "Auditing and attestation", "Regulation", "Business analysis and reporting"]],
    ["cfa1", "CFA Level 1", ["world", "us", "uk"], "Professional", ["Ethics and professional standards", "Quantitative methods", "Economics", "Financial statement analysis", "Corporate issuers", "Equity", "Fixed income", "Derivatives", "Portfolio management"]],
    ["gcse-maths", "GCSE Maths", ["uk"], "School", ["Number and fractions", "Algebra", "Ratio and proportion", "Geometry and measures", "Probability", "Statistics"]],
    ["alevel-maths", "A-Level Maths", ["uk"], "School", ["Algebra and functions", "Coordinate geometry", "Sequences and series", "Trigonometry", "Differentiation", "Integration", "Mechanics", "Statistics"]],
    ["alevel-phys", "A-Level Physics", ["uk"], "School", ["Mechanics", "Waves", "Electricity", "Fields", "Nuclear physics", "Thermal physics"]],
    ["ucat", "UCAT / medical school entry", ["uk", "au"], "Admissions", ["Verbal reasoning", "Decision making", "Quantitative reasoning", "Situational judgement"]],
    ["ielts", "IELTS", ["world", "uk", "au", "ca", "eu", "other"], "Language tests", ["Listening strategies", "Academic reading", "Writing task 1", "Writing task 2", "Speaking part 1 2 3", "IELTS vocabulary"]],
    ["toefl", "TOEFL iBT", ["world", "us", "eu", "other"], "Language tests", ["Reading", "Listening", "Speaking", "Writing", "TOEFL vocabulary"]],
    ["ib-math", "IB Mathematics", ["world", "eu", "uk", "other"], "School", ["Number and algebra", "Functions", "Geometry and trigonometry", "Statistics and probability", "Calculus"]],
    ["pmp", "PMP", ["world", "us", "uk", "ca", "au", "eu", "other"], "Professional", ["Project management fundamentals", "Agile and hybrid", "Risk management", "Stakeholder management", "Cost and schedule", "PMP practice questions"]],
    ["aws-clf", "AWS Cloud Practitioner", ["world", "us", "uk", "ca", "au", "eu", "other"], "Cloud", ["Cloud concepts", "AWS core services", "Security and compliance", "Pricing and support", "Practice exam"]],
    ["aws-saa", "AWS Solutions Architect Associate", ["world", "us", "uk", "ca", "au", "eu", "other"], "Cloud", ["IAM and security", "EC2 and storage", "VPC networking", "Databases", "Serverless", "High availability", "Cost optimization"]],
    ["az900", "Microsoft Azure Fundamentals AZ-900", ["world", "us", "uk", "ca", "au", "eu", "other"], "Cloud", ["Cloud concepts", "Azure architecture", "Azure services", "Identity and security", "Governance and pricing"]],
    ["comptia", "CompTIA Security+", ["world", "us", "uk", "ca", "au", "eu", "other"], "Cloud", ["Threats and attacks", "Architecture and design", "Implementation", "Operations and incident response", "Governance and risk"]]
  ];
  // University subjects and skills are global (no region tie).
  var SUBJECTS = [
    ["Mathematics", ["Calculus 1", "Calculus 2", "Calculus 3 multivariable", "Linear algebra", "Differential equations", "Statistics and probability", "Discrete mathematics", "Real analysis"]],
    ["Computer science", ["Intro to programming", "Data structures and algorithms", "Operating systems", "Computer networks", "Databases", "Machine learning", "Computer architecture", "Cybersecurity basics"]],
    ["Physics", ["Classical mechanics", "Electricity and magnetism", "Thermodynamics", "Quantum mechanics", "Optics", "Relativity"]],
    ["Chemistry", ["General chemistry", "Organic chemistry", "Physical chemistry", "Biochemistry", "Analytical chemistry"]],
    ["Biology and medicine", ["Cell biology", "Genetics", "Human anatomy", "Physiology", "Microbiology", "Neuroscience"]],
    ["Economics and business", ["Microeconomics", "Macroeconomics", "Financial accounting", "Corporate finance", "Marketing", "Entrepreneurship"]],
    ["Humanities and social science", ["Psychology", "Philosophy", "World history", "Sociology", "Political science", "Academic writing"]],
    ["Engineering", ["Statics and dynamics", "Circuits", "Thermodynamics for engineers", "Control systems", "Signals and systems", "Materials science"]],
    ["Coding and data", ["Python", "JavaScript", "SQL", "Web development", "Data science with Python", "Excel and spreadsheets", "Git and GitHub"]],
    ["Languages", ["English speaking", "Spanish", "French", "German", "Japanese", "Mandarin Chinese", "Arabic", "Portuguese"]],
    ["Creative and life skills", ["Guitar", "Piano", "Drawing", "Photography", "Public speaking", "Personal finance", "Time management and study skills"]]
  ];
  var LEVELS = [["beginner", "Beginner", "for beginners"], ["mid", "Some background", ""], ["advanced", "Advanced", "advanced"]];
  var LANGS = [["en", "English", ""], ["es", "Spanish", "en espanol"], ["fr", "French", "en francais"], ["de", "German", "auf deutsch"], ["pt", "Portuguese", "em portugues"], ["hi", "Hindi", "in hindi"], ["ar", "Arabic", "بالعربية"], ["zh", "Chinese", "中文"], ["ja", "Japanese", "日本語"]];

  function kvGet(k, d) { try { return _anKV(k, d); } catch (e) { return d; } }
  function kvSet(k, v) { try { _anKVset(k, v); } catch (e) {} }
  function prefs() { var p = kvGet("study_prefs", null) || {}; return { region: p.region || "world", level: p.level || "mid", lang: p.lang || "en", hours: p.hours || 1 }; }
  function savePrefs(p) { kvSet("study_prefs", p); }
  function courses() { var c = kvGet("study_courses", []); return Array.isArray(c) ? c : []; }
  function saveCourses(c) { kvSet("study_courses", c.slice(0, 60)); }

  function qWords(level, lang) {
    var l = LEVELS.filter(function (x) { return x[0] === level; })[0], g = LANGS.filter(function (x) { return x[0] === lang; })[0];
    return ((l && l[2]) ? " " + l[2] : "") + ((g && g[2]) ? " " + g[2] : "");
  }
  function relevantExams(region) { return CATALOG.filter(function (e) { return region === "world" ? true : e[2].indexOf(region) >= 0 || e[2].indexOf("world") >= 0; }); }

  // ---------- lesson selection: the "course brain" (rule based, free) ----------
  function scoreVideo(v, topicWords, ctxRe) {
    var d = v.duration || 0, s = 0;
    if (d >= 480 && d <= 5400) s += 3; else if (d > 5400 && d <= 14400) s += 2; else if (d >= 180) s += 0.5; else s -= 3;   // lessons, not shorts or 6 h livestreams
    var views = v.views || 0; s += Math.min(3, Math.log10(Math.max(10, views)) - 2);                                            // popularity, damped
    if (v.live) s -= 4;
    var hay = ((v.name || "") + " " + (v.uploader || "")).toLowerCase();
    var hit = 0; topicWords.forEach(function (w) { if (w.length > 2 && hay.indexOf(w) >= 0) hit++; }); s += Math.min(3, hit);   // actually about the topic
    if (ctxRe) s += ctxRe.test((v.name || "") + " " + (v.uploader || "")) ? 3 : -2;   // WHOLE-WORD exam/course name: "SAT" must not match "CSAT"
    if (/lecture|lesson|tutorial|course|explained|full|class/.test(hay)) s += 1;
    if (/reaction|trailer|shorts|#shorts|meme|compilation/.test(hay)) s -= 3;
    return s;
  }
  async function pickForTopic(topic, ctxName, extra) {
    var q = topic + (ctxName ? " " + ctxName : "") + " lecture" + extra;
    var r = await tubeListAsync("tube_search", { q: q, filter: "videos" });
    if (!r || !r.ok) { await new Promise(function (x) { setTimeout(x, 800); }); r = await tubeListAsync("tube_search", { q: q, filter: "videos" }); }   // one retry: a first DNS/network blip must not empty a topic
    var items = ((r && r.items) || []).filter(function (v) { return v.kind === "video"; });
    var words = (topic + " " + (ctxName || "")).toLowerCase().split(/[^a-z0-9]+/);
    var cw = (ctxName || "").trim().split(/\s+/)[0] || "", ctxRe = cw.length >= 3 && /^[a-z0-9]+$/i.test(cw) ? new RegExp("(^|[^a-z0-9])" + cw.replace(/[^a-z0-9]/gi, "") + "([^a-z0-9]|$)", "i") : null;
    items.sort(function (a, b) { return scoreVideo(b, words, ctxRe) - scoreVideo(a, words, ctxRe); });
    return items.slice(0, 2);
  }
  // Build a course from an outline. Topics are searched 3 at a time; the best lesson (and a second one if the first is short) per topic.
  async function buildCourse(title, ctxName, topics, onProgress) {
    var p = prefs(), extra = qWords(p.level, p.lang), lessons = [], seen = {}, done = 0;
    var queue = topics.slice();
    async function worker() {
      while (queue.length) {
        var t = queue.shift(), idx = topics.indexOf(t), picks = [];
        try { picks = await pickForTopic(t, ctxName, extra); } catch (e) {}
        var take = [];
        if (picks[0]) take.push(picks[0]);
        if (picks[1] && (picks[0].duration || 0) < 1500) take.push(picks[1]);   // short first pick: add a second lesson on the same topic
        take.forEach(function (v, j) { var id = tubeVidId(v.url); if (seen[id]) return; seen[id] = 1;
          lessons.push({ id: id, name: v.name || t, dur: v.duration || 0, thumb: v.thumb || "", by: v.uploader || "", topic: t, ord: idx * 10 + j }); });
        done++; if (onProgress) onProgress(done, topics.length);
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    lessons.sort(function (a, b) { return a.ord - b.ord; });
    return { id: "c_" + Date.now().toString(36), title: title, ctx: ctxName || "", lessons: lessons, created: Date.now(), level: p.level, lang: p.lang };
  }

  // ---------- UI ----------
  function chips(arr, cur, attr) { return arr.map(function (x) { return '<button class="lrn-chip' + (x[0] === cur ? " on" : "") + '" data-' + attr + '="' + esc(x[0]) + '">' + esc(x[1]) + "</button>"; }).join(""); }
  function totalSec(ls) { return ls.reduce(function (a, l) { return a + (l.dur || 0); }, 0); }

  function render(body) {
    var p = prefs(), my = courses();
    var exams = relevantExams(p.region), cats = {};
    exams.forEach(function (e) { (cats[e[3]] = cats[e[3]] || []).push(e); });
    var h = '<div class="lrn">';
    h += '<div class="lrn-q"><input id="lrnQ" type="search" placeholder="Learn anything: topic, exam, skill…" autocomplete="off"><button class="btn primary" id="lrnGo">Search</button></div>';
    h += '<div class="lrn-row"><span class="lrn-lab">Region</span><div class="lrn-chips">' + chips(REGIONS, p.region, "region") + "</div></div>";
    h += '<div class="lrn-row"><span class="lrn-lab">Level</span><div class="lrn-chips">' + chips(LEVELS.map(function (x) { return [x[0], x[1]]; }), p.level, "level") + "</div></div>";
    h += '<div class="lrn-row"><span class="lrn-lab">Language</span><div class="lrn-chips">' + chips(LANGS.map(function (x) { return [x[0], x[1]]; }), p.lang, "lang") + "</div></div>";
    if (my.length) {
      h += '<div class="lrn-sec">My courses</div><div class="lrn-courses" id="lrnMy">';
      my.forEach(function (c, i) { h += '<button class="lrn-course" data-open="' + i + '"><b>' + esc(c.title) + "</b><small>" + c.lessons.length + " lessons · " + _fmtDur(totalSec(c.lessons)) + '</small><span class="lrn-prog"><i data-cp="' + i + '"></i></span></button>'; });
      h += "</div>";
    }
    h += '<div id="lrnResults"></div>';
    Object.keys(cats).forEach(function (cat) {
      h += '<div class="lrn-sec">' + esc(cat) + '</div><div class="lrn-chips">' + cats[cat].map(function (e) { return '<button class="lrn-chip big" data-exam="' + esc(e[0]) + '">' + esc(e[1]) + "</button>"; }).join("") + "</div>";
    });
    h += '<div class="lrn-sec">University subjects and skills</div>';
    SUBJECTS.forEach(function (s, si) { h += '<details class="lrn-sub"><summary>' + esc(s[0]) + '</summary><div class="lrn-chips">' + s[1].map(function (t) { return '<button class="lrn-chip" data-subj="' + si + '" data-topic="' + esc(t) + '">' + esc(t) + "</button>"; }).join("") + "</div></details>"; });
    h += "</div>";
    body.innerHTML = h;
    wire(body);
    refreshProgress(body);
  }

  function refreshProgress(body) {
    var my = courses(); if (!my.length) return;
    var keys = []; my.forEach(function (c) { c.lessons.forEach(function (l) { keys.push("tube:" + l.id); }); });
    var st = {}; try { st = (JSON.parse(String(AndroidApi.call("resume_states", JSON.stringify([keys])))) || {}).states || {}; } catch (e) {}
    my.forEach(function (c, i) {
      var tot = 0, got = 0; c.lessons.forEach(function (l) { var s = st["tube:" + l.id]; var pct = s ? (s.watched ? 1 : s.pct || 0) : 0; tot += l.dur || 0; got += (l.dur || 0) * Math.min(1, pct); });
      var el = body.querySelector('[data-cp="' + i + '"]'); if (el) el.style.width = (tot ? Math.round(got / tot * 100) : 0) + "%";
    });
  }

  function wire(body) {
    var p = prefs();
    body.querySelectorAll("[data-region],[data-level],[data-lang]").forEach(function (b) {
      b.onclick = function () { var q = prefs(); if (b.dataset.region) q.region = b.dataset.region; if (b.dataset.level) q.level = b.dataset.level; if (b.dataset.lang) q.lang = b.dataset.lang; savePrefs(q); render(body); };
    });
    var input = body.querySelector("#lrnQ"), go = body.querySelector("#lrnGo");
    var run = function () { var q = (input.value || "").trim(); if (q) search(body, q); };
    go.onclick = run; input.addEventListener("keydown", function (e) { if (e.key === "Enter") run(); });
    body.querySelectorAll("[data-open]").forEach(function (b) { b.onclick = function () { var c = courses()[+b.dataset.open]; if (c) studyOpenCourse(null, c.title, c.lessons, c.id); }; });
    body.querySelectorAll("[data-exam]").forEach(function (b) { b.onclick = function () { var e = CATALOG.filter(function (x) { return x[0] === b.dataset.exam; })[0]; if (e) outline(body, e[1], e[1], e[4]); }; });
    body.querySelectorAll("[data-topic]").forEach(function (b) { b.onclick = function () { var s = SUBJECTS[+b.dataset.subj]; outline(body, b.dataset.topic, b.dataset.topic, s[1].length ? [b.dataset.topic] : []); }; });
  }

  // Topic-first search: playlists first (ready-made courses), then single lectures; always offers "Build a course on this".
  async function search(body, q) {
    var host = body.querySelector("#lrnResults"); var p = prefs(), extra = qWords(p.level, p.lang);
    host.innerHTML = '<div class="lrn-sec">Results for "' + esc(q) + '"</div><div class="lrn-load">Searching…</div>';
    try { track("study_learn_search", q); } catch (e) {}
    var res = await Promise.all([tubeListAsync("tube_search", { q: q + " full course" + extra, filter: "playlists" }), tubeListAsync("tube_search", { q: q + " lecture" + extra, filter: "videos" })]);
    if (!host.isConnected) return;
    var pls = ((res[0] && res[0].items) || []).filter(function (x) { return x.kind === "playlist"; }).slice(0, 6);
    var vids = ((res[1] && res[1].items) || []).filter(function (x) { return x.kind === "video" && (x.duration || 0) >= 300; }).slice(0, 8);
    var h = '<div class="lrn-sec">Results for "' + esc(q) + '"</div><button class="btn primary lrn-build" id="lrnBuild">Build me a course on "' + esc(q) + '"</button>';
    if (pls.length) h += '<div class="lrn-sub2">Ready-made courses</div>' + pls.map(function (x, i) { return '<button class="lrn-res" data-pl="' + i + '">' + (x.thumb ? '<img loading="lazy" src="' + esc(x.thumb) + '" alt="">' : "") + "<span><b>" + esc(x.name) + "</b><small>" + esc(x.uploader || "") + "</small></span></button>"; }).join("");
    if (vids.length) h += '<div class="lrn-sub2">Lectures</div>' + vids.map(function (x, i) { return '<button class="lrn-res" data-v="' + i + '">' + (x.thumb ? '<img loading="lazy" src="' + esc(x.thumb) + '" alt="">' : "") + "<span><b>" + esc(x.name) + "</b><small>" + _fmtDur(x.duration) + " · " + esc(x.uploader || "") + "</small></span></button>"; }).join("");
    if (!pls.length && !vids.length) h += '<div class="lrn-load">Nothing found. Try different words.</div>';
    host.innerHTML = h;
    host.querySelector("#lrnBuild").onclick = function () { outline(body, q, q, [q]); };
    host.querySelectorAll("[data-pl]").forEach(function (b) { b.onclick = function () { var x = pls[+b.dataset.pl]; var id = (String(x.url).match(/[?&]list=([\w-]+)/) || [])[1]; if (id) studyOpenCourse(id, x.name); }; });
    host.querySelectorAll("[data-v]").forEach(function (b) { b.onclick = function () { var x = vids[+b.dataset.v]; studyPlayLessons([{ id: tubeVidId(x.url), name: x.name }], 0); }; });
  }

  // Outline sheet: shows the topics (editable by removing) and builds the course.
  function outline(body, title, ctxName, topics) {
    var ov = document.createElement("div"); ov.className = "taste-ov";
    var list = topics.slice(), hrs = prefs().hours;
    var draw = function () {
      ov.innerHTML = '<div class="taste-sheet"><div class="taste-head"><b>' + esc(title) + '</b><button class="taste-x" id="olX" aria-label="Close">&times;</button></div>' +
        '<div class="taste-note">Your course outline. Tap a topic to remove it, add your own below, then build.</div>' +
        '<div class="taste-chips">' + list.map(function (t, i) { return '<button class="taste-chip" data-rm="' + i + '">' + esc(t) + " &times;</button>"; }).join("") + "</div>" +
        '<div class="lrn-q" style="margin-top:12px"><input id="olAdd" type="text" placeholder="Add a topic"><button class="btn" id="olAddB">Add</button></div>' +
        '<div class="lrn-row"><span class="lrn-lab">Hours a day</span><div class="lrn-chips">' + [0.5, 1, 2, 3, 4].map(function (h) { return '<button class="lrn-chip' + (h === hrs ? " on" : "") + '" data-h="' + h + '">' + h + "</button>"; }).join("") + "</div></div>" +
        '<button class="btn primary taste-reset" id="olBuild"' + (list.length ? "" : " disabled") + '>Build my course</button><div class="taste-note" id="olMsg"></div></div>';
      ov.querySelector("#olX").onclick = function () { ov.remove(); };
      ov.querySelectorAll("[data-rm]").forEach(function (b) { b.onclick = function () { list.splice(+b.dataset.rm, 1); draw(); }; });
      ov.querySelectorAll("[data-h]").forEach(function (b) { b.onclick = function () { hrs = +b.dataset.h; var q = prefs(); q.hours = hrs; savePrefs(q); draw(); }; });
      var add = function () { var v = (ov.querySelector("#olAdd").value || "").trim(); if (v) { list.push(v); draw(); } };
      ov.querySelector("#olAddB").onclick = add; ov.querySelector("#olAdd").addEventListener("keydown", function (e) { if (e.key === "Enter") add(); });
      ov.querySelector("#olBuild").onclick = async function () {
        var btn = ov.querySelector("#olBuild"), msg = ov.querySelector("#olMsg"); btn.disabled = true; btn.textContent = "Building…";
        var c = await buildCourse(title, ctxName === title ? "" : ctxName, list, function (d, n) { msg.textContent = "Finding lessons: " + d + " of " + n + " topics"; });
        if (!c.lessons.length) { msg.textContent = "Couldn't find lessons right now. Check your connection and try again."; btn.disabled = false; btn.textContent = "Build my course"; return; }
        var all = courses(); all.unshift(c); saveCourses(all);
        try { track("study_course_built", title, 0, { topics: list.length, lessons: c.lessons.length }); } catch (e) {}
        ov.remove(); render(body);
        var days = Math.max(1, Math.ceil(totalSec(c.lessons) / 3600 / hrs));
        toast("Course ready: " + c.lessons.length + " lessons, about " + days + " day" + (days > 1 ? "s" : "") + " at " + hrs + " h/day");
        studyOpenCourse(null, c.title, c.lessons, c.id);
      };
    };
    ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
    draw(); document.body.appendChild(ov);
  }

  window.StudyLearn = { render: render, buildCourse: buildCourse, catalog: CATALOG, subjects: SUBJECTS, courses: courses };
})();
