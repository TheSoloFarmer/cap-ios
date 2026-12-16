/* ============================================================================
   Cap Taste Engine  —  on-device, privacy-preserving behavioural personalization.

   Design (grounded in recommender research for a tiny / cold-start user base):
     • Content-based affinities (tags · genres · performers · quality) — NOT
       collaborative filtering, which is useless at our data density.
     • Tiered implicit feedback: download ≫ complete-watch ≫ open ≫ skip(−)
       (watch-time is the master signal).
     • Time-decay (half-life) so the profile tracks evolving taste.
     • Rebounding SATIATION: recently-served tags are temporarily down-weighted
       and RECOVER over time → forces variety, kills "no-repeat" boredom.
     • ε-exploration + MMR diversification → serendipity, no filter bubble.
     • "Not interested" = a strong, durable negative signal.

   The profile is behaviour-DERIVED only (no raw PII). It lives in localStorage
   and is mirrored to the user's own RLS-protected Supabase row for durability.
   The tester is never mirrored (enforced server-side too).
   ========================================================================== */
(function () {
  "use strict";

  var LS_KEY = "thecap_taste_v1";
  var DAY = 864e5;
  var HL_MS = 21 * DAY;            // affinity half-life (21 days)
  var SAT_HALF_MS = 40 * 60e3;    // satiation recovery half-life (40 min) — "rebounding"
  var SAT_CAP = 6;                // max accumulated satiation per tag
  var SAT_STRENGTH = 0.72;        // how hard satiation can suppress (floor = 1-strength)
  var now = function () { return Date.now(); };

  // Tiered implicit-feedback weights.
  var W = {
    download: 6.0, watchlist: 4.0, play_ok: 3.0, play_fail: -1.0,
    clip_complete: 2.6, clip_mid: 1.0, clip_skip: -1.3,
    star: 2.0, movie: 1.6, series: 1.6, episode: 1.2, season: 1.0,
    search: 1.5, schedule: 2.4, view: 0.25,
    ni_tag: -6.5, ni_person: -11.0,        // "Not interested" — strong, so similar content gets dropped
    like_tag: 7.0, like_person: 7.0,       // explicit Like — stronger than any implicit signal (D1)
    share_tag: 9.0, share_person: 9.0      // SHARE = the strongest positive (user sent it to someone)
  };
  // The PRIMARY keyword of a like/dislike/share — the thing the user actually searched (or the clip's
  // first tag) — drives taste hardest: its weight is multiplied so the matched term dominates the signal.
  var PRIMARY_MULT = 1.8;
  // A clip whose tags/performers match the user's "not interested" signals this strongly or worse
  // is DROPPED from the feed entirely (not just ranked lower) — one dislike makes similar clips vanish
  // until the negative decays. This is what fixes "I disliked it but similar keeps coming".
  var NEG_DROP = -5.5;

  /* --- self-learning upgrades (engagement-psychology backed) --- */
  var C_UCB = 0.8, BETA_UCB = 0.6;          // per-tag "optimism under uncertainty" novelty bonus
  var FAT_HALF_MS = 7 * DAY, FAT_CAP = 40, FAT_STRENGTH = 0.25;  // slow multi-day anti-filter-bubble
  var EPS_MAX = 0.35, EPS_MIN = 0.10, EPS_K0 = 40, BURST_EVERY = 13, BURST_EPS = 0.5;
  var sessIdx = 0;                          // served-position counter → exploration schedule + bursts

  // Only trim true function words — porn/genre tags (amateur, teen, solo…) are SIGNAL, keep them.
  var STOP = new Set(("the a an and or of to in on for with at by vs feat ft " +
    "was were is are be been this that these those you your she he her his him it its they them our my me we " +
    "sex porn video clip hd new best hot good full part one two http https www com mp4 media redgifs").split(" "));   // generic words must never become a like OR a dislike
  // Quality/format/language tokens we pull out of download + torrent titles.
  var QUAL = new Set(("2160p 1080p 720p 480p 4k uhd hdr hdr10 dv dolby remux bluray blu-ray " +
    "webrip web-dl webdl hdrip x265 x264 hevc h264 h265 aac ddp atmos " +
    "hindi english tamil telugu dual esub hc dubbed").split(" "));

  function blankProfile() {
    return {
      v: 2, tags: {}, genres: {}, performers: {}, quality: {}, surfaces: {},
      neg: {}, served: {}, servedLong: {}, consumed: {}, counts: { events: 0 },
      updatedAt: 0, ingestedTo: 0
    };
  }

  var P = blankProfile();
  var enabled = true, dirty = false, saveTimer = null, booted = false;

  /* ---------- tokenization / feature extraction ---------- */
  function norm(s) { return String(s == null ? "" : s).toLowerCase().trim(); }
  function tokens(str) {
    if (!str) return [];
    var raw = norm(str).replace(/[._\-]+/g, " ").split(/[^a-z0-9]+/);
    var out = [], seen = {};
    for (var i = 0; i < raw.length; i++) {
      var w = raw[i];
      if (!w || w.length < 2 || STOP.has(w)) continue;
      if (/^\d{4}$/.test(w)) continue;            // years aren't taste
      if (seen[w]) continue; seen[w] = 1; out.push(w);
      if (out.length >= 24) break;
    }
    return out;
  }
  function qualityTokens(title) {
    var t = norm(title).replace(/[._\-]+/g, " ").split(/[^a-z0-9]+/);
    var out = []; for (var i = 0; i < t.length; i++) if (QUAL.has(t[i])) out.push(t[i]);
    return out;
  }

  /* ---------- decay + affinity helpers ---------- */
  function decayW(w, t0, t1) {
    if (!w) return 0;
    var dt = t1 - t0; if (dt <= 0) return w;
    return w * Math.pow(0.5, dt / HL_MS);
  }
  function decayCount(n, t0, t1) {   // decayed observation count → UCB uncertainty
    if (!n) return 0; var dt = t1 - t0; if (dt <= 0) return n;
    return n * Math.pow(0.5, dt / HL_MS);
  }
  function bump(map, key, delta, t) {
    key = norm(key); if (!key) return;
    var e = map[key];
    if (!e) { map[key] = { w: delta, t: t, n: 1 }; return; }
    e.w = decayW(e.w, e.t, t) + delta; e.n = decayCount(e.n || 0, e.t, t) + 1; e.t = t;
  }
  // Graded reward from watch-RATIO (dwell / clip length) — the master implicit signal. r<.15 early
  // skip (strong neg), partial = mild, >=half ramps to complete; loops/rewatch = strongest positive.
  function clipReward(r, loops) {
    var base;
    if (r < 0.15) base = W.clip_skip;
    else if (r < 0.5) base = -0.3 + (r - 0.15) / 0.35 * 1.1;   // -0.3 → 0.8
    else base = 0.8 + Math.min(1, (r - 0.5) / 0.5) * 1.8;      // 0.8 → 2.6
    return base + Math.min(1.5, 0.75 * ((loops || 0) + Math.max(0, r - 1.0)));
  }
  function aff(map, key, t) {
    var e = map[norm(key)]; return e ? decayW(e.w, e.t, t) : 0;
  }

  /* ---------- persistence + Supabase mirror ---------- */
  // The profile lives in TWO places on the phone: localStorage (fast) and the native key-value store (durable: this WebView's
  // file:// localStorage can silently drop writes, which made the feed start from a blank profile after a restart).
  function loadLocal() {
    var s = null;
    try { s = localStorage.getItem(LS_KEY); } catch (e) {}
    if (!s) { try { if (window._kvGet) { var r = window._kvGet("taste_v1"); if (r && r.supported && r.value) s = r.value; } } catch (e) {} }
    try { if (s) P = Object.assign(blankProfile(), JSON.parse(s)); } catch (e) { P = blankProfile(); }
  }
  var kvTimer = null;
  function saveLocal() {
    var s; try { s = JSON.stringify(P); } catch (e) { return; }
    try { localStorage.setItem(LS_KEY, s); } catch (e) {}
    clearTimeout(kvTimer); kvTimer = setTimeout(function () { try { if (window._kvSet) window._kvSet("taste_v1", s); } catch (e) {} }, 2500);
  }
  function scheduleSave() {
    dirty = true; saveLocal();
    clearTimeout(saveTimer); saveTimer = setTimeout(mirror, 5000);
  }
  // Bounded copy for the server: top-N per map, drop device-local served/consumed.
  function trimForMirror() {
    var topN = function (m, n) {
      var e = Object.keys(m).map(function (k) { return [k, m[k]]; });
      e.sort(function (a, b) { return Math.abs(b[1].w) - Math.abs(a[1].w); });
      var o = {}; for (var i = 0; i < Math.min(n, e.length); i++) o[e[i][0]] = e[i][1]; return o;
    };
    return {
      v: 2, tags: topN(P.tags, 140), genres: topN(P.genres, 40),
      performers: topN(P.performers, 80), quality: topN(P.quality, 30),
      surfaces: P.surfaces, neg: topN(P.neg, 60),
      counts: P.counts, gone: P.gone || {}, updatedAt: now(),
      brain: window.Brain ? window.Brain.exportData() : P.brain
    };
  }
  async function mirror() {
    if (!dirty) return; dirty = false;
    // read-merge-write: fold in what the user's other devices learned before overwriting the shared row
    try { await pullServer(); } catch (e) {}
    try { if (window.callApi) await window.callApi("taste_put", JSON.stringify(trimForMirror())); } catch (e) {}
  }
  // CapSync: entry-wise merge of a server profile into the local one (newest entry wins per tag/genre/performer/...,
  // "forgotten" keys stay forgotten via P.gone tombstones). Nothing the other device learned is lost, nothing local is lost.
  var MAPS = ["tags", "genres", "performers", "quality", "neg"];
  function mergeProfiles(rp) {
    try { if (window.Brain && rp.brain) window.Brain.merge(rp.brain); } catch (e) {}   // the shared brain rides this row
    var changed = false, localNewer = false, rUpd = rp.updatedAt || 0;
    var gone = P.gone = P.gone || {};
    Object.keys(rp.gone || {}).forEach(function (g) { if ((rp.gone[g] || 0) > (gone[g] || 0)) { gone[g] = rp.gone[g]; changed = true; } });
    Object.keys(gone).forEach(function (g) {          // a forgotten key also leaves entries that only this device still holds
      var i = g.indexOf("|"), m = g.slice(0, i), k = g.slice(i + 1), le = P[m] && P[m][k];
      if (le && (le.t || 0) <= gone[g]) { delete P[m][k]; changed = true; }
    });
    MAPS.forEach(function (m) {
      var L = P[m] = P[m] || {}, R = rp[m] || {};
      Object.keys(R).forEach(function (k) {
        var re = R[k]; if (!re || typeof re !== "object") return;
        var gt = gone[m + "|" + k] || 0;
        if (gt && (re.t || 0) <= gt) { if (L[k] && (L[k].t || 0) <= gt) { delete L[k]; changed = true; } return; }
        var le = L[k];
        if (!le || (re.t || 0) > (le.t || 0)) { L[k] = re; changed = true; }
      });
      Object.keys(L).forEach(function (k) { if ((L[k].t || 0) > rUpd && (!R[k] || (L[k].t || 0) > (R[k].t || 0))) localNewer = true; });
    });
    var rc = (rp.counts && rp.counts.events) || 0;
    if (rc > ((P.counts && P.counts.events) || 0)) { P.counts = Object.assign({}, P.counts, rp.counts); changed = true; }
    if (rp.surfaces && typeof rp.surfaces === "object") {
      var ns = Object.assign({}, rp.surfaces, P.surfaces || {});
      if (JSON.stringify(ns) !== JSON.stringify(P.surfaces || {})) { P.surfaces = ns; changed = true; }
    }
    if (changed && rUpd > (P.updatedAt || 0)) P.updatedAt = rUpd;
    if (changed) { try { healNeg(); } catch (e) {} saveLocal(); }
    if (localNewer) { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(mirror, 5000); }
    return changed;
  }
  async function pullServer() {
    try {
      if (!window.callApi) return false;
      var r = await window.callApi("taste_get");
      if (r && r.ok && r.profile && typeof r.profile === "object") return mergeProfiles(r.profile);
    } catch (e) {}
    return false;
  }

  /* ---------- learning ---------- */
  // One hook off track(): every tracked behaviour also teaches the engine (local, free).
  function learnAt(type, label, seconds, meta, t) {
    try {
      type = norm(type); seconds = seconds || 0;
      if (!type) return;
      var m = meta || {};
      if (typeof meta === "string") { try { m = JSON.parse(meta); } catch (e) { m = {}; } }
      P.counts.events = (P.counts.events || 0) + 1;

      if (type === "clip") {
        var tagStr = (m.tags || label || "");
        var clen = m.len || m.clipLength || m.duration || 0;   // clip length (s) → watch-ratio reward
        var w;
        if (clen > 0 && seconds > 0) w = clipReward(seconds / clen, m.loops || 0);
        else w = seconds >= 5 ? W.clip_complete : (seconds >= 2 ? W.clip_mid : W.clip_skip);  // fallback
        tokens(tagStr).forEach(function (k) { bump(P.tags, k, w, t); });
      } else if (type === "download" || type === "schedule") {
        var base = (type === "download") ? W.download : W.schedule;
        tokens(label).forEach(function (k) { bump(P.tags, k, base * 0.5, t); });
        qualityTokens(label).forEach(function (k) { bump(P.quality, k, base * 0.6, t); });
      } else if (type === "star") {
        bump(P.performers, label, W.star, t);
      } else if (type === "movie" || type === "series" || type === "episode" || type === "season") {
        tokens(label).forEach(function (k) { bump(P.tags, k, (W[type] || 1) * 0.5, t); });
        (m.genres || []).forEach(function (g) { bump(P.genres, g, (W[type] || 1), t); });
        (m.cast || []).forEach(function (c) { bump(P.performers, c, (W[type] || 1) * 0.7, t); });
      } else if (type === "search") {
        tokens(label).forEach(function (k) { bump(P.tags, k, W.search, t); });
      } else if (type === "watchlist") {
        tokens(label).forEach(function (k) { bump(P.tags, k, W.watchlist * 0.5, t); });
      } else if (type === "play_ok" || type === "play") {
        tokens(label).forEach(function (k) { bump(P.tags, k, W.play_ok * 0.4, t); });
      } else if (type === "view" || type === "dwell") {
        if (seconds > 0) bump(P.surfaces, label, Math.min(4, seconds) * W.view, t);
      } else if (type === "fullvid_play") {
        // a full-length scene was actually started: the performer and the title words are real taste
        if (label) bump(P.performers, label, W.play_ok * 0.8, t);
        tokens(m.title || "").forEach(function (k) { bump(P.tags, k, W.play_ok * 0.4, t); });
      } else if (type === "anime_play" || type === "hentai_anime_play" || type === "tube_play") {
        tokens(label).forEach(function (k) { bump(P.tags, k, W.play_ok * 0.4, t); });
      } else if (type === "follow") {
        if (label) bump(P.performers, label, W.star * 1.2, t);          // following is explicit intent
      } else if (type === "interest_add") {
        tokens(label).forEach(function (k) { bump(P.tags, k, W.like_tag * 0.6, t); });   // choosing an interest is explicit intent
      } else if (type === "interest_remove") {
        tokens(label).forEach(function (k) { bump(P.tags, k, -2, t); });
      } else if (type === "like" || type === "share") {
        // so a history re-seed (new phone / reinstall) keeps the strongest signals
        tokens(label).forEach(function (k) { bump(P.tags, k, (type === "like" ? W.like_tag : W.share_tag) * 0.5, t); });
      }
      P.updatedAt = t;
      scheduleSave();
    } catch (e) { /* learning must never break the app */ }
  }
  function learn(type, label, seconds, meta) { learnAt(type, label, seconds, meta, now()); }

  /* ---------- feature adapters per surface ---------- */
  function featuresOf(item, surface) {
    var f = { tags: [], genres: [], performers: [], quality: [], fp: "" };
    if (!item) return f;
    if (surface === "clip") {
      f.tags = tokens(item.keywords || item.tags || item.title || "");
      f.fp = String(item.id || item.url || item.title || "");
    } else if (surface === "torrent") {
      f.tags = tokens(item.title || "");
      f.quality = qualityTokens(item.title || "");
      f.fp = String(item.fingerprint || item.magnet || item.title || "");
    } else if (surface === "movie" || surface === "series") {
      f.tags = tokens(item.title || item.name || "");
      f.genres = (item.genres || item.genre_ids || []).map(String);
      f.performers = (item.cast || []).map(String);
      f.fp = "mv:" + String(item.id || item.tmdb || item.title || item.name || "");
    } else if (surface === "star") {
      f.performers = [norm(item.name || item.title || "")];
      f.tags = tokens(item.tags || "");
      f.fp = "st:" + String(item.id || item.name || "");
    }
    return f;
  }

  /* ---------- scoring ---------- */
  function relevance(f, t) {
    var s = 0, n = 0, i;
    for (i = 0; i < f.tags.length; i++) { s += aff(P.tags, f.tags[i], t); n++; }
    for (i = 0; i < f.genres.length; i++) { s += 1.3 * aff(P.genres, f.genres[i], t); n++; }
    for (i = 0; i < f.performers.length; i++) { s += 1.6 * aff(P.performers, f.performers[i], t); n++; }
    for (i = 0; i < f.quality.length; i++) { s += 0.4 * aff(P.quality, f.quality[i], t); n++; }
    var base = n ? s / Math.sqrt(n) : 0;        // sqrt-damp so long tag lists don't dominate
    return base + negAff(f, t);                  // neg weights are negative
  }
  // Confidence-scaled negative MEMORY: a tag/performer disliked REPEATEDLY is a consistent dislike
  // pattern (high e.n = how often it recurs across your dislikes) -> its negative decays much SLOWER
  // (a near-permanent HARD filter), while a one-off dislike fades normally (temporary). This is the
  // "over time, figure out what's COMMONLY disliked and filter harder the clearer the pattern" brain —
  // the more consistent the conclusion, the harder + longer the filter.
  function negDecayW(e, t) {
    if (!e || !e.w) return 0;
    var dt = t - e.t; if (dt <= 0) return e.w;
    var conf = Math.min(5, e.n || 1);                 // repeated-dislike confidence 1..5
    var hl = HL_MS * (1 + 0.8 * Math.log(conf));      // ~21d (one-off) -> ~48d (5+ repeats): the pattern sticks
    return e.w * Math.pow(0.5, dt / hl);
  }
  // Sum of "not interested" weight across an item's tags + performers (<= 0).
  // NET of what the user likes: a tag that is strongly LIKED cannot also act as a dislike. (A disliked clip carries many tags;
  // the shared ones like "bbc" used to be written into the negatives and then silently dropped the user's favourite clips.)
  function negAff(f, t) {
    var neg = 0, all = f.tags.concat(f.performers || []);
    for (var i = 0; i < all.length; i++) {
      var k = norm(all[i]), e = P.neg[k]; if (!e) continue;
      var n = negDecayW(e, t), pe = P.tags[k] || P.performers[k], pos = pe ? Math.max(0, decayW(pe.w, pe.t, t)) : 0;
      neg += Math.min(0, n + 0.8 * pos);
    }
    return neg;
  }
  // Rebounding satiation: tags served a lot recently suppress the item; recovers over time.
  function satMult(f, t) {
    if (!f.tags.length) return 1;
    var sat = 0, n = 0;
    for (var i = 0; i < f.tags.length; i++) {
      var e = P.served[norm(f.tags[i])]; n++;
      if (e) sat += Math.min(1, (e.c || 0) / SAT_CAP) * Math.pow(0.5, (t - e.t) / SAT_HALF_MS);
    }
    var avg = n ? sat / n : 0;                    // 0..1
    return 1 - SAT_STRENGTH * avg;                // floor = 1-SAT_STRENGTH
  }
  function knownCount() {
    return Object.keys(P.tags).length + Object.keys(P.performers).length + Object.keys(P.genres).length;
  }
  // Total decayed observation count across tags (for the UCB denominator).
  function totalN(t) { var s = 0, k; for (k in P.tags) { var e = P.tags[k]; s += decayCount(e.n || 0, e.t, t); } return s; }
  // UCB: C·sqrt(ln(1+N)/(1+n_k)), averaged over the clip's tags. Rare/unseen tags get a big bonus →
  // this IS adjacent-novelty: the engine keeps trying new-but-nearby topics (the "it gets me" feel).
  function ucbBonus(f, t, ntot) {
    if (!f.tags || !f.tags.length) return 0;
    var lnN = Math.log(1 + ntot), s = 0, c = 0;
    for (var i = 0; i < f.tags.length; i++) {
      var e = P.tags[norm(f.tags[i])];
      var nk = e ? decayCount(e.n || 0, e.t, t) : 0;
      s += C_UCB * Math.sqrt(lnN / (1 + nk)); c++;
    }
    return c ? s / c : 0;
  }
  // Slow multi-day fatigue: tags served heavily over DAYS get a mild discount so long-run interests
  // rotate (prevents months-long filter-bubble lock-in). Distinct from the 40-min session satiation.
  function longFatigueMult(f, t) {
    if (!f.tags || !f.tags.length || !P.servedLong) return 1;
    var fat = 0, n = 0;
    for (var i = 0; i < f.tags.length; i++) {
      var e = P.servedLong[norm(f.tags[i])]; n++;
      if (e) fat += Math.min(1, (e.c || 0) / FAT_CAP) * Math.pow(0.5, (t - e.t) / FAT_HALF_MS);
    }
    var avg = n ? fat / n : 0;
    return 1 - FAT_STRENGTH * avg;
  }
  // Exploration rate: high when the profile is young, settles toward EPS_MIN as it matures (never 0),
  // with a guaranteed NOVELTY BURST every BURST_EVERY served positions (peak-end + anti-boredom).
  function epsNow() {
    var base = EPS_MIN + (EPS_MAX - EPS_MIN) * Math.exp(-knownCount() / EPS_K0);
    base = Math.max(EPS_MIN, Math.min(EPS_MAX, base));
    if (sessIdx > 0 && (sessIdx % BURST_EVERY) === 0) return Math.max(base, BURST_EPS);
    return base;
  }

  /* ---------- diversification (MMR) + exploration ---------- */
  function sim(a, b) {   // Jaccard on tag sets
    var A = a._tagset, B = b._tagset;
    if (!A.size || !B.size) return 0;
    var inter = 0; A.forEach(function (x) { if (B.has(x)) inter++; });
    return inter / (A.size + B.size - inter);
  }
  function mmrExplore(arr, opts) {
    var lambda = opts.lambda != null ? opts.lambda : 0.72;
    var explore = opts.explore != null ? opts.explore : 0.18;
    var maxAbs = 1; for (var i = 0; i < arr.length; i++) maxAbs = Math.max(maxAbs, Math.abs(arr[i].score));
    arr.forEach(function (x) { x._tagset = new Set(x.f.tags); });
    var picked = [], pool = arr.slice();
    while (pool.length) {
      if (picked.length && pool.length > 3 && Math.random() < explore) {
        // exploration slot: pick a novel item from the lower-scoring half
        var lo = Math.floor(pool.length / 2);
        var ri = lo + Math.floor(Math.random() * (pool.length - lo));
        picked.push(pool.splice(ri, 1)[0]); continue;
      }
      var best = 0, bestVal = -1e18;
      for (var j = 0; j < pool.length; j++) {
        var c = pool[j], maxS = 0;
        for (var k = 0; k < picked.length; k++) { var sv = sim(c, picked[k]); if (sv > maxS) maxS = sv; }
        var val = lambda * c.score - (1 - lambda) * maxS * maxAbs;
        if (val > bestVal) { bestVal = val; best = j; }
      }
      picked.push(pool.splice(best, 1)[0]);
    }
    return picked;
  }

  /* ---------- public ranking ---------- */
  function rank(items, opts) {
    opts = opts || {};
    var surface = opts.surface || "clip";
    try {
      if (!enabled || !items || items.length <= 2) return items || [];
      var t = now();
      var ntot = totalN(t);
      var arr = [];
      for (var i = 0; i < items.length; i++) {
        var f = featuresOf(items[i], surface);
        arr.push({ it: items[i], f: f, rel: relevance(f, t), sat: satMult(f, t), ucb: ucbBonus(f, t, ntot), fat: longFatigueMult(f, t) });
      }
      // hard no-repeat: drop already-consumed items (watched/downloaded/not-interested)
      arr = arr.filter(function (x) { return !(x.f.fp && P.consumed[x.f.fp]); });
      // HARD dislike filter: drop clips strongly matching "not interested" tags/performers, so
      // disliking one makes similar ones disappear (not merely rank lower). Keeps a couple so the
      // feed never empties out entirely.
      if (arr.length > 4) {
        var kept = arr.filter(function (x) { return negAff(x.f, t) > NEG_DROP; });
        if (kept.length >= 3) arr = kept;
      }
      if (arr.length <= 2) return arr.map(function (x) { return x.it; });
      // cold profile → trust the backend/popularity order
      if (knownCount() < 4) return arr.map(function (x) { return x.it; });
      // score = (content relevance + adjacent-novelty UCB) · session-satiation · multi-day fatigue
      for (var a = 0; a < arr.length; a++) arr[a].score = (arr[a].rel + BETA_UCB * arr[a].ucb) * arr[a].sat * arr[a].fat;
      arr.sort(function (p, q) { return q.score - p.score; });
      var o = {}; for (var kk in opts) o[kk] = opts[kk];
      o.explore = epsNow();                 // scheduled exploration + periodic novelty burst
      var out = mmrExplore(arr, o);
      return out.map(function (x) { return x.it; });
    } catch (e) { return items || []; }
  }

  // Mark items as shown → feed the satiation model (tags get "tired").
  function markServed(items, surface) {
    try {
      if (!items || !items.length) return; var t = now();
      if (!P.servedLong) P.servedLong = {};
      sessIdx += items.length;                      // advance the exploration/burst schedule
      for (var i = 0; i < items.length; i++) {
        var f = featuresOf(items[i], surface || "clip");
        for (var j = 0; j < f.tags.length; j++) {
          var k = norm(f.tags[j]); var e = P.served[k];
          if (!e) P.served[k] = { c: 1, t: t };
          else { e.c = Math.min(SAT_CAP, (e.c || 0) * Math.pow(0.5, (t - e.t) / SAT_HALF_MS) + 1); e.t = t; }
          var g = P.servedLong[k];                  // slow multi-day fatigue (7-day half-life)
          if (!g) P.servedLong[k] = { c: 1, t: t };
          else { g.c = Math.min(FAT_CAP, (g.c || 0) * Math.pow(0.5, (t - g.t) / FAT_HALF_MS) + 1); g.t = t; }
        }
      }
      scheduleSave();
    } catch (e) {}
  }
  function markConsumed(fp) { if (fp) { P.consumed[String(fp)] = now(); scheduleSave(); } }

  function notInterested(itemOrStr, surface) {
    try {
      var t = now(), f;
      if (typeof itemOrStr === "string") f = { tags: tokens(itemOrStr), performers: [], fp: "" };
      else f = featuresOf(itemOrStr, surface || "clip");
      var prim = norm(itemOrStr && itemOrStr.primary) || (f.tags[0] || "");
      // CREDIT ASSIGNMENT: blame only what is actually distinguishing. Tags the user already likes (>= 3) are not blamed, and at
      // most 4 tags are (the primary one first, then the least-liked), so one bad clip cannot poison the whole profile.
      var scored = f.tags.map(function (k) { var e = P.tags[k]; return { k: k, pos: e ? Math.max(0, decayW(e.w, e.t, t)) : 0 }; })
        .filter(function (x) { return x.pos < 3; })
        .sort(function (a, b) { return (b.k === prim) - (a.k === prim) || a.pos - b.pos; }).slice(0, 4);
      scored.forEach(function (x) { bump(P.neg, x.k, x.k === prim ? W.ni_tag * PRIMARY_MULT : W.ni_tag, t); });
      (f.performers || []).forEach(function (k) { var e = P.performers[k]; if (!e || decayW(e.w, e.t, t) < 3) bump(P.neg, k, W.ni_person, t); });
      if (f.fp) P.consumed[f.fp] = t;
      P.updatedAt = t; scheduleSave();
    } catch (e) {}
  }

  // Explicit LIKE — a strong, durable POSITIVE signal (D1). Boosts this clip's tags/performers
  // so the next batches lean toward them (satiation/no-repeat still apply so it won't flood).
  function like(itemOrStr, surface) {
    try {
      var t = now(), f;
      if (typeof itemOrStr === "string") f = { tags: tokens(itemOrStr), performers: [], fp: "" };
      else f = featuresOf(itemOrStr, surface || "clip");
      var prim = norm(itemOrStr && itemOrStr.primary) || (f.tags[0] || "");
      f.tags.forEach(function (k) { bump(P.tags, k, k === prim ? W.like_tag * PRIMARY_MULT : W.like_tag, t); });
      (f.performers || []).forEach(function (k) { bump(P.performers, k, W.like_person, t); });   // was P.tags: liked performers never reached Stars/rank
      P.updatedAt = t; scheduleSave();
    } catch (e) {}
  }

  // Explicit SHARE — the user cared enough to send this to someone: the strongest positive signal.
  function share(itemOrStr, surface) {
    try {
      var t = now(), f;
      if (typeof itemOrStr === "string") f = { tags: tokens(itemOrStr), performers: [], fp: "" };
      else f = featuresOf(itemOrStr, surface || "clip");
      var prim = norm(itemOrStr && itemOrStr.primary) || (f.tags[0] || "");
      f.tags.forEach(function (k) { bump(P.tags, k, k === prim ? W.share_tag * PRIMARY_MULT : W.share_tag, t); });
      (f.performers || []).forEach(function (k) { bump(P.performers, k, W.share_person, t); });
      P.updatedAt = t; scheduleSave();
    } catch (e) {}
  }

  // Top interests, for "suggested keywords" (Auto) and the like.
  function topKeywords(n, kind) {
    var t = now(), map = (kind === "performers") ? P.performers : P.tags;
    var e = Object.keys(map).map(function (k) { return [k, decayW(map[k].w, map[k].t, t)]; });
    e = e.filter(function (x) { return x[1] > 0.6; });
    e.sort(function (a, b) { return b[1] - a[1]; });
    return e.slice(0, n || 8).map(function (x) { return x[0]; });
  }

  // RECENT interests — like topKeywords but with a SHORT half-life (~2.5 days) so it surfaces what's
  // been hyper-relevant LATELY (not all-time favourites). Drives the Refresh re-seed: a tag bumped
  // today outranks one that was huge a month ago. Returns [] when nothing is recently relevant, so
  // callers fall back to a normal reseed (refresh is never empty).
  var RECENT_HL_MS = 2.5 * DAY;
  function recentKeywords(n, kind) {
    var t = now(), map = (kind === "performers") ? P.performers : P.tags;
    var e = Object.keys(map).map(function (k) {
      var m = map[k];
      // Re-weight the stored (21-day-decayed) affinity by a short-half-life recency factor from its
      // last-touch time → recently-reinforced tags dominate, stale ones fall away fast.
      return [k, (m.w || 0) * Math.pow(0.5, (t - m.t) / RECENT_HL_MS)];
    });
    e = e.filter(function (x) { return x[1] > 0.6; });
    e.sort(function (a, b) { return b[1] - a[1]; });
    return e.slice(0, n || 8).map(function (x) { return x[0]; });
  }

  /* ---------- history seed (one-time per profile) ---------- */
  async function seedFromHistory() {
    try {
      if (!window.callApi) return;
      var r = await window.callApi("events_recent", 600);
      if (!r || !r.ok || !r.items || !r.items.length) return;
      var newestIngested = P.ingestedTo || 0, applied = 0;
      // oldest → newest so decay lands right
      var items = r.items.slice().reverse();
      for (var i = 0; i < items.length; i++) {
        var ev = items[i];
        var tMs = Date.parse(ev.created_at || "") || now();
        if (tMs <= (P.ingestedTo || 0)) continue;       // already seen
        learnAt(ev.type, ev.label, ev.seconds || 0, ev.meta || null, tMs);
        if (tMs > newestIngested) newestIngested = tMs;
        applied++;
      }
      if (applied) { P.ingestedTo = newestIngested; scheduleSave(); }
    } catch (e) {}
  }

  // Resolves once the profile is as complete as it will get at startup (local copy + server copy), so the FIRST feed batch can wait for it.
  var readyResolve; var ready = new Promise(function (res) { readyResolve = res; });
  // One-time-per-boot clean-up of OLD poisoned negatives: drop any negative whose tag is also strongly liked, and generic words.
  function healNeg() {
    try {
      var t = now(), n = 0;
      Object.keys(P.neg || {}).forEach(function (k) {
        var pe = P.tags[k] || P.performers[k], pos = pe ? decayW(pe.w, pe.t, t) : 0;
        if (STOP.has(k) || k.length < 3 || pos >= 3) { delete P.neg[k]; n++; }
      });
      if (n) { P.updatedAt = now(); scheduleSave(); }
    } catch (e) {}
  }
  async function boot() {
    if (booted) return; booted = true;
    loadLocal(); healNeg();
    try { await Promise.race([pullServer(), new Promise(function (r) { setTimeout(r, 4000); })]); } catch (e) {}
    healNeg();                                // the server copy may carry old poisoned negatives too
    readyResolve(true);                       // seeding from history can continue in the background
    await seedFromHistory();
  }

  // Pure content relevance for one item (no satiation / MMR / exploration) — for
  // intent-driven surfaces (search) that want a gentle taste boost, not serendipity.
  function score(item, surface) {
    try { if (!enabled) return 0; return relevance(featuresOf(item, surface || "torrent"), now()); }
    catch (e) { return 0; }
  }
  function known() { return knownCount(); }

  // ---- transparency + control (the "Your taste" screen) ----
  function snapshot() {
    return { tags: topKeywords(14), performers: topKeywords(10, "performers"), neg: Object.keys(P.neg || {}).slice(0, 24), events: (P.counts || {}).events || 0 };
  }
  function forget(kind, key) {
    try { var m = kind === "performers" ? P.performers : (kind === "neg" ? P.neg : P.tags); delete m[norm(key)]; (P.gone = P.gone || {})[(kind === "performers" ? "performers" : (kind === "neg" ? "neg" : "tags")) + "|" + norm(key)] = now(); P.updatedAt = now(); scheduleSave(); } catch (e) {}
  }
  function reset() { try { P = blankProfile(); P.updatedAt = now(); scheduleSave(); } catch (e) {} }

  window.Taste = {
    snapshot: snapshot, forget: forget, reset: reset, ready: ready,
    boot: boot, pull: pullServer, learn: learn, learnAt: learnAt, rank: rank, score: score, known: known,
    markServed: markServed, markConsumed: markConsumed,
    notInterested: notInterested, like: like, share: share, topKeywords: topKeywords, recentKeywords: recentKeywords,
    featuresOf: featuresOf,
    touch: function () { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(mirror, 15000); },
    get enabled() { return enabled; },
    set enabled(v) { enabled = !!v; },
    _profile: function () { return P; }          // debug only
  };

  // Load the local copy immediately so ranking works even before boot() finishes.
  loadLocal();
})();
