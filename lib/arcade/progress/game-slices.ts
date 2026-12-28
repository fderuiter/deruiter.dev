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

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeKey(key: string): boolean {
  return !UNSAFE_KEYS.has(key);
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function stripUnsafeKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUnsafeKeys(item)) as unknown as T;
  }
  if (!isPlainRecord(value)) return value;
  const out: JsonRecord = {};
  for (const [k, v] of Object.entries(value)) {
    if (!isSafeKey(k)) continue;
    out[k] = stripUnsafeKeys(v);
  }
  return out as T;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "undefined";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }
  const keys = Object.keys(value).filter(isSafeKey).sort(compareStrings);
  const entries = keys.map(
    (k) => `${JSON.stringify(k)}:${stableJson((value as JsonRecord)[k])}`
  );
  return `{${entries.join(",")}}`;
}

function mergeFallbackValue(a: unknown, b: unknown): unknown {
  if (a === undefined) return stripUnsafeKeys(b);
  if (b === undefined) return stripUnsafeKeys(a);
  if (
    typeof a === "number" &&
    Number.isFinite(a) &&
    typeof b === "number" &&
    Number.isFinite(b)
  ) {
    return Math.max(a, b);
  }
  if (typeof a === "boolean" && typeof b === "boolean") {
    return a || b;
  }
  const sa = stableJson(a);
  const sb = stableJson(b);
  return compareStrings(sa, sb) <= 0 ? stripUnsafeKeys(a) : stripUnsafeKeys(b);
}

function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const back = new Date(ms);
  return back.getUTCMonth() === month - 1 && back.getUTCDate() === day;
}

// ---------------------------------------------------------------------------
// Domain-aware monotonic joins for nested profile slices
// ---------------------------------------------------------------------------

function isSandboxPresetCandidate(value: unknown): value is JsonRecord {
  return (
    isPlainRecord(value) &&
    (typeof value.verified === "boolean" ||
      isFiniteNonNegative(value.bestRamUsed))
  );
}

function mergeSandboxPresetEntry(a: JsonRecord, b: JsonRecord): JsonRecord {
  const out: JsonRecord = {};
  const keys = [
    ...new Set([...Object.keys(a), ...Object.keys(b)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const k of keys) {
    if (k === "verified" || k === "bestRamUsed") continue;
    out[k] = mergeFallbackValue(a[k], b[k]);
  }
  if (typeof a.verified === "boolean" || typeof b.verified === "boolean") {
    out.verified = a.verified === true || b.verified === true;
  }
  const rams = [a.bestRamUsed, b.bestRamUsed].filter(isFiniteNonNegative);
  if (rams.length > 0) {
    out.bestRamUsed = Math.min(...rams);
  }
  return out;
}

function mergeQuasiPuzzlerSandbox(a: JsonRecord, b: JsonRecord): JsonRecord {
  const out: JsonRecord = {};
  const keys = [
    ...new Set([...Object.keys(a), ...Object.keys(b)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const k of keys) {
    const av = a[k];
    const bv = b[k];
    if (av === undefined) {
      out[k] = stripUnsafeKeys(bv);
    } else if (bv === undefined) {
      out[k] = stripUnsafeKeys(av);
    } else if (isSandboxPresetCandidate(av) && isSandboxPresetCandidate(bv)) {
      out[k] = mergeSandboxPresetEntry(av, bv);
    } else {
      out[k] = mergeFallbackValue(av, bv);
    }
  }
  return out;
}

const GARMIN_BADGE_HISTORY_SIZE = 20;

function mergeGarminBadgesMap(a: unknown, b: unknown): JsonRecord {
  const recA = isPlainRecord(a) ? a : {};
  const recB = isPlainRecord(b) ? b : {};
  const out: JsonRecord = {};
  const keys = [
    ...new Set([...Object.keys(recA), ...Object.keys(recB)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const id of keys) {
    const da = recA[id];
    const db = recB[id];
    const validA = typeof da === "string" && da.length > 0;
    const validB = typeof db === "string" && db.length > 0;
    if (validA && validB) {
      out[id] = compareStrings(da, db) <= 0 ? da : db;
    } else if (validA) {
      out[id] = da;
    } else if (validB) {
      out[id] = db;
    }
  }
  return out;
}

function mergeGarminBadgeRuns(a: unknown, b: unknown): unknown[] {
  const listA = Array.isArray(a) ? a : [];
  const listB = Array.isArray(b) ? b : [];
  const unique = new Map<
    string,
    { day: string; key: string; entry: unknown }
  >();
  for (const raw of [...listA, ...listB]) {
    const clean = stripUnsafeKeys(raw);
    const key = stableJson(clean);
    if (!unique.has(key)) {
      const day =
        isPlainRecord(clean) && typeof clean.day === "string" ? clean.day : "";
      unique.set(key, { day, key, entry: clean });
    }
  }
  return [...unique.values()]
    .sort((x, y) => {
      const dayCmp = compareStrings(y.day, x.day);
      if (dayCmp !== 0) return dayCmp;
      return compareStrings(x.key, y.key);
    })
    .slice(0, GARMIN_BADGE_HISTORY_SIZE)
    .map((item) => item.entry);
}

function mergeGarminStreak(a: unknown, b: unknown): JsonRecord {
  const readStreak = (
    raw: unknown
  ): { lastDay: string | null; days: number } => {
    if (!isPlainRecord(raw)) return { lastDay: null, days: 0 };
    const lastDay = isIsoDay(raw.lastDay) ? raw.lastDay : null;
    const days = isFiniteNonNegative(raw.days) ? Math.floor(raw.days) : 0;
    return lastDay === null
      ? { lastDay: null, days: 0 }
      : { lastDay, days: Math.max(1, days) };
  };
  const sa = readStreak(a);
  const sb = readStreak(b);
  if (sa.lastDay === null) return sb;
  if (sb.lastDay === null) return sa;
  const dayCmp = compareStrings(sa.lastDay, sb.lastDay);
  if (dayCmp > 0) return sa;
  if (dayCmp < 0) return sb;
  return { lastDay: sa.lastDay, days: Math.max(sa.days, sb.days) };
}

function mergeGarminBadges(a: JsonRecord, b: JsonRecord): JsonRecord {
  const out: JsonRecord = {};
  const knownKeys = new Set(["v", "badges", "runs", "streak", "lastDnfDay"]);
  const extraKeys = [
    ...new Set([...Object.keys(a), ...Object.keys(b)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const k of extraKeys) {
    if (knownKeys.has(k)) continue;
    out[k] = mergeFallbackValue(a[k], b[k]);
  }
  if ("v" in a || "v" in b) {
    const versions = [a.v, b.v].filter(isFiniteNonNegative);
    out.v =
      versions.length > 0
        ? Math.max(...versions)
        : mergeFallbackValue(a.v, b.v);
  }
  if ("runs" in a || "runs" in b) {
    out.runs = mergeGarminBadgeRuns(a.runs, b.runs);
  }
  if ("badges" in a || "badges" in b) {
    out.badges = mergeGarminBadgesMap(a.badges, b.badges);
  }
  if ("streak" in a || "streak" in b) {
    out.streak = mergeGarminStreak(a.streak, b.streak);
  }
  if ("lastDnfDay" in a || "lastDnfDay" in b) {
    const da = isIsoDay(a.lastDnfDay) ? a.lastDnfDay : null;
    const db = isIsoDay(b.lastDnfDay) ? b.lastDnfDay : null;
    if (da === null) {
      out.lastDnfDay = db;
    } else if (db === null) {
      out.lastDnfDay = da;
    } else {
      out.lastDnfDay = compareStrings(da, db) >= 0 ? da : db;
    }
  }
  return out;
}

const GARMIN_LAPS_PER_RUN = 5;

function validGarminSplitPrefix(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const prefix: number[] = [];
  for (const entry of value.slice(0, GARMIN_LAPS_PER_RUN)) {
    if (!isPositiveFinite(entry)) break;
    prefix.push(entry);
  }
  return prefix;
}

function isGarminBestsCandidate(value: unknown): value is JsonRecord {
  return (
    isPlainRecord(value) &&
    (Array.isArray(value.splits) || isPositiveFinite(value.totalMs))
  );
}

function mergeGarminBestsEntry(a: JsonRecord, b: JsonRecord): JsonRecord {
  const splitsA = validGarminSplitPrefix(a.splits);
  const splitsB = validGarminSplitPrefix(b.splits);
  const maxLen = Math.max(splitsA.length, splitsB.length);
  const splits: number[] = [];
  for (let i = 0; i < maxLen; i += 1) {
    const sa = splitsA[i];
    const sb = splitsB[i];
    if (sa !== undefined && sb !== undefined) {
      splits.push(Math.min(sa, sb));
    } else if (sa !== undefined) {
      splits.push(sa);
    } else if (sb !== undefined) {
      splits.push(sb);
    }
  }
  const totals = [a.totalMs, b.totalMs].filter(isPositiveFinite);
  return totals.length > 0
    ? { totalMs: Math.min(...totals), splits }
    : { splits };
}

function mergeGarminBestSplits(a: JsonRecord, b: JsonRecord): JsonRecord {
  const out: JsonRecord = {};
  const keys = [
    ...new Set([...Object.keys(a), ...Object.keys(b)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const k of keys) {
    const av = a[k];
    const bv = b[k];
    if (av === undefined) {
      out[k] = isGarminBestsCandidate(bv)
        ? mergeGarminBestsEntry(bv, {})
        : stripUnsafeKeys(bv);
    } else if (bv === undefined) {
      out[k] = isGarminBestsCandidate(av)
        ? mergeGarminBestsEntry(av, {})
        : stripUnsafeKeys(av);
    } else if (isGarminBestsCandidate(av) && isGarminBestsCandidate(bv)) {
      out[k] = mergeGarminBestsEntry(av, bv);
    } else {
      out[k] = mergeFallbackValue(av, bv);
    }
  }
  return out;
}

const GARMIN_RACE_BOARD_SIZE = 5;

interface GarminRaceBoardEntry {
  timeMs: number;
  at: string;
  seed: number;
  version: number;
}

function parseGarminBoardEntry(value: unknown): GarminRaceBoardEntry | null {
  if (!isPlainRecord(value)) return null;
  if (
    !isFiniteNonNegative(value.timeMs) ||
    typeof value.at !== "string" ||
    typeof value.seed !== "number" ||
    !Number.isFinite(value.seed) ||
    typeof value.version !== "number" ||
    !Number.isFinite(value.version)
  ) {
    return null;
  }
  return {
    timeMs: value.timeMs,
    at: value.at,
    seed: value.seed,
    version: value.version,
  };
}

function mergeGarminRaceBoardEntries(
  a: readonly unknown[],
  b: readonly unknown[]
): GarminRaceBoardEntry[] {
  const deduped = new Map<string, GarminRaceBoardEntry>();
  for (const raw of [...a, ...b]) {
    const entry = parseGarminBoardEntry(raw);
    if (!entry) continue;
    const key = `${entry.seed}|${entry.version}|${entry.timeMs}|${entry.at}`;
    if (!deduped.has(key)) {
      deduped.set(key, entry);
    }
  }

  const groups = new Map<string, GarminRaceBoardEntry[]>();
  for (const entry of deduped.values()) {
    const groupKey = `${entry.version}|${entry.seed}`;
    const list = groups.get(groupKey);
    if (list) {
      list.push(entry);
    } else {
      groups.set(groupKey, [entry]);
    }
  }

  const sortedGroups = [...groups.values()].sort((ga, gb) => {
    const verCmp = gb[0].version - ga[0].version;
    if (verCmp !== 0) return verCmp;
    return ga[0].seed - gb[0].seed;
  });

  const merged: GarminRaceBoardEntry[] = [];
  for (const group of sortedGroups) {
    group.sort((x, y) => {
      if (x.timeMs !== y.timeMs) return x.timeMs - y.timeMs;
      return compareStrings(x.at, y.at);
    });
    merged.push(...group.slice(0, GARMIN_RACE_BOARD_SIZE));
  }
  return merged;
}

function mergeGarminRaceBoards(a: JsonRecord, b: JsonRecord): JsonRecord {
  const out: JsonRecord = {};
  const keys = [
    ...new Set([...Object.keys(a), ...Object.keys(b)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const k of keys) {
    const av = a[k];
    const bv = b[k];
    if (Array.isArray(av) || Array.isArray(bv)) {
      out[k] = mergeGarminRaceBoardEntries(
        Array.isArray(av) ? av : [],
        Array.isArray(bv) ? bv : []
      );
    } else if (av === undefined) {
      out[k] = stripUnsafeKeys(bv);
    } else if (bv === undefined) {
      out[k] = stripUnsafeKeys(av);
    } else {
      out[k] = mergeFallbackValue(av, bv);
    }
  }
  return out;
}

const TRIAL_AND_ERROR_HISTORY_LIMIT = 10;

function mergeTrialAndErrorDiscovered(a: unknown, b: unknown): JsonRecord {
  const recA = isPlainRecord(a) ? a : {};
  const recB = isPlainRecord(b) ? b : {};
  const out: JsonRecord = {};
  const categories = [
    ...new Set([...Object.keys(recA), ...Object.keys(recB)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const category of categories) {
    const catA = isPlainRecord(recA[category]) ? recA[category] : {};
    const catB = isPlainRecord(recB[category]) ? recB[category] : {};
    const mergedCategory: JsonRecord = {};
    const ids = [
      ...new Set(
        [...Object.keys(catA), ...Object.keys(catB)].filter(isSafeKey)
      ),
    ].sort(compareStrings);
    for (const id of ids) {
      const ea = catA[id];
      const eb = catB[id];
      if (ea === undefined) {
        mergedCategory[id] = stripUnsafeKeys(eb);
      } else if (eb === undefined) {
        mergedCategory[id] = stripUnsafeKeys(ea);
      } else {
        mergedCategory[id] =
          compareStrings(stableJson(ea), stableJson(eb)) <= 0
            ? stripUnsafeKeys(ea)
            : stripUnsafeKeys(eb);
      }
    }
    out[category] = mergedCategory;
  }
  return out;
}

function mergeTrialAndErrorUnlocks(a: unknown, b: unknown): JsonRecord {
  const recA = isPlainRecord(a) ? a : {};
  const recB = isPlainRecord(b) ? b : {};
  const out: JsonRecord = {};
  const sponsors = [
    ...new Set([...Object.keys(recA), ...Object.keys(recB)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const sponsor of sponsors) {
    const sa = recA[sponsor];
    const sb = recB[sponsor];
    const nums = [sa, sb].filter(
      (v): v is number => typeof v === "number" && Number.isFinite(v)
    );
    if (nums.length > 0) {
      out[sponsor] = Math.max(...nums);
    } else if (sa !== undefined || sb !== undefined) {
      out[sponsor] = mergeFallbackValue(sa, sb);
    }
  }
  return out;
}

function codexRunIdentityKey(entry: JsonRecord): string {
  return [
    typeof entry.actId === "string" ? entry.actId : "",
    typeof entry.seed === "string" ? entry.seed : "",
    typeof entry.sponsorId === "string" ? entry.sponsorId : "",
    typeof entry.stake === "number" && Number.isFinite(entry.stake)
      ? String(entry.stake)
      : "",
    stableJson(entry.origin ?? null),
  ].join("|");
}

function codexSameRunKey(entry: JsonRecord): string {
  return [
    codexRunIdentityKey(entry),
    typeof entry.moves === "number" && Number.isFinite(entry.moves)
      ? String(entry.moves)
      : "",
    typeof entry.result === "string" ? entry.result : "",
  ].join("|");
}

function mergeTrialAndErrorHistory(a: unknown, b: unknown): unknown[] {
  const listA = Array.isArray(a) ? a : [];
  const listB = Array.isArray(b) ? b : [];

  const bySameRun = new Map<string, JsonRecord>();
  const nonRecords = new Map<string, unknown>();

  for (const raw of [...listA, ...listB]) {
    const clean = stripUnsafeKeys(raw);
    if (!isPlainRecord(clean)) {
      const k = stableJson(clean);
      if (!nonRecords.has(k)) nonRecords.set(k, clean);
      continue;
    }
    const key = codexSameRunKey(clean);
    const existing = bySameRun.get(key);
    if (!existing) {
      bySameRun.set(key, clean);
    } else {
      const existingContinued = existing.continued === true;
      const candidateContinued = clean.continued === true;
      if (existingContinued && !candidateContinued) {
        bySameRun.set(key, clean);
      } else if (existingContinued === candidateContinued) {
        if (compareStrings(stableJson(clean), stableJson(existing)) < 0) {
          bySameRun.set(key, clean);
        }
      }
    }
  }

  const finishedIdentities = new Set<string>();
  for (const entry of bySameRun.values()) {
    if (entry.continued !== true) {
      finishedIdentities.add(codexRunIdentityKey(entry));
    }
  }

  const kept: JsonRecord[] = [];
  for (const entry of bySameRun.values()) {
    if (
      entry.continued === true &&
      finishedIdentities.has(codexRunIdentityKey(entry))
    ) {
      continue;
    }
    kept.push(entry);
  }

  kept.sort((x, y) => {
    const dateX = typeof x.endedOn === "string" ? x.endedOn : "";
    const dateY = typeof y.endedOn === "string" ? y.endedOn : "";
    const dateCmp = compareStrings(dateY, dateX);
    if (dateCmp !== 0) return dateCmp;

    const contX = x.continued === true ? 1 : 0;
    const contY = y.continued === true ? 1 : 0;
    if (contX !== contY) return contX - contY;

    const movesX = isFiniteNonNegative(x.moves) ? x.moves : 0;
    const movesY = isFiniteNonNegative(y.moves) ? y.moves : 0;
    if (movesX !== movesY) return movesY - movesX;

    return compareStrings(stableJson(x), stableJson(y));
  });

  const extras = [...nonRecords.entries()]
    .sort(([ka], [kb]) => compareStrings(ka, kb))
    .map(([, v]) => v);

  return [...kept, ...extras].slice(0, TRIAL_AND_ERROR_HISTORY_LIMIT);
}

function mergeTrialAndErrorCodex(
  a: JsonRecord | null,
  b: JsonRecord | null
): JsonRecord | null {
  if (!a && !b) return null;
  if (!a) return stripUnsafeKeys(b);
  if (!b) return stripUnsafeKeys(a);

  const out: JsonRecord = {};
  const knownKeys = new Set(["version", "discovered", "history", "unlocks"]);
  const extraKeys = [
    ...new Set([...Object.keys(a), ...Object.keys(b)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const k of extraKeys) {
    if (knownKeys.has(k)) continue;
    out[k] = mergeFallbackValue(a[k], b[k]);
  }

  const versions = [a.version, b.version].filter(isNonNegativeInt);
  out.version = versions.length > 0 ? Math.max(...versions) : 1;

  if ("discovered" in a || "discovered" in b) {
    out.discovered = mergeTrialAndErrorDiscovered(a.discovered, b.discovered);
  }
  if ("history" in a || "history" in b) {
    out.history = mergeTrialAndErrorHistory(a.history, b.history);
  }
  if ("unlocks" in a || "unlocks" in b) {
    out.unlocks = mergeTrialAndErrorUnlocks(a.unlocks, b.unlocks);
  }
  return out;
}

const STUDY_DIRECTOR_GRADE_ORDER = ["F", "D", "C", "B", "A"] as const;
const STUDY_DIRECTOR_HISTORY_LIMIT = 12;

function studyDirectorGradeRank(value: unknown): number {
  if (typeof value !== "string") return -1;
  return (STUDY_DIRECTOR_GRADE_ORDER as readonly string[]).indexOf(value);
}

function betterStudyDirectorGrade(a: unknown, b: unknown): string | null {
  const rankA = studyDirectorGradeRank(a);
  const rankB = studyDirectorGradeRank(b);
  if (rankA < 0 && rankB < 0) return null;
  return rankA >= rankB
    ? STUDY_DIRECTOR_GRADE_ORDER[rankA]
    : STUDY_DIRECTOR_GRADE_ORDER[rankB];
}

function mergeStudyDirectorBests(a: unknown, b: unknown): JsonRecord {
  const recA = isPlainRecord(a) ? a : {};
  const recB = isPlainRecord(b) ? b : {};
  const out: JsonRecord = {};
  const keys = [
    ...new Set([...Object.keys(recA), ...Object.keys(recB)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const difficulty of keys) {
    const ba = isPlainRecord(recA[difficulty]) ? recA[difficulty] : null;
    const bb = isPlainRecord(recB[difficulty]) ? recB[difficulty] : null;
    if (!ba && !bb) continue;
    if (!ba && bb) {
      out[difficulty] = stripUnsafeKeys(bb);
      continue;
    }
    if (ba && !bb) {
      out[difficulty] = stripUnsafeKeys(ba);
      continue;
    }
    if (ba && bb) {
      const grade = betterStudyDirectorGrade(ba.grade, bb.grade);
      const starsA = isFiniteNonNegative(ba.stars) ? ba.stars : 0;
      const starsB = isFiniteNonNegative(bb.stars) ? bb.stars : 0;
      out[difficulty] = {
        ...(grade !== null
          ? { grade }
          : { grade: mergeFallbackValue(ba.grade, bb.grade) }),
        stars: Math.max(starsA, starsB),
      };
    }
  }
  return out;
}

function mergeStudyDirectorTitles(a: unknown, b: unknown): JsonRecord {
  const recA = isPlainRecord(a) ? a : {};
  const recB = isPlainRecord(b) ? b : {};
  const out: JsonRecord = {};
  const keys = [
    ...new Set([...Object.keys(recA), ...Object.keys(recB)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const profile of keys) {
    const ta = isPlainRecord(recA[profile]) ? recA[profile] : null;
    const tb = isPlainRecord(recB[profile]) ? recB[profile] : null;
    if (!ta && !tb) continue;
    if (!ta && tb) {
      out[profile] = stripUnsafeKeys(tb);
      continue;
    }
    if (ta && !tb) {
      out[profile] = stripUnsafeKeys(ta);
      continue;
    }
    if (ta && tb) {
      const countA = isFiniteNonNegative(ta.count) ? Math.floor(ta.count) : 0;
      const countB = isFiniteNonNegative(tb.count) ? Math.floor(tb.count) : 0;
      const titleA = typeof ta.title === "string" ? ta.title : "";
      const titleB = typeof tb.title === "string" ? tb.title : "";
      let title: string;
      if (countA > countB && titleA.length > 0) {
        title = titleA;
      } else if (countB > countA && titleB.length > 0) {
        title = titleB;
      } else if (titleA.length > 0 && titleB.length > 0) {
        title = compareStrings(titleA, titleB) <= 0 ? titleA : titleB;
      } else {
        title = titleA || titleB;
      }
      out[profile] = { title, count: Math.max(countA, countB) };
    }
  }
  return out;
}

function preferStudyDirectorRun(a: JsonRecord, b: JsonRecord): JsonRecord {
  const rankA = studyDirectorGradeRank(a.grade);
  const rankB = studyDirectorGradeRank(b.grade);
  if (rankA !== rankB) return rankA > rankB ? a : b;
  const starsA = isFiniteNonNegative(a.stars) ? a.stars : 0;
  const starsB = isFiniteNonNegative(b.stars) ? b.stars : 0;
  if (starsA !== starsB) return starsA > starsB ? a : b;
  return compareStrings(stableJson(a), stableJson(b)) <= 0 ? a : b;
}

function mergeStudyDirectorHistory(a: unknown, b: unknown): unknown[] {
  const listA = Array.isArray(a) ? a : [];
  const listB = Array.isArray(b) ? b : [];
  const bySeed = new Map<string, JsonRecord>();
  const extras = new Map<string, unknown>();

  for (const raw of [...listA, ...listB]) {
    const clean = stripUnsafeKeys(raw);
    if (isPlainRecord(clean) && typeof clean.seed === "string") {
      const existing = bySeed.get(clean.seed);
      bySeed.set(
        clean.seed,
        existing ? preferStudyDirectorRun(existing, clean) : clean
      );
    } else {
      const k = stableJson(clean);
      if (!extras.has(k)) extras.set(k, clean);
    }
  }

  const sortedRuns = [...bySeed.entries()]
    .sort(([seedA, runA], [seedB, runB]) => {
      const seedCmp = compareStrings(seedB, seedA);
      if (seedCmp !== 0) return seedCmp;
      return compareStrings(stableJson(runA), stableJson(runB));
    })
    .map(([, run]) => run);

  const sortedExtras = [...extras.entries()]
    .sort(([ka], [kb]) => compareStrings(ka, kb))
    .map(([, v]) => v);

  return [...sortedRuns, ...sortedExtras].slice(
    0,
    STUDY_DIRECTOR_HISTORY_LIMIT
  );
}

function mergeStudyDirectorCareer(
  a: JsonRecord | null,
  b: JsonRecord | null
): JsonRecord | null {
  if (!a && !b) return null;
  if (!a) return stripUnsafeKeys(b);
  if (!b) return stripUnsafeKeys(a);

  const out: JsonRecord = {};
  const knownKeys = new Set([
    "version",
    "started",
    "finished",
    "bestGrade",
    "bestStars",
    "bests",
    "titles",
    "history",
  ]);
  const extraKeys = [
    ...new Set([...Object.keys(a), ...Object.keys(b)].filter(isSafeKey)),
  ].sort(compareStrings);
  for (const k of extraKeys) {
    if (knownKeys.has(k)) continue;
    out[k] = mergeFallbackValue(a[k], b[k]);
  }

  const versions = [a.version, b.version].filter(isNonNegativeInt);
  out.version = versions.length > 0 ? Math.max(...versions) : 1;
  out.started = Math.max(
    isFiniteNonNegative(a.started) ? a.started : 0,
    isFiniteNonNegative(b.started) ? b.started : 0
  );
  out.finished = Math.max(
    isFiniteNonNegative(a.finished) ? a.finished : 0,
    isFiniteNonNegative(b.finished) ? b.finished : 0
  );
  if ("bestGrade" in a || "bestGrade" in b) {
    out.bestGrade = betterStudyDirectorGrade(a.bestGrade, b.bestGrade);
  }
  out.bestStars = Math.max(
    isFiniteNonNegative(a.bestStars) ? a.bestStars : 0,
    isFiniteNonNegative(b.bestStars) ? b.bestStars : 0
  );
  if ("bests" in a || "bests" in b) {
    out.bests = mergeStudyDirectorBests(a.bests, b.bests);
  }
  if ("titles" in a || "titles" in b) {
    out.titles = mergeStudyDirectorTitles(a.titles, b.titles);
  }
  if ("history" in a || "history" in b) {
    out.history = mergeStudyDirectorHistory(a.history, b.history);
  }
  return out;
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
  merge: mergeQuasiPuzzlerSandbox,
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
  merge: mergeGarminBadges,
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
  merge: mergeGarminBestSplits,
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
  merge: mergeGarminRaceBoards,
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
  merge: mergeTrialAndErrorCodex,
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
  merge: mergeStudyDirectorCareer,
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
