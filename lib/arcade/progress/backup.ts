/**
 * Pure local backup, merge-safe restore, and confirmed reset engine for arcade
 * progress (#2549). Designed with an injected async adapter for Protocol Drift
 * IndexedDB saves so `lib/` never imports `components/` and cross-device sync
 * (#2550) can reuse the same contract.
 */

import { z } from "zod";
import { emitAppEvent } from "@/lib/event-bus";
import { GHOST_STORE_KEY, MAX_GHOSTS } from "@/lib/garmin";
import {
  deserializeSave,
  serializeSave,
  type ProtocolDriftSaveFile,
} from "@/lib/protocol-drift";
import {
  safeGetRawItem,
  safeRemoveItem,
  safeSetRawItem,
} from "@/lib/safe-storage";
import {
  ARCADE_DAILY_GAME_IDS,
  ARCADE_DAILY_STORAGE_KEY,
  type ArcadeDailyGameId,
  type ArcadeDailyProgress,
  type ArcadeDailyResult,
} from "../daily";
import { ARCADE_PROGRESS_CATALOG, getArcadeCatalogEntry } from "./catalog";
import {
  ARCADE_UNIFIED_PROGRESS_KEY,
  arcadeCoreSlice,
  mergeArcadeProgress,
  type ArcadeProgress,
} from "./core";
import { arcadeDailySlice, mergeArcadeDailyProgress } from "./daily-slice";
import { read, write, type ArcadeSlice } from "./slice";
import { ARCADE_CORRUPT_SUFFIX, ARCADE_PROGRESS_CHANGED_EVENT } from "./store";

/** Identifier written into every exported arcade backup file. */
export const ARCADE_BACKUP_FORMAT = "deruiter.arcade.backup" as const;

/** Current backup envelope schema version. */
export const ARCADE_BACKUP_VERSION = 1 as const;

/** Protocol Drift autosave slot identifier used in conflict reports. */
export const PROTOCOL_DRIFT_AUTOSAVE_SLOT_ID = "protocol-drift:autosave";

/** Study Director career storage key, kept compatible with `importCareer`. */
const STUDY_DIRECTOR_CAREER_KEY = "study_director_career_v1";

/** Stored Garmin Virtual Partner ghost entry in `GHOST_STORE_KEY`. */
export interface ArcadeBackupGarminGhost {
  readonly timeMs: number;
  readonly at: string;
  readonly data: string;
}

/**
 * Injected async adapter for Protocol Drift IndexedDB autosave operations.
 * Keeps `lib/arcade/progress/backup.ts` pure and decoupled from `components/`.
 */
export interface ProtocolDriftBackupAdapter {
  readAutosave(): Promise<ProtocolDriftSaveFile | null>;
  writeAutosave(save: ProtocolDriftSaveFile): Promise<unknown>;
  clearAutosave(): Promise<void>;
}

/** Profile slices included in a backup payload. */
export interface ArcadeBackupProfileData {
  readonly core: ArcadeProgress;
  readonly daily: ArcadeDailyProgress;
  /** Additional non-device catalog profile slices keyed by slice id. */
  readonly catalogSlices?: Readonly<Record<string, unknown>>;
}

/** Save-slot data included in a backup payload (never auto-merged). */
export interface ArcadeBackupSavesData {
  /** LocalStorage save-slot raw strings keyed by storage key. */
  readonly slots: Readonly<Record<string, string>>;
  /** Optional serialized Protocol Drift IndexedDB autosave JSON string. */
  readonly protocolDriftAutosave?: string | null;
}

/** Complete payload inside an arcade backup envelope. */
export interface ArcadeBackupPayload {
  readonly profile: ArcadeBackupProfileData;
  readonly saves: ArcadeBackupSavesData;
  /** Opt-in Garmin Virtual Partner ghosts keyed by ghost board key. */
  readonly garminGhosts?: Readonly<
    Record<string, ArcadeBackupGarminGhost>
  > | null;
}

/** Versioned, checksum-verified arcade backup file. */
export interface ArcadeBackupFile {
  readonly format: typeof ARCADE_BACKUP_FORMAT;
  readonly version: typeof ARCADE_BACKUP_VERSION;
  readonly exportedAt: string;
  readonly checksum: string;
  readonly payload: ArcadeBackupPayload;
}

/** Options for {@link exportArcadeBackup}. */
export interface ExportArcadeBackupOptions {
  /** Optional Protocol Drift IndexedDB adapter. */
  readonly adapter?: ProtocolDriftBackupAdapter;
  /** When true, includes Garmin Virtual Partner ghosts from `GHOST_STORE_KEY`. */
  readonly includeGarminGhosts?: boolean;
  /** Optional deterministic export timestamp for testing. */
  readonly now?: Date;
}

/** Result of parsing and verifying an imported backup JSON string. */
export type ParseArcadeBackupResult =
  | { readonly ok: true; readonly backup: ArcadeBackupFile }
  | { readonly ok: false; readonly error: string };

/** One game whose best score increases when applying a backup. */
export interface ArcadeRestoreScoreGain {
  readonly gameId: string;
  readonly localScore: number;
  readonly backupScore: number;
  readonly mergedScore: number;
  readonly delta: number;
}

/** One trophy unlocked by applying a backup that is not yet unlocked locally. */
export interface ArcadeRestoreTrophyGain {
  readonly trophyId: string;
  readonly unlockedAt: number;
}

/** Summary of Arcade Daily improvements from applying a backup. */
export interface ArcadeRestoreDailyGains {
  readonly newDaysCount: number;
  readonly improvedResultsCount: number;
  readonly localLongest: number;
  readonly mergedLongest: number;
}

/** A save slot that exists in the backup and has no local copy yet. */
export interface ArcadeRestoreNewSave {
  readonly slotId: string;
  readonly gameSlug: string;
  readonly label: string;
  readonly backupSummary: string;
}

/** A save slot where both local and backup copies exist and differ. */
export interface ArcadeSaveConflict {
  readonly slotId: string;
  readonly gameSlug: string;
  readonly label: string;
  readonly localSummary: string;
  readonly backupSummary: string;
}

/** How the player resolves a conflicting save slot during restore. */
export type SaveConflictResolution = "keep-local" | "use-backup";

/** Summary of opt-in Garmin ghost changes in a restore preview. */
export interface ArcadeRestoreGarminGhostsSummary {
  readonly includedInBackup: boolean;
  readonly backupCount: number;
  readonly newOrFasterCount: number;
}

/** One catalog profile slice that will be created or updated during restore. */
export interface ArcadeRestoreProfileSliceChange {
  /** Stable slice identifier (e.g. `"laser-loon.act-stars"`). */
  readonly sliceId: string;
  /** Game registry slug that owns this slice. */
  readonly gameSlug: string;
  /** Human-readable label for the profile slice. */
  readonly label: string;
}

/** Side-effect-free merge preview produced by {@link previewArcadeBackupRestore}. */
export interface ArcadeRestorePreview {
  readonly exportedAt: string;
  readonly scoreGains: readonly ArcadeRestoreScoreGain[];
  readonly localHigherScoresCount: number;
  readonly newTrophies: readonly ArcadeRestoreTrophyGain[];
  readonly dailyGains: ArcadeRestoreDailyGains;
  /** Per-game catalog profile slices that will be added or merged. */
  readonly profileSliceChanges: readonly ArcadeRestoreProfileSliceChange[];
  readonly newSaves: readonly ArcadeRestoreNewSave[];
  readonly saveConflicts: readonly ArcadeSaveConflict[];
  readonly garminGhosts: ArcadeRestoreGarminGhostsSummary;
  readonly hasChanges: boolean;
}

/** Options for {@link applyArcadeBackupRestore}. */
export interface ApplyArcadeBackupOptions {
  /** Optional Protocol Drift IndexedDB adapter. */
  readonly adapter?: ProtocolDriftBackupAdapter;
  /** Per-slot choices for conflicting saves; defaults to `"keep-local"`. */
  readonly conflictResolutions?: Readonly<
    Record<string, SaveConflictResolution>
  >;
}

/** Outcome returned by {@link applyArcadeBackupRestore}. */
export interface ArcadeRestoreResult {
  readonly appliedScoreGains: number;
  readonly appliedTrophies: number;
  readonly appliedDailyDays: number;
  /** Number of per-game catalog profile slices created or updated. */
  readonly appliedProfileSlices: number;
  readonly appliedSaves: number;
  readonly keptLocalConflicts: number;
  readonly appliedGhosts: number;
}

/** Options for {@link resetArcadeGameProgress}. */
export interface ResetArcadeGameOptions {
  /** Optional Protocol Drift IndexedDB adapter. */
  readonly adapter?: ProtocolDriftBackupAdapter;
  /** Optional trophy IDs belonging to the game to clear from `arcade.core`. */
  readonly trophyIds?: readonly string[];
}

/** Outcome returned by {@link resetArcadeGameProgress} and {@link resetAllArcadeProgress}. */
export interface ArcadeResetResult {
  readonly scope: "game" | "all";
  readonly slug?: string;
  readonly removedKeys: readonly string[];
  readonly clearedProtocolDriftAutosave: boolean;
}

// ---------------------------------------------------------------------------
// Deterministic canonical JSON & synchronous SHA-256
// ---------------------------------------------------------------------------

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) {
        sorted[key] = canonicalize(entry);
      }
    }
    return sorted;
  }
  return value;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buffer = new Uint8Array(paddedLen);
  buffer.set(bytes);
  buffer[bytes.length] = 0x80;
  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 =
        ((e >>> 6) | (e << 26)) ^
        ((e >>> 11) | (e << 21)) ^
        ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 =
        ((a >>> 2) | (a << 30)) ^
        ((a >>> 13) | (a << 19)) ^
        ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((part) => part.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Computes a deterministic `sha256:` checksum over the canonicalized backup
 * envelope fields (`format`, `version`, `exportedAt`, and `payload`).
 *
 * @param backup - Backup fields without the checksum.
 * @returns Deterministic checksum string.
 */
export function computeArcadeBackupChecksum(
  backup: Omit<ArcadeBackupFile, "checksum">
): string {
  const canonical = canonicalJson({
    format: backup.format,
    version: backup.version,
    exportedAt: backup.exportedAt,
    payload: backup.payload,
  });
  return `sha256:${sha256Hex(canonical)}`;
}

// ---------------------------------------------------------------------------
// Save slot metadata helpers
// ---------------------------------------------------------------------------

interface SaveSlotDescriptor {
  readonly slotId: string;
  readonly storageKey: string;
  readonly gameSlug: string;
  readonly label: string;
}

const PROFILE_SLICE_LABELS: Readonly<Record<string, string>> = {
  "working-with-duck.sprint-bests": "Sprint bests",
  "working-with-duck.endless-best": "Endless best",
  "working-with-duck.unlocked-facts": "Unlocked facts",
  "working-with-duck.accessories": "Wardrobe accessories",
  "working-with-duck.best-stars": "Best star ratings",
  "laser-loon.act-stars": "Campaign act stars",
  "quasi-puzzler.sandbox": "Sandbox progress",
  "quasi-puzzler.custom-theorems": "Custom theorems",
  "garmin-watch.badges": "Earned badges",
  "garmin-watch.best-splits": "Best lap splits",
  "garmin-watch.race-boards": "Race boards",
  "clinical-chaos.endless-best": "Endless best",
  "trial-and-error.codex": "Codex & run history",
  "study-director.career": "Career history",
  "patty-drive-thru.week-best": "Best week total",
  "for-better-or-bulk.best-times": "Best completion times",
  "retro-labyrinth.profile": "Retro Labyrinth cyberdeck profile",
  "retro-labyrinth.quick-run-best": "Quick Run best",
  "meme-vault.unlocked": "Vault unlock",
  "meme-vault.echo-best": "Echo best streak",
  "protocol-drift.efficiency-bests": "Efficiency bests",
};

function formatProfileSliceLabel(sliceId: string): string {
  return PROFILE_SLICE_LABELS[sliceId] ?? sliceId;
}

function spendableProfileSlotId(sliceId: string): string {
  return `profile:${sliceId}`;
}

function summarizeSpendableProfile(sliceId: string, value: unknown): string {
  if (
    sliceId === "retro-labyrinth.profile" &&
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  ) {
    const record = value as Record<string, unknown>;
    const parts: string[] = [];
    if (typeof record.crypto === "number" && Number.isFinite(record.crypto)) {
      parts.push(`${record.crypto.toLocaleString()} Crypto`);
    }
    if (Array.isArray(record.unlockedClasses)) {
      const count = record.unlockedClasses.length;
      parts.push(`${count} class${count === 1 ? "" : "es"}`);
    }
    if (parts.length > 0) {
      return parts.join(", ");
    }
  }
  return `${JSON.stringify(value).length} bytes`;
}

function resolveBackupProfileSliceCandidate(
  backup: ArcadeBackupFile,
  slice: ArcadeSlice<unknown>
): unknown {
  const fromCatalog = backup.payload.profile.catalogSlices?.[slice.id];
  if (fromCatalog !== undefined) return fromCatalog;

  // Legacy v1 fallback: older backups stored Study Director career in saves.slots.
  if (slice.id === "study-director.career") {
    const legacyRaw = backup.payload.saves.slots[STUDY_DIRECTOR_CAREER_KEY];
    if (typeof legacyRaw === "string") {
      try {
        return JSON.parse(legacyRaw);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function listLocalSaveSlots(): SaveSlotDescriptor[] {
  const slots: SaveSlotDescriptor[] = [];
  for (const entry of ARCADE_PROGRESS_CATALOG) {
    if (entry.scoreKey && entry.scoreKeyIsSave) {
      slots.push({
        slotId: `save:${entry.scoreKey}`,
        storageKey: entry.scoreKey,
        gameSlug: entry.slug,
        label:
          entry.slug === "quasi-puzzler"
            ? "Quasi-Perfect Puzzler level progress"
            : entry.slug === "meme-vault"
              ? "Meme Vault unlocked list"
              : `${entry.slug} save`,
      });
    }
    for (const slice of entry.slices) {
      if (slice.class === "save") {
        slots.push({
          slotId: `save:${slice.key}`,
          storageKey: slice.key,
          gameSlug: entry.slug,
          label: `${entry.slug} (${slice.id})`,
        });
      }
    }
  }
  return slots;
}

function summarizeRawSlot(storageKey: string, raw: string): string {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      storageKey === "quasi_perfect_puzzler_progress_v1" &&
      parsed &&
      typeof parsed === "object" &&
      "completedLevels" in parsed
    ) {
      const completed = (
        parsed as { completedLevels?: Record<string, unknown> }
      ).completedLevels;
      const count =
        completed && typeof completed === "object"
          ? Object.keys(completed).length
          : 0;
      return `${count} completed level${count === 1 ? "" : "s"}`;
    }
    if (storageKey === "meme_achievements_unlocked" && Array.isArray(parsed)) {
      return `${parsed.length} unlocked entry${parsed.length === 1 ? "" : " entries"}`.replace(
        "entry entries",
        "entries"
      );
    }
    if (
      storageKey === STUDY_DIRECTOR_CAREER_KEY &&
      parsed &&
      typeof parsed === "object" &&
      "finished" in parsed
    ) {
      const career = parsed as { finished?: unknown; bestGrade?: unknown };
      const finished =
        typeof career.finished === "number" ? career.finished : 0;
      const grade =
        typeof career.bestGrade === "string"
          ? `, best ${career.bestGrade}`
          : "";
      return `${finished} finished stud${finished === 1 ? "y" : "ies"}${grade}`;
    }
  } catch {
    // Fall through to byte size summary.
  }
  return `${raw.length} bytes`;
}

function summarizeProtocolDriftSave(save: ProtocolDriftSaveFile): string {
  const scenarioLabel = save.scenario === "full" ? "Full study" : "Tracer";
  const count = save.commands.length;
  return `${scenarioLabel} (seed ${save.seed}, ${count} command${count === 1 ? "" : "s"})`;
}

function readGarminGhostsRecord(): Record<string, ArcadeBackupGarminGhost> {
  if (typeof window === "undefined") return {};
  try {
    const raw = safeGetRawItem(GHOST_STORE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return {};
    }
    const out: Record<string, ArcadeBackupGarminGhost> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (
        typeof value === "object" &&
        value !== null &&
        typeof (value as Record<string, unknown>).timeMs === "number" &&
        Number.isFinite((value as Record<string, unknown>).timeMs) &&
        typeof (value as Record<string, unknown>).at === "string" &&
        typeof (value as Record<string, unknown>).data === "string"
      ) {
        const entry = value as Record<string, unknown>;
        out[key] = {
          timeMs: entry.timeMs as number,
          at: entry.at as string,
          data: entry.data as string,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Zod validation schemas
// ---------------------------------------------------------------------------

const runTagsSchema = z.object({
  views: z.array(z.enum(["phone", "tablet", "desktop"])),
  inputs: z.array(z.enum(["keyboard", "pointer", "touch", "gamepad"])),
  assists: z.array(z.string()),
});

const arcadeProgressSchema = z.object({
  highScores: z.record(z.string(), z.number().finite()),
  bestTags: z.record(z.string(), runTagsSchema).optional(),
  unlockedTrophies: z.record(z.string(), z.number().finite()),
  updatedAt: z.number().finite(),
  migratedAt: z.number().finite().optional(),
});

const dailyResultSchema = z.object({
  score: z.number().finite(),
  label: z.string().optional(),
});

const dailyProgressSchema = z.object({
  version: z.literal(1),
  bests: z.record(z.string(), z.record(z.string(), dailyResultSchema)),
  played: z.array(z.string()),
  longest: z.number().int().min(0),
});

const garminGhostSchema = z.object({
  timeMs: z.number().finite().nonnegative(),
  at: z.string().min(1),
  data: z.string().min(1),
});

const backupEnvelopeSchema = z.object({
  format: z.string(),
  version: z.number().int(),
  exportedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "exportedAt must be a valid ISO timestamp",
  }),
  checksum: z.string().min(1),
  payload: z.object({
    profile: z.object({
      core: arcadeProgressSchema,
      daily: dailyProgressSchema,
      catalogSlices: z.record(z.string(), z.unknown()).optional(),
    }),
    saves: z.object({
      slots: z.record(z.string(), z.string()),
      protocolDriftAutosave: z.string().nullable().optional(),
    }),
    garminGhosts: z.record(z.string(), garminGhostSchema).nullable().optional(),
  }),
});

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/**
 * Builds a versioned, checksum-signed arcade backup object from this browser's
 * progress slices, save slots, optional Protocol Drift autosave, and opt-in
 * Garmin Virtual Partner ghosts. Excludes all `class: "device"` slices.
 *
 * @param options - Optional Protocol Drift adapter, Garmin opt-in flag, and clock.
 * @returns The backup file object.
 */
export async function exportArcadeBackup(
  options: ExportArcadeBackupOptions = {}
): Promise<ArcadeBackupFile> {
  const { adapter, includeGarminGhosts = false, now = new Date() } = options;

  const core = read(arcadeCoreSlice);
  const daily = read(arcadeDailySlice);

  const catalogSlices: Record<string, unknown> = {};
  for (const entry of ARCADE_PROGRESS_CATALOG) {
    for (const slice of entry.slices) {
      if (slice.class !== "profile") continue;
      const raw = safeGetRawItem(slice.key);
      if (raw !== null) {
        try {
          catalogSlices[slice.id] = JSON.parse(raw);
        } catch {
          // Skip unreadable catalog slice values.
        }
      }
    }
  }

  const slots: Record<string, string> = {};
  for (const descriptor of listLocalSaveSlots()) {
    const raw = safeGetRawItem(descriptor.storageKey);
    if (raw !== null) {
      slots[descriptor.storageKey] = raw;
    }
  }

  let protocolDriftAutosave: string | null | undefined;
  if (adapter) {
    const save = await adapter.readAutosave();
    if (save) {
      protocolDriftAutosave = serializeSave(save);
    }
  }

  let garminGhosts: Record<string, ArcadeBackupGarminGhost> | undefined;
  if (includeGarminGhosts) {
    const ghosts = readGarminGhostsRecord();
    garminGhosts = ghosts;
  }

  const payload: ArcadeBackupPayload = {
    profile: {
      core,
      daily,
      ...(Object.keys(catalogSlices).length > 0 ? { catalogSlices } : {}),
    },
    saves: {
      slots,
      ...(protocolDriftAutosave !== undefined ? { protocolDriftAutosave } : {}),
    },
    ...(garminGhosts !== undefined ? { garminGhosts } : {}),
  };

  const unsigned: Omit<ArcadeBackupFile, "checksum"> = {
    format: ARCADE_BACKUP_FORMAT,
    version: ARCADE_BACKUP_VERSION,
    exportedAt: now.toISOString(),
    payload,
  };

  return {
    ...unsigned,
    checksum: computeArcadeBackupChecksum(unsigned),
  };
}

/**
 * Serializes a backup object to pretty-printed JSON suitable for download.
 *
 * @param backup - The backup object to serialize.
 * @returns Pretty-printed JSON string.
 */
export function serializeArcadeBackup(backup: ArcadeBackupFile): string {
  return JSON.stringify(backup, null, 2);
}

// ---------------------------------------------------------------------------
// Parse & validate
// ---------------------------------------------------------------------------

/**
 * Parses and validates an imported backup JSON string using Zod, format and
 * version checks, Protocol Drift save verification, and checksum verification.
 * Pure and side-effect-free.
 *
 * @param rawJson - Raw file text uploaded by the player.
 * @returns Parsed backup or a clear user-facing error message.
 */
export function parseArcadeBackup(rawJson: string): ParseArcadeBackupResult {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      error: "This file is not valid JSON. Choose an exported arcade backup.",
    };
  }

  const parsed = backupEnvelopeSchema.safeParse(decoded);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const detail = firstIssue
      ? `${firstIssue.path.join(".") || "backup"}: ${firstIssue.message}`
      : "Invalid backup structure";
    return {
      ok: false,
      error: `Backup file failed validation (${detail}).`,
    };
  }

  const data = parsed.data;
  if (data.format !== ARCADE_BACKUP_FORMAT) {
    return {
      ok: false,
      error: `Unrecognized backup format "${data.format}". Expected "${ARCADE_BACKUP_FORMAT}".`,
    };
  }

  if (data.version !== ARCADE_BACKUP_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup version ${data.version}. This site supports version ${ARCADE_BACKUP_VERSION}.`,
    };
  }

  // Validate embedded Protocol Drift autosave when present.
  const pdRaw = data.payload.saves.protocolDriftAutosave;
  if (typeof pdRaw === "string") {
    try {
      deserializeSave(pdRaw);
    } catch {
      return {
        ok: false,
        error:
          "Backup contains a damaged or unsupported Protocol Drift autosave.",
      };
    }
  }

  // Validate daily game IDs against known daily games.
  const cleanBests: Partial<
    Record<ArcadeDailyGameId, Record<string, ArcadeDailyResult>>
  > = {};
  for (const gameId of ARCADE_DAILY_GAME_IDS) {
    const days = data.payload.profile.daily.bests[gameId];
    if (days && Object.keys(days).length > 0) {
      cleanBests[gameId] = days;
    }
  }

  // Verify checksum against the exact parsed payload before normalizing.
  const expectedChecksum = computeArcadeBackupChecksum({
    format: ARCADE_BACKUP_FORMAT,
    version: ARCADE_BACKUP_VERSION,
    exportedAt: data.exportedAt,
    payload: data.payload as ArcadeBackupPayload,
  });

  if (data.checksum !== expectedChecksum) {
    return {
      ok: false,
      error:
        "Backup checksum mismatch. The file may have been edited or truncated.",
    };
  }

  const backup: ArcadeBackupFile = {
    format: ARCADE_BACKUP_FORMAT,
    version: ARCADE_BACKUP_VERSION,
    exportedAt: data.exportedAt,
    checksum: data.checksum,
    payload: {
      profile: {
        core: data.payload.profile.core as ArcadeProgress,
        daily: {
          version: 1,
          bests: cleanBests,
          played: data.payload.profile.daily.played,
          longest: data.payload.profile.daily.longest,
        },
        ...(data.payload.profile.catalogSlices
          ? { catalogSlices: data.payload.profile.catalogSlices }
          : {}),
      },
      saves: {
        slots: data.payload.saves.slots,
        ...(data.payload.saves.protocolDriftAutosave !== undefined
          ? { protocolDriftAutosave: data.payload.saves.protocolDriftAutosave }
          : {}),
      },
      ...(data.payload.garminGhosts !== undefined
        ? { garminGhosts: data.payload.garminGhosts }
        : {}),
    },
  };

  return { ok: true, backup };
}

// ---------------------------------------------------------------------------
// Merge preview (side-effect-free)
// ---------------------------------------------------------------------------

/**
 * Computes a side-effect-free merge preview comparing a verified backup
 * against current local progress, save slots, Protocol Drift autosave, and
 * Garmin ghosts.
 *
 * @param backup - A verified backup from {@link parseArcadeBackup}.
 * @param adapter - Optional Protocol Drift IndexedDB adapter.
 * @returns Detailed preview of gains and any save-slot conflicts.
 */
export async function previewArcadeBackupRestore(
  backup: ArcadeBackupFile,
  adapter?: ProtocolDriftBackupAdapter
): Promise<ArcadeRestorePreview> {
  const localCore = arcadeCoreSlice.store.get();
  const mergedCore = mergeArcadeProgress(
    localCore,
    backup.payload.profile.core
  );

  const scoreGains: ArcadeRestoreScoreGain[] = [];
  let localHigherScoresCount = 0;

  for (const [gameId, mergedScore] of Object.entries(mergedCore.highScores)) {
    const localScore = localCore.highScores[gameId] ?? 0;
    const backupScore = backup.payload.profile.core.highScores[gameId] ?? 0;
    if (mergedScore > localScore) {
      scoreGains.push({
        gameId,
        localScore,
        backupScore,
        mergedScore,
        delta: mergedScore - localScore,
      });
    } else if (
      backup.payload.profile.core.highScores[gameId] !== undefined &&
      localScore > backupScore
    ) {
      localHigherScoresCount += 1;
    }
  }
  scoreGains.sort((a, b) => a.gameId.localeCompare(b.gameId));

  const newTrophies: ArcadeRestoreTrophyGain[] = [];
  for (const [trophyId, unlockedAt] of Object.entries(
    mergedCore.unlockedTrophies
  )) {
    if (localCore.unlockedTrophies[trophyId] === undefined) {
      newTrophies.push({ trophyId, unlockedAt });
    }
  }
  newTrophies.sort((a, b) => a.trophyId.localeCompare(b.trophyId));

  const localDaily = arcadeDailySlice.store.get();
  const mergedDaily = mergeArcadeDailyProgress(
    localDaily,
    backup.payload.profile.daily
  );

  const localDays = new Set(localDaily.played);
  const newDaysCount = mergedDaily.played.filter(
    (day) => !localDays.has(day)
  ).length;

  let improvedResultsCount = 0;
  for (const gameId of ARCADE_DAILY_GAME_IDS) {
    const localBests = localDaily.bests[gameId] ?? {};
    const mergedBests = mergedDaily.bests[gameId] ?? {};
    for (const [date, mergedRes] of Object.entries(mergedBests)) {
      const localRes = localBests[date];
      if (!localRes || mergedRes.score > localRes.score) {
        improvedResultsCount += 1;
      }
    }
  }

  const dailyGains: ArcadeRestoreDailyGains = {
    newDaysCount,
    improvedResultsCount,
    localLongest: localDaily.longest,
    mergedLongest: mergedDaily.longest,
  };

  const profileSliceChanges: ArcadeRestoreProfileSliceChange[] = [];
  const newSaves: ArcadeRestoreNewSave[] = [];
  const saveConflicts: ArcadeSaveConflict[] = [];

  for (const entry of ARCADE_PROGRESS_CATALOG) {
    for (const slice of entry.slices) {
      if (slice.class !== "profile") continue;
      const candidate = resolveBackupProfileSliceCandidate(backup, slice);
      if (candidate === undefined) continue;
      const validBackup = slice.validate(candidate);
      if (validBackup === null) continue;

      const label = formatProfileSliceLabel(slice.id);
      const localValue = slice.store.get();

      if (slice.spendable) {
        if (localValue === null) {
          profileSliceChanges.push({
            sliceId: slice.id,
            gameSlug: entry.slug,
            label,
          });
        } else if (canonicalJson(localValue) !== canonicalJson(validBackup)) {
          saveConflicts.push({
            slotId: spendableProfileSlotId(slice.id),
            gameSlug: entry.slug,
            label,
            localSummary: summarizeSpendableProfile(slice.id, localValue),
            backupSummary: summarizeSpendableProfile(slice.id, validBackup),
          });
        }
      } else {
        const mergedValue = slice.merge(localValue, validBackup);
        if (canonicalJson(localValue) !== canonicalJson(mergedValue)) {
          profileSliceChanges.push({
            sliceId: slice.id,
            gameSlug: entry.slug,
            label,
          });
        }
      }
    }
  }

  for (const descriptor of listLocalSaveSlots()) {
    const backupRaw = backup.payload.saves.slots[descriptor.storageKey];
    if (backupRaw === undefined) continue;
    const localRaw = safeGetRawItem(descriptor.storageKey);
    if (localRaw === null) {
      newSaves.push({
        slotId: descriptor.slotId,
        gameSlug: descriptor.gameSlug,
        label: descriptor.label,
        backupSummary: summarizeRawSlot(descriptor.storageKey, backupRaw),
      });
    } else if (localRaw !== backupRaw) {
      saveConflicts.push({
        slotId: descriptor.slotId,
        gameSlug: descriptor.gameSlug,
        label: descriptor.label,
        localSummary: summarizeRawSlot(descriptor.storageKey, localRaw),
        backupSummary: summarizeRawSlot(descriptor.storageKey, backupRaw),
      });
    }
  }

  const backupPdRaw = backup.payload.saves.protocolDriftAutosave;
  if (typeof backupPdRaw === "string") {
    const backupPdSave = deserializeSave(backupPdRaw);
    const localPdSave = adapter ? await adapter.readAutosave() : null;
    if (!localPdSave) {
      newSaves.push({
        slotId: PROTOCOL_DRIFT_AUTOSAVE_SLOT_ID,
        gameSlug: "protocol-drift",
        label: "Protocol Drift autosave",
        backupSummary: summarizeProtocolDriftSave(backupPdSave),
      });
    } else if (serializeSave(localPdSave) !== serializeSave(backupPdSave)) {
      saveConflicts.push({
        slotId: PROTOCOL_DRIFT_AUTOSAVE_SLOT_ID,
        gameSlug: "protocol-drift",
        label: "Protocol Drift autosave",
        localSummary: summarizeProtocolDriftSave(localPdSave),
        backupSummary: summarizeProtocolDriftSave(backupPdSave),
      });
    }
  }

  const backupGhosts = backup.payload.garminGhosts ?? null;
  let newOrFasterGhosts = 0;
  if (backupGhosts) {
    const localGhosts = readGarminGhostsRecord();
    for (const [key, ghost] of Object.entries(backupGhosts)) {
      const local = localGhosts[key];
      if (!local || ghost.timeMs < local.timeMs) {
        newOrFasterGhosts += 1;
      }
    }
  }

  const garminGhosts: ArcadeRestoreGarminGhostsSummary = {
    includedInBackup: backupGhosts !== null,
    backupCount: backupGhosts ? Object.keys(backupGhosts).length : 0,
    newOrFasterCount: newOrFasterGhosts,
  };

  const hasChanges =
    scoreGains.length > 0 ||
    newTrophies.length > 0 ||
    dailyGains.newDaysCount > 0 ||
    dailyGains.improvedResultsCount > 0 ||
    dailyGains.mergedLongest > dailyGains.localLongest ||
    profileSliceChanges.length > 0 ||
    newSaves.length > 0 ||
    saveConflicts.length > 0 ||
    garminGhosts.newOrFasterCount > 0;

  return {
    exportedAt: backup.exportedAt,
    scoreGains,
    localHigherScoresCount,
    newTrophies,
    dailyGains,
    profileSliceChanges,
    newSaves,
    saveConflicts,
    garminGhosts,
    hasChanges,
  };
}

// ---------------------------------------------------------------------------
// Apply restore
// ---------------------------------------------------------------------------

/**
 * Applies a verified backup to local storage using monotonic joins for profile
 * slices (never lowering a local best or removing a trophy) and explicit
 * conflict resolutions for save slots (defaulting to `"keep-local"`).
 *
 * @param backup - A verified backup from {@link parseArcadeBackup}.
 * @param options - Optional Protocol Drift adapter and conflict choices.
 * @returns Counts of applied changes.
 */
export async function applyArcadeBackupRestore(
  backup: ArcadeBackupFile,
  options: ApplyArcadeBackupOptions = {}
): Promise<ArcadeRestoreResult> {
  const { adapter, conflictResolutions = {} } = options;

  const preview = await previewArcadeBackupRestore(backup, adapter);

  const localCore = read(arcadeCoreSlice);
  const mergedCore = mergeArcadeProgress(
    localCore,
    backup.payload.profile.core
  );
  write(arcadeCoreSlice, mergedCore);

  const localDaily = read(arcadeDailySlice);
  const mergedDaily = mergeArcadeDailyProgress(
    localDaily,
    backup.payload.profile.daily
  );
  write(arcadeDailySlice, mergedDaily);

  let appliedProfileSlices = 0;
  let appliedSaves = 0;
  let keptLocalConflicts = 0;

  for (const entry of ARCADE_PROGRESS_CATALOG) {
    for (const slice of entry.slices) {
      if (slice.class !== "profile") continue;
      const candidate = resolveBackupProfileSliceCandidate(backup, slice);
      if (candidate === undefined) continue;
      const validBackup = slice.validate(candidate);
      if (validBackup === null) continue;

      const localValue = read(slice);
      if (slice.spendable) {
        if (localValue === null) {
          write(slice, validBackup);
          appliedProfileSlices += 1;
        } else if (canonicalJson(localValue) !== canonicalJson(validBackup)) {
          const decision =
            conflictResolutions[spendableProfileSlotId(slice.id)] ??
            "keep-local";
          if (decision === "use-backup") {
            write(slice, validBackup);
            appliedProfileSlices += 1;
          } else {
            keptLocalConflicts += 1;
          }
        }
      } else {
        const mergedValue = slice.merge(localValue, validBackup);
        if (canonicalJson(localValue) !== canonicalJson(mergedValue)) {
          write(slice, mergedValue);
          appliedProfileSlices += 1;
        }
      }
    }
  }

  for (const descriptor of listLocalSaveSlots()) {
    const backupRaw = backup.payload.saves.slots[descriptor.storageKey];
    if (backupRaw === undefined) continue;
    const localRaw = safeGetRawItem(descriptor.storageKey);
    if (localRaw === null) {
      safeSetRawItem(descriptor.storageKey, backupRaw);
      emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, {
        key: descriptor.storageKey,
      });
      appliedSaves += 1;
    } else if (localRaw !== backupRaw) {
      const decision = conflictResolutions[descriptor.slotId] ?? "keep-local";
      if (decision === "use-backup") {
        safeSetRawItem(descriptor.storageKey, backupRaw);
        emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, {
          key: descriptor.storageKey,
        });
        appliedSaves += 1;
      } else {
        keptLocalConflicts += 1;
      }
    }
  }

  const backupPdRaw = backup.payload.saves.protocolDriftAutosave;
  if (typeof backupPdRaw === "string" && adapter) {
    const backupPdSave = deserializeSave(backupPdRaw);
    const localPdSave = await adapter.readAutosave();
    if (!localPdSave) {
      await adapter.writeAutosave(backupPdSave);
      appliedSaves += 1;
    } else if (serializeSave(localPdSave) !== serializeSave(backupPdSave)) {
      const decision =
        conflictResolutions[PROTOCOL_DRIFT_AUTOSAVE_SLOT_ID] ?? "keep-local";
      if (decision === "use-backup") {
        await adapter.writeAutosave(backupPdSave);
        appliedSaves += 1;
      } else {
        keptLocalConflicts += 1;
      }
    }
  }

  let appliedGhosts = 0;
  const backupGhosts = backup.payload.garminGhosts;
  if (backupGhosts && Object.keys(backupGhosts).length > 0) {
    const localGhosts = readGarminGhostsRecord();
    const merged: Record<string, ArcadeBackupGarminGhost> = { ...localGhosts };
    for (const [key, ghost] of Object.entries(backupGhosts)) {
      const existing = merged[key];
      if (!existing || ghost.timeMs < existing.timeMs) {
        merged[key] = ghost;
        appliedGhosts += 1;
      }
    }
    if (appliedGhosts > 0) {
      const trimmed = Object.fromEntries(
        Object.entries(merged)
          .sort(([, a], [, b]) => b.at.localeCompare(a.at))
          .slice(0, MAX_GHOSTS)
      );
      safeSetRawItem(GHOST_STORE_KEY, JSON.stringify(trimmed), {
        retainInMemory: false,
      });
    }
  }

  emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, {
    key: ARCADE_UNIFIED_PROGRESS_KEY,
  });
  emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, {
    key: ARCADE_DAILY_STORAGE_KEY,
  });

  return {
    appliedScoreGains: preview.scoreGains.length,
    appliedTrophies: preview.newTrophies.length,
    appliedDailyDays: preview.dailyGains.newDaysCount,
    appliedProfileSlices,
    appliedSaves,
    keptLocalConflicts,
    appliedGhosts,
  };
}

// ---------------------------------------------------------------------------
// Reset (only destructive code path)
// ---------------------------------------------------------------------------

/**
 * Resets saved progress for a single game in `ARCADE_PROGRESS_CATALOG`.
 * Removes its score, daily bests, save keys, optional trophies, and Protocol
 * Drift autosave (when resetting `protocol-drift`). Leaves `class: "device"`
 * settings intact.
 *
 * @param slug - Game slug from `ARCADE_PROGRESS_CATALOG`.
 * @param options - Optional Protocol Drift adapter and trophy IDs to clear.
 * @returns Summary of removed keys and autosave state.
 */
export async function resetArcadeGameProgress(
  slug: string,
  options: ResetArcadeGameOptions = {}
): Promise<ArcadeResetResult> {
  const entry = getArcadeCatalogEntry(slug);
  if (!entry) {
    throw new Error(`Unknown arcade game slug: "${slug}"`);
  }

  const { adapter, trophyIds = [] } = options;
  const removedKeys: string[] = [];

  const removeKey = (key: string) => {
    safeRemoveItem(key);
    removedKeys.push(key);
  };

  // Remove per-game high score, tags, and optional trophies from arcade.core.
  const currentCore = read(arcadeCoreSlice);
  const nextHighScores: Record<string, number> = { ...currentCore.highScores };
  delete nextHighScores[slug];

  const nextBestTags = currentCore.bestTags
    ? { ...currentCore.bestTags }
    : undefined;
  if (nextBestTags) {
    delete nextBestTags[slug];
  }

  const nextTrophies: Record<string, number> = {
    ...currentCore.unlockedTrophies,
  };
  for (const trophyId of trophyIds) {
    delete nextTrophies[trophyId];
  }

  write(arcadeCoreSlice, {
    highScores: nextHighScores,
    ...(nextBestTags && Object.keys(nextBestTags).length > 0
      ? { bestTags: nextBestTags }
      : {}),
    unlockedTrophies: nextTrophies,
    updatedAt: Date.now(),
    ...(currentCore.migratedAt !== undefined
      ? { migratedAt: currentCore.migratedAt }
      : {}),
  });

  // Remove per-game daily bests when the game participates in Arcade Daily.
  if ((ARCADE_DAILY_GAME_IDS as readonly string[]).includes(slug)) {
    const currentDaily = read(arcadeDailySlice);
    const nextBests = { ...currentDaily.bests };
    delete nextBests[slug as ArcadeDailyGameId];
    write(arcadeDailySlice, {
      ...currentDaily,
      bests: nextBests,
    });
  }

  if (entry.scoreKey) removeKey(entry.scoreKey);
  for (const legacyKey of entry.legacyScoreKeys ?? []) {
    removeKey(legacyKey);
  }
  for (const slice of entry.slices) {
    if (slice.class !== "device") {
      removeKey(slice.key);
    }
  }
  if (slug === "study-director") {
    removeKey(STUDY_DIRECTOR_CAREER_KEY);
  }
  if (slug === "garmin-watch") {
    removeKey(GHOST_STORE_KEY);
  }

  let clearedProtocolDriftAutosave = false;
  if (slug === "protocol-drift" && adapter) {
    await adapter.clearAutosave();
    clearedProtocolDriftAutosave = true;
  }

  emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, {
    key: ARCADE_UNIFIED_PROGRESS_KEY,
  });
  emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, {
    key: ARCADE_DAILY_STORAGE_KEY,
  });

  return {
    scope: "game",
    slug,
    removedKeys,
    clearedProtocolDriftAutosave,
  };
}

/**
 * Resets all browser arcade progress across `arcade.core`, `arcade.daily`,
 * every catalog game's score/save keys, Garmin ghosts, and Protocol Drift
 * autosave. Leaves `class: "device"` slices (device settings, coach marks,
 * tutorials) untouched.
 *
 * @param adapter - Optional Protocol Drift IndexedDB adapter.
 * @returns Summary of removed keys and autosave state.
 */
export async function resetAllArcadeProgress(
  adapter?: ProtocolDriftBackupAdapter
): Promise<ArcadeResetResult> {
  const removedKeys: string[] = [];
  const removeKey = (key: string) => {
    safeRemoveItem(key);
    removedKeys.push(key);
  };

  removeKey(ARCADE_UNIFIED_PROGRESS_KEY);
  removeKey(`${ARCADE_UNIFIED_PROGRESS_KEY}${ARCADE_CORRUPT_SUFFIX}`);
  removeKey(ARCADE_DAILY_STORAGE_KEY);
  removeKey(`${ARCADE_DAILY_STORAGE_KEY}${ARCADE_CORRUPT_SUFFIX}`);

  for (const entry of ARCADE_PROGRESS_CATALOG) {
    if (entry.scoreKey) removeKey(entry.scoreKey);
    for (const legacyKey of entry.legacyScoreKeys ?? []) {
      removeKey(legacyKey);
    }
    for (const slice of entry.slices) {
      if (slice.class !== "device") {
        removeKey(slice.key);
      }
    }
  }

  removeKey(STUDY_DIRECTOR_CAREER_KEY);
  removeKey(GHOST_STORE_KEY);

  let clearedProtocolDriftAutosave = false;
  if (adapter) {
    await adapter.clearAutosave();
    clearedProtocolDriftAutosave = true;
  }

  emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, {
    key: ARCADE_UNIFIED_PROGRESS_KEY,
  });
  emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, {
    key: ARCADE_DAILY_STORAGE_KEY,
  });

  return {
    scope: "all",
    removedKeys,
    clearedProtocolDriftAutosave,
  };
}
