import type {
  StudyProtocol,
  StudyBaseline,
  StudyBaselineActor,
} from "../types";
import {
  isStudyProtocolShape,
  resolveStorage,
  deterministicStringify,
} from "./study-draft-storage";
import { generateEngineId } from "./precision-date";
import { cloneDeep } from "../../utils";
import { isQuotaExceededError, type RawStorage } from "../../safe-storage";

/**
 * localStorage key holding the author's immutable, version-tagged study baseline snapshots.
 */
export const STUDY_BASELINES_STORAGE_KEY = "crf_studio_baselines_v1";

/**
 * Backup key an unreadable or corrupt baselines collection is copied to before the primary key
 * is reset or purged, ensuring historical data is never silently destroyed.
 */
export const STUDY_BASELINES_CORRUPT_BACKUP_KEY =
  "crf_studio_baselines_v1_corrupt";

/**
 * Maximum number of baselines retained in local storage to avoid storage exhaustion.
 */
export const STUDY_BASELINES_MAX_COUNT = 50;

/** Default IndexedDB database name for study baseline snapshots. */
export const STUDY_BASELINES_DB_NAME = "crf_studio_baselines";

/** Schema version of the IndexedDB study baselines store. */
export const STUDY_BASELINES_DB_VERSION = 1;

/** Object store name holding individual StudyBaseline records keyed by `id`. */
export const STUDY_BASELINES_STORE_NAME = "baselines";

/** Conservative typical browser localStorage quota used for fallback capacity display. */
const LOCAL_STORAGE_ESTIMATED_QUOTA_BYTES = 5 * 1024 * 1024;

export type BaselinePersistenceBackend =
  "indexeddb" | "localstorage" | "unavailable";

export type StudyBaselinesStoreErrorCode =
  "QUOTA_EXCEEDED" | "TRANSACTION_ABORTED" | "STORE_UNAVAILABLE";

/** Stable error thrown internally when an IndexedDB baseline transaction fails. */
export class StudyBaselinesStoreError extends Error {
  readonly code: StudyBaselinesStoreErrorCode;

  constructor(code: StudyBaselinesStoreErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name =
      code === "QUOTA_EXCEEDED"
        ? "QuotaExceededError"
        : "StudyBaselinesStoreError";
    this.code = code;
  }
}

export interface StudyBaselinesStoreOptions {
  /** Optional IndexedDB factory override (for testing or dependency injection). */
  readonly indexedDB?: IDBFactory;
  /** Optional IndexedDB database name override. */
  readonly dbName?: string;
  /** Optional RawStorage fallback and legacy migration source. */
  readonly storage?: RawStorage;
}

export interface BaselinesStorageSummary {
  backend: BaselinePersistenceBackend;
  count: number;
  maxCount: number;
  estimatedBytes: number;
  quotaBytes: number | null;
}

export interface SaveStudyBaselineOptions {
  versionTag: string;
  label: string;
  description?: string;
  actor: StudyBaselineActor;
  parentBaselineId?: string;
}

export type SaveStudyBaselineResult =
  | {
      status: "saved";
      baseline: StudyBaseline;
      backend?: BaselinePersistenceBackend;
    }
  | {
      status: "quota_exceeded";
      message: string;
      backend?: BaselinePersistenceBackend;
    }
  | { status: "unavailable"; message?: string }
  | { status: "validation_error"; message: string }
  | { status: "error"; message: string };

export interface RestoreStudyBaselineOptions {
  actorName?: string;
  incrementVersion?: boolean;
  notes?: string;
}

export type RestoreStudyBaselineResult =
  | {
      status: "restored";
      study: StudyProtocol;
      baseline: StudyBaseline;
      provenanceNote: string;
    }
  | { status: "not_found"; message: string }
  | { status: "error"; message: string };

export interface BaselinesExportBundle {
  bundleVersion: number;
  exportedAt: string;
  count: number;
  baselines: StudyBaseline[];
}

export type ImportBaselinesBundleResult =
  | {
      status: "imported";
      imported: number;
      skipped: number;
      failed: number;
      backend?: BaselinePersistenceBackend;
    }
  | {
      status: "partial_quota";
      imported: number;
      skipped: number;
      failed: number;
      message: string;
      backend?: BaselinePersistenceBackend;
    }
  | {
      status: "quota_exceeded";
      imported: number;
      skipped: number;
      failed: number;
      message: string;
      backend?: BaselinePersistenceBackend;
    }
  | {
      status: "invalid_json";
      imported: number;
      skipped: number;
      failed: number;
      message: string;
    }
  | {
      status: "unavailable";
      imported: number;
      skipped: number;
      failed: number;
      message: string;
    }
  | {
      status: "error";
      imported: number;
      skipped: number;
      failed: number;
      message: string;
    };

/**
 * Type guard asserting whether an unknown object complies with the StudyBaseline contract.
 */
export function isStudyBaselineShape(value: unknown): value is StudyBaseline {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.versionTag === "string" &&
    typeof candidate.label === "string" &&
    typeof candidate.createdAt === "string" &&
    candidate.actor !== null &&
    typeof candidate.actor === "object" &&
    typeof (candidate.actor as Record<string, unknown>).name === "string" &&
    isStudyProtocolShape(candidate.study)
  );
}

/**
 * Computes a deterministic hexadecimal hash for a study protocol snapshot to guard against tampering.
 */
export function computeStudyChecksum(study: StudyProtocol): string {
  const serialized = deterministicStringify(study);
  let hash = 0x811c9dc5;
  for (let i = 0; i < serialized.length; i++) {
    hash ^= serialized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Increments a semver or dotted version string for a restored draft.
 * Examples: "1.0" -> "1.1", "v1.0.0" -> "v1.0.1", "1" -> "2".
 */
export function incrementStudyVersion(version: string): string {
  if (!version || typeof version !== "string") return "1.0";
  const trimmed = version.trim();
  const vPrefix =
    trimmed.startsWith("v") || trimmed.startsWith("V") ? trimmed[0] : "";
  const core = vPrefix ? trimmed.slice(1) : trimmed;

  const parts = core.split(".");
  if (parts.length >= 1 && parts.every((p) => /^\d+$/.test(p))) {
    const lastIdx = parts.length - 1;
    const nextLast = parseInt(parts[lastIdx], 10) + 1;
    parts[lastIdx] = nextLast.toString();
    return `${vPrefix}${parts.join(".")}`;
  }

  return `${trimmed}-draft`;
}

/**
 * Backs up unparseable or corrupted baselines storage content before recovery.
 */
function preserveCorruptBaselines(storage: RawStorage, raw: string): void {
  try {
    storage.setItem(STUDY_BASELINES_CORRUPT_BACKUP_KEY, raw);
  } catch {
    // Best-effort preservation
  }
}

function sortBaselinesDescending(baselines: StudyBaseline[]): StudyBaseline[] {
  return [...baselines].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function estimateStringBytes(value: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length * 2;
}

function estimateBaselinesBytes(baselines: readonly StudyBaseline[]): number {
  let total = 0;
  for (const baseline of baselines) {
    try {
      total += estimateStringBytes(JSON.stringify(baseline));
    } catch {
      // Skip unserializable entry in estimate
    }
  }
  return total;
}

function mapTransactionError(
  txError: DOMException | Error | null,
  requestError?: DOMException | Error | null
): StudyBaselinesStoreError {
  const primary = txError ?? requestError ?? null;
  const quotaExceeded =
    isQuotaExceededError(txError) || isQuotaExceededError(requestError);
  const code: StudyBaselinesStoreErrorCode = quotaExceeded
    ? "QUOTA_EXCEEDED"
    : "TRANSACTION_ABORTED";
  return new StudyBaselinesStoreError(code, primary?.message);
}

function resolveIndexedDBFactory(
  override?: IDBFactory
): IDBFactory | undefined {
  if (override) return override;
  return typeof indexedDB === "undefined" ? undefined : indexedDB;
}

/**
 * Returns true when an IndexedDB factory is reachable in the current runtime.
 */
export function hasIndexedDBSupport(override?: IDBFactory): boolean {
  return Boolean(resolveIndexedDBFactory(override));
}

function openStudyBaselinesDatabase(
  options: StudyBaselinesStoreOptions = {}
): Promise<IDBDatabase | null> {
  const factory = resolveIndexedDBFactory(options.indexedDB);
  if (!factory) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(
        options.dbName ?? STUDY_BASELINES_DB_NAME,
        STUDY_BASELINES_DB_VERSION
      );
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STUDY_BASELINES_STORE_NAME)) {
        db.createObjectStore(STUDY_BASELINES_STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function closeDatabaseSafely(db: IDBDatabase): void {
  try {
    db.close();
  } catch {
    // Ignore close errors on already-closed connections.
  }
}

function idbListBaselines(db: IDBDatabase): Promise<StudyBaseline[]> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STUDY_BASELINES_STORE_NAME, "readonly");
    } catch (caught) {
      reject(mapTransactionError(caught instanceof Error ? caught : null));
      return;
    }
    const request = tx.objectStore(STUDY_BASELINES_STORE_NAME).getAll();
    let rows: StudyBaseline[] = [];
    let requestError: DOMException | Error | null = null;
    request.onsuccess = () => {
      const raw = Array.isArray(request.result) ? request.result : [];
      rows = raw.filter(isStudyBaselineShape).map((entry) => cloneDeep(entry));
    };
    request.onerror = () => {
      requestError = request.error;
    };
    tx.oncomplete = () => resolve(sortBaselinesDescending(rows));
    tx.onerror = () => reject(mapTransactionError(tx.error, requestError));
    tx.onabort = () => reject(mapTransactionError(tx.error, requestError));
  });
}

function idbGetBaselineById(
  db: IDBDatabase,
  id: string
): Promise<StudyBaseline | null> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STUDY_BASELINES_STORE_NAME, "readonly");
    } catch (caught) {
      reject(mapTransactionError(caught instanceof Error ? caught : null));
      return;
    }
    const request = tx.objectStore(STUDY_BASELINES_STORE_NAME).get(id);
    let found: StudyBaseline | null = null;
    let requestError: DOMException | Error | null = null;
    request.onsuccess = () => {
      found = isStudyBaselineShape(request.result)
        ? cloneDeep(request.result)
        : null;
    };
    request.onerror = () => {
      requestError = request.error;
    };
    tx.oncomplete = () => resolve(found);
    tx.onerror = () => reject(mapTransactionError(tx.error, requestError));
    tx.onabort = () => reject(mapTransactionError(tx.error, requestError));
  });
}

function idbPutSingleBaseline(
  db: IDBDatabase,
  baseline: StudyBaseline,
  pruneIds: readonly string[] = []
): Promise<void> {
  const record = cloneDeep(baseline);
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STUDY_BASELINES_STORE_NAME, "readwrite");
    } catch (caught) {
      reject(mapTransactionError(caught instanceof Error ? caught : null));
      return;
    }
    const store = tx.objectStore(STUDY_BASELINES_STORE_NAME);
    let requestError: DOMException | Error | null = null;
    const putReq = store.put(record);
    putReq.onerror = () => {
      requestError = putReq.error;
    };
    for (const pruneId of pruneIds) {
      const delReq = store.delete(pruneId);
      delReq.onerror = () => {
        requestError = requestError ?? delReq.error;
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(mapTransactionError(tx.error, requestError));
    tx.onabort = () => reject(mapTransactionError(tx.error, requestError));
  });
}

function idbPutBaselinesBatch(
  db: IDBDatabase,
  baselines: readonly StudyBaseline[],
  pruneIds: readonly string[] = []
): Promise<void> {
  const records = baselines.map((entry) => cloneDeep(entry));
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STUDY_BASELINES_STORE_NAME, "readwrite");
    } catch (caught) {
      reject(mapTransactionError(caught instanceof Error ? caught : null));
      return;
    }
    const store = tx.objectStore(STUDY_BASELINES_STORE_NAME);
    let requestError: DOMException | Error | null = null;
    for (const record of records) {
      const req = store.put(record);
      req.onerror = () => {
        requestError = requestError ?? req.error;
      };
    }
    for (const pruneId of pruneIds) {
      const delReq = store.delete(pruneId);
      delReq.onerror = () => {
        requestError = requestError ?? delReq.error;
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(mapTransactionError(tx.error, requestError));
    tx.onabort = () => reject(mapTransactionError(tx.error, requestError));
  });
}

function idbDeleteBaseline(
  db: IDBDatabase,
  baselineId: string
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STUDY_BASELINES_STORE_NAME, "readwrite");
    } catch (caught) {
      reject(mapTransactionError(caught instanceof Error ? caught : null));
      return;
    }
    const store = tx.objectStore(STUDY_BASELINES_STORE_NAME);
    let existed = false;
    let requestError: DOMException | Error | null = null;
    const getReq = store.get(baselineId);
    getReq.onsuccess = () => {
      if (getReq.result !== undefined) {
        existed = true;
        const delReq = store.delete(baselineId);
        delReq.onerror = () => {
          requestError = delReq.error;
        };
      }
    };
    getReq.onerror = () => {
      requestError = getReq.error;
    };
    tx.oncomplete = () => resolve(existed);
    tx.onerror = () => reject(mapTransactionError(tx.error, requestError));
    tx.onabort = () => reject(mapTransactionError(tx.error, requestError));
  });
}

function idbClearBaselines(db: IDBDatabase): Promise<void> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STUDY_BASELINES_STORE_NAME, "readwrite");
    } catch (caught) {
      reject(mapTransactionError(caught instanceof Error ? caught : null));
      return;
    }
    let requestError: DOMException | Error | null = null;
    const req = tx.objectStore(STUDY_BASELINES_STORE_NAME).clear();
    req.onerror = () => {
      requestError = req.error;
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(mapTransactionError(tx.error, requestError));
    tx.onabort = () => reject(mapTransactionError(tx.error, requestError));
  });
}

function computePruneIds(
  allBaselines: readonly StudyBaseline[],
  maxCount: number = STUDY_BASELINES_MAX_COUNT
): string[] {
  if (allBaselines.length <= maxCount) return [];
  const sorted = sortBaselinesDescending([...allBaselines]);
  return sorted.slice(maxCount).map((entry) => entry.id);
}

/**
 * One-time idempotent migration from legacy localStorage (`STUDY_BASELINES_STORAGE_KEY`)
 * into IndexedDB. Preserves corrupt legacy JSON in `STUDY_BASELINES_CORRUPT_BACKUP_KEY`
 * and removes the legacy key only after IndexedDB commits successfully.
 * Never reads or mutates `STUDY_DRAFT_STORAGE_KEY`.
 */
async function migrateLegacyLocalStorageToIdb(
  db: IDBDatabase,
  storage?: RawStorage
): Promise<void> {
  const legacyStorage = resolveStorage(storage);
  if (!legacyStorage) return;

  let raw: string | null;
  try {
    raw = legacyStorage.getItem(STUDY_BASELINES_STORAGE_KEY);
  } catch {
    return;
  }
  if (!raw) return;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    preserveCorruptBaselines(legacyStorage, raw);
    try {
      legacyStorage.removeItem(STUDY_BASELINES_STORAGE_KEY);
    } catch {
      // Best-effort cleanup after corrupt backup
    }
    return;
  }

  if (!Array.isArray(parsed)) {
    preserveCorruptBaselines(legacyStorage, raw);
    try {
      legacyStorage.removeItem(STUDY_BASELINES_STORAGE_KEY);
    } catch {
      // Best-effort cleanup after corrupt backup
    }
    return;
  }

  const legacyBaselines = parsed.filter(isStudyBaselineShape);
  if (legacyBaselines.length === 0) {
    try {
      legacyStorage.removeItem(STUDY_BASELINES_STORAGE_KEY);
    } catch {
      // Best-effort cleanup
    }
    return;
  }

  const existing = await idbListBaselines(db);
  const existingIds = new Set(existing.map((b) => b.id));
  const existingTags = new Set(existing.map((b) => b.versionTag.toLowerCase()));

  const toMigrate: StudyBaseline[] = [];
  for (const item of legacyBaselines) {
    if (
      existingIds.has(item.id) ||
      existingTags.has(item.versionTag.toLowerCase())
    ) {
      continue;
    }
    toMigrate.push(item);
    existingIds.add(item.id);
    existingTags.add(item.versionTag.toLowerCase());
  }

  if (toMigrate.length > 0) {
    const combined = sortBaselinesDescending([...toMigrate, ...existing]);
    const retained = combined.slice(0, STUDY_BASELINES_MAX_COUNT);
    const retainedIds = new Set(retained.map((entry) => entry.id));
    const recordsToPut = toMigrate.filter((entry) => retainedIds.has(entry.id));
    const pruneIds = existing
      .filter((entry) => !retainedIds.has(entry.id))
      .map((entry) => entry.id);

    await idbPutBaselinesBatch(db, recordsToPut, pruneIds);
  }

  // Clear legacy key ONLY after IndexedDB transaction has committed successfully.
  try {
    legacyStorage.removeItem(STUDY_BASELINES_STORAGE_KEY);
  } catch {
    // Best-effort cleanup; deduplication keeps future opens idempotent
  }
}

function buildBaselineRecord(
  study: StudyProtocol,
  options: SaveStudyBaselineOptions
):
  | { ok: true; baseline: StudyBaseline; versionTag: string }
  | { ok: false; message: string } {
  const versionTag = options.versionTag?.trim();
  if (!versionTag) {
    return {
      ok: false,
      message: "Version tag is required for baseline snapshot (e.g. 'v1.0').",
    };
  }

  const label = options.label?.trim();
  if (!label) {
    return {
      ok: false,
      message: "A descriptive label is required for the baseline snapshot.",
    };
  }

  const actorName = options.actor?.name?.trim();
  if (!actorName) {
    return {
      ok: false,
      message:
        "Author/actor name is required to establish baseline provenance.",
    };
  }

  // Deep clone the study to guarantee complete reference isolation and immutability
  const clonedStudy: StudyProtocol = cloneDeep(study);
  const checksum = computeStudyChecksum(clonedStudy);
  const createdAt = new Date().toISOString();

  // Compute provenance statistics
  const totalForms = clonedStudy.forms.length;
  const totalVisits = clonedStudy.visits.length;
  const totalRules =
    (clonedStudy.rules?.length || 0) +
    clonedStudy.forms.reduce((acc, f) => acc + (f.rules?.length || 0), 0);
  const totalFields = clonedStudy.forms.reduce(
    (acc, f) =>
      acc +
      f.sections.reduce((sAcc, sec) => sAcc + (sec.fields?.length || 0), 0),
    0
  );

  const baseline: StudyBaseline = {
    id: generateEngineId("base"),
    versionTag,
    label,
    description: options.description?.trim() || undefined,
    createdAt,
    actor: {
      name: actorName,
      role: options.actor.role?.trim() || "Clinical Data Manager",
      email: options.actor.email?.trim() || undefined,
    },
    study: clonedStudy,
    checksum,
    provenance: {
      parentBaselineId: options.parentBaselineId,
      totalForms,
      totalVisits,
      totalRules,
      totalFields,
    },
  };

  return { ok: true, baseline, versionTag };
}

function parseImportBundleCandidates(
  rawJson: string
): { ok: true; candidates: unknown[] } | { ok: false; message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      message:
        "The selected file is not valid JSON. Choose a valid baseline bundle exported from CRF Studio.",
    };
  }

  if (Array.isArray(parsed)) {
    return { ok: true, candidates: parsed };
  }

  if (
    parsed &&
    typeof parsed === "object" &&
    Array.isArray((parsed as { baselines?: unknown }).baselines)
  ) {
    return {
      ok: true,
      candidates: (parsed as { baselines: unknown[] }).baselines,
    };
  }

  return {
    ok: false,
    message:
      "The JSON file does not contain a valid baselines array or bundle.",
  };
}

function filterImportCandidates(
  candidates: readonly unknown[],
  existing: readonly StudyBaseline[]
): { toAdd: StudyBaseline[]; skipped: number } {
  const existingIds = new Set(existing.map((b) => b.id));
  const existingTags = new Set(existing.map((b) => b.versionTag.toLowerCase()));

  let skipped = 0;
  const toAdd: StudyBaseline[] = [];

  for (const item of candidates) {
    if (!isStudyBaselineShape(item)) {
      skipped++;
      continue;
    }
    if (
      existingIds.has(item.id) ||
      existingTags.has(item.versionTag.toLowerCase())
    ) {
      skipped++;
      continue;
    }

    toAdd.push(cloneDeep(item));
    existingIds.add(item.id);
    existingTags.add(item.versionTag.toLowerCase());
  }

  return { toAdd, skipped };
}

function buildRestoredDraftResult(
  baseline: StudyBaseline,
  options?: RestoreStudyBaselineOptions
): RestoreStudyBaselineResult {
  // Deep clone the baseline study so mutations to the new draft never affect the baseline
  const draftStudy: StudyProtocol = cloneDeep(baseline.study);

  const restoredAt = new Date().toISOString();
  const actorName = options?.actorName?.trim() || baseline.actor.name;
  const provenanceNote = `Draft restored from immutable baseline ${
    baseline.versionTag
  } ("${baseline.label}") on ${new Date(restoredAt).toLocaleDateString()}`;

  draftStudy.provenance = {
    derivedFromBaselineId: baseline.id,
    derivedFromVersionTag: baseline.versionTag,
    restoredAt,
    restoredBy: actorName,
    notes: options?.notes?.trim() || provenanceNote,
  };

  if (options?.incrementVersion) {
    draftStudy.version = incrementStudyVersion(
      draftStudy.version || baseline.versionTag
    );
  }

  draftStudy.lastModified = restoredAt;

  return {
    status: "restored",
    study: draftStudy,
    baseline,
    provenanceNote,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Synchronous localStorage API (backward-compatible & fallback engine)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Lists all persisted study baselines from localStorage in reverse chronological order.
 */
export function listStudyBaselines(storage?: RawStorage): StudyBaseline[] {
  const target = resolveStorage(storage);
  if (!target) return [];

  // A store that throws on access reads as empty, never as a crash (#1632).
  let raw: string | null;
  try {
    raw = target.getItem(STUDY_BASELINES_STORAGE_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    preserveCorruptBaselines(target, raw);
    return [];
  }

  if (!Array.isArray(parsed)) {
    preserveCorruptBaselines(target, raw);
    return [];
  }

  return sortBaselinesDescending(parsed.filter(isStudyBaselineShape));
}

/**
 * Retrieves a single persisted study baseline by its unique ID or exact version tag from localStorage.
 */
export function getStudyBaseline(
  baselineIdOrTag: string,
  storage?: RawStorage
): StudyBaseline | null {
  const baselines = listStudyBaselines(storage);
  return (
    baselines.find(
      (b) => b.id === baselineIdOrTag || b.versionTag === baselineIdOrTag
    ) || null
  );
}

/**
 * Persists an immutable, version-tagged study baseline snapshot to localStorage.
 * Deep-clones the study snapshot so subsequent mutations to the working draft
 * cannot alter the historical baseline.
 */
export function saveStudyBaseline(
  study: StudyProtocol,
  options: SaveStudyBaselineOptions,
  storage?: RawStorage
): SaveStudyBaselineResult {
  const target = resolveStorage(storage);
  if (!target) {
    return {
      status: "unavailable",
      message: "Local storage is unavailable in this environment.",
    };
  }

  const built = buildBaselineRecord(study, options);
  if (!built.ok) {
    return { status: "validation_error", message: built.message };
  }

  try {
    const existing = listStudyBaselines(target);
    const hasDuplicateTag = existing.some(
      (b) => b.versionTag.toLowerCase() === built.versionTag.toLowerCase()
    );
    if (hasDuplicateTag) {
      return {
        status: "validation_error",
        message: `A baseline with version tag '${built.versionTag}' already exists. Use a unique tag.`,
      };
    }

    const updated = [built.baseline, ...existing].slice(
      0,
      STUDY_BASELINES_MAX_COUNT
    );
    target.setItem(STUDY_BASELINES_STORAGE_KEY, JSON.stringify(updated));
    return {
      status: "saved",
      baseline: built.baseline,
      backend: "localstorage",
    };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      return {
        status: "quota_exceeded",
        backend: "localstorage",
        message:
          "Browser storage quota exceeded while saving baseline. Export existing baselines, download the current study JSON, or remove older baselines to free space.",
      };
    }
    return {
      status: "error",
      message:
        err instanceof Error ? err.message : "Failed to persist study baseline",
    };
  }
}

/**
 * Restores an immutable baseline snapshot into a fresh working draft.
 * The original baseline snapshot in storage is kept 100% intact and untouched.
 */
export function restoreBaselineAsDraft(
  baselineOrId: StudyBaseline | string,
  options?: RestoreStudyBaselineOptions,
  storage?: RawStorage
): RestoreStudyBaselineResult {
  let baseline: StudyBaseline | null = null;
  if (typeof baselineOrId === "string") {
    baseline = getStudyBaseline(baselineOrId, storage);
    if (!baseline) {
      return {
        status: "not_found",
        message: `Study baseline with identifier '${baselineOrId}' was not found.`,
      };
    }
  } else if (isStudyBaselineShape(baselineOrId)) {
    baseline = baselineOrId;
  } else {
    return {
      status: "error",
      message: "Invalid study baseline provided for restoration.",
    };
  }

  return buildRestoredDraftResult(baseline, options);
}

/**
 * Removes a specific baseline from localStorage by ID.
 */
export function deleteStudyBaseline(
  baselineId: string,
  storage?: RawStorage
): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;

  try {
    const existing = listStudyBaselines(target);
    const filtered = existing.filter((b) => b.id !== baselineId);
    if (filtered.length === existing.length) return false;
    target.setItem(STUDY_BASELINES_STORAGE_KEY, JSON.stringify(filtered));
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears all stored study baselines from localStorage.
 */
export function clearStudyBaselines(storage?: RawStorage): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.removeItem(STUDY_BASELINES_STORAGE_KEY);
  } catch {
    // Best-effort
  }
}

/**
 * Exports all persisted study baselines from localStorage as a serialized JSON bundle.
 */
export function exportBaselinesBundle(storage?: RawStorage): string {
  const baselines = listStudyBaselines(storage);
  const bundle: BaselinesExportBundle = {
    bundleVersion: 1,
    exportedAt: new Date().toISOString(),
    count: baselines.length,
    baselines,
  };
  return JSON.stringify(bundle, null, 2);
}

/**
 * Imports a JSON bundle of baselines into localStorage, skipping duplicates and
 * returning typed status and exact imported/skipped/failed counts.
 */
export function importBaselinesBundle(
  rawJson: string,
  storage?: RawStorage
): ImportBaselinesBundleResult {
  const parsed = parseImportBundleCandidates(rawJson);
  if (!parsed.ok) {
    return {
      status: "invalid_json",
      imported: 0,
      skipped: 0,
      failed: 0,
      message: parsed.message,
    };
  }

  const target = resolveStorage(storage);
  if (!target) {
    return {
      status: "unavailable",
      imported: 0,
      skipped: 0,
      failed: parsed.candidates.length,
      message: "Local storage is unavailable in this environment.",
    };
  }

  const existing = listStudyBaselines(target);
  const { toAdd, skipped } = filterImportCandidates(
    parsed.candidates,
    existing
  );

  if (toAdd.length === 0) {
    return {
      status: "imported",
      imported: 0,
      skipped,
      failed: 0,
      backend: "localstorage",
    };
  }

  try {
    const combined = sortBaselinesDescending([...toAdd, ...existing]).slice(
      0,
      STUDY_BASELINES_MAX_COUNT
    );
    target.setItem(STUDY_BASELINES_STORAGE_KEY, JSON.stringify(combined));
    return {
      status: "imported",
      imported: toAdd.length,
      skipped,
      failed: 0,
      backend: "localstorage",
    };
  } catch (err) {
    if (!isQuotaExceededError(err)) {
      return {
        status: "error",
        imported: 0,
        skipped,
        failed: toAdd.length,
        message:
          err instanceof Error
            ? err.message
            : "Failed to import baseline bundle.",
      };
    }

    // Attempt incremental writes so as many baselines as fit are persisted cleanly.
    let current = [...existing];
    let written = 0;
    for (const item of toAdd) {
      const next = sortBaselinesDescending([item, ...current]).slice(
        0,
        STUDY_BASELINES_MAX_COUNT
      );
      try {
        target.setItem(STUDY_BASELINES_STORAGE_KEY, JSON.stringify(next));
        current = next;
        written++;
      } catch (innerErr) {
        if (!isQuotaExceededError(innerErr)) {
          return {
            status: "error",
            imported: written,
            skipped,
            failed: toAdd.length - written,
            message:
              innerErr instanceof Error
                ? innerErr.message
                : "Failed to import remaining baselines.",
          };
        }
        break;
      }
    }

    const failed = toAdd.length - written;
    if (written > 0) {
      return {
        status: "partial_quota",
        imported: written,
        skipped,
        failed,
        backend: "localstorage",
        message: `Storage quota reached during import: ${written} imported, ${skipped} skipped, ${failed} failed. Export baselines or remove older snapshots to free space.`,
      };
    }

    return {
      status: "quota_exceeded",
      imported: 0,
      skipped,
      failed,
      backend: "localstorage",
      message: `Storage quota exceeded: 0 imported, ${skipped} skipped, ${failed} failed. Export baselines, download the current study JSON, or remove older snapshots.`,
    };
  }
}

/**
 * Returns storage backend and capacity metadata for the synchronous localStorage store.
 */
export function getBaselinesStorageSummary(
  storage?: RawStorage
): BaselinesStorageSummary {
  const target = resolveStorage(storage);
  if (!target) {
    return {
      backend: "unavailable",
      count: 0,
      maxCount: STUDY_BASELINES_MAX_COUNT,
      estimatedBytes: 0,
      quotaBytes: null,
    };
  }

  const baselines = listStudyBaselines(target);
  let estimatedBytes = 0;
  try {
    const raw = target.getItem(STUDY_BASELINES_STORAGE_KEY);
    estimatedBytes = raw ? estimateStringBytes(raw) : 0;
  } catch {
    estimatedBytes = estimateBaselinesBytes(baselines);
  }

  return {
    backend: "localstorage",
    count: baselines.length,
    maxCount: STUDY_BASELINES_MAX_COUNT,
    estimatedBytes,
    quotaBytes: LOCAL_STORAGE_ESTIMATED_QUOTA_BYTES,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Async IndexedDB API with one-time migration and localStorage fallback
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Lists all persisted study baselines in reverse chronological order, preferring
 * IndexedDB (with one-time migration from localStorage) and falling back to RawStorage.
 */
export async function listStudyBaselinesAsync(
  options: StudyBaselinesStoreOptions = {}
): Promise<StudyBaseline[]> {
  const db = await openStudyBaselinesDatabase(options);
  if (!db) {
    return listStudyBaselines(options.storage);
  }

  try {
    try {
      await migrateLegacyLocalStorageToIdb(db, options.storage);
    } catch {
      // Keep legacy data intact if migration fails; still read existing IDB baselines
    }
    return await idbListBaselines(db);
  } catch {
    return listStudyBaselines(options.storage);
  } finally {
    closeDatabaseSafely(db);
  }
}

/**
 * Retrieves a single persisted study baseline by unique ID or exact version tag.
 */
export async function getStudyBaselineAsync(
  baselineIdOrTag: string,
  options: StudyBaselinesStoreOptions = {}
): Promise<StudyBaseline | null> {
  const db = await openStudyBaselinesDatabase(options);
  if (!db) {
    return getStudyBaseline(baselineIdOrTag, options.storage);
  }

  try {
    try {
      await migrateLegacyLocalStorageToIdb(db, options.storage);
    } catch {
      // Best-effort migration
    }
    const byId = await idbGetBaselineById(db, baselineIdOrTag);
    if (byId) return byId;
    const all = await idbListBaselines(db);
    return all.find((b) => b.versionTag === baselineIdOrTag) ?? null;
  } catch {
    return getStudyBaseline(baselineIdOrTag, options.storage);
  } finally {
    closeDatabaseSafely(db);
  }
}

/**
 * Persists an immutable, version-tagged study baseline snapshot as a single record
 * in IndexedDB (keyed by `id`), falling back to RawStorage when IndexedDB is unavailable.
 */
export async function saveStudyBaselineAsync(
  study: StudyProtocol,
  saveOptions: SaveStudyBaselineOptions,
  storeOptions: StudyBaselinesStoreOptions = {}
): Promise<SaveStudyBaselineResult> {
  const built = buildBaselineRecord(study, saveOptions);
  if (!built.ok) {
    return { status: "validation_error", message: built.message };
  }

  const db = await openStudyBaselinesDatabase(storeOptions);
  if (!db) {
    return saveStudyBaseline(study, saveOptions, storeOptions.storage);
  }

  try {
    await migrateLegacyLocalStorageToIdb(db, storeOptions.storage);
    const existing = await idbListBaselines(db);
    const hasDuplicateTag = existing.some(
      (b) => b.versionTag.toLowerCase() === built.versionTag.toLowerCase()
    );
    if (hasDuplicateTag) {
      return {
        status: "validation_error",
        message: `A baseline with version tag '${built.versionTag}' already exists. Use a unique tag.`,
      };
    }

    const pruneIds = computePruneIds(
      [built.baseline, ...existing],
      STUDY_BASELINES_MAX_COUNT
    );
    await idbPutSingleBaseline(db, built.baseline, pruneIds);
    return {
      status: "saved",
      baseline: built.baseline,
      backend: "indexeddb",
    };
  } catch (err) {
    if (
      (err instanceof StudyBaselinesStoreError &&
        err.code === "QUOTA_EXCEEDED") ||
      isQuotaExceededError(err)
    ) {
      return {
        status: "quota_exceeded",
        backend: "indexeddb",
        message:
          "Browser IndexedDB storage quota exceeded while saving baseline. Export existing baselines, download the current study JSON, or remove older baselines to free space.",
      };
    }
    return {
      status: "error",
      message:
        err instanceof Error ? err.message : "Failed to persist study baseline",
    };
  } finally {
    closeDatabaseSafely(db);
  }
}

/**
 * Restores an immutable baseline snapshot into a fresh working draft asynchronously.
 */
export async function restoreBaselineAsDraftAsync(
  baselineOrId: StudyBaseline | string,
  options?: RestoreStudyBaselineOptions,
  storeOptions: StudyBaselinesStoreOptions = {}
): Promise<RestoreStudyBaselineResult> {
  if (typeof baselineOrId !== "string") {
    return restoreBaselineAsDraft(baselineOrId, options, storeOptions.storage);
  }

  const baseline = await getStudyBaselineAsync(baselineOrId, storeOptions);
  if (!baseline) {
    return {
      status: "not_found",
      message: `Study baseline with identifier '${baselineOrId}' was not found.`,
    };
  }

  return buildRestoredDraftResult(baseline, options);
}

/**
 * Removes a single baseline record by ID from IndexedDB or fallback RawStorage.
 */
export async function deleteStudyBaselineAsync(
  baselineId: string,
  storeOptions: StudyBaselinesStoreOptions = {}
): Promise<boolean> {
  const db = await openStudyBaselinesDatabase(storeOptions);
  if (!db) {
    return deleteStudyBaseline(baselineId, storeOptions.storage);
  }

  try {
    try {
      await migrateLegacyLocalStorageToIdb(db, storeOptions.storage);
    } catch {
      // Best-effort migration
    }
    return await idbDeleteBaseline(db, baselineId);
  } catch {
    return false;
  } finally {
    closeDatabaseSafely(db);
  }
}

/**
 * Clears all stored study baselines from IndexedDB and any legacy localStorage key.
 */
export async function clearStudyBaselinesAsync(
  storeOptions: StudyBaselinesStoreOptions = {}
): Promise<void> {
  const db = await openStudyBaselinesDatabase(storeOptions);
  if (!db) {
    clearStudyBaselines(storeOptions.storage);
    return;
  }

  try {
    await idbClearBaselines(db);
    clearStudyBaselines(storeOptions.storage);
  } catch {
    // Best-effort
  } finally {
    closeDatabaseSafely(db);
  }
}

/**
 * Exports all persisted study baselines as a serialized JSON bundle.
 */
export async function exportBaselinesBundleAsync(
  storeOptions: StudyBaselinesStoreOptions = {}
): Promise<string> {
  const baselines = await listStudyBaselinesAsync(storeOptions);
  const bundle: BaselinesExportBundle = {
    bundleVersion: 1,
    exportedAt: new Date().toISOString(),
    count: baselines.length,
    baselines,
  };
  return JSON.stringify(bundle, null, 2);
}

/**
 * Imports a JSON bundle of baselines into IndexedDB (writing one record per transaction
 * so partial quota failures preserve already-committed baselines) or fallback RawStorage.
 */
export async function importBaselinesBundleAsync(
  rawJson: string,
  storeOptions: StudyBaselinesStoreOptions = {}
): Promise<ImportBaselinesBundleResult> {
  const parsed = parseImportBundleCandidates(rawJson);
  if (!parsed.ok) {
    return {
      status: "invalid_json",
      imported: 0,
      skipped: 0,
      failed: 0,
      message: parsed.message,
    };
  }

  const db = await openStudyBaselinesDatabase(storeOptions);
  if (!db) {
    return importBaselinesBundle(rawJson, storeOptions.storage);
  }

  try {
    await migrateLegacyLocalStorageToIdb(db, storeOptions.storage);
    let current = await idbListBaselines(db);
    const { toAdd, skipped } = filterImportCandidates(
      parsed.candidates,
      current
    );

    if (toAdd.length === 0) {
      return {
        status: "imported",
        imported: 0,
        skipped,
        failed: 0,
        backend: "indexeddb",
      };
    }

    let written = 0;
    for (const item of toAdd) {
      const nextCollection = [item, ...current];
      const pruneIds = computePruneIds(
        nextCollection,
        STUDY_BASELINES_MAX_COUNT
      );
      try {
        await idbPutSingleBaseline(db, item, pruneIds);
        const pruneSet = new Set(pruneIds);
        current = sortBaselinesDescending(
          nextCollection.filter((entry) => !pruneSet.has(entry.id))
        );
        written++;
      } catch (err) {
        const failed = toAdd.length - written;
        const isQuota =
          (err instanceof StudyBaselinesStoreError &&
            err.code === "QUOTA_EXCEEDED") ||
          isQuotaExceededError(err);

        if (isQuota) {
          if (written > 0) {
            return {
              status: "partial_quota",
              imported: written,
              skipped,
              failed,
              backend: "indexeddb",
              message: `Storage quota reached during import: ${written} imported, ${skipped} skipped, ${failed} failed. Export baselines or remove older snapshots to free space.`,
            };
          }
          return {
            status: "quota_exceeded",
            imported: 0,
            skipped,
            failed,
            backend: "indexeddb",
            message: `Storage quota exceeded: 0 imported, ${skipped} skipped, ${failed} failed. Export baselines, download the current study JSON, or remove older snapshots.`,
          };
        }

        return {
          status: "error",
          imported: written,
          skipped,
          failed,
          message:
            err instanceof Error
              ? err.message
              : "Failed to import baseline bundle.",
        };
      }
    }

    return {
      status: "imported",
      imported: written,
      skipped,
      failed: 0,
      backend: "indexeddb",
    };
  } catch (err) {
    if (
      (err instanceof StudyBaselinesStoreError &&
        err.code === "QUOTA_EXCEEDED") ||
      isQuotaExceededError(err)
    ) {
      return {
        status: "quota_exceeded",
        imported: 0,
        skipped: 0,
        failed: parsed.candidates.length,
        backend: "indexeddb",
        message:
          "Storage quota exceeded during baseline import. Export baselines, download the current study JSON, or remove older snapshots.",
      };
    }
    return {
      status: "error",
      imported: 0,
      skipped: 0,
      failed: parsed.candidates.length,
      message:
        err instanceof Error
          ? err.message
          : "Failed to import baseline bundle.",
    };
  } finally {
    closeDatabaseSafely(db);
  }
}

/**
 * Returns storage backend, baseline count, and estimated storage usage for the active store.
 */
export async function getBaselinesStorageSummaryAsync(
  storeOptions: StudyBaselinesStoreOptions = {}
): Promise<BaselinesStorageSummary> {
  const db = await openStudyBaselinesDatabase(storeOptions);
  if (!db) {
    return getBaselinesStorageSummary(storeOptions.storage);
  }

  try {
    try {
      await migrateLegacyLocalStorageToIdb(db, storeOptions.storage);
    } catch {
      // Best-effort migration
    }
    const baselines = await idbListBaselines(db);
    const estimatedBytes = estimateBaselinesBytes(baselines);

    let quotaBytes: number | null = null;
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.storage?.estimate === "function"
    ) {
      try {
        const estimate = await navigator.storage.estimate();
        if (typeof estimate.quota === "number" && estimate.quota > 0) {
          quotaBytes = estimate.quota;
        }
      } catch {
        // Quota estimate unavailable
      }
    }

    return {
      backend: "indexeddb",
      count: baselines.length,
      maxCount: STUDY_BASELINES_MAX_COUNT,
      estimatedBytes,
      quotaBytes,
    };
  } catch {
    return getBaselinesStorageSummary(storeOptions.storage);
  } finally {
    closeDatabaseSafely(db);
  }
}
