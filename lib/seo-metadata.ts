import type { Metadata } from "next";
import { SITE_BASE_URL } from "@/lib/seo";
import { PIPELINE_SIMULATOR_NAME } from "@/lib/clinical-tools/pipeline-simulator";
import { STATIC_NAVS, type StaticNavEntry } from "@/lib/command-palette";

const STATIC_NAV_BY_URL = new Map<string, StaticNavEntry>(
  STATIC_NAVS.map((entry) => [entry.url, entry])
);

/**
 * Derives a route's SEO metadata config from its Command Palette entry in
 * `STATIC_NAVS` (#3493), guaranteeing canonical path parity without duplicating
 * route URLs across discovery tables.
 */
function paletteRouteConfig(
  url: string,
  overrides: Omit<RouteMetaConfig, "path">
): RouteMetaConfig {
  const entry = STATIC_NAV_BY_URL.get(url);
  if (!entry) {
    throw new Error(
      `Route "${url}" is not registered in STATIC_NAVS (lib/command-palette/static-navs.ts).`
    );
  }
  return {
    title: overrides.title,
    description: overrides.description,
    path: entry.url,
    ...(overrides.canonicalPath !== undefined
      ? { canonicalPath: overrides.canonicalPath }
      : {}),
    ...(overrides.keywords !== undefined
      ? { keywords: overrides.keywords }
      : {}),
    ...(overrides.ogType !== undefined ? { ogType: overrides.ogType } : {}),
    ...(overrides.ogImageType !== undefined
      ? { ogImageType: overrides.ogImageType }
      : {}),
    ...(overrides.inLanguage !== undefined
      ? { inLanguage: overrides.inLanguage }
      : {}),
    ...(overrides.locale !== undefined ? { locale: overrides.locale } : {}),
    ...(overrides.isAccessibleForFree !== undefined
      ? { isAccessibleForFree: overrides.isAccessibleForFree }
      : {}),
  };
}

export interface RouteMetaConfig {
  title: string;
  description: string;
  path: string;
  canonicalPath?: string;
  keywords?: string[];
  ogType?: "website" | "article";
  /** Media type of the route's opengraph-image; screenshot cards are JPEG. Defaults to PNG. */
  ogImageType?: "image/png" | "image/jpeg";
  inLanguage?: string;
  locale?: string;
  isAccessibleForFree?: boolean;
}

export const ROUTE_METADATA_CONFIGS: Record<string, RouteMetaConfig> = {
  clinical: paletteRouteConfig("/clinical", {
    title: "Clinical Data, End to End: The Journey",
    description:
      "One synthetic study followed from protocol and case report forms through SDTM, ADaM and study tables to a governed portfolio, with the evidence for each step.",
    keywords: [
      "Clinical Data Management",
      "CDISC",
      "Case Report Forms",
      "SDTM",
      "Clinical Data Platform",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  clinicalStandards: paletteRouteConfig("/clinical/standards", {
    title: "CDISC Standards Conformance Matrix",
    description:
      "Each CDISC standard a synthetic clinical data pipeline uses, the version it is pinned to, the newest published, and what CDISC CORE and local rules found.",
    keywords: [
      "CDISC",
      "CDISC CORE",
      "SDTM",
      "ADaM",
      "USDM",
      "Conformance Rules",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  clinicalAiGovernance: paletteRouteConfig("/clinical/ai-governance", {
    title: "AI Governance in Clinical Data Work",
    description:
      "How AI-assisted clinical data work is governed on synthetic studies: failure modes, standards and guidance, validation evidence and walkthroughs.",
    keywords: [
      "Clinical AI Governance",
      "FDA AI Guidance",
      "EU GMP Annex 22",
      "ISPE GAMP AI",
      "Clinical Data Validation",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  labs: paletteRouteConfig("/labs", {
    title: "Labs: Studios and Simulators",
    description:
      "Interactive studios and simulators outside clinical data: a proof workspace, a 3D MRI viewer, an outage triage drill and a ski-patrol judgment simulator.",
    keywords: [
      "Interactive Simulators",
      "Proof Assistant",
      "MRI Viewer",
      "Incident Response",
      "Decision Simulation",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  platformArchitecture: paletteRouteConfig("/platform/architecture", {
    title: "Clinical Platform Architecture Views",
    description:
      "The synthetic Clinical Data Platform as conceptual, logical and physical architecture views drawn from one data source, with optional UML and BPMN tags.",
    keywords: [
      "Clinical Data Platform",
      "Architecture Views",
      "Logical Architecture",
      "UML",
      "BPMN",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  platformStrategy: paletteRouteConfig("/platform/strategy", {
    title: "Clinical Platform Strategy Toolkit",
    description:
      "Compare fictional platform vendors with weighted scoring, sensitivity, five-year build versus buy economics, maturity and roadmap tools, then export a memo.",
    keywords: [
      "Clinical Data Platform",
      "Vendor Evaluation",
      "Build vs Buy",
      "NPV",
      "Data Strategy",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  platformPortfolio: paletteRouteConfig("/platform/portfolio", {
    title: "Clinical Portfolio Dashboard",
    description:
      "Eight synthetic studies against their plans: every milestone on one timeline with its slips, and start-up, enrollment and close-out times compared.",
    keywords: [
      "Clinical Portfolio Management",
      "Clinical Data Platform",
      "Study Milestones",
      "Cycle Time Benchmarks",
      "Semantic Layer",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  platformExplore: paletteRouteConfig("/platform/explore", {
    title: "Self-Service Clinical Metrics Explorer",
    description:
      "Pick a governed clinical metric, group and filter it only the ways its semantic layer allows, and see its chart, data table, definition and generated SQL.",
    keywords: [
      "Self-Service Analytics",
      "Semantic Layer",
      "Clinical Data Platform",
      "Governed Metrics",
      "Metric Explorer",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  platformSql: paletteRouteConfig("/platform/sql", {
    title: "In-Browser Clinical SQL Workbench",
    description:
      "Run read-only SQL on a synthetic clinical warehouse in your browser with DuckDB-WASM: saved queries, governed metric SQL in three dialects and a schema browser.",
    keywords: [
      "SQL Workbench",
      "DuckDB-WASM",
      "Clinical Data Platform",
      "Governed Metrics",
      "Data Contracts",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  platformGovernance: paletteRouteConfig("/platform/governance", {
    title: "Clinical Data Governance & Catalog",
    description:
      "Search a synthetic clinical data catalog of products and governed metrics with their owners, stewards, contracts and quality scores, plus a glossary and RACI.",
    keywords: [
      "Data Governance",
      "Data Catalog",
      "Business Glossary",
      "Data Stewardship",
      "Clinical Data Platform",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  platformOperations: paletteRouteConfig("/platform/operations", {
    title: "Clinical Operations Dashboards",
    description:
      "Drill a synthetic sponsor portfolio from study to country to site: enrollment, site activation, queries, deviations and milestones from governed metrics.",
    keywords: [
      "Clinical Operations",
      "Clinical Data Platform",
      "Enrollment Dashboard",
      "Data Management Metrics",
      "Semantic Layer",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  studyData: paletteRouteConfig("/study-data", {
    title: "Study Data Pipeline: USDM to TLFs",
    description:
      "Run a synthetic study from a USDM definition through SDTM, conformance checks, ADaM, Define-XML and tables, then trace any result back to its source.",
    keywords: [
      "Study Data Pipeline",
      "CDISC SDTM",
      "CDISC ADaM",
      "USDM",
      "Define-XML",
      "Analysis Results Standard",
      "Data Lineage",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  studyStudio: paletteRouteConfig("/study-studio", {
    title: "Clinical Study Studio: USDM Workspace",
    description:
      "Work on a USDM study's design, schedule, narrative, analysis intent and randomization as views of one workspace, so every clinical tool reads the same facts.",
    keywords: [
      "Clinical Study Studio",
      "USDM",
      "Study Design",
      "Schedule of Activities",
      "Randomization",
      "CDISC",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  platform: paletteRouteConfig("/platform", {
    title: "Clinical Data Platform Architecture",
    description:
      "Explore a synthetic clinical sponsor portfolio, its governed data architecture, and a capability map linking live demonstrations with planned evidence.",
    keywords: [
      "Clinical Data Platform",
      "Clinical Data Products",
      "Semantic Layer",
      "CDISC",
      "Clinical Operations Analytics",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  blog: paletteRouteConfig("/blog", {
    title: "Engineering Dispatches: Blog",
    description:
      "Cross-project retrospectives and technique write-ups on clinical data engineering, formal verification, accessibility, and browser graphics by Fred de Ruiter.",
    keywords: [
      "Engineering Blog",
      "Clinical Data Engineering",
      "Formal Verification",
      "Accessibility Engineering",
      "Canvas Graphics Engineering",
      "Systems Dispatch Newsletter",
    ],
    ogType: "website",
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  crf: paletteRouteConfig("/crf", {
    title: "CRF Studio: Clinical Form Designer",
    description:
      "Build clinical research forms, add validation rules, and try them with sample data. Explore a browser-based study designer by Fred de Ruiter.",
    keywords: [
      "CRF Studio",
      "Clinical Trial Designer",
      "CDISC CDASH Validator",
      "ODM-XML Editor",
      "EDC Simulator",
      "AST Edit Checks",
      "aCRF Overlays",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  mCrf: {
    title: "Mobile CRF Studio for Clinical Forms",
    description:
      "The clinical research form studio, laid out for a phone. Tap through each section of a form and inspect every field on a small touch screen.",
    path: "/m/crf",
    canonicalPath: "/crf",
    keywords: [
      "Mobile CRF Studio",
      "CDASH Mobile Forms",
      "Clinical Trial eCRF Touch",
      "eCRF Field Inspector",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  },
  patrol: paletteRouteConfig("/patrol", {
    title: "Ski Patrol Shift Studio Simulation",
    description:
      "Work a Midwest ski-patrol shift and make the judgment calls. A deterministic state machine and its dispatch routines decide what comes next.",
    keywords: [
      "Patrol Shift Studio",
      "Ski Patrol Simulator",
      "Mountain Dispatch",
      "Operational Judgment",
      "Finite State Machine",
      "Winter Operations",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  mPatrol: {
    title: "Mobile Ski Patrol Shift Studio",
    description:
      "The ski-patrol judgment simulator, laid out for a phone. Triage calls as they come in and decide how to respond to each emergency in real time.",
    path: "/m/patrol",
    canonicalPath: "/patrol",
    keywords: [
      "Mobile Patrol Studio",
      "Ski Patrol Touch Triage",
      "Emergency Operations Dispatch",
      "Mountain Judgment Engine",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  },
  mProof: {
    title: "Mobile Logical Proof Workspace",
    description:
      "The formal logic proof workspace, laid out for a phone. Build a proof in a step-by-step deduction ledger and spot where a fallacy breaks it.",
    path: "/m/proof",
    canonicalPath: "/proof",
    keywords: [
      "Mobile Proof Workspace",
      "Formal Logic Touch Ledger",
      "Fallacy Diagnostics Mobile",
      "Interactive Theorem Prover",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  },
  mNeuro: {
    title: "Mobile NeuroRecon Studio Viewer",
    description:
      "The brain morphometry viewer, laid out for a phone. Read subcortical volume measures and the FreeSurfer reconstruction status on a touch screen.",
    path: "/m/neuro",
    canonicalPath: "/neuro",
    keywords: [
      "Mobile NeuroRecon Studio",
      "Subcortical Volumetric Touch",
      "FreeSurfer Morphometry Mobile",
      "Neuroimaging Structural Metrics",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  },
  arcade: paletteRouteConfig("/arcade", {
    title: "Arcade: Browser Games and Puzzles",
    description:
      "Try browser games by Fred de Ruiter: a laser loon, a demanding puppy, logic puzzles, clinical trial games, and a smartwatch with little memory to spare.",
    ogImageType: "image/jpeg",
    keywords: [
      "Engineering Arcade",
      "Canvas Physics Games",
      "Next.js 16 Games",
      "Formal Verification Puzzles",
      "Monkey C Simulator",
      "CDISC Arcade",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  laserLoon: paletteRouteConfig("/arcade/laser-loon", {
    title: "Laser Loon: Quest for the State Flag",
    description:
      "Fly F277 Laser Loon through four campaign acts from Lake Minnetonka to the State Capitol dome, blasting rival flags and red tape in this browser game.",
    ogImageType: "image/jpeg",
    keywords: [
      "Laser Loon Game",
      "Minnesota State Flag F277",
      "Canvas Arcade Shooter",
      "Physics Raycasting Engine",
      "TypeScript Game",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  quasiPuzzler: paletteRouteConfig("/arcade/quasi-puzzler", {
    title: "Formal Verification Puzzler Game",
    description:
      "Apply deductive proof tactics to a tree in this Lean-inspired puzzle game and reach a complete proof. Skipping a goal with “sorry” costs you score.",
    ogImageType: "image/jpeg",
    keywords: [
      "Formal Verification Game",
      "Lean Proof Tactics",
      "AST Logic Puzzles",
      "Deductive Type Theory",
      "Canvas Game Engine",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  garminWatch: paletteRouteConfig("/arcade/garmin-watch", {
    title: "Monkey C Mayhem: Garmin 5K Platformer",
    description:
      "Run a 5K platformer on a smartwatch in Monkey C Mayhem: stomp Couch Potatoes, jump Hurdles and keep your Body Battery above zero through five stages.",
    ogImageType: "image/jpeg",
    keywords: [
      "Monkey C Mayhem",
      "Garmin 5K Platformer",
      "Garmin Connect IQ Simulator",
      "Body Battery",
      "Training Effect",
      "Monkey C Game",
      "Smartwatch Engine",
      "Retro MIP Simulator",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  clinicalChaos: paletteRouteConfig("/arcade/clinical-chaos", {
    title: "Clinical Trial Chaos: SDTM Game",
    description:
      "Sort clinical data into SDTM domains, sign the submissions, and keep up with the conveyor belt while the auditor watches. At least there is a restart button.",
    ogImageType: "image/jpeg",
    keywords: [
      "CDISC Compliance Game",
      "SDTM Clinical Mapping",
      "21 CFR Part 11 Simulator",
      "FDA Regulatory Audit",
      "Clinical Informatics Arcade",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  trialAndError: paletteRouteConfig("/arcade/trial-and-error", {
    title: "Trial & Error: Biostat Deckbuilder",
    description:
      "Clinical outputs are the cards. Review tables against the SAP, correct redlines for +Mult, and play Chips × Mult hands to beat the Blinds in this deckbuilder.",
    ogImageType: "image/jpeg",
    keywords: [
      "Biostatistics Deckbuilder",
      "Statistical Analysis Plan QC",
      "TLF Quality Control Game",
      "Clinical Trial Roguelike",
      "Deterministic Scoring Engine",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  studyDirector: paletteRouteConfig("/arcade/study-director", {
    title: "Study Director: Everything Is Fine",
    description:
      "Walk the floor of a CRO and run a clinical study from kickoff to closeout. Talk to your team, visit the sites, and defend your decisions to the FDA.",
    ogImageType: "image/jpeg",
    keywords: [
      "Clinical Study Management Simulator",
      "Study Director Game",
      "Clinical Operations Simulation",
      "FDA Inspection Readiness",
      "Documentation Debt",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  pattyDriveThru: paletteRouteConfig("/arcade/patty-drive-thru", {
    title: "Patty's Drive-Thru: A First-Job Diary",
    description:
      "One drive-thru shift from my first job, as a first-person 3D diary game. Fight the register, re-enter the drinks the machine loses, and never stand still.",
    ogImageType: "image/jpeg",
    keywords: [
      "First-Person 3D Game",
      "Autobiographical Game",
      "Drive-Thru Simulator",
      "React Three Fiber",
      "Diary Game",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  forBetterOrBulk: paletteRouteConfig("/arcade/for-better-or-bulk", {
    title: "For Better or Bulk: Costco Wedding",
    description:
      "Set up our real Costco wedding before the 4:00 ceremony: grill hot dogs, arrange Kirkland roses and stack chairs, solo or as two players on one keyboard.",
    keywords: [
      "Co-op Browser Game",
      "Couch Co-op",
      "Wedding Game",
      "Autobiographical Game",
      "Canvas 2D",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  protocolDrift: paletteRouteConfig("/clinical/pipeline-simulator", {
    title: PIPELINE_SIMULATOR_NAME,
    description:
      "A browser puzzle about the gap between a clean regulatory specification and the messy way people collect clinical data, played as a systems simulation.",
    ogImageType: "image/jpeg",
    keywords: [
      PIPELINE_SIMULATOR_NAME,
      "Clinical Data Architecture",
      "CDISC SDTM",
      "CDISC ADaM",
      "Systems Simulation",
      "Web Worker Simulation",
      "Clinical Data Management",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  retroLabyrinth: paletteRouteConfig("/arcade/retro-labyrinth", {
    title: "Retro Labyrinth: Graveyard Roguelike",
    description:
      "An abandoned codebase, now with corridors. Navigate moving walls, wield developer-themed weapons, and break two wireframe bosses in this browser roguelike.",
    ogImageType: "image/jpeg",
    keywords: [
      "Legacy Code Roguelike",
      "Procedural Dungeon Generation",
      "TSP Maze Algorithm",
      "Wireframe 3D Canvas",
      "Retro Arcade Crawler",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  workingWithDuck: paletteRouteConfig("/arcade/working-with-duck", {
    title: "Working With Duck: Pet Sim Arcade",
    description:
      "You have a deadline. Duck the puppy has a ball. Keep the project and the puppy happy with toys, treats, and park breaks in this browser game.",
    ogImageType: "image/jpeg",
    keywords: [
      "Developer Pet Simulator",
      "Multitasking Coding Game",
      "Puppy Management Arcade",
      "Canvas Physics Animation",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  proof: paletteRouteConfig("/proof", {
    title: "Logical Proof Workspace: Step by Step",
    description:
      "Build a proof one step at a time. Connect premises, try inference rules, and inspect where an argument goes wrong. Export finished proofs to Lean 4 or LaTeX.",
    keywords: [
      "Formal Verification Workspace",
      "Deductive Logic Prover",
      "Mathematical Proof DAG",
      "Interactive Logic Assistant",
      "CLI Proof Terminal",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  simulator: paletteRouteConfig("/simulator", {
    title: "Architectural Archetype Simulator",
    description:
      "Pick an architecture bias, triage a production latency spike and review an async pipeline, then see which architectural archetype your trade-offs map to.",
    keywords: [
      "Architectural Archetype Simulator",
      "Incident Commander Simulator",
      "Production Outage Triage",
      "System Architecture Decision Tree",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  schedule: paletteRouteConfig("/schedule", {
    title: "Book a 30-Minute Chat With Fred",
    description:
      "Pick a time on Google Calendar to talk about a project, ask a question, or say hello. Each booking is a 30-minute Google Meet chat with Fred de Ruiter.",
    keywords: [
      "Clinical Software Coffee Chat",
      "Tech Talk",
      "Side Project Feedback",
      "Frederick de Ruiter Calendar",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  contact: paletteRouteConfig("/contact", {
    title: "Contact Fred: Builds, Bugs, Questions",
    description:
      "Working on something interesting, found an open-source bug, or have a clinical data question? Send Fred de Ruiter a note, or book a video chat to talk it over.",
    keywords: [
      "Contact Frederick de Ruiter",
      "Direct Inquiries",
      "Open-Source Collaboration",
      "Clinical Data Systems",
      "Systems Architecture Collaboration",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  neuro: paletteRouteConfig("/neuro", {
    title: "NeuroRecon Studio: Brain Viewer",
    description:
      "Explore brain surfaces and MRI slices, place control points, and work through simulated reconstruction problems in a FreeSurfer-style pipeline simulator.",
    keywords: [
      "FreeSurfer Cortical Mesh Repair",
      "Neuroimaging CAD Studio",
      "3D Brain Mesh Orthoviews",
      "Euler Characteristic Topology",
      "MRI Slice Inspector",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  stack: paletteRouteConfig("/stack", {
    title: "Under the Hood: How This Site Works",
    description:
      "See how this site works: text layout, browser audio, the application stack, and the checks I use while building it. Demos and source included.",
    keywords: [
      "Next.js 16 Systems Architecture",
      "Pretext Layout Physics",
      "Web Audio API Synthesis",
      "Engineering Quality Invariants",
      "React 19 Server Stack",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  acknowledgments: paletteRouteConfig("/acknowledgments", {
    title: "Open Source Credits and Licenses",
    description:
      "The open source projects this site is built on, each linked to its home, with versions, licenses and why it is used. Full license texts are included.",
    keywords: [
      "Open Source Acknowledgments",
      "Third-Party Licenses",
      "Software Bill of Materials",
      "License Compliance",
      "Next.js React Dependencies",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  merch: paletteRouteConfig("/merch", {
    title: "Laser Loon Merch, Coming Soon",
    description:
      "Laser Loon stickers, shirts, desk mats, mugs and prints, planned at base production cost through Redbubble with no artist markup. The artwork is CC0.",
    keywords: [
      "Laser Loon Merch",
      "Minnesota Flag F277",
      "At-Cost Merchandise",
      "Redbubble",
      "CC0 Artwork",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  wedding: paletteRouteConfig("/wedding", {
    title: "Abbi & Fred: Our Wedding Archive",
    description:
      "An archive of Abbi and Fred's wedding website: the story, the wedding party and photos from the Plummer House in Rochester, Minnesota, on October 10, 2025.",
    keywords: [
      "Abbi and Fred Wedding",
      "Plummer House Wedding",
      "Rochester Minnesota Wedding",
      "Wedding Photos",
      "Wedding Website Archive",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  memeVault: paletteRouteConfig("/arcade/meme-vault", {
    title: "Meme Vault: Soundboard and Trophies",
    description:
      "Play Echo, a memory game on a synthesized browser soundboard, hunt hidden trophies, and enjoy a few jokes about code, clinical data, and the working day.",
    ogImageType: "image/jpeg",
    keywords: [
      "Developer Meme Vault",
      "Web Audio Soundboard",
      "Echo Memory Game",
      "MedTech Easter Eggs",
      "Achievement Trophy Sandbox",
      "Interactive Retro Arcade",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  offline: {
    title: "You’re Offline: Page Not Saved",
    description:
      "This page has not been saved for offline use. Check your connection, retry the page, or open one of the pages already cached in your browser.",
    path: "/offline",
    keywords: [
      "Progressive Web App Shell",
      "Offline Developer Fallback",
      "Service Worker Cache",
      "Resilient Web Recovery",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  },
  caseStudies: paletteRouteConfig("/case-studies", {
    title: "Project Writeups and Case Studies",
    description:
      "Read about the problems, implementation choices, and lessons behind Fred de Ruiter’s clinical data tools, web apps, and side projects, with code on GitHub.",
    keywords: [
      "Engineering Case Studies",
      "Clinical Data Systems",
      "CDISC Standards",
      "Systems Architecture",
      "Full-Stack Software Engineering",
    ],
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  oxidizeMath: paletteRouteConfig("/case-studies/oxidizemath", {
    title: "OxidizeMath: Rust Scientific Computing",
    description:
      "Explore scientific computing in Rust with numerical solvers, compile-time checks, and interactive simulations. Read the OxidizeMath writeup.",
    keywords: [
      "Rust Scientific Computing",
      "Verified Numerical Solvers",
      "PDE Simulation Framework",
      "WebAssembly egui Studio",
    ],
    ogType: "article",
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  laserLoonCaseStudy: paletteRouteConfig("/work/laser-loon", {
    title: "Laser Loon: Artwork & Downloads",
    description:
      "Meet Laser Loon, my Minnesota flag submission, and download the artwork in print and web formats. The eye lasers are included in the download.",
    keywords: [
      "Laser Loon Vector Download",
      "Minnesota State Flag F277",
      "Open Source Vector Master Files",
      "Creative Commons Asset Hub",
      "Graphic Design Case Study",
    ],
    ogType: "article",
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  equiposeRandomization: paletteRouteConfig(
    "/case-studies/equipose-randomization",
    {
      title: "Equipose: Trial Randomization",
      description:
        "Explore reproducible clinical trial randomization in the browser, with generated Python, R, SAS, and Stata code for inspecting the allocation.",
      keywords: [
        "Clinical Trial Randomization Engine",
        "Deterministic Mersenne Twister",
        "Pocock-Simon Minimization",
        "R Python SAS Stata Code Export",
        "Angular",
        "Web Workers",
      ],
      ogType: "article",
      inLanguage: "en-US",
      locale: "en-US",
      isAccessibleForFree: true,
    }
  ),
  lambdaWave: paletteRouteConfig("/case-studies/lambda-wave", {
    title: "Lambda-Wave: Respiratory Motion Radar",
    description:
      "Explore respiratory motion tracking for surface guided radiation therapy using FMCW radar, Haskell signal processing, and C++ sample transport.",
    keywords: [
      "SGRT FMCW Radar System",
      "Haskell DSP Pipeline",
      "IEC 62304 Medical Device Software",
      "Real-Time Respiratory Tracking",
      "Biomedical Radar",
    ],
    ogType: "article",
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  duckDeploy: paletteRouteConfig("/case-studies/duckdeploy", {
    title: "DuckDeploy: Config to Deployed Forms",
    description:
      "Turn JSON Schema into configuration forms, then compile the values into deployment manifests. See how DuckDeploy uses TypeScript and workers.",
    keywords: [
      "JSON Schema UI Compiler",
      "Polymorphic State Machine",
      "Web Worker Form Synthesis",
      "TypeScript Dynamic UI",
      "Dynamic Form State",
    ],
    ogType: "article",
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  cardiacRiskModeling: paletteRouteConfig(
    "/case-studies/cardiac-risk-modeling",
    {
      title: "Inspectable Cardiac Risk Models",
      description:
        "Read a cardiac risk modeling project using Python, XGBoost, and SHAP. Explore data leakage, cross-validation, calibration, and model explanations.",
      keywords: [
        "Clinical Tabular ML Pipeline",
        "Adversarial Validation",
        "Stratified Cross-Validation",
        "LightGBM Risk Calibration",
        "Healthcare Analytics",
      ],
      ogType: "article",
      inLanguage: "en-US",
      locale: "en-US",
      isAccessibleForFree: true,
    }
  ),
  fourGlory: paletteRouteConfig("/case-studies/4glory", {
    title: "4Glory: Does Fred Know Ball?",
    description:
      "Does Fred know ball? Compare basketball opinions with Python and XGBoost predictions on NBA data, using rolling features, walk-forward validation, and SHAP.",
    keywords: [
      "Real-Time Sports Analytics",
      "Expected Points Added EPA",
      "Monte Carlo Game Simulation",
      "High-Throughput Data Pipeline",
      "Basketball Outcome Prediction",
    ],
    ogType: "article",
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  crfXl: paletteRouteConfig("/case-studies/crf-xl", {
    title: "CRF.xl: Spreadsheet to Clinical Forms",
    description:
      "Turn Excel protocol grids into clinical form definitions and ODM-XML exports. Read how CRF.xl handles rules, dependencies, and background work.",
    keywords: [
      "Spreadsheet to CDISC Compiler",
      "CDASH Protocol Workbook Parser",
      "ODM-XML Export Engine",
      "AST Derivation Logic",
      "Clinical Forms",
    ],
    ogType: "article",
    inLanguage: "en-US",
    locale: "en-US",
    isAccessibleForFree: true,
  }),
  designingForMyBrother: paletteRouteConfig(
    "/case-studies/designing-for-my-brother",
    {
      title: "Designing for My Brother: Typography",
      description:
        "A personal case study on cognitive typography: replacing generic fonts with Lexend, Atkinson Hyperlegible, and OpenDyslexic with zero-CLS Pretext reflow.",
      keywords: [
        "Dyslexia Typography",
        "OpenDyslexic",
        "Atkinson Hyperlegible",
        "Lexend",
        "Cognitive Accessibility",
        "Pretext Text Reflow",
        "Zero CLS",
        "WCAG 2.1 AA",
        "ADR 0040",
      ],
      ogType: "article",
      inLanguage: "en-US",
      locale: "en-US",
      isAccessibleForFree: true,
    }
  ),
};

/** Longest title, site name included, that search results show uncut. */
const SEARCH_TITLE_MAX_LENGTH = 60;

/** What the root layout's title template appends to every page title. */
const TITLE_BRAND_SUFFIX = " | Frederick de Ruiter";

/**
 * The page title for a blog post or case study. The section label is added
 * only when the whole title, site name included, still fits in a search
 * result; otherwise it would push the headline's own words out of view.
 *
 * @param headline - The post or study title.
 * @param section - The section label, such as "Blog".
 * @returns The title to pass to `metadata.title`, without the site name.
 */
export function buildArticleTitle(headline: string, section: string): string {
  const labelled = `${headline} | ${section}`;
  return labelled.length + TITLE_BRAND_SUFFIX.length <= SEARCH_TITLE_MAX_LENGTH
    ? labelled
    : headline;
}

const TRAILING_BRAND_PATTERN =
  /\s*[|\-\u2013\u2014]\s*(?:Fred|Frederick)\s+de\s+Ruiter\s*$/i;

/**
 * Helper to construct standardized Next.js Metadata for any route configuration.
 */
export function buildRouteMetadata(config: RouteMetaConfig): Metadata {
  const url = `${SITE_BASE_URL}${config.path}`;
  const ogImageUrl = `${SITE_BASE_URL}${config.path.startsWith("/") ? config.path : "/" + config.path}/opengraph-image`;
  // `config.title` must NOT carry the site name. `title` below is templated by
  // app/layout.tsx (`"%s | Frederick de Ruiter"`), so a config that already
  // ends with it renders the name twice in the browser tab and in search
  // results -- "Under the Hood | Frederick de Ruiter | Frederick de Ruiter".
  // Ten routes shipped that way.
  //
  // OpenGraph and Twitter titles are not templated, so they are branded here
  // instead. The short form is matched as well as the long one: the previous
  // guard tested only "Frederick de Ruiter", so the many configs written
  // "... | Fred de Ruiter" were double-branded in social cards too.
  // Any trailing separator (pipe, hyphen, en/em dash) followed by either name
  // form counts as branded, case-insensitively.
  const alreadyBranded = TRAILING_BRAND_PATTERN.test(config.title);
  const fullTitle = alreadyBranded
    ? config.title
    : `${config.title} | Frederick de Ruiter`;

  const lang = config.inLanguage || config.locale || "en-US";
  const ogLocale = lang.replace("-", "_");

  return {
    title: config.title,
    description: config.description,
    keywords: config.keywords,
    alternates: {
      canonical: config.canonicalPath || config.path,
    },
    openGraph: {
      type: config.ogType || "website",
      url,
      title: fullTitle,
      description: config.description,
      siteName: "Frederick de Ruiter Portfolio",
      locale: ogLocale,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          type: config.ogImageType ?? "image/png",
          alt: fullTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description: config.description,
      creator: "@laser_loon",
      images: [ogImageUrl],
    },
    other: {
      inLanguage: lang,
      isAccessibleForFree: String(config.isAccessibleForFree ?? true),
    },
  };
}
