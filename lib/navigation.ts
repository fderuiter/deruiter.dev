/**
 * The site's navigation, as data.
 *
 * The top bar, the mobile drawer and the footer all read these groups, so a
 * page is added in one place and cannot be listed under different names or
 * different headings on different surfaces. The command palette keeps its own
 * richer entries (previews, tags) and a test checks that it covers every href
 * here.
 *
 * This module holds no JSX: icons are named by key and drawn by the
 * components. The structure follows issue #1842, regrouped by #2952.
 */

import { CLINICAL_JOURNEY, type JourneyStepId } from "./clinical-journey";
import { PIPELINE_SIMULATOR_PATH } from "./clinical-tools/pipeline-simulator";
import { ARCADE_REGISTRY } from "./arcade/registry";
import { MERCH_STORE_STATUS, type MerchStoreStatus } from "./merch-data";
import { STATIC_NAVS, type StaticNavEntry } from "@/lib/command-palette";

const STATIC_NAV_BY_URL = new Map<string, StaticNavEntry>(
  STATIC_NAVS.map((entry) => [entry.url, entry])
);

/**
 * Resolves an internal route URL against `STATIC_NAVS` (#3494), failing fast
 * at module load time if the route is missing from the Command Palette catalog.
 */
function paletteNavUrl(url: string): string {
  const entry = STATIC_NAV_BY_URL.get(url);
  if (!entry) {
    throw new Error(
      `Route "${url}" is not registered in STATIC_NAVS (lib/command-palette/static-navs.ts).`
    );
  }
  return entry.url;
}

/**
 * Derives an internal navigation item from its Command Palette entry in
 * `STATIC_NAVS` (#3494) while keeping menu-specific presentation metadata
 * (`icon`, `tone`, `mobileHref`, `badge`, `hiddenFor`, `step`) in this module.
 */
function paletteNavItem(url: string, config: Omit<NavItem, "href">): NavItem {
  return {
    ...config,
    href: paletteNavUrl(url),
  };
}

/** Names an icon the components know how to draw. */
export type NavIconKey =
  | "arcade"
  | "laser-loon"
  | "merch"
  | "puzzle"
  | "watch"
  | "shield"
  | "cards"
  | "clipboard"
  | "headset"
  | "rings"
  | "terminal"
  | "duck"
  | "vault"
  | "spreadsheet"
  | "brain"
  | "cpu"
  | "heart"
  | "activity"
  | "user"
  | "calendar"
  | "github"
  | "article";

/** Accent used for an item's icon. */
export type NavTone = "cyan" | "amber" | "emerald" | "purple";

/** Which reading mode hides an item, where one does. */
export type NavHiddenFor = "behind-the-scenes";

/** One destination. */
export interface NavItem {
  /** Stable id, also the React key. */
  id: string;
  title: string;
  subtitle: string;
  href: string;
  /** Phone-sized variant of the page, used by the mobile drawer. */
  mobileHref?: string;
  icon: NavIconKey;
  tone: NavTone;
  /** Short label shown beside the item in the drawer. */
  badge?: string;
  /** Opens off-site, so it gets an arrow and a new tab. */
  external?: boolean;
  /** Reading mode that hides this item. */
  hiddenFor?: NavHiddenFor;
  /** Position on the clinical journey, shown before the title. */
  step?: number;
}

/** A labelled run of items inside a menu. */
export interface NavSection {
  id: string;
  /** Heading shown above the items. Omitted for a menu with one run. */
  label?: string;
  items: NavItem[];
}

/** One entry in the top bar. */
export interface NavGroup {
  id: "clinical" | "labs" | "arcade" | "writing" | "about" | "contact";
  label: string;
  /** Where the label goes when it is a plain link, or the menu's overview. */
  href: string;
  /**
   * Text of the link to the group's own overview page, shown at the foot of
   * its menu. Omitted when the overview is already a menu entry or a section
   * of another page.
   */
  overviewLabel?: string;
  /**
   * The group has no overview page of its own (its href is its first entry),
   * so it adds no parent crumb to the pages it lists.
   */
  noBreadcrumb?: boolean;
  /** Menu contents. A group with no sections is a plain link. */
  sections: NavSection[];
  /** Paths and path prefixes that mark the group as the current one. */
  activeWhen: {
    exact?: string[];
    prefixes?: string[];
    /** Paths that match a prefix but belong to another group. */
    except?: string[];
  };
}

/** Presentation of each journey step that is a page in the Clinical menu. */
const JOURNEY_MENU_STYLE: Partial<
  Record<JourneyStepId, Omit<NavItem, "title" | "href" | "step">>
> = {
  design: {
    id: "study-studio",
    subtitle: "Design a USDM study's protocol, schedule and randomization",
    icon: "clipboard",
    tone: "amber",
    badge: "Studio",
  },
  collect: {
    id: "crf-studio",
    subtitle: "Design the forms and enter data as a site would",
    mobileHref: "/m/crf",
    icon: "spreadsheet",
    tone: "amber",
    badge: "CDISC",
  },
  consequences: {
    id: "protocol-drift",
    subtitle: "A clinical data pipeline under pressure",
    icon: "shield",
    tone: "amber",
    badge: "Simulation",
  },
  tabulate: {
    id: "study-data",
    subtitle: "One synthetic study from USDM to tables, traced end to end",
    icon: "spreadsheet",
    tone: "amber",
    badge: "Lineage",
  },
  govern: {
    id: "clinical-platform",
    subtitle: "Eight synthetic studies governed as one portfolio",
    icon: "cpu",
    tone: "amber",
    badge: "Platform",
  },
};

/**
 * The journey's pages in journey order. The order and titles come from
 * `lib/clinical-journey.ts`, so the menu and the journey strip on each page
 * cannot disagree; the case-study step is reached from Writing instead.
 */
const JOURNEY_ITEMS: NavItem[] = CLINICAL_JOURNEY.flatMap((step, index) => {
  const style = JOURNEY_MENU_STYLE[step.id];
  return style
    ? [
        paletteNavItem(step.href, {
          ...style,
          title: step.title,
          step: index + 1,
        }),
      ]
    : [];
});

/** Tools that hang off the Clinical Data Platform hub. */
export const PLATFORM_TOOL_ITEMS: NavItem[] = [
  paletteNavItem("/platform/portfolio", {
    id: "platform-portfolio",
    title: "Portfolio Dashboard",
    subtitle: "Every study's milestones and cycle times side by side",
    icon: "activity",
    tone: "amber",
    badge: "Dashboards",
  }),
  paletteNavItem("/platform/operations", {
    id: "platform-operations",
    title: "Operations Dashboards",
    subtitle: "Portfolio to site drill-down from governed metrics",
    icon: "activity",
    tone: "amber",
    badge: "Dashboards",
  }),
  paletteNavItem("/platform/explore", {
    id: "platform-explore",
    title: "Study metrics explorer (Metrics Explorer)",
    subtitle: "Group and filter any governed metric, and see its SQL",
    icon: "spreadsheet",
    tone: "amber",
    badge: "Self-service",
  }),
  paletteNavItem("/platform/sql", {
    id: "platform-sql",
    title: "Query workbench (SQL Workbench)",
    subtitle: "Run read-only SQL on the warehouse in your browser",
    icon: "terminal",
    tone: "amber",
    badge: "Runs in your browser",
  }),
  paletteNavItem("/platform/governance", {
    id: "platform-governance",
    title: "Data rules and catalog (Data Governance)",
    subtitle: "The catalog, glossary, stewardship and policies",
    icon: "shield",
    tone: "amber",
  }),
  paletteNavItem("/platform/architecture", {
    id: "platform-architecture",
    title: "Architecture views",
    subtitle: "Conceptual, logical and physical views of the platform",
    icon: "cpu",
    tone: "amber",
  }),
  paletteNavItem("/platform/strategy", {
    id: "platform-strategy",
    title: "Vendor scoring (Platform Strategy)",
    subtitle: "Fictional vendor scoring and investment decisions",
    icon: "clipboard",
    tone: "amber",
    badge: "Toolkit",
  }),
];

/** Evidence about the clinical work as a whole, not one journey step. */
const CLINICAL_EVIDENCE_ITEMS: NavItem[] = [
  paletteNavItem("/clinical/standards", {
    id: "clinical-standards",
    title: "Standards Conformance",
    subtitle: "Every CDISC standard, its version and what checked it",
    icon: "shield",
    tone: "amber",
    badge: "CDISC",
  }),
  paletteNavItem("/clinical/ai-governance", {
    id: "clinical-ai-governance",
    title: "AI Governance",
    subtitle:
      "Failure modes, guidance references and validation checks for AI in clinical data",
    icon: "shield",
    tone: "amber",
    badge: "AI",
  }),
];

const LABS_ITEMS: NavItem[] = [
  paletteNavItem("/proof", {
    id: "proof-workspace",
    title: "Proof Workspace",
    subtitle: "Build a proof, one step at a time",
    mobileHref: "/m/proof",
    icon: "brain",
    tone: "purple",
    badge: "AST",
  }),
  paletteNavItem("/neuro", {
    id: "neuro-studio",
    title: "NeuroRecon Studio",
    subtitle: "Interactive 3D MRI brain viewer",
    mobileHref: "/m/neuro",
    icon: "brain",
    tone: "emerald",
    badge: "3D MRI",
  }),
  paletteNavItem("/simulator", {
    id: "incident-simulator",
    title: "Incident Simulator",
    subtitle: "Architecture bias and outage triage",
    icon: "activity",
    tone: "cyan",
    badge: "Outage Drill",
    hiddenFor: "behind-the-scenes",
  }),
  paletteNavItem("/patrol", {
    id: "patrol-shift",
    title: "Patrol Shift",
    subtitle: "Midwest ski-patrol operational judgment simulator",
    mobileHref: "/m/patrol",
    icon: "shield",
    tone: "cyan",
    badge: "Judgment",
  }),
];

const ARCADE_HUB_ITEMS: NavItem[] = [
  paletteNavItem("/arcade", {
    id: "arcade-hub",
    title: "Arcade Hub",
    subtitle: "Every game in one place",
    icon: "arcade",
    tone: "cyan",
  }),
];

/** Games about clinical research and the work around it. */
const ARCADE_CLINICAL_ITEMS: NavItem[] = [
  paletteNavItem("/arcade/study-director", {
    id: "study-director",
    title: "Study Director",
    subtitle: "Run a clinical study. Everything is fine.",
    icon: "clipboard",
    tone: "cyan",
  }),
  paletteNavItem("/arcade/trial-and-error", {
    id: "trial-and-error",
    title: "Trial & Error: Biostat Ops",
    subtitle: "Clinical-output roguelike deckbuilder",
    icon: "cards",
    tone: "cyan",
  }),
  paletteNavItem("/arcade/clinical-chaos", {
    id: "clinical-chaos",
    title: "Clinical Trial Chaos",
    subtitle: "Fast-paced medical trial simulator",
    icon: "shield",
    tone: "cyan",
  }),
];

/** Games drawn from Fred's own life. */
const ARCADE_LIFE_ITEMS: NavItem[] = [
  paletteNavItem("/arcade/laser-loon", {
    id: "laser-loon",
    title: "Laser Loon",
    subtitle: "A loon, lasers, and a trip to the Capitol",
    icon: "laser-loon",
    tone: "cyan",
  }),
  paletteNavItem("/arcade/patty-drive-thru", {
    id: "patty-drive-thru",
    title: "Patty's Drive-Thru",
    subtitle: "One shift at my first job, in first person",
    icon: "headset",
    tone: "cyan",
  }),
  paletteNavItem("/arcade/for-better-or-bulk", {
    id: "for-better-or-bulk",
    title: "For Better or Bulk",
    subtitle: "Set up our Costco wedding before 4:00",
    icon: "rings",
    tone: "cyan",
  }),
  paletteNavItem("/arcade/working-with-duck", {
    id: "working-with-duck",
    title: "Working With Duck",
    subtitle: "You have work. Duck has other plans.",
    icon: "duck",
    tone: "cyan",
  }),
  paletteNavItem("/arcade/garmin-watch", {
    id: "garmin-watch",
    title: "Monkey C Mayhem",
    subtitle: "A Garmin 5K Platformer",
    icon: "watch",
    tone: "cyan",
  }),
];

const ARCADE_PUZZLE_ITEMS: NavItem[] = [
  paletteNavItem("/arcade/retro-labyrinth", {
    id: "retro-labyrinth",
    title: "Retro Labyrinth",
    subtitle: "Retro procedural dungeon crawler",
    icon: "terminal",
    tone: "cyan",
  }),
  paletteNavItem("/arcade/quasi-puzzler", {
    id: "quasi-puzzler",
    title: "Quasi-Perfect Puzzler",
    subtitle: "Deductive logic puzzle assistant",
    icon: "puzzle",
    tone: "cyan",
  }),
  paletteNavItem("/arcade/meme-vault", {
    id: "meme-vault",
    title: "Meme Vault",
    subtitle: "Soundboard and easter egg trophies",
    icon: "vault",
    tone: "emerald",
  }),
];

/**
 * Arcade routes the registry lists under Labs (#3150). Their menu entries move
 * from the Arcade sections to the Labs section, so each is listed once.
 */
const LABS_GAME_ROUTES: readonly string[] = ARCADE_REGISTRY.filter(
  (game) => game.listing === "labs"
).map((game) => game.route);

/**
 * Arcade routes the registry lists under Clinical (#3153). Their menu entries
 * move from the Arcade sections to the Clinical group's practice section.
 */
const CLINICAL_GAME_ROUTES: readonly string[] = ARCADE_REGISTRY.filter(
  (game) => game.listing === "simulators" && game.route.startsWith("/arcade/")
).map((game) => game.route);

const isLabsGame = (item: NavItem) => LABS_GAME_ROUTES.includes(item.href);
const isClinicalGame = (item: NavItem) =>
  CLINICAL_GAME_ROUTES.includes(item.href);
const arcadeOnly = (items: NavItem[]) =>
  items.filter((item) => !isLabsGame(item) && !isClinicalGame(item));

/** Arcade entries the registry lists under Labs, in Arcade menu order. */
const LABS_GAME_ITEMS: NavItem[] = [
  ...ARCADE_CLINICAL_ITEMS,
  ...ARCADE_LIFE_ITEMS,
  ...ARCADE_PUZZLE_ITEMS,
].filter(isLabsGame);

/** Arcade entries the registry lists under Clinical, in Arcade menu order. */
const CLINICAL_GAME_ITEMS: NavItem[] = [
  ...ARCADE_CLINICAL_ITEMS,
  ...ARCADE_LIFE_ITEMS,
  ...ARCADE_PUZZLE_ITEMS,
].filter(isClinicalGame);

const WRITING_ITEMS: NavItem[] = [
  paletteNavItem("/blog", {
    id: "blog",
    title: "Blog",
    subtitle: "Notes on what I'm building and why",
    icon: "article",
    tone: "cyan",
  }),
  paletteNavItem("/case-studies", {
    id: "case-studies",
    title: "Case Studies",
    subtitle: "Projects, the decisions behind them and their limits",
    icon: "article",
    tone: "cyan",
  }),
];

const FEATURED_WRITING_ITEMS: NavItem[] = [
  paletteNavItem("/work/laser-loon", {
    id: "laser-loon-design",
    title: "The Laser Loon, by Design",
    subtitle: "How the flag-inspired loon artwork came together",
    icon: "laser-loon",
    tone: "amber",
  }),
  paletteNavItem("/case-studies/designing-for-my-brother", {
    id: "brother-case-study",
    title: "Designing for My Brother",
    subtitle: "Dyslexia-first typography and cognitive accessibility",
    icon: "article",
    tone: "amber",
  }),
];

const ABOUT_ITEMS: NavItem[] = [
  paletteNavItem("/#about", {
    id: "about-me",
    title: "About Fred",
    subtitle: "Background, experience and how I work",
    icon: "user",
    tone: "cyan",
  }),
  paletteNavItem("/schedule", {
    id: "schedule",
    title: "Office Hours",
    subtitle: "Book a chat and see the schedule",
    icon: "calendar",
    tone: "cyan",
  }),
  paletteNavItem("/stack", {
    id: "stack",
    title: "Under the Hood",
    subtitle: "The tools and decisions behind this site",
    icon: "cpu",
    tone: "cyan",
    badge: "Architecture",
  }),
  paletteNavItem("/acknowledgments", {
    id: "credits",
    title: "Open Source Credits",
    subtitle: "The projects and licenses this site is built on",
    icon: "heart",
    tone: "emerald",
    badge: "Licenses",
  }),
  paletteNavItem("/wedding", {
    id: "wedding",
    title: "Our Wedding",
    subtitle: "An archive of Abbi and Fred's wedding website and photos",
    icon: "heart",
    tone: "amber",
  }),
  paletteNavItem("/merch", {
    id: "merch",
    title: "Laser Loon Merch (soon)",
    subtitle: "Flag stickers, shirts and prints at cost, coming soon",
    icon: "merch",
    tone: "amber",
    badge: "Coming soon",
  }),
  {
    id: "github",
    title: "GitHub",
    subtitle: "The source for this site",
    href: "https://github.com/fderuiter/deruiter.dev",
    icon: "github",
    tone: "cyan",
    external: true,
  },
];

const ARCADE_FEATURED_ITEMS: NavItem[] = ARCADE_LIFE_ITEMS.filter(
  (item) => item.id === "laser-loon"
);

const isMerchStoreLive = (status: MerchStoreStatus): boolean =>
  status === "live";

const CURATED_ABOUT_ITEMS: NavItem[] = ABOUT_ITEMS.filter((item) => {
  if (item.id === "wedding" || item.id === "github") return false;
  if (item.id === "merch") return isMerchStoreLive(MERCH_STORE_STATUS);
  return true;
});

/**
 * The full route taxonomy across all six top-bar groups.
 *
 * Breadcrumbs, group lookups, hub overview pages, sitemaps and `llms.txt` read
 * this list so every public route keeps its parent chain and discovery entry
 * even when omitted from the curated header and footer chrome.
 */
export const SITE_NAV_TAXONOMY: readonly NavGroup[] = [
  {
    id: "clinical",
    label: "Clinical",
    href: paletteNavUrl("/clinical"),
    overviewLabel: "The whole clinical journey",
    sections: [
      { id: "journey", label: "The journey, in order", items: JOURNEY_ITEMS },
      {
        id: "platform-tools",
        label: "Platform tools",
        items: PLATFORM_TOOL_ITEMS,
      },
      { id: "evidence", label: "Evidence", items: CLINICAL_EVIDENCE_ITEMS },
      { id: "practice", label: "Practice", items: CLINICAL_GAME_ITEMS },
    ],
    activeWhen: {
      exact: [
        paletteNavUrl("/clinical"),
        paletteNavUrl("/clinical/standards"),
        paletteNavUrl("/clinical/ai-governance"),
        paletteNavUrl("/crf"),
        paletteNavUrl(PIPELINE_SIMULATOR_PATH),
        paletteNavUrl("/study-data"),
        paletteNavUrl("/study-studio"),
        ...CLINICAL_GAME_ROUTES,
      ],
      prefixes: ["/platform", "/m/crf"],
    },
  },
  {
    id: "labs",
    label: "Labs",
    href: paletteNavUrl("/labs"),
    overviewLabel: "Every lab on one page",
    sections: [{ id: "labs", items: [...LABS_ITEMS, ...LABS_GAME_ITEMS] }],
    activeWhen: {
      exact: [
        paletteNavUrl("/labs"),
        paletteNavUrl("/simulator"),
        paletteNavUrl("/proof"),
        paletteNavUrl("/neuro"),
        ...LABS_GAME_ROUTES,
      ],
      prefixes: ["/patrol", "/m/proof", "/m/neuro", "/m/patrol"],
    },
  },
  {
    id: "arcade",
    label: "Arcade",
    href: paletteNavUrl("/arcade"),
    sections: [
      { id: "hub", items: ARCADE_HUB_ITEMS },
      {
        id: "clinical-life",
        label: "Clinical life",
        items: arcadeOnly(ARCADE_CLINICAL_ITEMS),
      },
      {
        id: "freds-life",
        label: "Fred's life",
        items: arcadeOnly(ARCADE_LIFE_ITEMS),
      },
      {
        id: "puzzles",
        label: "Puzzles and classics",
        items: arcadeOnly(ARCADE_PUZZLE_ITEMS),
      },
    ],
    activeWhen: {
      prefixes: ["/arcade"],
      except: [...LABS_GAME_ROUTES, ...CLINICAL_GAME_ROUTES],
    },
  },
  {
    id: "writing",
    label: "Writing",
    href: paletteNavUrl("/blog"),
    noBreadcrumb: true,
    sections: [
      { id: "writing", items: WRITING_ITEMS },
      { id: "featured", label: "Featured", items: FEATURED_WRITING_ITEMS },
    ],
    activeWhen: { prefixes: ["/blog", "/case-studies", "/work"] },
  },
  {
    id: "about",
    label: "About",
    href: paletteNavUrl("/#about"),
    sections: [{ id: "about", items: ABOUT_ITEMS }],
    activeWhen: {
      exact: [
        paletteNavUrl("/stack"),
        paletteNavUrl("/acknowledgments"),
        paletteNavUrl("/schedule"),
        paletteNavUrl("/wedding"),
        paletteNavUrl("/merch"),
      ],
    },
  },
  {
    id: "contact",
    label: "Contact",
    href: paletteNavUrl("/contact"),
    sections: [],
    activeWhen: { exact: [paletteNavUrl("/contact")] },
  },
];

/**
 * Curated top-bar, mobile drawer and footer navigation, left to right.
 *
 * Keeps global chrome to 24 links or fewer so desktop dropdowns never scroll
 * on standard laptop viewports, links to `/platform` as a hub instead of
 * listing sub-tools inline, excludes `/wedding`, and gates `/merch` on
 * `MERCH_STORE_STATUS === "live"`.
 */
export const PRIMARY_NAV: readonly NavGroup[] = [
  {
    id: "clinical",
    label: "Clinical",
    href: paletteNavUrl("/clinical"),
    overviewLabel: "The whole clinical journey",
    sections: [
      { id: "journey", label: "The journey, in order", items: JOURNEY_ITEMS },
      { id: "evidence", label: "Evidence", items: CLINICAL_EVIDENCE_ITEMS },
    ],
    activeWhen: {
      exact: [
        paletteNavUrl("/clinical"),
        paletteNavUrl("/clinical/standards"),
        paletteNavUrl("/clinical/ai-governance"),
        paletteNavUrl("/crf"),
        paletteNavUrl(PIPELINE_SIMULATOR_PATH),
        paletteNavUrl("/study-data"),
        paletteNavUrl("/study-studio"),
        ...CLINICAL_GAME_ROUTES,
      ],
      prefixes: ["/platform", "/m/crf"],
    },
  },
  {
    id: "labs",
    label: "Labs",
    href: paletteNavUrl("/labs"),
    overviewLabel: "Every lab on one page",
    sections: [{ id: "labs", items: LABS_ITEMS }],
    activeWhen: {
      exact: [
        paletteNavUrl("/labs"),
        paletteNavUrl("/simulator"),
        paletteNavUrl("/proof"),
        paletteNavUrl("/neuro"),
        ...LABS_GAME_ROUTES,
      ],
      prefixes: ["/patrol", "/m/proof", "/m/neuro", "/m/patrol"],
    },
  },
  {
    id: "arcade",
    label: "Arcade",
    href: paletteNavUrl("/arcade"),
    sections: [
      { id: "hub", items: ARCADE_HUB_ITEMS },
      { id: "featured", label: "Featured", items: ARCADE_FEATURED_ITEMS },
    ],
    activeWhen: {
      prefixes: ["/arcade"],
      except: [...LABS_GAME_ROUTES, ...CLINICAL_GAME_ROUTES],
    },
  },
  {
    id: "writing",
    label: "Writing",
    href: paletteNavUrl("/blog"),
    noBreadcrumb: true,
    sections: [{ id: "writing", items: WRITING_ITEMS }],
    activeWhen: { prefixes: ["/blog", "/case-studies", "/work"] },
  },
  {
    id: "about",
    label: "About",
    href: paletteNavUrl("/#about"),
    sections: [{ id: "about", items: CURATED_ABOUT_ITEMS }],
    activeWhen: {
      exact: [
        paletteNavUrl("/stack"),
        paletteNavUrl("/acknowledgments"),
        paletteNavUrl("/schedule"),
        paletteNavUrl("/wedding"),
        paletteNavUrl("/merch"),
      ],
    },
  },
  {
    id: "contact",
    label: "Contact",
    href: paletteNavUrl("/contact"),
    sections: [],
    activeWhen: { exact: [paletteNavUrl("/contact")] },
  },
];

/** True when the group is a menu rather than a plain link. */
export function isNavMenu(group: NavGroup): boolean {
  return group.sections.length > 0;
}

/** Every item in a group, in menu order. */
export function getNavGroupItems(group: NavGroup): NavItem[] {
  return group.sections.flatMap((section) => section.items);
}

/** Every item in the curated chrome navigation, in top bar order. */
export function getAllNavItems(): NavItem[] {
  return PRIMARY_NAV.flatMap(getNavGroupItems);
}

/** Every href the curated chrome navigation reaches: group overviews and menu entries. */
export function getAllNavHrefs(): string[] {
  const hrefs = new Set<string>();
  for (const group of PRIMARY_NAV) {
    hrefs.add(group.href);
    for (const item of getNavGroupItems(group)) hrefs.add(item.href);
  }
  return [...hrefs];
}

/** Total link count exposed by curated chrome navigation (items, overview links, and plain links). */
export function getPrimaryNavLinkCount(): number {
  return PRIMARY_NAV.reduce((total, group) => {
    if (!isNavMenu(group)) return total + 1;
    return (
      total + getNavGroupItems(group).length + (group.overviewLabel ? 1 : 0)
    );
  }, 0);
}

/** Every item in the full site route taxonomy, in top bar order. */
export function getAllTaxonomyItems(): NavItem[] {
  return SITE_NAV_TAXONOMY.flatMap(getNavGroupItems);
}

/** Every href in the full site route taxonomy: group overviews and menu entries. */
export function getAllTaxonomyHrefs(): string[] {
  const hrefs = new Set<string>();
  for (const group of SITE_NAV_TAXONOMY) {
    hrefs.add(group.href);
    for (const item of getNavGroupItems(group)) hrefs.add(item.href);
  }
  return [...hrefs];
}

/** Looks a curated chrome group up by id. */
export function getNavGroup(id: NavGroup["id"]): NavGroup {
  const group = PRIMARY_NAV.find((g) => g.id === id);
  if (!group) throw new Error(`Unknown navigation group: ${id}`);
  return group;
}

/** Looks a full-taxonomy group up by id. */
export function getTaxonomyNavGroup(id: NavGroup["id"]): NavGroup {
  const group = SITE_NAV_TAXONOMY.find((g) => g.id === id);
  if (!group) throw new Error(`Unknown navigation taxonomy group: ${id}`);
  return group;
}

/** Whether a path puts the group in its current state. */
export function isNavGroupActive(group: NavGroup, pathname: string): boolean {
  const { exact = [], prefixes = [], except = [] } = group.activeWhen;
  if (except.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return false;
  }
  return (
    exact.includes(pathname) ||
    prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  );
}

/**
 * The top-bar group a page belongs to, or undefined for pages outside the
 * navigation. Accepts a path or an href with a hash, so the command palette and
 * the sitemap can name a page's group without keeping their own lists.
 */
export function getNavGroupForHref(href: string): NavGroup | undefined {
  const exact = SITE_NAV_TAXONOMY.find((group) => group.href === href);
  if (exact) return exact;
  const path = href.split("#")[0] || "/";
  return SITE_NAV_TAXONOMY.find((group) => isNavGroupActive(group, path));
}

/** One crumb in a page's trail. The page's own crumb, last, has no href. */
export interface NavBreadcrumb {
  label: string;
  href?: string;
}

/**
 * A page's breadcrumb trail after Home, built from the full route taxonomy so
 * every page names its parents the same way. The trail is the menu group's
 * overview (Clinical, Labs, Arcade, About), then the index page the path
 * extends (Clinical Data Platform for `/platform/sql`, Blog for a post), then
 * the page.
 *
 * The page is named by `pageLabel`, else by its taxonomy entry, else by its
 * group. The group crumb is left out for a group with no overview page
 * (Writing) and on the overview page itself, so a trail never links to the
 * page it is on.
 */
export function getBreadcrumbTrail(
  pathname: string,
  pageLabel?: string
): NavBreadcrumb[] {
  const path = (pathname.split("#")[0] ?? "").replace(/\/+$/, "") || "/";
  if (path === "/") return [];
  const group = getNavGroupForHref(path);
  const items = getAllTaxonomyItems().filter((item) => !item.external);
  const trail: NavBreadcrumb[] = [];

  const groupCrumb =
    group && isNavMenu(group) && !group.noBreadcrumb ? group : undefined;
  if (groupCrumb && path === groupCrumb.href) {
    return [{ label: pageLabel ?? groupCrumb.label }];
  }
  if (groupCrumb) {
    trail.push({ label: groupCrumb.label, href: groupCrumb.href });
  }

  // The group crumb already links the hub a menu shares an href with (Arcade).
  const parent = items
    .filter(
      (item) =>
        item.href !== groupCrumb?.href && path.startsWith(`${item.href}/`)
    )
    .sort((a, b) => b.href.length - a.href.length)[0];
  if (parent) trail.push({ label: parent.title, href: parent.href });

  const own = items.find(
    (item) => item.href === path || item.mobileHref === path
  );
  trail.push({ label: pageLabel ?? own?.title ?? group?.label ?? path });
  return trail;
}

/**
 * The same trail, Home first, in the `{ name, url }` shape the JSON-LD helper
 * takes, so the visible crumbs and the structured data cannot disagree.
 */
export function getBreadcrumbTrailSchema(
  pathname: string,
  pageLabel?: string
): { name: string; url: string }[] {
  const path = pathname.split("#")[0] || "/";
  return [
    { name: "Home", url: "/" },
    ...getBreadcrumbTrail(pathname, pageLabel).map(({ label, href }) => ({
      name: label,
      url: href ?? path,
    })),
  ];
}

/** The href to use on a phone-sized surface. */
export function getNavHref(item: NavItem, surface: "desktop" | "mobile") {
  return surface === "mobile" && item.mobileHref ? item.mobileHref : item.href;
}

/** Hides items the current reading mode removes. */
export function filterNavItems(
  items: readonly NavItem[],
  persona: string
): NavItem[] {
  return items.filter((item) => item.hiddenFor !== persona);
}
