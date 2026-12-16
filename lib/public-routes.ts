import { STATIC_NAVS, type StaticNavEntry } from "@/lib/command-palette";

/**
 * The public route catalog shared by offline precaching and page benchmarks.
 *
 * Route membership belongs here so a first-class page cannot be benchmarked
 * without also being available to the service worker's application shell.
 * Palette-backed entries resolve their canonical path from `STATIC_NAVS`
 * (#3494); non-palette routes (`/`, `/offline`, `/m/*`, and dynamic case-study
 * slugs outside the Command Palette) remain explicit entries.
 */
export interface PublicRouteDefinition {
  path: string;
  name: string;
  category: "top-level" | "case-study" | "arcade" | "tool";
}

const STATIC_NAV_BY_URL = new Map<string, StaticNavEntry>(
  STATIC_NAVS.map((entry) => [entry.url, entry])
);

/**
 * Derives a public route definition from its Command Palette entry in
 * `STATIC_NAVS` (#3494), failing fast at module load time if missing.
 */
function palettePublicRoute(
  url: string,
  metadata: Omit<PublicRouteDefinition, "path">
): PublicRouteDefinition {
  const entry = STATIC_NAV_BY_URL.get(url);
  if (!entry) {
    throw new Error(
      `Route "${url}" is not registered in STATIC_NAVS (lib/command-palette/static-navs.ts).`
    );
  }
  return {
    path: entry.url,
    name: metadata.name,
    category: metadata.category,
  };
}

export const PUBLIC_ROUTE_REGISTRY = [
  { path: "/", name: "Homepage (Pretext & Bio)", category: "top-level" },
  palettePublicRoute("/case-studies", {
    name: "Case Studies Index",
    category: "top-level",
  }),
  palettePublicRoute("/blog", {
    name: "Blog / Engineering Dispatches",
    category: "top-level",
  }),
  palettePublicRoute("/arcade", { name: "Arcade Hub", category: "top-level" }),
  palettePublicRoute("/clinical", {
    name: "Clinical Journey Overview",
    category: "top-level",
  }),
  palettePublicRoute("/clinical/standards", {
    name: "CDISC Standards Conformance Matrix",
    category: "tool",
  }),
  palettePublicRoute("/clinical/ai-governance", {
    name: "Clinical AI Governance",
    category: "tool",
  }),
  palettePublicRoute("/labs", { name: "Labs Overview", category: "top-level" }),
  palettePublicRoute("/proof", {
    name: "Formal Proof Studio",
    category: "tool",
  }),
  { path: "/m/proof", name: "Mobile Formal Proof Studio", category: "tool" },
  palettePublicRoute("/neuro", {
    name: "Neuro 3D Simulator",
    category: "tool",
  }),
  { path: "/m/neuro", name: "Mobile Neuro 3D Simulator", category: "tool" },
  palettePublicRoute("/crf", { name: "CRF Builder & AST", category: "tool" }),
  palettePublicRoute("/platform", {
    name: "Clinical Data Platform",
    category: "tool",
  }),
  palettePublicRoute("/study-data", {
    name: "Study Data Pipeline",
    category: "tool",
  }),
  palettePublicRoute("/study-studio", {
    name: "Clinical Study Studio",
    category: "tool",
  }),
  palettePublicRoute("/platform/architecture", {
    name: "Platform Architecture Views",
    category: "tool",
  }),
  palettePublicRoute("/platform/strategy", {
    name: "Platform Strategy Toolkit",
    category: "tool",
  }),
  palettePublicRoute("/platform/operations", {
    name: "Clinical Operations Dashboards",
    category: "tool",
  }),
  palettePublicRoute("/platform/portfolio", {
    name: "Clinical Portfolio Dashboard",
    category: "tool",
  }),
  palettePublicRoute("/platform/explore", {
    name: "Self-Service Clinical Metrics Explorer",
    category: "tool",
  }),
  palettePublicRoute("/platform/sql", {
    name: "In-Browser Clinical SQL Workbench",
    category: "tool",
  }),
  palettePublicRoute("/platform/governance", {
    name: "Clinical Data Governance & Catalog",
    category: "tool",
  }),
  { path: "/m/crf", name: "Mobile CRF Builder & AST", category: "tool" },
  palettePublicRoute("/patrol", {
    name: "Patrol Shift Studio",
    category: "tool",
  }),
  { path: "/m/patrol", name: "Mobile Patrol Shift Studio", category: "tool" },
  palettePublicRoute("/simulator", {
    name: "Architectural Archetype Simulator",
    category: "tool",
  }),
  palettePublicRoute("/schedule", {
    name: "Schedule / Calendar",
    category: "top-level",
  }),
  palettePublicRoute("/contact", { name: "Contact", category: "top-level" }),
  palettePublicRoute("/stack", {
    name: "Architecture & Stack",
    category: "top-level",
  }),
  palettePublicRoute("/acknowledgments", {
    name: "Open Source Acknowledgments",
    category: "top-level",
  }),
  palettePublicRoute("/merch", {
    name: "Laser Loon Merch",
    category: "top-level",
  }),
  palettePublicRoute("/wedding", {
    name: "Wedding Archive",
    category: "top-level",
  }),
  {
    path: "/offline",
    name: "Offline Fallback View",
    category: "top-level",
  },
  {
    path: "/case-studies/clinical-data-mapper",
    name: "CS: Clinical Data Mapper",
    category: "case-study",
  },
  {
    path: "/case-studies/cadence-clinical",
    name: "CS: Cadence Clinical",
    category: "case-study",
  },
  {
    path: "/case-studies/imednet-python-sdk",
    name: "CS: iMedNet SDK",
    category: "case-study",
  },
  {
    path: "/case-studies/wedding-website",
    name: "CS: Wedding Platform",
    category: "case-study",
  },
  {
    path: "/case-studies/hono-kiln",
    name: "CS: Hono-Kiln Runtime",
    category: "case-study",
  },
  palettePublicRoute("/case-studies/oxidizemath", {
    name: "CS: OxidizeMath",
    category: "case-study",
  }),
  {
    path: "/case-studies/laser-loon",
    name: "CS: Laser Loon",
    category: "case-study",
  },
  palettePublicRoute("/work/laser-loon", {
    name: "CS: Laser Loon Work Route",
    category: "case-study",
  }),
  palettePublicRoute("/case-studies/equipose-randomization", {
    name: "CS: Equipose Randomization",
    category: "case-study",
  }),
  palettePublicRoute("/case-studies/lambda-wave", {
    name: "CS: Lambda-Wave Radar",
    category: "case-study",
  }),
  palettePublicRoute("/case-studies/duckdeploy", {
    name: "CS: DuckDeploy Dynamic UI",
    category: "case-study",
  }),
  palettePublicRoute("/case-studies/cardiac-risk-modeling", {
    name: "CS: Cardiac Risk Modeling",
    category: "case-study",
  }),
  palettePublicRoute("/case-studies/4glory", {
    name: "CS: 4Glory Sports Analytics",
    category: "case-study",
  }),
  palettePublicRoute("/case-studies/crf-xl", {
    name: "CS: CRF.xl CDISC Compiler",
    category: "case-study",
  }),
  palettePublicRoute("/case-studies/designing-for-my-brother", {
    name: "CS: Designing for My Brother",
    category: "case-study",
  }),
  palettePublicRoute("/arcade/working-with-duck", {
    name: "Game: Duck Canvas Engine",
    category: "arcade",
  }),
  palettePublicRoute("/arcade/laser-loon", {
    name: "Game: Laser Loon",
    category: "arcade",
  }),
  palettePublicRoute("/arcade/quasi-puzzler", {
    name: "Game: Quasi Puzzler",
    category: "arcade",
  }),
  palettePublicRoute("/arcade/garmin-watch", {
    name: "Game: Garmin Watch",
    category: "arcade",
  }),
  palettePublicRoute("/arcade/clinical-chaos", {
    name: "Game: Clinical Chaos",
    category: "arcade",
  }),
  palettePublicRoute("/arcade/trial-and-error", {
    name: "Game: Trial & Error",
    category: "arcade",
  }),
  palettePublicRoute("/arcade/study-director", {
    name: "Game: Study Director",
    category: "arcade",
  }),
  palettePublicRoute("/arcade/patty-drive-thru", {
    name: "Game: Patty's Drive-Thru",
    category: "arcade",
  }),
  palettePublicRoute("/arcade/for-better-or-bulk", {
    name: "Game: For Better or Bulk",
    category: "arcade",
  }),
  palettePublicRoute("/clinical/pipeline-simulator", {
    name: "Trial Data Pipeline Simulator",
    category: "tool",
  }),
  palettePublicRoute("/arcade/retro-labyrinth", {
    name: "Game: Retro Labyrinth",
    category: "arcade",
  }),
  palettePublicRoute("/arcade/meme-vault", {
    name: "Game: Secret Meme Vault",
    category: "arcade",
  }),
] as const satisfies readonly PublicRouteDefinition[];

export const PUBLIC_ROUTE_PATHS = PUBLIC_ROUTE_REGISTRY.map(({ path }) => path);
