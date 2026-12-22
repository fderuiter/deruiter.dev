/**
 * Every arcade game's progress, by game (#2548, design §4). It is kept apart
 * from `ARCADE_REGISTRY`, which the hub imports and should stay small; a
 * unit test keeps the two in step.
 *
 * Per-game slices are added by each game's ADR 0062 session-seam issue.
 * Until then an entry names only the key its best score was kept under
 * before `arcade.core`, which the core slice folds in once.
 */

import type { ArcadeSlice } from "./slice";
import {
  clinicalChaosEndlessBestSlice,
  forBetterOrBulkBestTimesSlice,
  garminBadgesSlice,
  garminBestSplitsSlice,
  garminRaceBoardsSlice,
  garminTrainingPlanSlice,
  laserLoonStarsSlice,
  memeVaultEchoBestSlice,
  memeVaultUnlockedSlice,
  pattyDriveThruWeekBestSlice,
  pattyDriveThruWeekSaveSlice,
  protocolDriftEfficiencyBestsSlice,
  quasiPuzzlerCustomTheoremsSlice,
  quasiPuzzlerSandboxSlice,
  retroLabyrinthProfileSlice,
  retroLabyrinthQuickRunBestSlice,
  retroLabyrinthRunSaveSlice,
  studyDirectorCareerSlice,
  studyDirectorSaveSlice,
  studyDirectorWorldSaveSlice,
  trialAndErrorAct1SaveSlice,
  trialAndErrorAct2SaveSlice,
  trialAndErrorAct3SaveSlice,
  trialAndErrorCampaignSaveSlice,
  trialAndErrorCodexSlice,
  workingWithDuckAccessoriesSlice,
  workingWithDuckBestStarsSlice,
  workingWithDuckEndlessBestSlice,
  workingWithDuckSprintBestsSlice,
  workingWithDuckUnlockedFactsSlice,
} from "./game-slices";

function asCatalogSlice<T>(slice: ArcadeSlice<T>): ArcadeSlice<unknown> {
  return {
    id: slice.id,
    key: slice.key,
    class: slice.class,
    version: slice.version,
    spendable: slice.spendable,
    empty: () => slice.empty(),
    validate: (value) => slice.validate(value),
    merge: (a, b) => {
      const validA = slice.validate(a);
      const validB = slice.validate(b);
      return slice.merge(
        validA !== null ? validA : slice.empty(),
        validB !== null ? validB : slice.empty()
      );
    },
    store: {
      key: slice.store.key,
      fallback: slice.store.fallback,
      get: () => slice.store.get(),
      set: (value) => {
        const valid = slice.validate(value);
        if (valid === null) return false;
        return slice.store.set(valid);
      },
      subscribe: (onChange) => slice.store.subscribe(onChange),
      settle: () => slice.store.settle(),
      useValue: () => slice.store.useValue(),
    },
  };
}

/** One game's progress. */
export interface ArcadeCatalogEntry {
  /** The game's registry slug. */
  readonly slug: string;
  /** The game's own runtime progress slices. */
  readonly slices: readonly ArcadeSlice<unknown>[];
  /**
   * The key the game's best score was kept under before `arcade.core`.
   * Read once by the core slice's upgrade and left in place.
   */
  readonly scoreKey?: string;
  /** Older names of `scoreKey`, folded in once as well. */
  readonly legacyScoreKeys?: readonly string[];
  /**
   * True when `scoreKey` holds the game's own save or unlock list rather
   * than a bare best, so it is read but never written.
   */
  readonly scoreKeyIsSave?: boolean;
}

/** Every game, in registry order. */
export const ARCADE_PROGRESS_CATALOG: readonly ArcadeCatalogEntry[] = [
  {
    slug: "working-with-duck",
    slices: [
      asCatalogSlice(workingWithDuckSprintBestsSlice),
      asCatalogSlice(workingWithDuckEndlessBestSlice),
      asCatalogSlice(workingWithDuckUnlockedFactsSlice),
      asCatalogSlice(workingWithDuckAccessoriesSlice),
      asCatalogSlice(workingWithDuckBestStarsSlice),
    ],
    scoreKey: "working_with_duck_high_score",
    legacyScoreKeys: ["working_duck_high_score"],
  },
  {
    slug: "laser-loon",
    slices: [asCatalogSlice(laserLoonStarsSlice)],
    scoreKey: "laser_loon_high_score",
  },
  {
    slug: "quasi-puzzler",
    slices: [
      asCatalogSlice(quasiPuzzlerSandboxSlice),
      asCatalogSlice(quasiPuzzlerCustomTheoremsSlice),
    ],
    scoreKey: "quasi_perfect_puzzler_progress_v1",
    legacyScoreKeys: ["quasi_puzzle_high_score"],
    scoreKeyIsSave: true,
  },
  {
    slug: "garmin-watch",
    slices: [
      asCatalogSlice(garminTrainingPlanSlice),
      asCatalogSlice(garminBadgesSlice),
      asCatalogSlice(garminBestSplitsSlice),
      asCatalogSlice(garminRaceBoardsSlice),
    ],
    scoreKey: "garmin_simulator_high_score",
    legacyScoreKeys: ["garmin_runner_high_score"],
  },
  {
    slug: "clinical-chaos",
    slices: [asCatalogSlice(clinicalChaosEndlessBestSlice)],
    scoreKey: "clinical_chaos_highscore",
    legacyScoreKeys: ["clinical_chaos_high_score"],
  },
  {
    slug: "trial-and-error",
    slices: [
      asCatalogSlice(trialAndErrorCodexSlice),
      asCatalogSlice(trialAndErrorAct1SaveSlice),
      asCatalogSlice(trialAndErrorAct2SaveSlice),
      asCatalogSlice(trialAndErrorAct3SaveSlice),
      asCatalogSlice(trialAndErrorCampaignSaveSlice),
    ],
    scoreKey: "trial_and_error_high_score",
  },
  {
    slug: "study-director",
    slices: [
      asCatalogSlice(studyDirectorSaveSlice),
      asCatalogSlice(studyDirectorCareerSlice),
      asCatalogSlice(studyDirectorWorldSaveSlice),
    ],
    scoreKey: "study_director_high_score",
  },
  {
    slug: "patty-drive-thru",
    slices: [
      asCatalogSlice(pattyDriveThruWeekSaveSlice),
      asCatalogSlice(pattyDriveThruWeekBestSlice),
    ],
    scoreKey: "patty_drive_thru_high_score",
  },
  {
    slug: "for-better-or-bulk",
    slices: [asCatalogSlice(forBetterOrBulkBestTimesSlice)],
    scoreKey: "for_better_or_bulk_high_score",
  },
  {
    slug: "retro-labyrinth",
    slices: [
      asCatalogSlice(retroLabyrinthProfileSlice),
      asCatalogSlice(retroLabyrinthQuickRunBestSlice),
      asCatalogSlice(retroLabyrinthRunSaveSlice),
    ],
    scoreKey: "retro_labyrinth_highscore",
  },
  {
    // The vault's score counts its trophies, so the trophy list is read.
    slug: "meme-vault",
    slices: [
      asCatalogSlice(memeVaultUnlockedSlice),
      asCatalogSlice(memeVaultEchoBestSlice),
    ],
    scoreKey: "meme_achievements_unlocked",
    scoreKeyIsSave: true,
  },
  {
    slug: "protocol-drift",
    slices: [asCatalogSlice(protocolDriftEfficiencyBestsSlice)],
    scoreKey: "protocol_drift_high_score",
  },
];

/**
 * A game's catalog entry, or undefined for a slug the arcade does not know.
 *
 * @param slug - The game's registry slug.
 * @returns The entry.
 */
export function getArcadeCatalogEntry(
  slug: string
): ArcadeCatalogEntry | undefined {
  return ARCADE_PROGRESS_CATALOG.find((entry) => entry.slug === slug);
}
