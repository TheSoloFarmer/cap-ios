/* ============================================================================
 * The Cap — Study / Exam-prep CATALOG  (Stage 1 backbone)
 * Authored from docs/research/indian-exams.md. Ships in the OTA web bundle.
 *
 * Data model (trimmed from the research schema):
 *   EXAM_GROUPS  — the "I'm preparing for" top-level picker groups.
 *   EXAM_CATALOG — exams. Each: {id,name,abbr,aliases,groups[],cat,level,scope,
 *                  win (human typical cycle), url (official), tags[] (syllabus,
 *                  drives video/news relevance), months{notif[],exam[],mains[]}
 *                  (approx 1-12 for computing "what's coming"; omit when irregular),
 *                  pop (0-100)}.
 *   STATE_PSC    — per-state official bodies (name+url) for state-scoped exams.
 *   INDIAN_STATES— state picker list.
 *
 * ⚠️ Months are INDICATIVE (typical annual cycle), never presented as confirmed —
 * the UI labels computed dates "expected · verify on official site" and links out.
 * ========================================================================== */
(function () {
  window.EXAM_GROUPS = [
    { id: "civil-services",  label: "UPSC / Civil Services", sub: "IAS, IPS, IFS…" },
    { id: "ssc-central",     label: "SSC & Central Govt",    sub: "CGL, CHSL, MTS, GD…" },
    { id: "banking",         label: "Banking & Insurance",   sub: "IBPS, SBI, RBI, LIC…" },
    { id: "railways",        label: "Railways (RRB)",        sub: "NTPC, Group D, ALP…" },
    { id: "defence",         label: "Defence & Police",      sub: "NDA, CDS, AFCAT, Agniveer…" },
    { id: "teaching",        label: "Teaching & Lecturer",   sub: "CTET, TET, UGC/CSIR NET…" },
    { id: "state-exams",     label: "My State Govt Exams",   sub: "State PSC, patwari, VDO…" },
    { id: "state-police",    label: "Police & Uniformed",    sub: "Constable, SI, forest…" },
    { id: "judiciary",       label: "Judiciary",             sub: "Civil Judge / PCS-J" },
    { id: "engineering-govt",label: "Engineering Govt Jobs", sub: "ESE, SSC JE, RRB JE…" },
    { id: "entrance",        label: "College Entrance",      sub: "JEE, NEET, CUET, CLAT, GATE" },
  ];

  // Common syllabus-tag bundles (controlled vocabulary) to keep entries terse.
  var GS   = ["polity","history-modern","geography-india","indian-economy","current-affairs","govt-schemes","environment-ecology","science-tech","general-awareness","static-gk"];
  var APT  = ["quantitative-aptitude","reasoning-logical","english-language","general-awareness"];
  var BANK = ["quantitative-aptitude","reasoning-logical","english-language","banking-awareness","economy-banking","computer-knowledge","current-affairs"];

  window.EXAM_CATALOG = [
    // ---------- UPSC / Civil services ----------
    { id:"upsc-cse", name:"Civil Services Exam (IAS/IPS/IFS)", abbr:"UPSC CSE", aliases:["IAS","IPS","IFS","UPSC"], groups:["civil-services"], cat:"upsc", level:"graduate", scope:"national",
      win:"Notif: Jan · Prelims: May/Jun · Mains: Sep", url:"https://upsc.gov.in", pop:100,
      tags:GS.concat(["csat","ethics-integrity-aptitude","essay","art-culture","geography-world"]), months:{notif:[1],exam:[5],mains:[9]} },
    { id:"upsc-ifos", name:"Indian Forest Service", abbr:"IFoS", aliases:["forest service"], groups:["civil-services"], cat:"upsc", level:"graduate", scope:"national",
      win:"Notif: Jan · Prelims (with CSE): May/Jun · Mains: Nov", url:"https://upsc.gov.in", pop:55,
      tags:GS.concat(["general-science","environment-ecology","mathematics"]), months:{notif:[1],exam:[5],mains:[11]} },
    { id:"upsc-capf", name:"CAPF Assistant Commandant", abbr:"CAPF AC", aliases:["BSF","CRPF","CISF","ITBP"], groups:["civil-services","defence"], cat:"upsc", level:"graduate", scope:"national",
      win:"Notif: Mar/Apr · Exam: Aug", url:"https://upsc.gov.in", pop:60, tags:GS.concat(["essay"]), months:{notif:[4],exam:[8]} },
    { id:"upsc-cms", name:"Combined Medical Services", abbr:"CMS", aliases:["medical officer"], groups:["civil-services"], cat:"upsc", level:"professional", scope:"national",
      win:"Notif: Mar/Apr · Exam: Jul", url:"https://upsc.gov.in", pop:35, tags:["general-science","current-affairs"], months:{notif:[4],exam:[7]} },

    // ---------- SSC ----------
    { id:"ssc-cgl", name:"Combined Graduate Level", abbr:"SSC CGL", aliases:["CGL"], groups:["ssc-central"], cat:"ssc", level:"graduate", scope:"national",
      win:"Notif: Mar–Jun · Tier-I: Jul–Sep · Tier-II: Oct–Dec", url:"https://ssc.gov.in", pop:95,
      tags:APT.concat(["general-knowledge","current-affairs","static-gk","computer-knowledge"]), months:{notif:[4],exam:[7],mains:[11]} },
    { id:"ssc-chsl", name:"Combined Higher Secondary Level", abbr:"SSC CHSL", aliases:["CHSL","10+2"], groups:["ssc-central"], cat:"ssc", level:"12th", scope:"national",
      win:"Notif: Apr–May · Tier-I: Jul–Sep", url:"https://ssc.gov.in", pop:85, tags:APT.concat(["general-knowledge","static-gk"]), months:{notif:[5],exam:[8]} },
    { id:"ssc-mts", name:"Multi-Tasking Staff & Havaldar", abbr:"SSC MTS", aliases:["MTS","Havaldar"], groups:["ssc-central"], cat:"ssc", level:"10th", scope:"national",
      win:"Notif: Jun–Jul · Exam: Sep–Nov", url:"https://ssc.gov.in", pop:80, tags:APT.concat(["general-awareness"]), months:{notif:[7],exam:[10]} },
    { id:"ssc-gd", name:"General Duty Constable", abbr:"SSC GD", aliases:["GD Constable"], groups:["ssc-central","state-police"], cat:"ssc", level:"10th", scope:"national",
      win:"Notif: Aug–Sep · Exam: Jan–Mar", url:"https://ssc.gov.in", pop:90, tags:["reasoning-logical","quantitative-aptitude","general-knowledge","general-awareness"], months:{notif:[9],exam:[2]} },
    { id:"ssc-cpo", name:"Sub-Inspector (Delhi Police & CAPF)", abbr:"SSC CPO", aliases:["CPO","SI"], groups:["ssc-central","state-police"], cat:"ssc", level:"graduate", scope:"national",
      win:"Notif: Mar–Apr · Tier-I: Jun–Jul", url:"https://ssc.gov.in", pop:70, tags:APT.concat(["general-knowledge"]), months:{notif:[4],exam:[6]} },
    { id:"ssc-je", name:"Junior Engineer", abbr:"SSC JE", aliases:["JE"], groups:["ssc-central","engineering-govt"], cat:"ssc", level:"graduate", scope:"national",
      win:"Notif: mid-year · Exam: later in year", url:"https://ssc.gov.in", pop:55, tags:["engineering-civil","engineering-mech","engineering-electrical","reasoning-logical","general-awareness"], months:{notif:[6],exam:[10]} },
    { id:"ssc-steno", name:"Stenographer Grade C & D", abbr:"SSC Steno", aliases:["stenographer"], groups:["ssc-central"], cat:"ssc", level:"12th", scope:"national",
      win:"Notif: Jul–Aug · Exam: Aug–Oct", url:"https://ssc.gov.in", pop:45, tags:["english-language","reasoning-logical","general-awareness"], months:{notif:[8],exam:[10]} },

    // ---------- Banking & Insurance ----------
    { id:"ibps-po", name:"IBPS PO / MT", abbr:"IBPS PO", aliases:["bank PO","probationary officer"], groups:["banking"], cat:"banking_insurance", level:"graduate", scope:"national",
      win:"Notif: Aug · Prelims: Oct · Mains: Nov", url:"https://ibps.in", pop:90, tags:BANK, months:{notif:[8],exam:[10],mains:[11]} },
    { id:"ibps-clerk", name:"IBPS Clerk", abbr:"IBPS Clerk", aliases:["bank clerk"], groups:["banking"], cat:"banking_insurance", level:"graduate", scope:"national",
      win:"Notif: Jul · Prelims: Aug/Sep · Mains: Oct", url:"https://ibps.in", pop:85, tags:BANK, months:{notif:[7],exam:[9],mains:[10]} },
    { id:"ibps-rrb", name:"IBPS RRB (Officer & Office Asst)", abbr:"IBPS RRB", aliases:["gramin bank","RRB bank"], groups:["banking"], cat:"banking_insurance", level:"graduate", scope:"national",
      win:"Notif: Jun · Prelims: Aug · Mains: Sep", url:"https://ibps.in", pop:70, tags:BANK, months:{notif:[6],exam:[8],mains:[9]} },
    { id:"sbi-po", name:"SBI PO", abbr:"SBI PO", aliases:["state bank PO"], groups:["banking"], cat:"banking_insurance", level:"graduate", scope:"national",
      win:"Notif: Sep/Nov · Prelims: Nov/Dec · Mains: Dec/Jan", url:"https://sbi.co.in/web/careers", pop:88, tags:BANK, months:{notif:[10],exam:[11],mains:[12]} },
    { id:"sbi-clerk", name:"SBI Clerk (Junior Associate)", abbr:"SBI Clerk", aliases:["junior associate"], groups:["banking"], cat:"banking_insurance", level:"graduate", scope:"national",
      win:"Notif: Nov/Dec · Prelims: Feb · Mains: Mar/Apr", url:"https://sbi.co.in/web/careers", pop:80, tags:BANK, months:{notif:[12],exam:[2],mains:[3]} },
    { id:"rbi-grb", name:"RBI Grade B Officer", abbr:"RBI Grade B", aliases:["reserve bank"], groups:["banking"], cat:"banking_insurance", level:"graduate", scope:"national",
      win:"Notif: Jun/Jul · Phase-I: Jul/Aug · Phase-II: Sep", url:"https://opportunities.rbi.org.in", pop:65, tags:BANK.concat(["indian-economy","polity"]), months:{notif:[7],exam:[8],mains:[9]} },
    { id:"rbi-asst", name:"RBI Assistant", abbr:"RBI Asst", aliases:["reserve bank assistant"], groups:["banking"], cat:"banking_insurance", level:"graduate", scope:"national",
      win:"Notif: Sep/Oct · Prelims: Nov · Mains: Dec", url:"https://opportunities.rbi.org.in", pop:55, tags:BANK, months:{notif:[10],exam:[11],mains:[12]} },
    { id:"nabard-ab", name:"NABARD Grade A/B", abbr:"NABARD", aliases:["agriculture bank"], groups:["banking"], cat:"banking_insurance", level:"graduate", scope:"national",
      win:"Notif: Jul/Aug · Prelims: Aug/Sep · Mains: Oct", url:"https://nabard.org", pop:45, tags:BANK.concat(["agriculture"]), months:{notif:[8],exam:[9],mains:[10]} },
    { id:"lic-aao", name:"LIC AAO / ADO", abbr:"LIC AAO", aliases:["insurance officer"], groups:["banking"], cat:"banking_insurance", level:"graduate", scope:"national",
      win:"Irregular — when vacancies arise", url:"https://licindia.in", pop:50, tags:BANK.concat(["general-awareness"]) },

    // ---------- Railways ----------
    { id:"rrb-ntpc", name:"RRB NTPC", abbr:"RRB NTPC", aliases:["non technical","station master","goods guard"], groups:["railways"], cat:"railways", level:"graduate", scope:"national",
      win:"When a CEN runs: CBT-1 → CBT-2 → skill → DV", url:"https://www.rrbapply.gov.in", pop:88, tags:["quantitative-aptitude","reasoning-logical","general-awareness","general-science","current-affairs"] },
    { id:"rrb-groupd", name:"RRB Group D (Level-1)", abbr:"RRB Group D", aliases:["trackman","helper","pointsman"], groups:["railways"], cat:"railways", level:"10th", scope:"national",
      win:"When a CEN runs: single CBT → PET → DV", url:"https://www.rrbapply.gov.in", pop:90, tags:["general-science","quantitative-aptitude","reasoning-logical","general-awareness"] },
    { id:"rrb-alp", name:"RRB ALP (Assistant Loco Pilot)", abbr:"RRB ALP", aliases:["loco pilot"], groups:["railways"], cat:"railways", level:"10th", scope:"national",
      win:"When a CEN runs: CBT-1 → CBT-2 → CBAT → DV", url:"https://www.rrbapply.gov.in", pop:75, tags:["general-science","quantitative-aptitude","reasoning-logical","general-awareness"] },
    { id:"rrb-je", name:"RRB Junior Engineer", abbr:"RRB JE", aliases:[], groups:["railways","engineering-govt"], cat:"railways", level:"graduate", scope:"national",
      win:"When a CEN runs: CBT-1 → CBT-2 → DV", url:"https://www.rrbapply.gov.in", pop:55, tags:["engineering-civil","engineering-mech","engineering-electrical","general-awareness"] },
    { id:"rpf-constable", name:"RPF Constable & SI", abbr:"RPF", aliases:["railway police"], groups:["railways","state-police"], cat:"railways", level:"10th", scope:"national",
      win:"When a CEN runs: CBT → PET/PMT → DV", url:"https://www.rrbapply.gov.in", pop:65, tags:["general-awareness","quantitative-aptitude","reasoning-logical"] },

    // ---------- Defence ----------
    { id:"upsc-nda", name:"NDA & Naval Academy", abbr:"NDA", aliases:["national defence academy"], groups:["defence"], cat:"defence", level:"12th", scope:"national",
      win:"NDA-I: Notif Dec, Exam Apr · NDA-II: Notif May, Exam Sep", url:"https://upsc.gov.in", pop:85, tags:["mathematics","general-awareness","physics","chemistry","history-modern","geography-india","current-affairs"], months:{notif:[12,5],exam:[4,9]} },
    { id:"upsc-cds", name:"Combined Defence Services", abbr:"CDS", aliases:["IMA","OTA"], groups:["defence"], cat:"defence", level:"graduate", scope:"national",
      win:"CDS-I: Notif Dec, Exam Apr · CDS-II: Notif May/Jun, Exam Sep", url:"https://upsc.gov.in", pop:75, tags:["english-language","general-knowledge","mathematics","current-affairs"], months:{notif:[12,6],exam:[4,9]} },
    { id:"afcat", name:"AFCAT (Air Force Common Admission Test)", abbr:"AFCAT", aliases:["air force"], groups:["defence"], cat:"defence", level:"graduate", scope:"national",
      win:"AFCAT-1: Notif Dec, Exam Feb · AFCAT-2: Notif Jun, Exam Aug", url:"https://afcat.cdac.in", pop:70, tags:["english-language","reasoning-logical","quantitative-aptitude","general-awareness","defence-affairs"], months:{notif:[12,6],exam:[2,8]} },
    { id:"agniveer-army", name:"Agniveer (Army)", abbr:"Agniveer Army", aliases:["army GD","army agnipath"], groups:["defence"], cat:"defence", level:"10th", scope:"national",
      win:"Online CEE + registration windows through the year", url:"https://joinindianarmy.nic.in", pop:80, tags:["general-science","general-knowledge","mathematics","reasoning-logical"] },
    { id:"agniveer-vayu", name:"Agniveer Vayu (Air Force)", abbr:"Agniveer Vayu", aliases:["air force agniveer"], groups:["defence"], cat:"defence", level:"12th", scope:"national",
      win:"Online test ~1–2×/yr", url:"https://agnipathvayu.cdac.in", pop:62, tags:["physics","mathematics","english-language","reasoning-logical"] },
    { id:"coast-guard", name:"Indian Coast Guard (Navik/Yantrik)", abbr:"Coast Guard", aliases:["navik","yantrik"], groups:["defence"], cat:"defence", level:"12th", scope:"national",
      win:"~2 batches/yr (CGEPT)", url:"https://joinindiancoastguard.cdac.in", pop:50, tags:["physics","mathematics","general-science","english-language","reasoning-logical"] },

    // ---------- Teaching ----------
    { id:"ctet", name:"CTET (Central Teacher Eligibility Test)", abbr:"CTET", aliases:["teacher eligibility"], groups:["teaching"], cat:"teaching", level:"graduate", scope:"national",
      win:"~2×/yr: around Jan & Jul/Dec", url:"https://ctet.nic.in", pop:80, tags:["child-development-pedagogy","teaching-aptitude","english-language","hindi-language","mathematics","general-science","general-awareness"], months:{notif:[10],exam:[12]} },
    { id:"ugc-net", name:"UGC NET (JRF & Asst Professor)", abbr:"UGC NET", aliases:["net exam","lectureship"], groups:["teaching"], cat:"teaching", level:"post_graduate", scope:"national",
      win:"2×/yr: Jun cycle (Notif Apr) & Dec cycle (Notif Nov)", url:"https://ugcnet.nta.ac.in", pop:72, tags:["teaching-aptitude","research-aptitude","general-awareness","current-affairs"], months:{notif:[4,11],exam:[6,12]} },
    { id:"csir-net", name:"CSIR NET (Science)", abbr:"CSIR NET", aliases:["science net"], groups:["teaching"], cat:"teaching", level:"post_graduate", scope:"national",
      win:"2×/yr, aligned with UGC NET", url:"https://csirnet.nta.ac.in", pop:48, tags:["physics","chemistry","biology","mathematics","general-science"], months:{notif:[4,11],exam:[6,12]} },
    { id:"state-tet", name:"State TET (your state)", abbr:"State TET", aliases:["UPTET","REET","TET","HTET","TNTET"], groups:["teaching","state-exams"], cat:"teaching", level:"graduate", scope:"state",
      win:"~once/yr (varies by state)", url:"", pop:60, tags:["child-development-pedagogy","teaching-aptitude","mathematics","general-science","general-awareness"] },

    // ---------- State exams (parametric — labelled with the chosen state) ----------
    { id:"state-psc", name:"State PSC — Civil Services (your state)", abbr:"State PCS", aliases:["PCS","state civil services","UPPSC","BPSC","MPPSC","RPSC","MPSC","TNPSC","KPSC"], groups:["state-exams","civil-services"], cat:"state_psc", level:"graduate", scope:"state",
      win:"Notif → Prelims → Mains (usually 1 cycle/yr)", url:"", pop:82, tags:GS.concat(["csat","essay","art-culture"]) },
    { id:"state-sub", name:"State Subordinate / Group C (your state)", abbr:"State Group C", aliases:["UPSSSC","RSMSSB","clerk","junior assistant"], groups:["state-exams"], cat:"state_subordinate", level:"12th", scope:"state",
      win:"Irregular — driven by vacancies", url:"", pop:66, tags:["quantitative-aptitude","reasoning-logical","general-knowledge","general-awareness"] },
    { id:"patwari-vdo", name:"Patwari / Lekhpal / VDO (your state)", abbr:"Patwari / VDO", aliases:["lekhpal","talathi","VRO","gram sevak","village development officer"], groups:["state-exams"], cat:"state_subordinate", level:"12th", scope:"state",
      win:"Irregular — driven by vacancies", url:"", pop:70, tags:["quantitative-aptitude","reasoning-logical","general-knowledge","general-awareness","computer-knowledge"] },
    { id:"state-constable", name:"State Police Constable (your state)", abbr:"State Constable", aliases:["police constable","sipahi"], groups:["state-police","state-exams"], cat:"state_subordinate", level:"10th", scope:"state",
      win:"Irregular — CBT → PET/PST → medical", url:"", pop:78, tags:["reasoning-logical","quantitative-aptitude","general-knowledge","general-awareness"] },
    { id:"state-si", name:"State Police Sub-Inspector (your state)", abbr:"State SI", aliases:["daroga","sub inspector"], groups:["state-police","state-exams"], cat:"state_subordinate", level:"graduate", scope:"state",
      win:"Irregular — written → PET/PST → medical", url:"", pop:68, tags:["reasoning-logical","quantitative-aptitude","general-knowledge","general-awareness"] },

    // ---------- Judiciary ----------
    { id:"pcs-j", name:"Civil Judge / PCS-J (your state)", abbr:"PCS-J", aliases:["judicial services","civil judge","judiciary"], groups:["judiciary"], cat:"judiciary", level:"professional", scope:"state",
      win:"Irregular — Prelims → Mains → Viva (usually 1/yr per state)", url:"", pop:55, tags:["law","legal-reasoning","current-affairs","english-language","general-knowledge"] },

    // ---------- Engineering govt ----------
    { id:"upsc-ese", name:"Engineering Services Exam", abbr:"ESE / IES", aliases:["IES","engineering services"], groups:["engineering-govt"], cat:"upsc", level:"graduate", scope:"national",
      win:"Notif: Sep (prev yr) · Prelims: Feb · Mains: Jun", url:"https://upsc.gov.in", pop:60, tags:["engineering-civil","engineering-mech","engineering-electrical","general-awareness","current-affairs"], months:{notif:[9],exam:[2],mains:[6]} },
    { id:"gate", name:"GATE", abbr:"GATE", aliases:["graduate aptitude"], groups:["engineering-govt","entrance"], cat:"entrance", level:"graduate", scope:"national",
      win:"Notif: Aug/Sep · Exam: Feb", url:"https://gate2026.iisc.ac.in", pop:75, tags:["engineering-civil","engineering-mech","engineering-electrical","mathematics","general-aptitude"], months:{notif:[9],exam:[2]} },

    // ---------- Entrance ----------
    { id:"jee-main", name:"JEE Main", abbr:"JEE Main", aliases:["engineering entrance","IIT"], groups:["entrance"], cat:"entrance", level:"12th", scope:"national",
      win:"2 sessions: Session 1 ~Jan · Session 2 ~Apr", url:"https://jeemain.nta.nic.in", pop:92, tags:["physics","chemistry","mathematics"], months:{exam:[1,4]} },
    { id:"neet-ug", name:"NEET-UG", abbr:"NEET", aliases:["medical entrance","MBBS"], groups:["entrance"], cat:"entrance", level:"12th", scope:"national",
      win:"Once/yr ~May (Notif Feb/Mar)", url:"https://neet.nta.nic.in", pop:95, tags:["physics","chemistry","biology"], months:{notif:[2],exam:[5]} },
    { id:"cuet-ug", name:"CUET-UG", abbr:"CUET", aliases:["university entrance"], groups:["entrance"], cat:"entrance", level:"12th", scope:"national",
      win:"Once/yr ~May (Notif Feb/Mar)", url:"https://cuet.nta.nic.in", pop:70, tags:["general-awareness","english-language","general-knowledge"], months:{notif:[2],exam:[5]} },
    { id:"clat", name:"CLAT", abbr:"CLAT", aliases:["law entrance","NLU"], groups:["entrance","judiciary"], cat:"entrance", level:"12th", scope:"national",
      win:"Once/yr, exam ~Dec (for next academic year)", url:"https://consortiumofnlus.ac.in", pop:65, tags:["legal-reasoning","english-language","current-affairs","reasoning-logical","quantitative-aptitude"], months:{exam:[12]} },
  ];

  // Per-state official bodies for state-scoped exams (from research §7/§8). name+url used for deep-links.
  window.STATE_PSC = {
    UP:{ name:"Uttar Pradesh", psc:"UPPSC", pscUrl:"https://uppsc.up.nic.in", sub:"UPSSSC", subUrl:"https://upssssc.gov.in", police:"UPPRPB", policeUrl:"https://uppbpb.gov.in" },
    BR:{ name:"Bihar", psc:"BPSC", pscUrl:"https://www.bpsc.bihar.gov.in", sub:"BSSC", subUrl:"https://bssc.bihar.gov.in", police:"CSBC", policeUrl:"https://csbc.bihar.gov.in" },
    MP:{ name:"Madhya Pradesh", psc:"MPPSC", pscUrl:"https://mppsc.mp.gov.in", sub:"MP ESB", subUrl:"https://esb.mp.gov.in" },
    RJ:{ name:"Rajasthan", psc:"RPSC", pscUrl:"https://rpsc.rajasthan.gov.in", sub:"RSMSSB", subUrl:"https://rsmssb.rajasthan.gov.in" },
    MH:{ name:"Maharashtra", psc:"MPSC", pscUrl:"https://mpsc.gov.in" },
    TN:{ name:"Tamil Nadu", psc:"TNPSC", pscUrl:"https://www.tnpsc.gov.in" },
    KA:{ name:"Karnataka", psc:"KPSC", pscUrl:"https://www.kpsc.kar.nic.in" },
    AP:{ name:"Andhra Pradesh", psc:"APPSC", pscUrl:"https://psc.ap.gov.in" },
    TG:{ name:"Telangana", psc:"TGPSC", pscUrl:"https://www.tgpsc.telangana.gov.in" },
    WB:{ name:"West Bengal", psc:"WBPSC", pscUrl:"https://www.wbpsc.gov.in" },
    KL:{ name:"Kerala", psc:"Kerala PSC", pscUrl:"https://www.keralapsc.gov.in" },
    GJ:{ name:"Gujarat", psc:"GPSC", pscUrl:"https://gpsc.gujarat.gov.in", sub:"GSSSB", subUrl:"https://gsssb.gujarat.gov.in" },
    HR:{ name:"Haryana", psc:"HPSC", pscUrl:"https://hpsc.gov.in", sub:"HSSC", subUrl:"https://hssc.gov.in" },
    HP:{ name:"Himachal Pradesh", psc:"HPPSC", pscUrl:"https://www.hppsc.hp.gov.in" },
    PB:{ name:"Punjab", psc:"PPSC", pscUrl:"https://ppsc.gov.in" },
    UK:{ name:"Uttarakhand", psc:"UKPSC", pscUrl:"https://psc.uk.gov.in" },
    JH:{ name:"Jharkhand", psc:"JPSC", pscUrl:"https://www.jpsc.gov.in" },
    CG:{ name:"Chhattisgarh", psc:"CGPSC", pscUrl:"https://psc.cg.gov.in" },
    OD:{ name:"Odisha", psc:"OPSC", pscUrl:"https://www.opsc.gov.in" },
    AS:{ name:"Assam", psc:"APSC", pscUrl:"https://apsc.nic.in" },
    JK:{ name:"Jammu & Kashmir", psc:"JKPSC", pscUrl:"https://jkpsc.nic.in" },
    GA:{ name:"Goa", psc:"GPSC Goa", pscUrl:"https://gpsc.goa.gov.in" },
    AR:{ name:"Arunachal Pradesh", psc:"APPSC", pscUrl:"https://appsc.gov.in" },
    MN:{ name:"Manipur", psc:"MPSC Manipur", pscUrl:"https://mpscmanipur.gov.in" },
    ML:{ name:"Meghalaya", psc:"MPSC Meghalaya", pscUrl:"https://mpsc.nic.in" },
    MZ:{ name:"Mizoram", psc:"MPSC Mizoram", pscUrl:"https://mpsc.mizoram.gov.in" },
    NL:{ name:"Nagaland", psc:"NPSC", pscUrl:"https://npsc.nagaland.gov.in" },
    TR:{ name:"Tripura", psc:"TPSC", pscUrl:"https://tpsc.tripura.gov.in" },
    SK:{ name:"Sikkim", psc:"SPSC Sikkim", pscUrl:"https://spscskm.gov.in" },
    DL:{ name:"Delhi (NCT)", psc:"DSSSB", pscUrl:"https://dsssb.delhi.gov.in" },
  };

  window.INDIAN_STATES = Object.keys(window.STATE_PSC).map(function (c) { return { code: c, name: window.STATE_PSC[c].name }; })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });
})();
