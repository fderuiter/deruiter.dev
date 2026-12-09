import { z } from "zod";
import {
  clearRunSnapshot,
  getRunSnapshotStorage,
  readRunSnapshot,
  runSnapshotKey,
  writeRunSnapshot,
  type RunSnapshotFormat,
} from "@/lib/arcade/run-snapshot";
import {
  CYBERDECK_CLASSES,
  DEFAULT_WEAPONS,
  RUN_PASSIVES,
  type CyberdeckClassId,
  type FirmwareTiers,
  type RunBuild,
  type RunPassiveId,
  type WeaponId,
} from "@/lib/dungeon";

/**
 * The saved Retro Labyrinth run (#3460, part of #2381): enough to restart
 * the current room of an unfinished run on the next launch.
 */

/** Storage key of the run save (`arcade_run_retro-labyrinth_v1`, ADR 0062). */
export const RUN_SAVE_KEY = runSnapshotKey("retro-labyrinth");

/** Schema version written with every save. */
export const RUN_SAVE_VERSION = 1;

/** One unfinished run, as saved at a room boundary. */
export interface RetroLabyrinthRunSave {
  readonly version: typeof RUN_SAVE_VERSION;
  /** The run seed, such as "LAB-3F9K2Q". */
  readonly seed: string;
  /** Room-library positions entered so far; the last is the current room. */
  readonly route: readonly number[];
  /** Position of the current room in `route`. */
  readonly roomIndex: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly ram: number;
  readonly maxRam: number;
  readonly crypto: number;
  /** Ammo left for each tool that has any tracked. */
  readonly ammo: Readonly<Partial<Record<WeaponId, number>>>;
  /** The weapons and passives the run's rewards added to the class tools. */
  readonly loadout: RunBuild;
  readonly classId: CyberdeckClassId;
  readonly activeWeaponId: WeaponId;
  /** Firmware tiers active for this run. */
  readonly firmware: FirmwareTiers;
  readonly score: number;
  /** Run time so far, in milliseconds. */
  readonly elapsedMs: number;
  /**
   * Rooms in the run, for the Resume offer's "Room N of M" (#3466). Saves
   * written before it was added leave it out.
   */
  readonly runLength?: number;
  /**
   * Damage taken so far, for the run summary (#3466). Saves written before
   * it was added leave it out.
   */
  readonly runDamage?: number;
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isIndex(value: unknown): value is number {
  return isCount(value) && Number.isInteger(value);
}

function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === "string" && Object.hasOwn(DEFAULT_WEAPONS, value);
}

function isPassiveId(value: unknown): value is RunPassiveId {
  return typeof value === "string" && Object.hasOwn(RUN_PASSIVES, value);
}

function isClassId(value: unknown): value is CyberdeckClassId {
  return typeof value === "string" && Object.hasOwn(CYBERDECK_CLASSES, value);
}

const FIRMWARE_FIELDS = [
  "maxRamTier",
  "scanSpeedTier",
  "exploitRadiusTier",
  "startChipsTier",
] as const;

function isFirmware(value: unknown): value is FirmwareTiers {
  return isRecord(value) && FIRMWARE_FIELDS.every((f) => isIndex(value[f]));
}

function isLoadout(value: unknown): value is RunBuild {
  return (
    isRecord(value) &&
    Array.isArray(value.bonusWeapons) &&
    value.bonusWeapons.every(isWeaponId) &&
    Array.isArray(value.passives) &&
    value.passives.every(isPassiveId)
  );
}

function isAmmo(value: unknown): value is RetroLabyrinthRunSave["ammo"] {
  return (
    isRecord(value) &&
    Object.entries(value).every(
      ([id, count]) => isWeaponId(id) && isCount(count)
    )
  );
}

/** Whether a parsed value is a complete save of the current version. */
function isRunSave(value: unknown): value is RetroLabyrinthRunSave {
  if (!isRecord(value) || value.version !== RUN_SAVE_VERSION) return false;
  const route = value.route;
  return (
    typeof value.seed === "string" &&
    Array.isArray(route) &&
    route.length > 0 &&
    route.every(isIndex) &&
    isIndex(value.roomIndex) &&
    value.roomIndex < route.length &&
    isCount(value.hp) &&
    isCount(value.maxHp) &&
    isCount(value.ram) &&
    isCount(value.maxRam) &&
    isCount(value.crypto) &&
    isAmmo(value.ammo) &&
    isLoadout(value.loadout) &&
    isClassId(value.classId) &&
    isWeaponId(value.activeWeaponId) &&
    isFirmware(value.firmware) &&
    isCount(value.score) &&
    isCount(value.elapsedMs) &&
    (value.runLength === undefined ||
      (isIndex(value.runLength) && value.runLength > value.roomIndex)) &&
    (value.runDamage === undefined || isCount(value.runDamage))
  );
}

/** Zod-backed RunSnapshot format for Retro Labyrinth (ADR 0062). */
export const RETRO_LABYRINTH_RUN_SNAPSHOT_FORMAT: RunSnapshotFormat<RetroLabyrinthRunSave> =
  {
    schema: RUN_SAVE_VERSION,
    state: z.custom<RetroLabyrinthRunSave>(isRunSave),
  };

/**
 * Saves the run, replacing any earlier save under `arcade_run_retro-labyrinth_v1`.
 *
 * @param run - The run to save, without its version.
 * @returns true when the save reached localStorage.
 */
export function saveRun(run: Omit<RetroLabyrinthRunSave, "version">): boolean {
  const record: RetroLabyrinthRunSave = { ...run, version: RUN_SAVE_VERSION };
  return writeRunSnapshot(getRunSnapshotStorage(), "retro-labyrinth", {
    schema: RUN_SAVE_VERSION,
    savedAt: Date.now(),
    view: "desktop",
    tuning: {},
    state: record,
  });
}

/**
 * Reads the saved run. Missing storage, corrupt JSON, another version and a
 * missing or malformed field all read as no save; it never throws.
 *
 * @returns The saved run, or null when there is none to trust.
 */
export function loadRun(): RetroLabyrinthRunSave | null {
  const result = readRunSnapshot(
    getRunSnapshotStorage(),
    "retro-labyrinth",
    RETRO_LABYRINTH_RUN_SNAPSHOT_FORMAT
  );
  return result.status === "ok" ? result.snapshot.state : null;
}

/**
 * Reads a save from its stored text, with the same rules as {@link loadRun}.
 *
 * @param raw - The text stored under {@link RUN_SAVE_KEY}.
 * @returns The saved run, or null when it cannot be trusted.
 */
export function parseRunSave(raw: string): RetroLabyrinthRunSave | null {
  const storage = {
    getItem: () => raw,
    setItem: () => {},
    removeItem: () => {},
  };
  const result = readRunSnapshot(
    storage,
    "retro-labyrinth",
    RETRO_LABYRINTH_RUN_SNAPSHOT_FORMAT
  );
  return result.status === "ok" ? result.snapshot.state : null;
}

/** Removes the saved run, if any. */
export function clearRun(): void {
  clearRunSnapshot(getRunSnapshotStorage(), "retro-labyrinth");
}

let pendingResume: RetroLabyrinthRunSave | null = null;

/**
 * Asks the next session that mounts to resume this run (#3466). The Launch
 * screen calls it just before it launches the cabinet.
 *
 * @param run - The save to resume.
 */
export function requestRunResume(run: RetroLabyrinthRunSave): void {
  pendingResume = run;
}

/**
 * Takes the pending resume request, if any, so it is used once.
 *
 * @returns The run to resume, or null to start as usual.
 */
export function takeRunResumeRequest(): RetroLabyrinthRunSave | null {
  const run = pendingResume;
  pendingResume = null;
  return run;
}
