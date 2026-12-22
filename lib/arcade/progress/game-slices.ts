/**
 * Per-game progress slices for all 12 cataloged Arcade games (ADR 0064).
 *
 * Every slice wraps an existing `localStorage` key and keeps its exact stored
 * byte format so returning players keep all saves and profile progress without
 * migration. Schemas here stay self-contained so `@/lib/arcade` never pulls
 * game engines or `zod` into shared client bundles.
 */

import { isRngState } from "../rng";
import { defineSlice, type ArcadeSlice } from "./slice";

type JsonRecord = Record<string, unknown>;

function isPlainRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return isFiniteNonNegative(value) && Number.isInteger(value);
}

function parseNumberMap(value: unknown): Record<string, number> | null {
  if (!isPlainRecord(value)) return null;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === "__proto__") continue;
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    out[k] = v;
  }
  return out;
}

function parseStringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((entry) => typeof entry === "string")) return null;
  return [...value];
}

function parseIntList(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  if (
    !value.every(
      (entry): entry is number =>
        typeof entry === "number" && Number.isInteger(entry)
    )
  ) {
    return null;
  }
  return [...value];
}

function mergeMaxNumberMap(
  a: Record<string, number>,
  b: Record<string, number>
): Record<string, number> {
  const out: Record<string, number> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    out[k] = out[k] !== undefined ? Math.max(out[k], v) : v;
  }
  return out;
}

function mergeMinNumberMap(
  a: Record<string, number>,
  b: Record<string, number>
): Record<string, number> {
  const out: Record<string, number> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    out[k] = out[k] !== undefined ? Math.min(out[k], v) : v;
  }
  return out;
}

function mergeStringSet(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])].sort();
}

function mergeNumberSet(a: readonly number[], b: readonly number[]): number[] {
  return [...new Set([...a, ...b])].sort((x, y) => x - y);
}

function mergePlainRecords(a: JsonRecord, b: JsonRecord): JsonRecord {
  return { ...a, ...b };
}

function keepLeft<T>(a: T): T {
  return a;
}

const EMPTY_RECORD: JsonRecord = Object.freeze({});
const EMPTY_NUMBER_MAP: Record<string, number> = Object.freeze({});
const EMPTY_STRING_LIST: readonly string[] = Object.freeze([]);
const EMPTY_NUMBER_LIST: readonly number[] = Object.freeze([]);
const EMPTY_UNKNOWN_LIST: readonly unknown[] = Object.freeze([]);

interface WorkingWithDuckAccessoriesRecord {
  readonly unlocked: readonly string[];
  readonly equipped: string;
}

const EMPTY_DUCK_ACCESSORIES: WorkingWithDuckAccessoriesRecord = Object.freeze({
  unlocked: EMPTY_STRING_LIST,
  equipped: "none",
});

interface LaserLoonActBestRecord {
  readonly stars: 1 | 2 | 3;
  readonly bestSeconds: number;
}

const EMPTY_LASER_LOON_STARS: Record<string, LaserLoonActBestRecord> =
  Object.freeze({});

function parseLaserLoonStars(
  value: unknown
): Record<string, LaserLoonActBestRecord> | null {
  if (!isPlainRecord(value)) return null;
  const out: Record<string, LaserLoonActBestRecord> = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === "__proto__") continue;
    if (!isPlainRecord(v)) return null;
    const { stars, bestSeconds } = v;
    if (
      (stars !== 1 && stars !== 2 && stars !== 3) ||
      !isFiniteNonNegative(bestSeconds)
    ) {
      return null;
    }
    out[k] = { stars, bestSeconds };
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Working With Duck
// ---------------------------------------------------------------------------

/** Working With Duck sprint mode bests (`working_with_duck_sprint_bests`). */
export const workingWithDuckSprintBestsSlice = defineSlice<
  Record<string, number>
>({
  id: "working-with-duck.sprint-bests",
  key: "working_with_duck_sprint_bests",
  class: "profile",
  version: 0,
  schema: {
    safeParse: (value) => {
      const parsed = parseNumberMap(value);
      return parsed ? { success: true, data: parsed } : { success: false };
    },
  },
  merge: mergeMaxNumberMap,
  empty: () => EMPTY_NUMBER_MAP,
});

/** Working With Duck endless mode best (`working_with_duck_endless_best`). */
export const workingWithDuckEndlessBestSlice = defineSlice<number>({
  id: "working-with-duck.endless-best",
  key: "working_with_duck_endless_best",
  class: "profile",
  version: 0,
  schema: {
    safeParse: (value) =>
      isFiniteNonNegative(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: (a, b) => Math.max(a, b),
  empty: () => 0,
});

/** Working With Duck unlocked facts (`working_with_duck_unlocked_facts`). */
export const workingWithDuckUnlockedFactsSlice = defineSlice<readonly number[]>(
  {
    id: "working-with-duck.unlocked-facts",
    key: "working_with_duck_unlocked_facts",
    class: "profile",
    version: 0,
    schema: {
      safeParse: (value) => {
        const parsed = parseIntList(value);
        return parsed ? { success: true, data: parsed } : { success: false };
      },
    },
    merge: mergeNumberSet,
    empty: () => EMPTY_NUMBER_LIST,
  }
);

/** Working With Duck unlocked and equipped accessories (`working_with_duck_accessories`). */
export const workingWithDuckAccessoriesSlice =
  defineSlice<WorkingWithDuckAccessoriesRecord>({
    id: "working-with-duck.accessories",
    key: "working_with_duck_accessories",
    class: "profile",
    version: 0,
    schema: {
      safeParse: (value) => {
        if (!isPlainRecord(value)) return { success: false };
        const unlocked = parseStringList(value.unlocked);
        if (!unlocked || typeof value.equipped !== "string") {
          return { success: false };
        }
        return {
          success: true,
          data: { unlocked, equipped: value.equipped },
        };
      },
    },
    merge: (a, b) => {
      const unlocked = mergeStringSet(a.unlocked, b.unlocked);
      let equipped = "none";
      if (a.equipped !== "none" && unlocked.includes(a.equipped)) {
        equipped = a.equipped;
      } else if (b.equipped !== "none" && unlocked.includes(b.equipped)) {
        equipped = b.equipped;
      } else if (a.equipped.length > 0 && a.equipped !== "none") {
        equipped = a.equipped;
      } else if (b.equipped.length > 0 && b.equipped !== "none") {
        equipped = b.equipped;
      }
      return { unlocked, equipped };
    },
    empty: () => EMPTY_DUCK_ACCESSORIES,
  });

/** Working With Duck best star ratings (`working_with_duck_best_stars`). */
export const workingWithDuckBestStarsSlice = defineSlice<
  Record<string, number>
>({
  id: "working-with-duck.best-stars",
  key: "working_with_duck_best_stars",
  class: "profile",
  version: 0,
  schema: {
    safeParse: (value) => {
      const parsed = parseNumberMap(value);
      return parsed ? { success: true, data: parsed } : { success: false };
    },
  },
  merge: mergeMaxNumberMap,
  empty: () => EMPTY_NUMBER_MAP,
});

// ---------------------------------------------------------------------------
// 2. Laser Loon
// ---------------------------------------------------------------------------

/** Laser Loon campaign act stars and fastest clears (`laser_loon_act_stars_v1`). */
export const laserLoonStarsSlice = defineSlice<
  Record<string, LaserLoonActBestRecord>
>({
  id: "laser-loon.act-stars",
  key: "laser_loon_act_stars_v1",
  class: "profile",
  version: 1,
  schema: {
    safeParse: (value) => {
      const parsed = parseLaserLoonStars(value);
      return parsed ? { success: true, data: parsed } : { success: false };
    },
  },
  merge: (a, b) => {
    const out: Record<string, LaserLoonActBestRecord> = { ...a };
    for (const [k, v] of Object.entries(b)) {
      const cur = out[k];
      out[k] = cur
        ? {
            stars: Math.max(cur.stars, v.stars) as 1 | 2 | 3,
            bestSeconds: Math.min(cur.bestSeconds, v.bestSeconds),
          }
        : v;
    }
    return out;
  },
  empty: () => EMPTY_LASER_LOON_STARS,
});

// ---------------------------------------------------------------------------
// 3. Quasi-Perfect Puzzler
// ---------------------------------------------------------------------------

/** Quasi-Perfect Puzzler sandbox progress (`quasi_perfect_puzzler_sandbox_v1`). */
export const quasiPuzzlerSandboxSlice = defineSlice<JsonRecord>({
  id: "quasi-puzzler.sandbox",
  key: "quasi_perfect_puzzler_sandbox_v1",
  class: "profile",
  version: 1,
  schema: {
    safeParse: (value) =>
      isPlainRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: mergePlainRecords,
  empty: () => EMPTY_RECORD,
});

/** Quasi-Perfect Puzzler custom theorems (`quasi_perfect_puzzler_custom_theorems_v1`). */
export const quasiPuzzlerCustomTheoremsSlice = defineSlice<readonly unknown[]>({
  id: "quasi-puzzler.custom-theorems",
  key: "quasi_perfect_puzzler_custom_theorems_v1",
  class: "profile",
  version: 1,
  schema: {
    safeParse: (value) =>
      Array.isArray(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: (a, b) => {
    const byId = new Map<string, unknown>();
    const extras: unknown[] = [];
    for (const item of [...a, ...b]) {
      if (isPlainRecord(item) && typeof item.id === "string") {
        byId.set(item.id, item);
      } else {
        extras.push(item);
      }
    }
    return [...byId.values(), ...extras];
  },
  empty: () => EMPTY_UNKNOWN_LIST,
});

// ---------------------------------------------------------------------------
// 4. Garmin Watch (Monkey C Mayhem)
// ---------------------------------------------------------------------------

/** Monkey C Mayhem Training Plan save (`garmin_training_plan`). */
export const garminTrainingPlanSlice = defineSlice<JsonRecord | null>({
  id: "garmin-watch.training-plan",
  key: "garmin_training_plan",
  class: "save",
  version: 1,
  schema: {
    safeParse: (value) =>
      isPlainRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: keepLeft,
  empty: () => null,
  retainInMemory: false,
});

/** Monkey C Mayhem earned badges (`garmin_badges`). */
export const garminBadgesSlice = defineSlice<JsonRecord>({
  id: "garmin-watch.badges",
  key: "garmin_badges",
  class: "profile",
  version: 1,
  schema: {
    safeParse: (value) =>
      isPlainRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: mergePlainRecords,
  empty: () => EMPTY_RECORD,
});

/** Monkey C Mayhem per-device best lap splits (`garmin_best_splits`). */
export const garminBestSplitsSlice = defineSlice<JsonRecord>({
  id: "garmin-watch.best-splits",
  key: "garmin_best_splits",
  class: "profile",
  version: 1,
  schema: {
    safeParse: (value) =>
      isPlainRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: mergePlainRecords,
  empty: () => EMPTY_RECORD,
});

/** Monkey C Mayhem Race Mode boards (`garmin_race_boards`). */
export const garminRaceBoardsSlice = defineSlice<JsonRecord>({
  id: "garmin-watch.race-boards",
  key: "garmin_race_boards",
  class: "profile",
  version: 1,
  schema: {
    safeParse: (value) =>
      isPlainRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: mergePlainRecords,
  empty: () => EMPTY_RECORD,
});

// ---------------------------------------------------------------------------
// 5. Clinical Trial Chaos
// ---------------------------------------------------------------------------

/** Clinical Trial Chaos endless mode best (`clinical_chaos_endless_best`). */
export const clinicalChaosEndlessBestSlice = defineSlice<JsonRecord | null>({
  id: "clinical-chaos.endless-best",
  key: "clinical_chaos_endless_best",
  class: "profile",
  version: 0,
  schema: {
    safeParse: (value) =>
      isPlainRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: (a, b) => {
    if (!a) return b;
    if (!b) return a;
    const scoreA = typeof a.score === "number" ? a.score : 0;
    const scoreB = typeof b.score === "number" ? b.score : 0;
    return scoreA >= scoreB ? a : b;
  },
  empty: () => null,
});

// ---------------------------------------------------------------------------
// 6. Trial & Error: Biostat Ops
// ---------------------------------------------------------------------------

function isTrialAndErrorRunSaveRecord(value: unknown): value is JsonRecord {
  return (
    isPlainRecord(value) &&
    typeof value.version === "number" &&
    Number.isInteger(value.version) &&
    value.version >= 1 &&
    typeof value.actId === "string" &&
    typeof value.seed === "string" &&
    Array.isArray(value.actions)
  );
}

function createTrialAndErrorRunSaveSlice(
  actId: string
): ArcadeSlice<JsonRecord | null> {
  return defineSlice<JsonRecord | null>({
    id: `trial-and-error.save.${actId}`,
    key: `te:run-save:${actId}`,
    class: "save",
    version: 1,
    schema: {
      safeParse: (value) =>
        isTrialAndErrorRunSaveRecord(value)
          ? { success: true, data: value }
          : { success: false },
    },
    merge: keepLeft,
    empty: () => null,
    retainInMemory: false,
  });
}

/** Trial & Error Act I resumable run save (`te:run-save:act-1-phase-1`). */
export const trialAndErrorAct1SaveSlice =
  createTrialAndErrorRunSaveSlice("act-1-phase-1");

/** Trial & Error Act II resumable run save (`te:run-save:act-2-phase-2`). */
export const trialAndErrorAct2SaveSlice =
  createTrialAndErrorRunSaveSlice("act-2-phase-2");

/** Trial & Error Act III resumable run save (`te:run-save:act-3-phase-3`). */
export const trialAndErrorAct3SaveSlice =
  createTrialAndErrorRunSaveSlice("act-3-phase-3");

/** Trial & Error Campaign resumable run save (`te:run-save:biostat-ops-campaign`). */
export const trialAndErrorCampaignSaveSlice = createTrialAndErrorRunSaveSlice(
  "biostat-ops-campaign"
);

const trialAndErrorRunSaveRegistry = new Map<
  string,
  ArcadeSlice<JsonRecord | null>
>([
  ["act-1-phase-1", trialAndErrorAct1SaveSlice],
  ["act-2-phase-2", trialAndErrorAct2SaveSlice],
  ["act-3-phase-3", trialAndErrorAct3SaveSlice],
  ["biostat-ops-campaign", trialAndErrorCampaignSaveSlice],
]);

/**
 * Returns the registered run-save slice for a Trial & Error act or campaign id,
 * creating and caching a slice with the same schema for any custom act id.
 *
 * @param actId - The act or campaign identifier.
 * @returns The run-save slice for `te:run-save:<actId>`.
 */
export function getTrialAndErrorRunSaveSlice(
  actId: string
): ArcadeSlice<JsonRecord | null> {
  let slice = trialAndErrorRunSaveRegistry.get(actId);
  if (!slice) {
    slice = createTrialAndErrorRunSaveSlice(actId);
    trialAndErrorRunSaveRegistry.set(actId, slice);
  }
  return slice;
}

/** Trial & Error Codex and run history (`te:codex`). */
export const trialAndErrorCodexSlice = defineSlice<JsonRecord | null>({
  id: "trial-and-error.codex",
  key: "te:codex",
  class: "profile",
  version: 1,
  schema: {
    safeParse: (value) =>
      isPlainRecord(value) &&
      typeof value.version === "number" &&
      Number.isInteger(value.version) &&
      value.version >= 1
        ? { success: true, data: value }
        : { success: false },
  },
  merge: (a, b) => {
    if (!a) return b;
    if (!b) return a;
    return mergePlainRecords(a, b);
  },
  empty: () => null,
  retainInMemory: false,
});

// ---------------------------------------------------------------------------
// 7. Study Director
// ---------------------------------------------------------------------------

function isStudyDirectorSaveRecord(value: unknown): value is JsonRecord {
  return (
    isPlainRecord(value) &&
    value.version === 1 &&
    typeof value.seed === "string" &&
    typeof value.day === "number" &&
    Array.isArray(value.team) &&
    Array.isArray(value.sites) &&
    Array.isArray(value.log) &&
    Array.isArray(value.handled)
  );
}

/** Study Director active study save (`study_director_save_v1`). */
export const studyDirectorSaveSlice = defineSlice<JsonRecord | null>({
  id: "study-director.save",
  key: "study_director_save_v1",
  class: "save",
  version: 1,
  schema: {
    safeParse: (value) =>
      isStudyDirectorSaveRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: keepLeft,
  empty: () => null,
  retainInMemory: false,
});

/** Study Director career file (`study_director_career_v1`). */
export const studyDirectorCareerSlice = defineSlice<JsonRecord | null>({
  id: "study-director.career",
  key: "study_director_career_v1",
  class: "profile",
  version: 1,
  schema: {
    safeParse: (value) =>
      isPlainRecord(value) &&
      value.version === 1 &&
      typeof value.started === "number" &&
      typeof value.finished === "number"
        ? { success: true, data: value }
        : { success: false },
  },
  merge: (a, b) => {
    if (!a) return b;
    if (!b) return a;
    return {
      ...a,
      ...b,
      started: Math.max(Number(a.started) || 0, Number(b.started) || 0),
      finished: Math.max(Number(a.finished) || 0, Number(b.finished) || 0),
      bestStars: Math.max(Number(a.bestStars) || 0, Number(b.bestStars) || 0),
    };
  },
  empty: () => null,
  retainInMemory: false,
});

/** Study Director World save (`study_director_world_v1`). */
export const studyDirectorWorldSaveSlice = defineSlice<JsonRecord | null>({
  id: "study-director.world-save",
  key: "study_director_world_v1",
  class: "save",
  version: 1,
  schema: {
    safeParse: (value) =>
      isPlainRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: keepLeft,
  empty: () => null,
  retainInMemory: false,
});

// ---------------------------------------------------------------------------
// 8. Patty's Drive-Thru
// ---------------------------------------------------------------------------

function isPattyWeekRecord(value: unknown): value is JsonRecord {
  return (
    isPlainRecord(value) &&
    value.version === 1 &&
    typeof value.seed === "string" &&
    value.seed.length > 0 &&
    Array.isArray(value.days) &&
    value.days.length > 0 &&
    value.days.every((day) => isPlainRecord(day))
  );
}

/** Patty's Drive-Thru in-progress week save (`patty-drive-thru:week:v1`). */
export const pattyDriveThruWeekSaveSlice = defineSlice<JsonRecord | null>({
  id: "patty-drive-thru.week-save",
  key: "patty-drive-thru:week:v1",
  class: "save",
  version: 1,
  schema: {
    safeParse: (value) =>
      isPattyWeekRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: keepLeft,
  empty: () => null,
  retainInMemory: false,
});

/** Patty's Drive-Thru best week total (`patty-drive-thru:week-best:v1`). */
export const pattyDriveThruWeekBestSlice = defineSlice<number | null>({
  id: "patty-drive-thru.week-best",
  key: "patty-drive-thru:week-best:v1",
  class: "profile",
  version: 0,
  schema: {
    safeParse: (value) =>
      isFiniteNonNegative(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: (a, b) => {
    if (a === null) return b;
    if (b === null) return a;
    return Math.max(a, b);
  },
  empty: () => null,
  retainInMemory: false,
});

// ---------------------------------------------------------------------------
// 9. For Better or Bulk
// ---------------------------------------------------------------------------

/** For Better or Bulk best completion times (`fbb_best_times`). */
export const forBetterOrBulkBestTimesSlice = defineSlice<
  Record<string, number>
>({
  id: "for-better-or-bulk.best-times",
  key: "fbb_best_times",
  class: "profile",
  version: 0,
  schema: {
    safeParse: (value) => {
      const parsed = parseNumberMap(value);
      return parsed ? { success: true, data: parsed } : { success: false };
    },
  },
  merge: mergeMinNumberMap,
  empty: () => EMPTY_NUMBER_MAP,
  retainInMemory: false,
});

// ---------------------------------------------------------------------------
// 10. Retro Labyrinth
// ---------------------------------------------------------------------------

const RETRO_FIRMWARE_FIELDS = [
  "maxRamTier",
  "scanSpeedTier",
  "exploitRadiusTier",
  "startChipsTier",
] as const;

function isRetroLabyrinthRunSaveRecord(value: unknown): value is JsonRecord {
  if (!isPlainRecord(value) || value.version !== 1) return false;
  const route = value.route;
  const ammo = value.ammo;
  const loadout = value.loadout;
  const firmware = value.firmware;
  return (
    typeof value.seed === "string" &&
    Array.isArray(route) &&
    route.length > 0 &&
    route.every(isNonNegativeInt) &&
    isNonNegativeInt(value.roomIndex) &&
    value.roomIndex < route.length &&
    isFiniteNonNegative(value.hp) &&
    isFiniteNonNegative(value.maxHp) &&
    isFiniteNonNegative(value.ram) &&
    isFiniteNonNegative(value.maxRam) &&
    isFiniteNonNegative(value.crypto) &&
    isPlainRecord(ammo) &&
    Object.values(ammo).every(isFiniteNonNegative) &&
    isPlainRecord(loadout) &&
    Array.isArray(loadout.bonusWeapons) &&
    loadout.bonusWeapons.every((id) => typeof id === "string") &&
    Array.isArray(loadout.passives) &&
    loadout.passives.every((id) => typeof id === "string") &&
    typeof value.classId === "string" &&
    typeof value.activeWeaponId === "string" &&
    isPlainRecord(firmware) &&
    RETRO_FIRMWARE_FIELDS.every((f) => isNonNegativeInt(firmware[f])) &&
    isFiniteNonNegative(value.score) &&
    isFiniteNonNegative(value.elapsedMs) &&
    (value.runLength === undefined ||
      (isNonNegativeInt(value.runLength) &&
        value.runLength > value.roomIndex)) &&
    (value.runDamage === undefined || isFiniteNonNegative(value.runDamage)) &&
    (value.runMode === undefined ||
      value.runMode === "full" ||
      value.runMode === "quick") &&
    (value.rngState === undefined || isRngState(value.rngState))
  );
}

/** Retro Labyrinth cyberdeck profile and spendable Crypto (`retro_cyberdeck_profile`). */
export const retroLabyrinthProfileSlice = defineSlice<JsonRecord | null>({
  id: "retro-labyrinth.profile",
  key: "retro_cyberdeck_profile",
  class: "profile",
  version: 0,
  spendable: true,
  schema: {
    safeParse: (value) =>
      isPlainRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: keepLeft,
  empty: () => null,
});

/** Retro Labyrinth Quick Run high score (`retro_labyrinth_quick_run_highscore`). */
export const retroLabyrinthQuickRunBestSlice = defineSlice<number>({
  id: "retro-labyrinth.quick-run-best",
  key: "retro_labyrinth_quick_run_highscore",
  class: "profile",
  version: 0,
  schema: {
    safeParse: (value) =>
      isFiniteNonNegative(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: (a, b) => Math.max(a, b),
  empty: () => 0,
});

/** Retro Labyrinth unfinished roguelike run save (`retro_labyrinth_run_v1`). */
export const retroLabyrinthRunSaveSlice = defineSlice<JsonRecord | null>({
  id: "retro-labyrinth.run-save",
  key: "retro_labyrinth_run_v1",
  class: "save",
  version: 1,
  schema: {
    safeParse: (value) =>
      isRetroLabyrinthRunSaveRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: keepLeft,
  empty: () => null,
  retainInMemory: false,
});

// ---------------------------------------------------------------------------
// 11. Meme Vault
// ---------------------------------------------------------------------------

/** Meme Vault unlock flag (`unlocked_meme_vault`). */
export const memeVaultUnlockedSlice = defineSlice<boolean>({
  id: "meme-vault.unlocked",
  key: "unlocked_meme_vault",
  class: "profile",
  version: 0,
  schema: {
    safeParse: (value) =>
      typeof value === "boolean"
        ? { success: true, data: value }
        : { success: false },
  },
  merge: (a, b) => a || b,
  empty: () => false,
});

/** Meme Vault Echo best streak (`meme_vault_echo_best`). */
export const memeVaultEchoBestSlice = defineSlice<number>({
  id: "meme-vault.echo-best",
  key: "meme_vault_echo_best",
  class: "profile",
  version: 0,
  schema: {
    safeParse: (value) =>
      isNonNegativeInt(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: (a, b) => Math.max(a, b),
  empty: () => 0,
});

// ---------------------------------------------------------------------------
// 12. Protocol Drift
// ---------------------------------------------------------------------------

/** Protocol Drift efficiency metric bests (`protocol_drift_efficiency_bests`). */
export const protocolDriftEfficiencyBestsSlice = defineSlice<
  Record<string, number>
>({
  id: "protocol-drift.efficiency-bests",
  key: "protocol_drift_efficiency_bests",
  class: "profile",
  version: 0,
  schema: {
    safeParse: (value) => {
      const parsed = parseNumberMap(value);
      return parsed ? { success: true, data: parsed } : { success: false };
    },
  },
  merge: mergeMinNumberMap,
  empty: () => EMPTY_NUMBER_MAP,
  retainInMemory: false,
});
