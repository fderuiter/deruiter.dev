import { describe, it, expect } from "vitest";
import { GAME_MANUALS } from "@/lib/game-manuals";
import {
  MANUAL_TITLES,
  getCachedGameManual,
  isManualId,
  loadGameManual,
  type ManualId,
} from "@/lib/arcade/manual-loader";

describe("lib/arcade/manual-loader", () => {
  it("matches GAME_MANUALS keys and titles 1:1", () => {
    const loaderKeys = Object.keys(MANUAL_TITLES).sort();
    const canonicalKeys = Object.keys(GAME_MANUALS).sort();

    expect(loaderKeys).toEqual(canonicalKeys);
    expect(loaderKeys).toHaveLength(16);

    for (const id of loaderKeys as ManualId[]) {
      expect(MANUAL_TITLES[id]).toBe(GAME_MANUALS[id].title);
    }
  });

  it("validates manual IDs safely including prototype keys", () => {
    for (const id of Object.keys(GAME_MANUALS)) {
      expect(isManualId(id)).toBe(true);
    }

    expect(isManualId("non-existent-manual")).toBe(false);
    expect(isManualId("toString")).toBe(false);
    expect(isManualId("__proto__")).toBe(false);
    expect(isManualId("constructor")).toBe(false);
  });

  it("returns undefined for unknown manual IDs", async () => {
    expect(getCachedGameManual("unknown-id")).toBeUndefined();
    expect(await loadGameManual("unknown-id")).toBeUndefined();
    expect(await loadGameManual("toString")).toBeUndefined();
  });

  it("loads every manual dynamically and caches results in memory", async () => {
    const ids = Object.keys(MANUAL_TITLES) as ManualId[];

    // Deduplicates concurrent in-flight loads for the same manual
    const [firstProof, secondProof] = await Promise.all([
      loadGameManual("proof"),
      loadGameManual("proof"),
    ]);
    expect(firstProof).toEqual(GAME_MANUALS.proof);
    expect(secondProof).toBe(firstProof);
    expect(getCachedGameManual("proof")).toBe(firstProof);

    // Loads and caches all remaining manuals
    for (const id of ids) {
      const manual = await loadGameManual(id);
      expect(manual).toEqual(GAME_MANUALS[id]);
      expect(getCachedGameManual(id)).toBe(manual);

      // Subsequent call returns the cached reference
      const cachedAgain = await loadGameManual(id);
      expect(cachedAgain).toBe(manual);
    }
  });
});
