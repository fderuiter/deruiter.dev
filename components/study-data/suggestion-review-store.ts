"use client";

import {
  STORAGE_CHANGE_EVENT,
  safeGetItem,
  safeRemoveItem,
  safeSetItem,
} from "@/lib/safe-storage";
import {
  createSuggestionReviewState,
  suggestionReviewReducer,
} from "@/lib/study-data/review";
import type {
  RecordedSdtmSuggestionSet,
  SuggestionDecisionLogEntry,
  SuggestionDecisionValue,
  SuggestionReviewAction,
  SuggestionReviewEntry,
  SuggestionReviewError,
  SuggestionReviewState,
  SuggestionReviewStatus,
} from "@/lib/study-data/types";

const STORAGE_KEY_PREFIX = "study-data:suggestion-review:v1:";
const PERSISTED_VERSION = 1;

type PersistedReviewStatus = Exclude<SuggestionReviewStatus, "pending">;

interface PersistedReviewEntry {
  readonly status: PersistedReviewStatus;
  readonly targetDomain: string;
  readonly targetVariable: string;
  readonly reason: string | null;
}

interface PersistedStudyReviewRecord {
  readonly version: typeof PERSISTED_VERSION;
  readonly studyId: string;
  readonly entries: Readonly<Record<string, PersistedReviewEntry>>;
  /** Absent in records saved before the decision log existed (#3533). */
  readonly log?: readonly SuggestionDecisionLogEntry[];
}

interface CachedStudySnapshot {
  readonly suggestionSet: RecordedSdtmSuggestionSet;
  readonly signature: string;
  readonly lastError: SuggestionReviewError | null;
  readonly state: SuggestionReviewState;
}

const serverSnapshots = new WeakMap<
  RecordedSdtmSuggestionSet,
  SuggestionReviewState
>();
const clientSnapshots = new Map<string, CachedStudySnapshot>();
const studyListeners = new Map<string, Set<() => void>>();

function storageKeyForStudy(studyId: string): string {
  return `${STORAGE_KEY_PREFIX}${studyId}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPersistedReviewStatus(
  value: unknown
): value is PersistedReviewStatus {
  return value === "accepted" || value === "edited" || value === "rejected";
}

function parsePersistedEntry(
  key: string,
  raw: unknown
): SuggestionReviewEntry | null {
  if (!isPlainRecord(raw)) return null;
  if (!isPersistedReviewStatus(raw.status)) return null;
  if (typeof raw.targetDomain !== "string") return null;
  if (typeof raw.targetVariable !== "string") return null;
  if (raw.reason !== null && typeof raw.reason !== "string") return null;

  const targetDomain = raw.targetDomain.trim();
  const targetVariable = raw.targetVariable.trim();
  if (targetDomain.length === 0 || targetVariable.length === 0) return null;

  const trimmedReason = typeof raw.reason === "string" ? raw.reason.trim() : "";
  const reason = trimmedReason.length > 0 ? trimmedReason : null;
  if ((raw.status === "edited" || raw.status === "rejected") && !reason) {
    return null;
  }

  return Object.freeze({
    key,
    status: raw.status,
    targetDomain,
    targetVariable,
    reason,
  });
}

const LOG_ACTIONS: ReadonlySet<unknown> = new Set([
  "accepted",
  "edited",
  "rejected",
  "reset",
]);

function isDecisionValue(value: unknown): value is SuggestionDecisionValue {
  return (
    isPlainRecord(value) &&
    (value.status === "pending" || isPersistedReviewStatus(value.status)) &&
    typeof value.targetDomain === "string" &&
    typeof value.targetVariable === "string"
  );
}

function isLogEntry(value: unknown): value is SuggestionDecisionLogEntry {
  return (
    isPlainRecord(value) &&
    typeof value.suggestionId === "string" &&
    LOG_ACTIONS.has(value.action) &&
    typeof value.reviewerRole === "string" &&
    (value.reason === null || typeof value.reason === "string") &&
    typeof value.timestamp === "string" &&
    isDecisionValue(value.priorValue) &&
    isDecisionValue(value.newValue)
  );
}

/** The stored log's readable entries for suggestions that still exist. */
function parsePersistedLog(
  raw: unknown,
  known: Readonly<Record<string, SuggestionReviewEntry>>
): readonly SuggestionDecisionLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is SuggestionDecisionLogEntry =>
      isLogEntry(entry) &&
      Object.prototype.hasOwnProperty.call(known, entry.suggestionId)
  );
}

function hydrateReviewState(
  suggestionSet: RecordedSdtmSuggestionSet,
  stored: unknown,
  lastError: SuggestionReviewError | null
): SuggestionReviewState {
  const base = createSuggestionReviewState(suggestionSet);
  if (
    !isPlainRecord(stored) ||
    stored.version !== PERSISTED_VERSION ||
    stored.studyId !== suggestionSet.studyId ||
    !isPlainRecord(stored.entries)
  ) {
    return lastError === null ? base : Object.freeze({ ...base, lastError });
  }

  let changed = false;
  const mergedEntries: Record<string, SuggestionReviewEntry> = {
    ...base.entries,
  };

  for (const [key, rawEntry] of Object.entries(stored.entries)) {
    if (!Object.prototype.hasOwnProperty.call(base.entries, key)) {
      continue;
    }
    const parsed = parsePersistedEntry(key, rawEntry);
    if (!parsed) continue;
    mergedEntries[key] = parsed;
    changed = true;
  }

  const log = parsePersistedLog(stored.log, base.entries);

  if (!changed && lastError === null && log.length === 0) {
    return base;
  }

  return Object.freeze({
    ...base,
    entries: changed ? Object.freeze(mergedEntries) : base.entries,
    lastError,
    log: Object.freeze(log),
  });
}

function serializePersistedRecord(
  studyId: string,
  { entries, log }: SuggestionReviewState
): PersistedStudyReviewRecord | null {
  const persistedEntries: Record<string, PersistedReviewEntry> = {};
  let count = 0;

  for (const [key, entry] of Object.entries(entries)) {
    if (entry.status === "pending") continue;
    persistedEntries[key] = {
      status: entry.status,
      targetDomain: entry.targetDomain,
      targetVariable: entry.targetVariable,
      reason: entry.reason,
    };
    count += 1;
  }

  if (count === 0 && log.length === 0) return null;

  return {
    version: PERSISTED_VERSION,
    studyId,
    entries: persistedEntries,
    log,
  };
}

function signatureOf(value: unknown): string {
  if (value === null || value === undefined) return "null";
  try {
    return JSON.stringify(value);
  } catch {
    return "unserializable";
  }
}

function notifyStudyListeners(studyId: string): void {
  const listeners = studyListeners.get(studyId);
  if (!listeners) return;
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Returns a referentially stable default `SuggestionReviewState` for SSR
 * hydration safety.
 */
export function getSuggestionReviewServerSnapshot(
  suggestionSet: RecordedSdtmSuggestionSet
): SuggestionReviewState {
  const cached = serverSnapshots.get(suggestionSet);
  if (cached) return cached;
  const initial = createSuggestionReviewState(suggestionSet);
  serverSnapshots.set(suggestionSet, initial);
  return initial;
}

/**
 * Reads the persisted review state for `suggestionSet` via `safe-storage`,
 * returning a referentially stable snapshot for `useSyncExternalStore`.
 */
export function getSuggestionReviewSnapshot(
  suggestionSet: RecordedSdtmSuggestionSet
): SuggestionReviewState {
  const storageKey = storageKeyForStudy(suggestionSet.studyId);
  const stored = safeGetItem<unknown>(storageKey);
  const signature = signatureOf(stored);
  const cached = clientSnapshots.get(suggestionSet.studyId);

  if (
    cached &&
    cached.suggestionSet === suggestionSet &&
    cached.signature === signature
  ) {
    return cached.state;
  }

  const nextError =
    cached && cached.signature === signature ? cached.lastError : null;
  const state = hydrateReviewState(suggestionSet, stored, nextError);
  clientSnapshots.set(suggestionSet.studyId, {
    suggestionSet,
    signature,
    lastError: state.lastError,
    state,
  });
  return state;
}

/**
 * Subscribes a `useSyncExternalStore` consumer to in-tab mutations and
 * browser storage updates for a specific `studyId`.
 */
export function subscribeSuggestionReview(
  studyId: string,
  onStoreChange: () => void
): () => void {
  let listeners = studyListeners.get(studyId);
  if (!listeners) {
    listeners = new Set();
    studyListeners.set(studyId, listeners);
  }
  listeners.add(onStoreChange);

  const storageKey = storageKeyForStudy(studyId);

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== storageKey) return;
    clientSnapshots.delete(studyId);
    onStoreChange();
  };

  const handleCustomStorage = (event: Event) => {
    const customEvent = event as CustomEvent<{ key?: string }>;
    if (customEvent.detail?.key && customEvent.detail.key !== storageKey) {
      return;
    }
    clientSnapshots.delete(studyId);
    onStoreChange();
  };

  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
    window.addEventListener(STORAGE_CHANGE_EVENT, handleCustomStorage);
  }

  return () => {
    listeners?.delete(onStoreChange);
    if (listeners && listeners.size === 0) {
      studyListeners.delete(studyId);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(STORAGE_CHANGE_EVENT, handleCustomStorage);
    }
  };
}

/**
 * Applies a `SuggestionReviewAction`, persists non-pending decisions for the
 * study via `safe-storage`, and notifies subscribed components.
 */
export function dispatchSuggestionReview(
  suggestionSet: RecordedSdtmSuggestionSet,
  action: SuggestionReviewAction
): SuggestionReviewState {
  const current = getSuggestionReviewSnapshot(suggestionSet);
  const next = suggestionReviewReducer(current, action);
  const storageKey = storageKeyForStudy(suggestionSet.studyId);

  let nextSignature =
    clientSnapshots.get(suggestionSet.studyId)?.signature ?? "null";

  if (next.entries !== current.entries) {
    const payload = serializePersistedRecord(suggestionSet.studyId, next);
    if (payload) {
      safeSetItem(storageKey, payload);
      nextSignature = signatureOf(payload);
    } else {
      safeRemoveItem(storageKey);
      nextSignature = "null";
    }
  }

  clientSnapshots.set(suggestionSet.studyId, {
    suggestionSet,
    signature: nextSignature,
    lastError: next.lastError,
    state: next,
  });
  notifyStudyListeners(suggestionSet.studyId);
  return next;
}

/**
 * Resets all persisted review decisions for `suggestionSet` back to pending.
 */
export function resetAllSuggestionReviews(
  suggestionSet: RecordedSdtmSuggestionSet
): SuggestionReviewState {
  const storageKey = storageKeyForStudy(suggestionSet.studyId);
  safeRemoveItem(storageKey);
  const fresh = createSuggestionReviewState(suggestionSet);
  clientSnapshots.set(suggestionSet.studyId, {
    suggestionSet,
    signature: "null",
    lastError: null,
    state: fresh,
  });
  notifyStudyListeners(suggestionSet.studyId);
  return fresh;
}
