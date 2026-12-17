// @vitest-environment jsdom
//
// #2549: Pure local backup, merge-safe restore, and confirmed reset engine.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ARCADE_COACH_MARKS_KEY,
  ARCADE_DEVICE_SETTINGS_KEY,
  ARCADE_PROGRESS_CHANGED_EVENT,
  ARCADE_TUTORIALS_KEY,
  arcadeCoreSlice,
  arcadeDailySlice,
  read,
  setCoachMarksSeen,
  setDeviceSettings,
  setTutorialOutcome,
  write,
} from "@/lib/arcade";
import {
  ARCADE_BACKUP_FORMAT,
  ARCADE_BACKUP_VERSION,
  PROTOCOL_DRIFT_AUTOSAVE_SLOT_ID,
  applyArcadeBackupRestore,
  computeArcadeBackupChecksum,
  exportArcadeBackup,
  parseArcadeBackup,
  previewArcadeBackupRestore,
  resetAllArcadeProgress,
  resetArcadeGameProgress,
  serializeArcadeBackup,
  type ProtocolDriftBackupAdapter,
} from "@/lib/arcade/backup";
import { GHOST_STORE_KEY } from "@/lib/garmin";
import {
  createProtocolDriftEngine,
  type ProtocolDriftSaveFile,
} from "@/lib/protocol-drift";
import { safeStorage } from "@/lib/safe-storage";

function makeProtocolDriftSave(seed: number): ProtocolDriftSaveFile {
  const engine = createProtocolDriftEngine({ seed, scenario: "tracer" });
  const events = engine.dispatch({ type: "EXPORT_SAVE" });
  const exported = events.find((event) => event.type === "SAVE_EXPORTED");
  if (!exported || exported.type !== "SAVE_EXPORTED") {
    throw new Error("Expected SAVE_EXPORTED event");
  }
  return exported.save;
}

function createMockAdapter(
  initial: ProtocolDriftSaveFile | null = null
): ProtocolDriftBackupAdapter & {
  current: ProtocolDriftSaveFile | null;
  clearCalls: number;
  writeCalls: number;
} {
  const state = {
    current: initial,
    clearCalls: 0,
    writeCalls: 0,
    async readAutosave() {
      return state.current;
    },
    async writeAutosave(save: ProtocolDriftSaveFile) {
      state.current = save;
      state.writeCalls += 1;
      return "memory";
    },
    async clearAutosave() {
      state.current = null;
      state.clearCalls += 1;
    },
  };
  return state;
}

describe("Arcade backup, restore, and reset (#2549)", () => {
  beforeEach(() => {
    safeStorage.clear();
    localStorage.clear();
  });

  describe("export and device-slice exclusion", () => {
    it("exports versioned JSON with checksum, profile slices, save slots, and Protocol Drift autosave while excluding device slices", async () => {
      write(arcadeCoreSlice, {
        highScores: { "laser-loon": 3200, "trial-and-error": 45000 },
        unlockedTrophies: { laser_loon_novice: 1_700_000_000_000 },
        updatedAt: 1_700_000_000_500,
      });
      write(arcadeDailySlice, {
        version: 1,
        bests: {
          "trial-and-error": {
            "2026-11-01": { score: 12000, label: "12,000" },
          },
        },
        played: ["2026-11-01"],
        longest: 1,
      });
      localStorage.setItem(
        "quasi_perfect_puzzler_progress_v1",
        JSON.stringify({ completedLevels: { lvl1: { stars: 3 } } })
      );
      localStorage.setItem(
        "study_director_career_v1",
        JSON.stringify({
          version: 1,
          started: 2,
          finished: 1,
          bestGrade: "A",
          bestStars: 5,
          bests: {},
          titles: {},
          history: [],
        })
      );

      // Device slices that MUST be excluded from backups.
      setDeviceSettings({ handedness: "left", dockSize: "lg" });
      setCoachMarksSeen("trial-and-error", true);
      setTutorialOutcome("trial-and-error", 1, "completed");

      // Garmin ghosts present in storage, but opt-in defaults to false.
      localStorage.setItem(
        GHOST_STORE_KEY,
        JSON.stringify({
          "5k:open:1:v1": {
            timeMs: 12345,
            at: "2026-11-01T10:00:00.000Z",
            data: "ghost-payload",
          },
        })
      );

      const pdSave = makeProtocolDriftSave(42);
      const adapter = createMockAdapter(pdSave);

      const backup = await exportArcadeBackup({
        adapter,
        now: new Date("2026-12-01T12:00:00.000Z"),
      });

      expect(backup.format).toBe(ARCADE_BACKUP_FORMAT);
      expect(backup.version).toBe(ARCADE_BACKUP_VERSION);
      expect(backup.exportedAt).toBe("2026-12-01T12:00:00.000Z");
      expect(backup.checksum).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(backup.payload.profile.core.highScores["laser-loon"]).toBe(3200);
      expect(backup.payload.profile.daily.played).toEqual(["2026-11-01"]);
      expect(
        backup.payload.saves.slots.quasi_perfect_puzzler_progress_v1
      ).toContain("completedLevels");
      expect(backup.payload.saves.slots.study_director_career_v1).toContain(
        '"bestGrade":"A"'
      );
      expect(backup.payload.saves.protocolDriftAutosave).toContain(
        '"seed": 42'
      );
      expect(backup.payload.garminGhosts).toBeUndefined();

      const serialized = serializeArcadeBackup(backup);
      expect(serialized).not.toContain(ARCADE_DEVICE_SETTINGS_KEY);
      expect(serialized).not.toContain(ARCADE_COACH_MARKS_KEY);
      expect(serialized).not.toContain(ARCADE_TUTORIALS_KEY);
      expect(serialized).not.toContain("handedness");
    });

    it("includes Garmin ghosts when includeGarminGhosts is enabled", async () => {
      localStorage.setItem(
        GHOST_STORE_KEY,
        JSON.stringify({
          "5k:open:1:v1": {
            timeMs: 11000,
            at: "2026-11-02T10:00:00.000Z",
            data: "encoded-track",
          },
        })
      );

      const backup = await exportArcadeBackup({ includeGarminGhosts: true });
      expect(backup.payload.garminGhosts?.["5k:open:1:v1"]?.timeMs).toBe(11000);
    });
  });

  describe("Zod and checksum validation", () => {
    it("rejects malformed JSON", () => {
      const result = parseArcadeBackup("{not valid json");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatch(/valid JSON/i);
      }
    });

    it("rejects unknown format and unsupported version", async () => {
      const valid = await exportArcadeBackup();

      const badFormat = parseArcadeBackup(
        JSON.stringify({ ...valid, format: "unknown.format" })
      );
      expect(badFormat.ok).toBe(false);
      if (!badFormat.ok) {
        expect(badFormat.error).toMatch(/format/i);
      }

      const badVersion = parseArcadeBackup(
        JSON.stringify({ ...valid, version: 99 })
      );
      expect(badVersion.ok).toBe(false);
      if (!badVersion.ok) {
        expect(badVersion.error).toMatch(/version/i);
      }
    });

    it("rejects tampered payloads with a checksum mismatch", async () => {
      write(arcadeCoreSlice, {
        highScores: { "laser-loon": 1000 },
        unlockedTrophies: {},
        updatedAt: 100,
      });
      const valid = await exportArcadeBackup();
      const tampered = {
        ...valid,
        payload: {
          ...valid.payload,
          profile: {
            ...valid.payload.profile,
            core: {
              ...valid.payload.profile.core,
              highScores: { "laser-loon": 999999 },
            },
          },
        },
      };

      const result = parseArcadeBackup(JSON.stringify(tampered));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatch(/checksum/i);
      }
    });

    it("rejects corrupted embedded Protocol Drift saves", async () => {
      const valid = await exportArcadeBackup();
      const unsigned = {
        format: valid.format,
        version: valid.version,
        exportedAt: valid.exportedAt,
        payload: {
          ...valid.payload,
          saves: {
            ...valid.payload.saves,
            protocolDriftAutosave: JSON.stringify({ format: "wrong" }),
          },
        },
      };
      const withChecksum = {
        ...unsigned,
        checksum: computeArcadeBackupChecksum(unsigned),
      };

      const result = parseArcadeBackup(JSON.stringify(withChecksum));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatch(/Protocol Drift/i);
      }
    });
  });

  describe("monotonic restore merge and conflict resolution", () => {
    it("never lowers a local best score or removes an unlocked trophy", async () => {
      // Export backup with lower laser-loon score, higher retro-labyrinth score, and trophy_b.
      write(arcadeCoreSlice, {
        highScores: { "laser-loon": 1000, "retro-labyrinth": 800 },
        unlockedTrophies: { trophy_b: 2000 },
        updatedAt: 2000,
      });
      const backupJson = serializeArcadeBackup(await exportArcadeBackup());

      // Local browser has higher laser-loon score and trophy_a.
      safeStorage.clear();
      localStorage.clear();
      write(arcadeCoreSlice, {
        highScores: { "laser-loon": 5000, "retro-labyrinth": 200 },
        unlockedTrophies: { trophy_a: 1000 },
        updatedAt: 1500,
      });

      const parsed = parseArcadeBackup(backupJson);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const preview = await previewArcadeBackupRestore(parsed.backup);
      expect(preview.scoreGains).toEqual([
        {
          gameId: "retro-labyrinth",
          localScore: 200,
          backupScore: 800,
          mergedScore: 800,
          delta: 600,
        },
      ]);
      expect(preview.localHigherScoresCount).toBe(1);
      expect(preview.newTrophies).toEqual([
        { trophyId: "trophy_b", unlockedAt: 2000 },
      ]);

      // Preview must be side-effect-free.
      expect(read(arcadeCoreSlice).highScores["retro-labyrinth"]).toBe(200);
      expect(read(arcadeCoreSlice).unlockedTrophies.trophy_b).toBeUndefined();

      await applyArcadeBackupRestore(parsed.backup);

      const merged = read(arcadeCoreSlice);
      expect(merged.highScores["laser-loon"]).toBe(5000);
      expect(merged.highScores["retro-labyrinth"]).toBe(800);
      expect(merged.unlockedTrophies).toEqual({
        trophy_a: 1000,
        trophy_b: 2000,
      });
    });

    it("detects differing Protocol Drift autosaves and respects keep-local vs use-backup", async () => {
      const backupPd = makeProtocolDriftSave(101);
      const localPd = makeProtocolDriftSave(202);

      const exportAdapter = createMockAdapter(backupPd);
      const backup = await exportArcadeBackup({ adapter: exportAdapter });

      const localAdapter = createMockAdapter(localPd);
      const preview = await previewArcadeBackupRestore(backup, localAdapter);
      expect(preview.saveConflicts).toHaveLength(1);
      expect(preview.saveConflicts[0].slotId).toBe(
        PROTOCOL_DRIFT_AUTOSAVE_SLOT_ID
      );

      // Default resolution keeps local copy.
      const keptResult = await applyArcadeBackupRestore(backup, {
        adapter: localAdapter,
      });
      expect(keptResult.keptLocalConflicts).toBe(1);
      expect(localAdapter.current?.seed).toBe(202);

      // Explicit use-backup applies backup copy.
      const appliedResult = await applyArcadeBackupRestore(backup, {
        adapter: localAdapter,
        conflictResolutions: {
          [PROTOCOL_DRIFT_AUTOSAVE_SLOT_ID]: "use-backup",
        },
      });
      expect(appliedResult.appliedSaves).toBe(1);
      expect(localAdapter.current?.seed).toBe(101);
    });

    it("merges opt-in Garmin ghosts without losing faster local ghosts", async () => {
      localStorage.setItem(
        GHOST_STORE_KEY,
        JSON.stringify({
          "5k:open:1:v1": {
            timeMs: 9500,
            at: "2026-11-05T10:00:00.000Z",
            data: "faster-backup",
          },
          "10k:open:1:v1": {
            timeMs: 25000,
            at: "2026-11-05T10:00:00.000Z",
            data: "slower-backup",
          },
        })
      );
      const backup = await exportArcadeBackup({ includeGarminGhosts: true });

      localStorage.setItem(
        GHOST_STORE_KEY,
        JSON.stringify({
          "5k:open:1:v1": {
            timeMs: 12000,
            at: "2026-11-01T10:00:00.000Z",
            data: "slower-local",
          },
          "10k:open:1:v1": {
            timeMs: 20000,
            at: "2026-11-01T10:00:00.000Z",
            data: "faster-local",
          },
        })
      );

      const preview = await previewArcadeBackupRestore(backup);
      expect(preview.garminGhosts.includedInBackup).toBe(true);
      expect(preview.garminGhosts.newOrFasterCount).toBe(1);

      await applyArcadeBackupRestore(backup);
      const stored = JSON.parse(
        localStorage.getItem(GHOST_STORE_KEY) ?? "{}"
      ) as Record<string, { timeMs: number; data: string }>;
      expect(stored["5k:open:1:v1"].data).toBe("faster-backup");
      expect(stored["10k:open:1:v1"].data).toBe("faster-local");
    });
  });

  describe("per-game and full-arcade reset", () => {
    it("resets a single game, clears Protocol Drift autosave when targeted, and dispatches change event", async () => {
      write(arcadeCoreSlice, {
        highScores: { "protocol-drift": 4200, "laser-loon": 1900 },
        unlockedTrophies: { pd_locked: 100, laser_loon_novice: 200 },
        updatedAt: 300,
      });
      localStorage.setItem("protocol_drift_high_score", "4200");
      setDeviceSettings({ handedness: "left" });

      const adapter = createMockAdapter(makeProtocolDriftSave(77));
      const events: string[] = [];
      const listener = (event: Event) => {
        const detail = (event as CustomEvent<{ key: string }>).detail;
        if (detail?.key) events.push(detail.key);
      };
      window.addEventListener(ARCADE_PROGRESS_CHANGED_EVENT, listener);

      try {
        const result = await resetArcadeGameProgress("protocol-drift", {
          adapter,
          trophyIds: ["pd_locked"],
        });
        expect(result.scope).toBe("game");
        expect(result.clearedProtocolDriftAutosave).toBe(true);
        expect(adapter.current).toBeNull();
        expect(localStorage.getItem("protocol_drift_high_score")).toBeNull();

        const core = read(arcadeCoreSlice);
        expect(core.highScores["protocol-drift"]).toBeUndefined();
        expect(core.highScores["laser-loon"]).toBe(1900);
        expect(core.unlockedTrophies.pd_locked).toBeUndefined();
        expect(core.unlockedTrophies.laser_loon_novice).toBe(200);
        expect(events.length).toBeGreaterThan(0);

        // Device settings remain untouched.
        expect(localStorage.getItem(ARCADE_DEVICE_SETTINGS_KEY)).not.toBeNull();
      } finally {
        window.removeEventListener(ARCADE_PROGRESS_CHANGED_EVENT, listener);
      }
    });

    it("resets full arcade progress while preserving device settings", async () => {
      write(arcadeCoreSlice, {
        highScores: { "laser-loon": 3000, "working-with-duck": 500 },
        unlockedTrophies: { laser_loon_novice: 100 },
        updatedAt: 100,
      });
      write(arcadeDailySlice, {
        version: 1,
        bests: {
          "trial-and-error": { "2026-11-01": { score: 900 } },
        },
        played: ["2026-11-01"],
        longest: 1,
      });
      localStorage.setItem("laser_loon_high_score", "3000");
      setDeviceSettings({ dockSize: "lg" });

      const adapter = createMockAdapter(makeProtocolDriftSave(55));
      const onChanged = vi.fn();
      window.addEventListener(ARCADE_PROGRESS_CHANGED_EVENT, onChanged);

      try {
        const result = await resetAllArcadeProgress(adapter);
        expect(result.scope).toBe("all");
        expect(result.clearedProtocolDriftAutosave).toBe(true);
        expect(adapter.current).toBeNull();
        expect(read(arcadeCoreSlice).highScores).toEqual({});
        expect(read(arcadeCoreSlice).unlockedTrophies).toEqual({});
        expect(read(arcadeDailySlice).played).toEqual([]);
        expect(localStorage.getItem("laser_loon_high_score")).toBeNull();
        expect(localStorage.getItem(ARCADE_DEVICE_SETTINGS_KEY)).not.toBeNull();
        expect(onChanged).toHaveBeenCalled();
      } finally {
        window.removeEventListener(ARCADE_PROGRESS_CHANGED_EVENT, onChanged);
      }
    });
  });
});
