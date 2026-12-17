// @vitest-environment jsdom
//
// #2548: the arcade progress store. Returning players upgrade from today's
// bytes without losing a best, a trophy or a Daily record.
import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ARCADE_CORRUPT_SUFFIX,
  ARCADE_PROGRESS_CATALOG,
  ARCADE_REGISTRY,
  ARCADE_UNIFIED_PROGRESS_KEY,
  arcadeCoreSlice,
  arcadeDailySlice,
  defineSlice,
  read,
  subscribe,
  useProgress,
  write,
} from "@/lib/arcade";
import {
  ARCADE_DAILY_STORAGE_KEY,
  emptyArcadeDailyProgress,
} from "@/lib/arcade/daily";
import {
  getArcadeDailyProgress,
  recordArcadeDailyResult,
} from "@/lib/arcade/daily-store";
import {
  getArcadeProgress,
  recordArcadeMilestone,
  recordArcadeScore,
  recordRun,
} from "@/lib/arcade-achievements";
import {
  clearWeekSave,
  recordWeekBest,
  saveWeek,
  useWeekSave,
} from "@/components/patty-drive-thru/week-save";
import {
  clearStudySave,
  loadStudySave,
  saveStudy,
} from "@/components/study-director/useStudySave";
import { CODEX_KEY, updateCodex } from "@/components/trial-and-error/useCodex";
import {
  clearRunSave,
  useSavedRun as useTeSavedRun,
  writeRunSave,
} from "@/components/trial-and-error/useRunSave";
import { useSavedRun as useLabyrinthSavedRun } from "@/components/retro-labyrinth/RunResumeChoice";
import {
  RUN_SAVE_KEY,
  clearRun,
  loadRun,
  saveRun,
} from "@/lib/retro-labyrinth";
import {
  STUDY_24_081,
  STUDY_24_081_SITES,
  STUDY_24_081_TEAM,
  createStudy,
} from "@/lib/study-director";
import { ACT_I } from "@/lib/trial-and-error";
import { safeSetItem, safeStorage } from "@/lib/safe-storage";

/** `arcade_unified_progress_v1` exactly as safe-storage's setItem wrote it. */
function todaysUnifiedBytes(value: unknown): string {
  return JSON.stringify({
    value,
    lastAccessedAt: 1_760_000_000_000,
    expiresAt: null,
    isExpirable: false,
  });
}

function storedCore(): Record<string, unknown> {
  const raw = localStorage.getItem(ARCADE_UNIFIED_PROGRESS_KEY);
  return raw
    ? (JSON.parse(raw) as { value: Record<string, unknown> }).value
    : {};
}

describe("Arcade progress store (#2548)", () => {
  beforeEach(() => {
    safeStorage.clear();
    localStorage.clear();
  });

  afterEach(cleanup);

  describe("upgrading from today's bytes", () => {
    it("keeps every best and trophy in the unified progress envelope", () => {
      localStorage.setItem(
        ARCADE_UNIFIED_PROGRESS_KEY,
        todaysUnifiedBytes({
          highScores: { "laser-loon": 2400, "trial-and-error": 91000 },
          unlockedTrophies: { laser_loon_novice: 1_700_000_000_000 },
          updatedAt: 1_700_000_000_000,
        })
      );
      const progress = getArcadeProgress();
      expect(progress.highScores).toEqual({
        "laser-loon": 2400,
        "trial-and-error": 91000,
      });
      expect(progress.unlockedTrophies.laser_loon_novice).toBe(
        1_700_000_000_000
      );
    });

    it("still reads a unified value stored without the envelope", () => {
      localStorage.setItem(
        ARCADE_UNIFIED_PROGRESS_KEY,
        JSON.stringify({
          highScores: { "garmin-watch": 12 },
          unlockedTrophies: {},
          updatedAt: 1,
        })
      );
      expect(getArcadeProgress().highScores["garmin-watch"]).toBe(12);
    });

    it("folds the per-game mirror keys in once, with max", () => {
      localStorage.setItem(
        ARCADE_UNIFIED_PROGRESS_KEY,
        todaysUnifiedBytes({
          highScores: { "laser-loon": 900 },
          unlockedTrophies: {},
          updatedAt: 1,
        })
      );
      localStorage.setItem("laser_loon_high_score", "1500");
      localStorage.setItem("retro_labyrinth_highscore", "300");
      localStorage.setItem("study_director_high_score", "40");
      const progress = getArcadeProgress();
      expect(progress.highScores).toMatchObject({
        "laser-loon": 1500,
        "retro-labyrinth": 300,
        "study-director": 40,
      });
      expect(storedCore().migratedAt).toEqual(expect.any(Number));
      // Marked done: a later mirror value is no longer read.
      localStorage.setItem("retro_labyrinth_highscore", "5000");
      expect(getArcadeProgress().highScores["retro-labyrinth"]).toBe(300);
      // The keys stay in place for a release, so a rollback loses nothing.
      expect(localStorage.getItem("laser_loon_high_score")).toBe("1500");
    });

    it("never lowers a stored best while folding", () => {
      localStorage.setItem(
        ARCADE_UNIFIED_PROGRESS_KEY,
        todaysUnifiedBytes({
          highScores: { "clinical-chaos": 4000 },
          unlockedTrophies: {},
          updatedAt: 1,
        })
      );
      localStorage.setItem("clinical_chaos_highscore", "100");
      expect(getArcadeProgress().highScores["clinical-chaos"]).toBe(4000);
    });

    it("folds the legacy per-game keys and copies them to the game's key", () => {
      localStorage.setItem("working_duck_high_score", "350");
      localStorage.setItem("garmin_runner_high_score", "800");
      localStorage.setItem("clinical_chaos_high_score", "60");
      const progress = getArcadeProgress();
      expect(progress.highScores["working-with-duck"]).toBe(350);
      expect(progress.highScores["garmin-watch"]).toBe(800);
      expect(progress.highScores["clinical-chaos"]).toBe(60);
      expect(localStorage.getItem("working_with_duck_high_score")).toBe("350");
      expect(localStorage.getItem("garmin_simulator_high_score")).toBe("800");
    });

    it("reads game saves for their score but never writes them", () => {
      const save = JSON.stringify({
        completedLevels: { a: { stars: 3 }, b: { stars: 2 } },
      });
      localStorage.setItem("quasi_perfect_puzzler_progress_v1", save);
      localStorage.setItem("quasi_puzzle_high_score", "500");
      localStorage.setItem(
        "meme_achievements_unlocked",
        JSON.stringify(["konami", "vault"])
      );
      const progress = getArcadeProgress();
      expect(progress.highScores["quasi-puzzler"]).toBe(500);
      expect(progress.highScores["meme-vault"]).toBe(200);
      expect(localStorage.getItem("quasi_perfect_puzzler_progress_v1")).toBe(
        save
      );
    });

    it("writes nothing for a visitor with nothing to keep", () => {
      expect(getArcadeProgress().highScores).toEqual({});
      expect(localStorage.length).toBe(0);
    });

    it("keeps the Daily record and its bytes", () => {
      const today = {
        version: 1,
        bests: { "for-better-or-bulk": { "2026-10-13": { score: 88 } } },
        played: ["2026-10-12", "2026-10-13"],
        longest: 4,
      };
      localStorage.setItem(ARCADE_DAILY_STORAGE_KEY, JSON.stringify(today));
      expect(getArcadeDailyProgress()).toEqual(today);
      expect(read(arcadeDailySlice)).toEqual(today);
      expect(localStorage.getItem(ARCADE_DAILY_STORAGE_KEY)).toBe(
        JSON.stringify(today)
      );
      const noon = Date.UTC(2026, 9, 14, 12);
      expect(
        recordArcadeDailyResult(
          "for-better-or-bulk",
          "2026-10-14",
          { score: 90 },
          noon
        )
      ).toBe(true);
      const after = JSON.parse(
        localStorage.getItem(ARCADE_DAILY_STORAGE_KEY) ?? "null"
      );
      expect(after.bests["for-better-or-bulk"]["2026-10-13"]).toEqual({
        score: 88,
      });
      expect(after.played).toEqual(["2026-10-12", "2026-10-13", "2026-10-14"]);
      expect(after.longest).toBe(4);
    });
  });

  describe("one home for a high score", () => {
    it("stops writing the per-game mirror keys", () => {
      recordArcadeScore("trial-and-error", 1200);
      recordArcadeScore("study-director", 30);
      expect(localStorage.getItem("trial_and_error_high_score")).toBeNull();
      expect(localStorage.getItem("study_director_high_score")).toBeNull();
      expect(getArcadeProgress().highScores["trial-and-error"]).toBe(1200);
    });

    it("keeps the unified key in safe-storage's envelope", () => {
      recordArcadeScore("laser-loon", 600);
      const stored = JSON.parse(
        localStorage.getItem(ARCADE_UNIFIED_PROGRESS_KEY) ?? "null"
      );
      expect(stored).toMatchObject({
        value: { highScores: { "laser-loon": 600 } },
        expiresAt: null,
        isExpirable: false,
      });
      expect(stored.lastAccessedAt).toEqual(expect.any(Number));
      expect(safeStorage.getItem(ARCADE_UNIFIED_PROGRESS_KEY)).toMatchObject({
        highScores: { "laser-loon": 600 },
      });
    });

    it("keeps a trophy's first unlock time", () => {
      recordArcadeMilestone("laser-loon", "act_no_hit");
      const first =
        getArcadeProgress().unlockedTrophies.laser_loon_flawless_act;
      recordArcadeMilestone("laser-loon", "act_no_hit");
      expect(getArcadeProgress().unlockedTrophies.laser_loon_flawless_act).toBe(
        first
      );
    });
  });

  describe("damaged values", () => {
    it("sets a damaged unified value aside and reads empty, never throwing", () => {
      localStorage.setItem(ARCADE_UNIFIED_PROGRESS_KEY, "{oops");
      expect(() => getArcadeProgress()).not.toThrow();
      expect(getArcadeProgress().highScores).toEqual({});
      expect(
        localStorage.getItem(
          `${ARCADE_UNIFIED_PROGRESS_KEY}${ARCADE_CORRUPT_SUFFIX}`
        )
      ).toBe("{oops");
      recordArcadeScore("laser-loon", 10);
      expect(getArcadeProgress().highScores["laser-loon"]).toBe(10);
      expect(
        localStorage.getItem(
          `${ARCADE_UNIFIED_PROGRESS_KEY}${ARCADE_CORRUPT_SUFFIX}`
        )
      ).toBe("{oops");
    });

    it("drops damaged entries rather than the whole record", () => {
      localStorage.setItem(
        ARCADE_UNIFIED_PROGRESS_KEY,
        todaysUnifiedBytes({
          highScores: { "laser-loon": 700, broken: "lots" },
          unlockedTrophies: { laser_loon_novice: 5, bad: null },
          updatedAt: 1,
        })
      );
      const progress = getArcadeProgress();
      expect(progress.highScores).toEqual({ "laser-loon": 700 });
      expect(progress.unlockedTrophies).toEqual({ laser_loon_novice: 5 });
    });

    it("sets a damaged Daily record aside", () => {
      localStorage.setItem(ARCADE_DAILY_STORAGE_KEY, "[1,2]");
      expect(getArcadeDailyProgress()).toEqual(emptyArcadeDailyProgress());
      expect(
        localStorage.getItem(
          `${ARCADE_DAILY_STORAGE_KEY}${ARCADE_CORRUPT_SUFFIX}`
        )
      ).toBe("[1,2]");
    });
  });

  describe("slices", () => {
    it("migrates an unversioned value as v0 on read", () => {
      const slice = defineSlice<{ version: 2; best: number }>({
        id: "test.versioned",
        key: "arcade_progress_test_versioned",
        class: "profile",
        version: 2,
        schema: {
          safeParse: (v) => {
            const value = v as { version?: unknown; best?: unknown };
            return value?.version === 2 && typeof value.best === "number"
              ? { success: true, data: { version: 2, best: value.best } }
              : { success: false };
          },
        },
        migrate: (value, from) =>
          from === 0 ? { version: 2, best: Number(value) } : value,
        merge: (a, b) => (a.best >= b.best ? a : b),
        empty: () => ({ version: 2, best: 0 }),
      });
      localStorage.setItem(slice.key, "41");
      expect(read(slice)).toEqual({ version: 2, best: 41 });
    });

    it("refuses to write a value that fails the schema", () => {
      expect(
        write(arcadeCoreSlice, JSON.parse('{"highScores":3}') as never)
      ).toBe(false);
      expect(localStorage.getItem(ARCADE_UNIFIED_PROGRESS_KEY)).toBeNull();
    });

    it("tells subscribers about a write", () => {
      let calls = 0;
      const stop = subscribe(arcadeCoreSlice, () => {
        calls += 1;
      });
      recordArcadeScore("laser-loon", 50);
      stop();
      expect(calls).toBe(1);
    });

    it("re-renders useProgress readers on a write", () => {
      function Best() {
        const progress = useProgress(arcadeCoreSlice);
        return (
          <p data-testid="best">{progress.highScores["laser-loon"] ?? 0}</p>
        );
      }
      render(<Best />);
      expect(screen.getByTestId("best").textContent).toBe("0");
      act(() => {
        recordArcadeScore("laser-loon", 777);
      });
      expect(screen.getByTestId("best").textContent).toBe("777");
    });
  });

  describe("catalog", () => {
    it("has one entry per registry game, in registry order", () => {
      expect(ARCADE_PROGRESS_CATALOG.map((entry) => entry.slug)).toEqual(
        ARCADE_REGISTRY.map((entry) => entry.slug)
      );
    });

    it("never uses a storage key twice", () => {
      const keys = [
        arcadeCoreSlice.key,
        arcadeDailySlice.key,
        ...ARCADE_PROGRESS_CATALOG.flatMap((entry) => [
          ...entry.slices.map((slice) => slice.key),
          ...(entry.scoreKey ? [entry.scoreKey] : []),
          ...(entry.legacyScoreKeys ?? []),
        ]),
      ];
      expect(new Set(keys).size).toBe(keys.length);
      const ids = [
        arcadeCoreSlice.id,
        arcadeDailySlice.id,
        ...ARCADE_PROGRESS_CATALOG.flatMap((entry) =>
          entry.slices.map((slice) => slice.id)
        ),
      ];
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("registers per-game slices for all 12 cataloged games", () => {
      expect(ARCADE_PROGRESS_CATALOG).toHaveLength(12);
      for (const entry of ARCADE_PROGRESS_CATALOG) {
        expect(entry.slices.length).toBeGreaterThan(0);
      }
    });
  });

  describe("quota recovery for core and daily slices", () => {
    it("evicts expired and expirable LRU entries so arcadeCoreSlice and arcadeDailySlice persist", () => {
      safeSetItem("expired_telemetry", "stale", {
        expiresAt: Date.now() - 5000,
      });
      safeSetItem("expirable_cache", "evict-me", { isExpirable: true });
      safeSetItem("user_pref", "keep-me", { isExpirable: false });

      const setItemSpy = Storage.prototype.setItem;
      const removeItemSpy = Storage.prototype.removeItem;
      let freed = false;

      const origSet = localStorage.setItem.bind(localStorage);
      const origRemove = localStorage.removeItem.bind(localStorage);
      Storage.prototype.setItem = function (
        this: Storage,
        k: string,
        v: string
      ) {
        if (
          !freed &&
          (k === ARCADE_UNIFIED_PROGRESS_KEY || k === ARCADE_DAILY_STORAGE_KEY)
        ) {
          throw new DOMException("QuotaExceededError", "QuotaExceededError");
        }
        origSet(k, v);
      };
      Storage.prototype.removeItem = function (this: Storage, k: string) {
        if (k === "expirable_cache") freed = true;
        origRemove(k);
      };

      try {
        recordArcadeScore("laser-loon", 4200);
        expect(getArcadeProgress().highScores["laser-loon"]).toBe(4200);
        expect(localStorage.getItem("expirable_cache")).toBeNull();
        expect(safeStorage.getItem("user_pref")).toBe("keep-me");

        freed = false;
        safeSetItem("expirable_cache", "evict-me-again", { isExpirable: true });
        expect(
          recordArcadeDailyResult(
            "for-better-or-bulk",
            "2026-10-14",
            { score: 95 },
            Date.UTC(2026, 9, 14, 12)
          )
        ).toBe(true);
        expect(
          getArcadeDailyProgress().bests["for-better-or-bulk"]?.["2026-10-14"]
            ?.score
        ).toBe(95);
      } finally {
        Storage.prototype.setItem = setItemSpy;
        Storage.prototype.removeItem = removeItemSpy;
      }
    });
  });

  describe("recordRun RunTags forwarding", () => {
    it("stores bestTags on a new high score and preserves behavior when tags are omitted", () => {
      const tags = {
        views: ["desktop"] as const,
        inputs: ["keyboard"] as const,
        assists: { aimAssist: "light" },
      };
      recordRun("laser-loon", { score: 1500, view: "desktop", tags });
      expect(getArcadeProgress().highScores["laser-loon"]).toBe(1500);
      expect(getArcadeProgress().bestTags?.["laser-loon"]).toEqual(tags);

      // A lower score does not overwrite bestTags.
      recordRun("laser-loon", { score: 800, view: "desktop" });
      expect(getArcadeProgress().bestTags?.["laser-loon"]).toEqual(tags);

      // A higher score without tags clears bestTags for that game.
      recordRun("laser-loon", { score: 2500, view: "desktop" });
      expect(getArcadeProgress().highScores["laser-loon"]).toBe(2500);
      expect(getArcadeProgress().bestTags?.["laser-loon"]).toBeUndefined();
    });
  });

  describe("migrated game save adapters", () => {
    it("quarantines corrupt Patty's Drive-Thru week save and syncs across tabs", () => {
      localStorage.setItem("patty-drive-thru:week:v1", "{corrupt");

      function WeekViewer() {
        const week = useWeekSave();
        return <p data-testid="week-days">{week ? week.days.length : 0}</p>;
      }

      render(<WeekViewer />);
      expect(screen.getByTestId("week-days").textContent).toBe("0");
      expect(
        localStorage.getItem(`patty-drive-thru:week:v1${ARCADE_CORRUPT_SUFFIX}`)
      ).toBe("{corrupt");

      // Cross-tab storage event updates hook.
      const validWeek = {
        version: 1,
        seed: "week-test-seed",
        days: [
          {
            day: "monday",
            seed: "mon-seed",
            outcome: "completed",
            score: 120,
            netCents: 1500,
            served: 5,
            late: 0,
            expired: 0,
            drinksDropped: 0,
            yells: 0,
            endMeters: { sos: 80, dignity: 75 },
          },
        ],
      };
      act(() => {
        localStorage.setItem(
          "patty-drive-thru:week:v1",
          JSON.stringify(validWeek)
        );
        window.dispatchEvent(
          new StorageEvent("storage", { key: "patty-drive-thru:week:v1" })
        );
      });
      expect(screen.getByTestId("week-days").textContent).toBe("1");

      act(() => {
        clearWeekSave();
      });
      expect(screen.getByTestId("week-days").textContent).toBe("0");

      // Week best quarantines corrupt data and stores exact integer string.
      localStorage.setItem("patty-drive-thru:week-best:v1", "not-a-number");
      expect(recordWeekBest(350)).toBeNull();
      expect(
        localStorage.getItem(
          `patty-drive-thru:week-best:v1${ARCADE_CORRUPT_SUFFIX}`
        )
      ).toBe("not-a-number");
      expect(localStorage.getItem("patty-drive-thru:week-best:v1")).toBe("350");

      // Empty week clears save.
      saveWeek({ version: 1, seed: "week-test-seed", days: [] });
      expect(localStorage.getItem("patty-drive-thru:week:v1")).toBeNull();
    });

    it("quarantines corrupt Study Director save and round-trips valid saves", () => {
      localStorage.setItem("study_director_save_v1", '{"bad":true}');
      expect(loadStudySave()).toBeNull();
      expect(
        localStorage.getItem(`study_director_save_v1${ARCADE_CORRUPT_SUFFIX}`)
      ).toBe('{"bad":true}');

      const state = createStudy(
        "slice-seed",
        STUDY_24_081,
        STUDY_24_081_SITES,
        STUDY_24_081_TEAM
      );
      saveStudy(state);
      expect(loadStudySave()).toEqual(state);
      clearStudySave();
      expect(loadStudySave()).toBeNull();
    });

    it("quarantines corrupt Trial & Error run save and codex and syncs run saves across tabs", () => {
      const saveKey = `te:run-save:${ACT_I.id}`;
      localStorage.setItem(saveKey, "{broken-run");

      function RunViewer() {
        const restored = useTeSavedRun(ACT_I, true);
        return (
          <p data-testid="te-save">{restored ? restored.log.seed : "none"}</p>
        );
      }

      render(<RunViewer />);
      expect(screen.getByTestId("te-save").textContent).toBe("none");
      expect(localStorage.getItem(`${saveKey}${ARCADE_CORRUPT_SUFFIX}`)).toBe(
        "{broken-run"
      );

      act(() => {
        writeRunSave({
          actId: ACT_I.id,
          seed: "SLICE-SEED",
          actions: [],
        });
      });
      expect(screen.getByTestId("te-save").textContent).toBe("SLICE-SEED");

      act(() => {
        clearRunSave(ACT_I.id);
      });
      expect(screen.getByTestId("te-save").textContent).toBe("none");

      // Corrupt codex is quarantined when updateCodex runs.
      localStorage.setItem(CODEX_KEY, "{broken-codex");
      expect(updateCodex((codex) => codex)).toBe(false);
      expect(localStorage.getItem(`${CODEX_KEY}${ARCADE_CORRUPT_SUFFIX}`)).toBe(
        "{broken-codex"
      );
    });

    it("quarantines corrupt Retro Labyrinth run save and syncs across tabs", () => {
      localStorage.setItem(RUN_SAVE_KEY, '{"version":99}');
      expect(loadRun()).toBeNull();
      expect(
        localStorage.getItem(`${RUN_SAVE_KEY}${ARCADE_CORRUPT_SUFFIX}`)
      ).toBe('{"version":99}');

      function LabyrinthViewer() {
        const saved = useLabyrinthSavedRun();
        return <p data-testid="lab-save">{saved ? saved.seed : "none"}</p>;
      }

      render(<LabyrinthViewer />);
      expect(screen.getByTestId("lab-save").textContent).toBe("none");

      act(() => {
        saveRun({
          seed: "LAB-SLICE1",
          route: [0, 1, 2],
          roomIndex: 1,
          hp: 80,
          maxHp: 100,
          ram: 50,
          maxRam: 100,
          crypto: 12,
          ammo: { npm_install: 10 },
          loadout: { bonusWeapons: [], passives: [] },
          classId: "script_kiddie",
          activeWeaponId: "npm_install",
          firmware: {
            maxRamTier: 0,
            scanSpeedTier: 0,
            exploitRadiusTier: 0,
            startChipsTier: 0,
          },
          score: 300,
          elapsedMs: 12000,
        });
      });
      expect(screen.getByTestId("lab-save").textContent).toBe("LAB-SLICE1");

      act(() => {
        clearRun();
      });
      expect(screen.getByTestId("lab-save").textContent).toBe("none");
    });

    it("preserves valid rngState and quarantines invalid rngState on Retro Labyrinth run saves", () => {
      const baseRun = {
        seed: "LAB-RNG1",
        route: [0, 1, 2],
        roomIndex: 1,
        hp: 80,
        maxHp: 100,
        ram: 50,
        maxRam: 100,
        crypto: 12,
        ammo: { npm_install: 10 },
        loadout: { bonusWeapons: [], passives: [] },
        classId: "script_kiddie" as const,
        activeWeaponId: "npm_install" as const,
        firmware: {
          maxRamTier: 0,
          scanSpeedTier: 0,
          exploitRadiusTier: 0,
          startChipsTier: 0,
        },
        score: 300,
        elapsedMs: 12000,
        rngState: 0x12345678,
      };

      expect(saveRun(baseRun)).toBe(true);
      expect(loadRun()?.rngState).toBe(0x12345678);

      // Corrupt rngState (negative integer) must be quarantined by the slice.
      const invalidPayload = JSON.stringify({
        ...baseRun,
        version: 1,
        rngState: -1,
      });
      localStorage.setItem(RUN_SAVE_KEY, invalidPayload);
      expect(loadRun()).toBeNull();
      expect(
        localStorage.getItem(`${RUN_SAVE_KEY}${ARCADE_CORRUPT_SUFFIX}`)
      ).toBe(invalidPayload);
    });
  });
});
