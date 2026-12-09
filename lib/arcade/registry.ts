/**
 * The arcade game registry (#2353, ADR 0062): one list of every game, with
 * where it is listed and which of its three views are ready.
 *
 * The hub's game ring and count, the previous/next links, the hub's "Desktop
 * only" badges and the Arcade Daily's badges all derive from this list, so
 * they cannot disagree. Full titles and genres stay in `ARCADE_GAMES_METADATA`.
 *
 * `views.phone` alone decides whether a game is gated on phones: PlayCabinet
 * wraps a gated game in `DesktopOnlyGate`, and the hub, the daily panel and
 * the gate's phone picks read the same flag (#2368).
 */

/** Whether a game's view is shipped, or still behind `DesktopOnlyGate`. */
export type ArcadeViewReadiness = "ready" | "gated";

/** The orientation a game's phone view plays in (ADR 0062). */
export type ArcadePhoneOrientation = "portrait" | "landscape" | "both";

/**
 * Where a game is listed.
 *
 * - `hub`: a card in the arcade hub's game grid, counted in the game count
 *   and part of the previous/next ring.
 * - `room`: an arcade page outside the grid.
 * - `simulators`: listed under Clinical (the Trial Data Pipeline Simulator,
 *   #1841, #3167, and Clinical Trial Chaos, #3153), outside the hub grid,
 *   its count, the previous/next ring and the Arcade Daily.
 * - `labs`: listed once under Labs (#3150), outside the hub grid, its count
 *   and the previous/next ring. The route, readiness, saved progress and
 *   `daily` flag do not change with the listing.
 */
export type ArcadeListing = "hub" | "room" | "simulators" | "labs";

/** One game in the registry. */
export interface ArcadeRegistryEntry {
  readonly slug: string;
  /**
   * The game's short name in running text, such as the phone notice and the
   * phone picks. The full title stays in `ARCADE_GAMES_METADATA`.
   */
  readonly name: string;
  readonly route: string;
  readonly listing: ArcadeListing;
  readonly views: {
    readonly desktop: ArcadeViewReadiness;
    readonly tablet: ArcadeViewReadiness;
    readonly phone: ArcadeViewReadiness;
  };
  /**
   * The game's three-view epic under #2350. A gated view must name it, so
   * every gate points at the work that lifts it (DX Doctor's three-view
   * guardrails, #2845).
   */
  readonly epic?: number;
  /** Set once the game has a dedicated phone view. */
  readonly phoneOrientation?: ArcadePhoneOrientation;
  /** Takes part in the Arcade Daily (`lib/arcade/daily.ts`). */
  readonly daily: boolean;
}

const GATED_ON_PHONE = {
  desktop: "ready",
  tablet: "ready",
  phone: "gated",
} as const;

const READY_EVERYWHERE = {
  desktop: "ready",
  tablet: "ready",
  phone: "ready",
} as const;

/** Every arcade game, in hub order. */
export const ARCADE_REGISTRY = [
  {
    slug: "working-with-duck",
    name: "Working With Duck",
    route: "/arcade/working-with-duck",
    listing: "hub",
    views: GATED_ON_PHONE,
    epic: 2420,
    daily: false,
  },
  {
    slug: "laser-loon",
    name: "Laser Loon",
    route: "/arcade/laser-loon",
    listing: "hub",
    views: GATED_ON_PHONE,
    epic: 2441,
    daily: false,
  },
  {
    slug: "quasi-puzzler",
    name: "Quasi-Perfect Puzzler",
    route: "/arcade/quasi-puzzler",
    listing: "hub",
    views: GATED_ON_PHONE,
    epic: 2396,
    daily: false,
  },
  {
    slug: "garmin-watch",
    name: "Monkey C Mayhem",
    route: "/arcade/garmin-watch",
    listing: "hub",
    views: GATED_ON_PHONE,
    epic: 2431,
    daily: false,
  },
  {
    slug: "clinical-chaos",
    name: "Clinical Trial Chaos",
    route: "/arcade/clinical-chaos",
    // A CDISC and Part 11 drill that reads as a study tool (#3153).
    listing: "simulators",
    views: GATED_ON_PHONE,
    epic: 2453,
    daily: false,
  },
  {
    slug: "trial-and-error",
    name: "Trial & Error",
    route: "/arcade/trial-and-error",
    listing: "hub",
    views: READY_EVERYWHERE,
    epic: 2407,
    phoneOrientation: "portrait",
    daily: true,
  },
  {
    slug: "study-director",
    name: "Study Director",
    route: "/arcade/study-director",
    listing: "hub",
    views: READY_EVERYWHERE,
    epic: 2452,
    phoneOrientation: "portrait",
    daily: true,
  },
  {
    slug: "patty-drive-thru",
    name: "Patty's Drive-Thru",
    route: "/arcade/patty-drive-thru",
    listing: "hub",
    views: READY_EVERYWHERE,
    epic: 2454,
    phoneOrientation: "both",
    daily: true,
  },
  {
    slug: "for-better-or-bulk",
    name: "For Better or Bulk",
    route: "/arcade/for-better-or-bulk",
    listing: "hub",
    views: READY_EVERYWHERE,
    epic: 2457,
    phoneOrientation: "landscape",
    daily: true,
  },
  {
    slug: "retro-labyrinth",
    name: "Retro Labyrinth",
    route: "/arcade/retro-labyrinth",
    listing: "hub",
    views: READY_EVERYWHERE,
    epic: 2375,
    phoneOrientation: "landscape",
    daily: false,
  },
  {
    slug: "meme-vault",
    name: "Meme Vault",
    route: "/arcade/meme-vault",
    // A soundboard and trophy room rather than a cabinet game (#3151).
    listing: "labs",
    views: READY_EVERYWHERE,
    epic: 2387,
    daily: false,
  },
  {
    slug: "protocol-drift",
    name: "Protocol Drift",
    route: "/clinical/pipeline-simulator",
    listing: "simulators",
    views: GATED_ON_PHONE,
    epic: 2462,
    daily: false,
  },
] as const satisfies readonly ArcadeRegistryEntry[];

/** The slug of a game in the registry. */
export type ArcadeGameSlug = (typeof ARCADE_REGISTRY)[number]["slug"];

/** The registry entry for a slug. Throws on an unknown slug. */
export function getArcadeRegistryEntry(slug: string): ArcadeRegistryEntry {
  const entry = ARCADE_REGISTRY.find((game) => game.slug === slug);
  if (!entry) throw new Error(`Unknown arcade game: ${slug}`);
  return entry;
}

/**
 * Whether a game still shows the desktop-only notice on phones. An unknown
 * slug is not gated, so a typo never hides a game.
 */
export function isPhoneGated(slug: string): boolean {
  const entry = ARCADE_REGISTRY.find((game) => game.slug === slug);
  return entry?.views.phone === "gated";
}

/**
 * The games that play on a phone, in registry order: the gate's phone picks
 * and the hub's phone note (#2368).
 */
export function phoneReadyGames(): readonly ArcadeRegistryEntry[] {
  return ARCADE_REGISTRY.filter((game) => game.views.phone === "ready");
}
