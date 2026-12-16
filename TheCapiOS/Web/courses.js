/* ============================================================================
 * The Cap — Study COURSE CATALOG (data-rich backbone for the Study section)
 *
 * Maps each exam group (ids match EXAM_GROUPS in exams.js) → its real subjects →
 * {educators (verified active Indian YouTube channels), yt_query (surfaces FULL
 * course PLAYLISTS via the worker's /yt_search?type=playlist), torrent_kw (feeds
 * the torrent engine for the "Download course" action), free (free-platform tags:
 * Khan / NPTEL / SWAYAM / MITOCW)}.
 *
 * Researched + channel-verified (WebSearch) 2026-10-12. NO fabricated video/playlist
 * IDs — content is resolved live at runtime, so nothing here can become a dead link.
 * ========================================================================== */
(function () {
  window.STUDY_COURSES = {
    // ---------- UPSC / Civil Services ----------
    "civil-services": {
      label: "UPSC / Civil Services",
      top_channels: [
        { name: "StudyIQ IAS", note: "GS, bilingual full courses + current affairs" },
        { name: "Drishti IAS", note: "Hindi+English GS, NCERT, current affairs" },
        { name: "Vision IAS", note: "Prelims/Mains analysis, test-series" },
        { name: "Mrunal Patel", note: "Economy, Budget & Economic Survey" },
        { name: "Unacademy UPSC", note: "Multi-educator live classes" },
        { name: "Sansad TV", note: "official debates for GS2 & current affairs" }
      ],
      subjects: [
        { key: "polity", name: "Indian Polity & Constitution", educators: ["Drishti IAS", "StudyIQ IAS"], yt_query: "Indian Polity Laxmikanth full course UPSC", torrent_kw: "UPSC Polity Laxmikanth course" },
        { key: "history", name: "History & Art-Culture", educators: ["StudyIQ IAS", "Drishti IAS"], yt_query: "Modern Indian History Spectrum full course UPSC", torrent_kw: "UPSC Modern History Spectrum lectures", free: ["Khan"] },
        { key: "geography", name: "Geography (Physical, Indian, World)", educators: ["StudyIQ IAS", "Unacademy UPSC"], yt_query: "Geography optional GC Leong full course UPSC", torrent_kw: "UPSC Geography NCERT GC Leong lectures", free: ["Khan"] },
        { key: "economy", name: "Indian Economy", educators: ["Mrunal Patel", "StudyIQ IAS"], yt_query: "Mrunal economy full course UPSC Ramesh Singh", torrent_kw: "UPSC Economy Mrunal Ramesh Singh course", free: ["Khan"] },
        { key: "environment", name: "Environment & Ecology", educators: ["StudyIQ IAS", "Drishti IAS"], yt_query: "Environment and ecology full course UPSC Shankar IAS", torrent_kw: "UPSC Environment Shankar IAS lectures" },
        { key: "science-tech", name: "Science, Tech & Current Affairs", educators: ["StudyIQ IAS", "Sansad TV"], yt_query: "Science and technology current affairs UPSC full course", torrent_kw: "UPSC Science Technology current affairs" },
        { key: "intl-relations", name: "International Relations & Governance (GS2)", educators: ["Sansad TV", "Vision IAS"], yt_query: "International relations UPSC mains GS2 full course", torrent_kw: "UPSC International Relations GS2 lectures" },
        { key: "ethics", name: "Ethics, Integrity & Aptitude (GS4)", educators: ["Drishti IAS", "Unacademy UPSC"], yt_query: "Ethics GS4 Lexicon full course UPSC mains", torrent_kw: "UPSC Ethics GS4 case studies course" },
        { key: "csat", name: "CSAT (Aptitude & Reasoning)", educators: ["StudyIQ IAS", "Unacademy UPSC"], yt_query: "CSAT paper 2 full course UPSC aptitude reasoning", torrent_kw: "UPSC CSAT aptitude reasoning course", free: ["Khan"] }
      ]
    },

    // ---------- SSC & Central Govt ----------
    "ssc-central": {
      label: "SSC & Central Govt",
      top_channels: [
        { name: "Adda247", note: "all SSC subjects + daily current affairs" },
        { name: "StudyIQ Education", note: "GA/GK-GS, current affairs, subject courses" },
        { name: "Study Smart", note: "reasoning + quant (Hindi/Eng)" },
        { name: "Testbook", note: "mock discussion, PYQ, exam analysis" },
        { name: "Mahendras", note: "bank/SSC reasoning, English, quant" },
        { name: "DSL English", note: "English for SSC CGL/CHSL/CPO" }
      ],
      subjects: [
        { key: "quant", name: "Quantitative Aptitude", educators: ["Adda247", "Study Smart", "Rakesh Yadav Readers Publication"], yt_query: "SSC CGL Quantitative Aptitude full course maths", torrent_kw: "SSC CGL maths complete course" },
        { key: "reasoning", name: "General Intelligence & Reasoning", educators: ["Adda247", "Mahendras", "Study Smart"], yt_query: "SSC CGL reasoning full course all topics", torrent_kw: "SSC CGL reasoning complete course" },
        { key: "english", name: "English Language & Comprehension", educators: ["DSL English", "Adda247", "StudyIQ Education"], yt_query: "SSC CGL English full course grammar vocabulary", torrent_kw: "SSC CGL English complete course" },
        { key: "ga", name: "General Awareness (GK/GS)", educators: ["StudyIQ Education", "Adda247"], yt_query: "SSC CGL general awareness GK GS full course", torrent_kw: "SSC CGL general awareness GS complete" },
        { key: "current-affairs", name: "Current Affairs", educators: ["StudyIQ Education", "Adda247"], yt_query: "SSC current affairs 2026 monthly revision", torrent_kw: "SSC current affairs monthly compilation" },
        { key: "computer", name: "Computer Knowledge", educators: ["Adda247", "Testbook"], yt_query: "SSC CHSL computer knowledge full course", torrent_kw: "SSC computer awareness course" }
      ]
    },

    // ---------- Banking & Insurance ----------
    "banking": {
      label: "Banking & Insurance",
      top_channels: [
        { name: "Adda247 Bankers", note: "SBI/IBPS/RBI/LIC live, all subjects" },
        { name: "Oliveboard", note: "DI, speed maths, financial awareness" },
        { name: "Testbook", note: "bank mock discussion, PYQ, strategy" },
        { name: "Study Smart", note: "reasoning + quant" },
        { name: "Mahendras", note: "bank reasoning, English, quant" },
        { name: "StudyIQ Education", note: "banking/financial awareness" }
      ],
      subjects: [
        { key: "quant-di", name: "Quantitative Aptitude & Data Interpretation", educators: ["Adda247 Bankers", "Oliveboard", "Study Smart"], yt_query: "IBPS SBI PO quant DI full course data interpretation", torrent_kw: "bank PO quant DI complete course" },
        { key: "reasoning", name: "Reasoning Ability", educators: ["Mahendras", "Adda247 Bankers", "Study Smart"], yt_query: "SBI IBPS PO reasoning puzzles seating arrangement full course", torrent_kw: "bank PO reasoning complete course" },
        { key: "english", name: "English Language", educators: ["DSL English", "Adda247 Bankers", "Mahendras"], yt_query: "bank PO clerk English full course grammar reading comprehension", torrent_kw: "bank exam English complete course" },
        { key: "banking-awareness", name: "Banking & Financial Awareness", educators: ["Oliveboard", "Adda247 Bankers", "StudyIQ Education"], yt_query: "banking awareness static banking financial awareness full course", torrent_kw: "banking awareness complete notes course" },
        { key: "current-affairs", name: "Current Affairs (Banking)", educators: ["Oliveboard", "Adda247 Bankers", "StudyIQ Education"], yt_query: "banking current affairs 2026 monthly revision", torrent_kw: "banking current affairs monthly compilation" },
        { key: "computer-aptitude", name: "Computer Aptitude", educators: ["Adda247 Bankers", "Testbook"], yt_query: "bank exam computer aptitude awareness full course", torrent_kw: "bank computer awareness course" }
      ]
    },

    // ---------- Railways (RRB) ----------
    "railways": {
      label: "Railways (RRB)",
      top_channels: [
        { name: "Railway Adda247", note: "NTPC/Group-D/ALP/Technician/RPF" },
        { name: "Careerwill", note: "structured RRB classes" },
        { name: "Testbook", note: "RRB PYQ, CBT practice" },
        { name: "Rojgar with Ankit", note: "maths, reasoning, GK, CA" },
        { name: "Parcham Classes", note: "static GK, history, polity, geo" },
        { name: "StudyIQ Education", note: "GS/GK + current affairs" }
      ],
      subjects: [
        { key: "maths", name: "Mathematics", educators: ["Railway Adda247", "Rojgar with Ankit", "Rakesh Yadav Readers Publication"], yt_query: "RRB NTPC Group D maths full course", torrent_kw: "RRB NTPC maths complete course" },
        { key: "reasoning", name: "General Intelligence & Reasoning", educators: ["Railway Adda247", "Rojgar with Ankit", "Careerwill"], yt_query: "RRB NTPC Group D reasoning full course", torrent_kw: "RRB reasoning complete course" },
        { key: "general-science", name: "General Science", educators: ["Utkarsh Classes", "Railway Adda247"], yt_query: "RRB NTPC Group D general science full course physics chemistry biology", torrent_kw: "RRB general science complete course" },
        { key: "general-awareness", name: "General Awareness / Static GK", educators: ["Parcham Classes", "StudyIQ Education", "Railway Adda247"], yt_query: "RRB NTPC general awareness static GK full course", torrent_kw: "RRB NTPC general awareness GK complete" },
        { key: "current-affairs", name: "Current Affairs", educators: ["StudyIQ Education", "Railway Adda247"], yt_query: "railway RRB current affairs 2026 monthly revision", torrent_kw: "railway current affairs monthly compilation" },
        { key: "basic-science-engg", name: "Basic Science & Engineering (ALP/Technician)", educators: ["Careerwill", "Railway Adda247"], yt_query: "RRB ALP Technician basic science and engineering CBT2 full course", torrent_kw: "RRB ALP technician basic science engineering course" }
      ]
    },

    // ---------- Defence ----------
    "defence": {
      label: "Defence (NDA/CDS/AFCAT)",
      top_channels: [
        { name: "Defence Adda247", note: "NDA/CDS/AFCAT/CAPF classes" },
        { name: "Major Kalshi Classes", note: "NDA/CDS/AFCAT/SSB strategy" },
        { name: "Defence Wallah by PW", note: "NDA/CDS/AFCAT subject playlists" },
        { name: "The Tutors Academy", note: "dedicated NDA/CDS/AFCAT coaching" },
        { name: "SSBCrackExams", note: "SSB/AFSB interview prep" },
        { name: "StudyIQ Education", note: "GK/GS + defence current affairs" }
      ],
      subjects: [
        { key: "maths", name: "Mathematics (NDA)", educators: ["Defence Adda247", "Major Kalshi Classes", "Defence Wallah by PW"], yt_query: "NDA maths full course algebra trigonometry calculus", torrent_kw: "NDA maths complete course" },
        { key: "english", name: "English (NDA GAT / CDS / AFCAT)", educators: ["DSL English", "Defence Adda247", "Defence Wallah by PW"], yt_query: "NDA CDS AFCAT English full course grammar vocabulary", torrent_kw: "NDA CDS English complete course" },
        { key: "gat-gk", name: "General Ability Test / GK", educators: ["Defence Adda247", "StudyIQ Education", "Major Kalshi Classes"], yt_query: "NDA GAT general ability test GK full course", torrent_kw: "NDA GAT general knowledge complete course" },
        { key: "general-science", name: "General Science", educators: ["Defence Adda247", "Defence Wallah by PW"], yt_query: "NDA CDS AFCAT general science physics chemistry biology full course", torrent_kw: "NDA general science complete course" },
        { key: "current-affairs", name: "Current Affairs (Defence)", educators: ["StudyIQ Education", "Defence Adda247"], yt_query: "defence NDA CDS AFCAT current affairs 2026 monthly", torrent_kw: "defence current affairs monthly compilation" },
        { key: "ssb-interview", name: "SSB / AFSB Interview", educators: ["SSBCrackExams", "Major Kalshi Classes"], yt_query: "SSB interview preparation complete guide screening psychology GTO", torrent_kw: "SSB interview preparation complete course" }
      ]
    },

    // ---------- Teaching & Lectureship ----------
    "teaching": {
      label: "Teaching & Lectureship",
      top_channels: [
        { name: "Let's LEARN (Himanshi Singh)", note: "CTET/TET CDP & pedagogy" },
        { name: "Teachers Adda247", note: "full CTET/UPTET/Super-TET courses" },
        { name: "Unacademy", note: "UGC NET Paper 1 & 2 + CTET" },
        { name: "PW UGC NET", note: "UGC NET Paper 1 concept + PYQ" },
        { name: "JRFAdda", note: "UGC/CSIR NET MCQ practice & PYQ" },
        { name: "StudyIQ", note: "current affairs / GA support" }
      ],
      subjects: [
        { key: "ctet_cdp", name: "CDP & Pedagogy (CTET/State-TET)", educators: ["Let's LEARN Himanshi Singh", "Teachers Adda247"], yt_query: "CTET CDP child development pedagogy full course Himanshi Singh", torrent_kw: "CTET CDP pedagogy lectures preparation", free: ["SWAYAM"] },
        { key: "ctet_subjects", name: "Subject Papers: EVS/Maths/Science/SST", educators: ["Teachers Adda247", "Let's LEARN Himanshi Singh"], yt_query: "CTET Paper 1 Paper 2 maths EVS science SST full course", torrent_kw: "CTET maths EVS science social studies lectures", free: ["Khan"] },
        { key: "ctet_languages", name: "Language I & II (English/Hindi)", educators: ["Teachers Adda247"], yt_query: "CTET language 1 2 English Hindi pedagogy full course", torrent_kw: "CTET language English Hindi pedagogy lectures" },
        { key: "net_paper1", name: "UGC-NET Paper 1: Teaching & Research Aptitude", educators: ["Unacademy", "PW UGC NET", "Teachers Adda247"], yt_query: "UGC NET Paper 1 teaching research aptitude full course", torrent_kw: "UGC NET Paper 1 teaching research aptitude lectures", free: ["SWAYAM"] },
        { key: "net_subject", name: "UGC-NET Subject Paper 2", educators: ["Unacademy", "PW UGC NET"], yt_query: "UGC NET Paper 2 subject full course lectures", torrent_kw: "UGC NET Paper 2 subject preparation lectures", free: ["SWAYAM", "NPTEL"] },
        { key: "csir_net", name: "CSIR-NET (Life/Chem/Physical/Math/Earth Sci)", educators: ["Unacademy", "Chandu Biology Classes"], yt_query: "CSIR NET life science chemical science full course", torrent_kw: "CSIR NET life science chemical science lectures", free: ["NPTEL", "SWAYAM"] }
      ]
    },

    // ---------- State PSC / Subordinate / Patwari ----------
    "state-exams": {
      label: "State PSC / Subordinate / Patwari",
      top_channels: [
        { name: "Rojgar with Ankit", note: "Hindi SSC/UPSSSC/state-PSC live" },
        { name: "StudyIQ IAS", note: "State PSC GS & current affairs" },
        { name: "Adda247", note: "state-exam batches" },
        { name: "Careerwill", note: "Hindi-medium full courses" },
        { name: "Drishti IAS", note: "State PCS (UPPCS/BPSC/MPPSC) GS" },
        { name: "Physics Wallah", note: "PW state-PSC/Patwari vertical" }
      ],
      subjects: [
        { key: "state-gk", name: "State GK & State-specific GS", educators: ["Rojgar with Ankit", "Drishti IAS"], yt_query: "state GK full course UPPCS MPPSC Rajasthan GK", torrent_kw: "state PSC state GK lectures Hindi" },
        { key: "indian-polity", name: "Indian Polity & Governance", educators: ["StudyIQ IAS", "Drishti IAS"], yt_query: "Polity full course state PSC Hindi Laxmikanth", torrent_kw: "state PSC polity course Hindi" },
        { key: "history-culture", name: "History & Art-Culture", educators: ["StudyIQ IAS", "Careerwill"], yt_query: "Indian history full course state PSC Hindi", torrent_kw: "state PSC history lectures Hindi", free: ["Khan"] },
        { key: "geography", name: "Geography (India + State)", educators: ["Rojgar with Ankit", "StudyIQ IAS"], yt_query: "geography full course state PSC India and state Hindi", torrent_kw: "state PSC geography course Hindi", free: ["Khan"] },
        { key: "economy", name: "Economy & Current Affairs", educators: ["StudyIQ IAS", "Rojgar with Ankit"], yt_query: "Indian economy current affairs state PSC Hindi full course", torrent_kw: "state PSC economy current affairs Hindi" },
        { key: "maths", name: "Quantitative Aptitude / Maths", educators: ["Adda247", "Rojgar with Ankit"], yt_query: "maths full course patwari state exam Hindi short tricks", torrent_kw: "state exam quantitative aptitude Hindi course", free: ["Khan"] },
        { key: "reasoning", name: "Reasoning / Mental Ability", educators: ["Adda247", "Careerwill"], yt_query: "reasoning full course state exam patwari Hindi tricks", torrent_kw: "state exam reasoning course Hindi" },
        { key: "hindi-english", name: "Hindi & English Language", educators: ["Rojgar with Ankit", "Adda247"], yt_query: "Hindi grammar full course state exam patwari", torrent_kw: "state exam Hindi grammar course" },
        { key: "land-records", name: "Land Records / Revenue (Patwari/Lekhpal)", educators: ["Rojgar with Ankit", "Physics Wallah"], yt_query: "patwari lekhpal land record revenue full course Hindi", torrent_kw: "patwari lekhpal land record revenue course" }
      ]
    },

    // ---------- State Police (Constable / SI) ----------
    "state-police": {
      label: "State Police (Constable / SI)",
      top_channels: [
        { name: "Police Adda247", note: "all-India police practice" },
        { name: "Rojgar with Ankit", note: "UP/Delhi/Bihar/Raj police live" },
        { name: "Careerwill", note: "Hindi police batches" },
        { name: "Physics Wallah", note: "PW Defence/Police vertical" },
        { name: "Khan Sir Patna", note: "Hindi GK/GS for police aspirants" }
      ],
      subjects: [
        { key: "reasoning", name: "Reasoning / General Intelligence", educators: ["Police Adda247", "Rojgar with Ankit"], yt_query: "reasoning full course police constable SI Hindi short tricks", torrent_kw: "police constable reasoning course Hindi" },
        { key: "maths", name: "Numerical Ability / Maths", educators: ["Police Adda247", "Careerwill"], yt_query: "maths full course police constable SI Hindi", torrent_kw: "police constable maths course Hindi", free: ["Khan"] },
        { key: "gk-gs", name: "General Knowledge & General Science", educators: ["Khan Sir Patna", "Rojgar with Ankit"], yt_query: "GK GS full course police constable SI Hindi", torrent_kw: "police constable GK GS course Hindi" },
        { key: "current-affairs", name: "Current Affairs", educators: ["Police Adda247", "StudyIQ IAS"], yt_query: "current affairs full course police exam Hindi", torrent_kw: "police exam current affairs Hindi" },
        { key: "hindi-language", name: "Hindi Language & Grammar", educators: ["Rojgar with Ankit", "Careerwill"], yt_query: "Hindi grammar full course police constable SI", torrent_kw: "police constable Hindi grammar course" },
        { key: "state-specific", name: "State-specific GK & Law basics", educators: ["Rojgar with Ankit", "Police Adda247"], yt_query: "state GK police constable SI full course Hindi UP Bihar Rajasthan", torrent_kw: "state police GK constitution basics course Hindi" }
      ]
    },

    // ---------- Judiciary (PCS-J) / CLAT-Law ----------
    "judiciary": {
      label: "Judiciary (PCS-J) / Law",
      top_channels: [
        { name: "StudyIQ Judiciary", note: "PCS-J + CLAT, legal CA, bare acts" },
        { name: "Vidhi Judicial Academy", note: "free judiciary foundation course" },
        { name: "Unacademy CLAT", note: "CLAT legal reasoning, GK" },
        { name: "LAW STUDY", note: "state civil-judge/HJS coverage" },
        { name: "Your Lordships", note: "crash courses for PCS-J" },
        { name: "Finology Legal", note: "concept-based law / legal CA" }
      ],
      subjects: [
        { key: "constitution", name: "Constitutional Law", educators: ["StudyIQ Judiciary", "Vidhi Judicial Academy"], yt_query: "Constitutional law full course judiciary PCS-J", torrent_kw: "judiciary constitutional law lectures" },
        { key: "criminal-law", name: "Criminal & Procedural Law (CrPC/BNSS, IPC/BNS, Evidence)", educators: ["Vidhi Judicial Academy", "LAW STUDY"], yt_query: "CrPC IPC Evidence Act full course judiciary PCS-J BNS BNSS", torrent_kw: "judiciary CrPC IPC Evidence lectures" },
        { key: "civil-law", name: "Civil Law (CPC, Contract, Property, Specific Relief)", educators: ["StudyIQ Judiciary", "LAW STUDY"], yt_query: "CPC Contract Act Transfer of Property full course judiciary", torrent_kw: "judiciary CPC contract property law lectures" },
        { key: "legal-reasoning", name: "Legal Reasoning (CLAT)", educators: ["Unacademy CLAT", "LegalEdge"], yt_query: "legal reasoning full course CLAT new pattern", torrent_kw: "CLAT legal reasoning course" },
        { key: "legal-gk", name: "Legal GK & Current Affairs", educators: ["StudyIQ Judiciary", "Finology Legal"], yt_query: "legal current affairs GK full course CLAT judiciary", torrent_kw: "CLAT judiciary legal current affairs" },
        { key: "english", name: "English & Comprehension (CLAT)", educators: ["Unacademy CLAT", "LAW STUDY"], yt_query: "English comprehension full course CLAT law entrance", torrent_kw: "CLAT English comprehension course" }
      ]
    },

    // ---------- Engineering Govt Jobs ----------
    "engineering-govt": {
      label: "Engineering Govt Jobs",
      top_channels: [
        { name: "NPTEL", note: "free IIT/IISc lectures by branch (also on Academic Torrents)" },
        { name: "Made Easy", note: "ESE/IES & GATE institute lectures" },
        { name: "GATE Wallah (PW)", note: "GATE + ESE classes, PYQ" },
        { name: "Engineers Wallah (AE/JE)", note: "SSC-JE/AE, RRB-JE, state JE" },
        { name: "Adda247 Engineers", note: "JE technical practice" },
        { name: "SSC Wallah", note: "SSC & railway non-technical" }
      ],
      subjects: [
        { key: "ese-technical", name: "ESE/IES — Branch Technical", educators: ["Made Easy", "NPTEL", "GATE Wallah PW"], yt_query: "ESE IES civil mechanical electrical technical full course", torrent_kw: "ESE IES Made Easy branch lectures notes", free: ["NPTEL", "SWAYAM"] },
        { key: "ese-gs", name: "ESE Paper 1 — GS & Engineering Aptitude", educators: ["Made Easy", "StudyIQ"], yt_query: "ESE general studies engineering aptitude paper 1 full course", torrent_kw: "ESE general studies engineering aptitude lectures" },
        { key: "gate-branch", name: "GATE — Core Branch Subjects", educators: ["GATE Wallah PW", "NPTEL", "Made Easy"], yt_query: "GATE CSE ECE ME EE CE full course branch subjects", torrent_kw: "GATE branch lectures NPTEL Made Easy full course", free: ["NPTEL", "SWAYAM"] },
        { key: "gate-maths", name: "GATE — Engineering Maths + Aptitude", educators: ["GATE Wallah PW", "NPTEL"], yt_query: "GATE engineering mathematics general aptitude full course", torrent_kw: "GATE engineering mathematics aptitude lectures", free: ["NPTEL", "Khan"] },
        { key: "ssc-je", name: "SSC-JE / RRB-JE — Technical", educators: ["Engineers Wallah AE JE", "Adda247 Engineers", "NPTEL"], yt_query: "SSC JE RRB JE civil mechanical electrical technical full course", torrent_kw: "SSC JE RRB JE technical civil mechanical electrical lectures", free: ["NPTEL"] },
        { key: "je-reasoning", name: "SSC-JE / RRB-JE — Reasoning & GA", educators: ["SSC Wallah", "Adda247 Engineers", "StudyIQ"], yt_query: "SSC JE RRB JE reasoning general awareness non technical", torrent_kw: "SSC JE reasoning general awareness preparation" }
      ]
    },

    // ---------- College Entrance ----------
    "entrance": {
      label: "College Entrance",
      top_channels: [
        { name: "Physics Wallah", note: "JEE/NEET full courses, large free tier" },
        { name: "Vedantu", note: "JEE/NEET live + recorded, free" },
        { name: "Unacademy", note: "JEE/NEET/CLAT free classes" },
        { name: "ALLEN", note: "JEE/NEET free concept + crash content" },
        { name: "Khan Academy", note: "free NCERT-aligned Physics/Chem/Math/Bio" },
        { name: "Law Prep Tutorial", note: "CLAT legal GK + newspaper" }
      ],
      subjects: [
        { key: "physics", name: "Physics (JEE/NEET)", educators: ["Physics Wallah", "Khan Academy", "Vedantu"], yt_query: "JEE NEET Physics full course class 11 12 free playlist", torrent_kw: "JEE Physics HC Verma lectures full course", free: ["Khan", "NPTEL"] },
        { key: "chemistry", name: "Chemistry (JEE/NEET)", educators: ["Physics Wallah", "Vedantu", "Khan Academy"], yt_query: "JEE NEET Chemistry full course physical organic inorganic class 11 12", torrent_kw: "JEE NEET Chemistry full lectures NCERT", free: ["Khan"] },
        { key: "maths", name: "Mathematics (JEE)", educators: ["Physics Wallah", "Vedantu", "Unacademy"], yt_query: "JEE Maths full course class 11 12 calculus algebra free", torrent_kw: "JEE Mathematics full lectures Cengage", free: ["Khan"] },
        { key: "biology", name: "Biology (NEET)", educators: ["Physics Wallah", "Vedantu", "ALLEN"], yt_query: "NEET Biology full course class 11 12 NCERT free", torrent_kw: "NEET Biology full lectures NCERT", free: ["Khan"] },
        { key: "clat-legal", name: "Legal + Logical Reasoning (CLAT)", educators: ["Law Prep Tutorial", "LegalEdge", "Unacademy"], yt_query: "CLAT legal reasoning logical reasoning full course free", torrent_kw: "CLAT legal reasoning preparation lectures" },
        { key: "clat-english-gk", name: "English + Current Affairs/GK (CLAT)", educators: ["Law Prep Tutorial", "LegalEdge"], yt_query: "CLAT English comprehension current affairs GK 2026 free", torrent_kw: "CLAT GK current affairs English preparation" },
        { key: "cuet", name: "CUET-UG (domain + general + language)", educators: ["Physics Wallah", "Vedantu", "Unacademy"], yt_query: "CUET UG full course general test domain subjects free", torrent_kw: "CUET UG preparation lectures general test", free: ["Khan"] }
      ]
    }
  };

  /* Free-platform display labels (used by the Study UI to badge a subject's reliable free sources). */
  window.STUDY_FREE_PLATFORMS = {
    Khan: "Khan Academy", NPTEL: "NPTEL (IIT)", SWAYAM: "SWAYAM", MITOCW: "MIT OCW"
  };

  /* Map a picked exam (from EXAM_CATALOG) to its course-catalog group via the exam's groups[]. */
  window.courseGroupsForExam = function (exam) {
    if (!exam || !exam.groups) return [];
    return exam.groups.filter(function (g) { return window.STUDY_COURSES[g]; });
  };
})();
