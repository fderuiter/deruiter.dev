"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  read as readSlice,
  subscribe as subscribeSlice,
  trialAndErrorCodexSlice,
  write as writeSlice,
} from "@/lib/arcade";
import { parseCodex, serializeCodex, type Codex } from "@/lib/trial-and-error";
import { safeGetRawItem, safeIsAvailable } from "@/lib/safe-storage";

/**
 * Browser storage for the Codex and run history (#1529), backed by the
 * registered `trial-and-error.codex` slice so it gains schema validation,
 * `<key>:corrupt` quarantine, and cross-tab sync. Every access is guarded and
 * wrapped, so a private window, blocked site data, a full quota or a corrupt
 * value leaves an empty Codex and a game that plays cleanly without one.
 */

/** The localStorage key the Codex document lives under. */
export const CODEX_KEY = trialAndErrorCodexSlice.key;

/**
 * Applies a pure update to the stored Codex and writes it back when it
 * changed. Returns true when the write landed. A Codex written by a newer
 * build is left alone, and a failed write (quota, blocked storage) is
 * dropped quietly: the Codex is a keepsake, never a reason to break a run.
 */
export function updateCodex(update: (codex: Codex) => Codex): boolean {
  const initial = parseCodex(safeGetRawItem(CODEX_KEY));
  if (initial.status === "NEWER") return false;
  const settled = readSlice(trialAndErrorCodexSlice);
  const current = settled
    ? parseCodex(JSON.stringify(settled)).codex
    : parseCodex(null).codex;
  const next = update(current);
  if (next === current) return false;
  if (!safeIsAvailable()) return false;
  try {
    return writeSlice(
      trialAndErrorCodexSlice,
      JSON.parse(serializeCodex(next)) as Record<string, unknown>
    );
  } catch {
    return false;
  }
}

function subscribe(callback: () => void): () => void {
  return subscribeSlice(trialAndErrorCodexSlice, callback);
}

const noCodex = () => null;

/**
 * The stored Codex, or an empty one: storage unavailable, nothing stored, or
 * a value that no longer parses. Hydration-safe (`useSyncExternalStore`,
 * with nothing on the server), per AGENTS.md §4. Other tabs' writes arrive
 * through the `storage` event.
 */
export function useCodex(enabled: boolean): Codex {
  const record = useSyncExternalStore(
    subscribe,
    () => (enabled ? trialAndErrorCodexSlice.store.get() : null),
    noCodex
  );
  useEffect(() => {
    if (!enabled) return;
    if (parseCodex(safeGetRawItem(CODEX_KEY)).status !== "NEWER") {
      readSlice(trialAndErrorCodexSlice);
    }
  }, [enabled]);
  return useMemo(
    () => parseCodex(record ? JSON.stringify(record) : null).codex,
    [record]
  );
}
