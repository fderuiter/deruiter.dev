// @vitest-environment jsdom
//
// #2549: Pure local backup, merge-safe restore, and confirmed reset engine.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ARCADE_COACH_MARKS_KEY,
  ARCADE_DEVICE_SETTINGS_KEY,
  ARCADE_PROGRESS_CATALOG,
  ARCADE_PROGRESS_CHANGED_EVENT,
  ARCADE_TUTORIALS_KEY,
  arcadeCoreSlice,
  arcadeDailySlice,
  garminBadgesSlice,
  garminBestSplitsSlice,
  garminRaceBoardsSlice,
  laserLoonStarsSlice,
  protocolDriftEfficiencyBestsSlice,
  quasiPuzzlerSandboxSlice,
  read,
  retroLabyrinthProfileSlice,
  setCoachMarksSeen,
  setDeviceSettings,
  setTutorialOutcome,
  studyDirectorCareerSlice,
  trialAndErrorCodexSlice,
  workingWithDuckAccessoriesSlice,
  workingWithDuckUnlockedFactsSlice,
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
      expect(
        backup.payload.saves.slots.study_director_career_v1
      ).toBeUndefined();
      expect(
        backup.payload.profile.catalogSlices?.["study-director.career"]
      ).toMatchObject({
        version: 1,
        started: 2,
        finished: 1,
        bestGrade: "A",
      });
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

    it("round-trips all 21 registered catalog profile slices through export, resetAllArcadeProgress, and restore", async () => {
      const fixtures: Record<string, unknown> = {
        "working-with-duck.sprint-bests": { sprint1: 120, sprint2: 240 },
        "working-with-duck.endless-best": 450,
        "working-with-duck.unlocked-facts": [1, 3, 7],
        "working-with-duck.accessories": {
          unlocked: ["bucket-hat", "none"],
          equipped: "bucket-hat",
        },
        "working-with-duck.best-stars": { "1": 3, "2": 2 },
        "laser-loon.act-stars": {
          "1": { stars: 3, bestSeconds: 42 },
          "2": { stars: 2, bestSeconds: 61 },
        },
        "quasi-puzzler.sandbox": { nodes: 8, solved: true },
        "quasi-puzzler.custom-theorems": [{ id: "t1", title: "De Morgan" }],
        "garmin-watch.badges": { first5k: true },
        "garmin-watch.best-splits": { fenix: 195 },
        "garmin-watch.race-boards": { open5k: 1180 },
        "clinical-chaos.endless-best": { score: 880, wave: 9 },
        "trial-and-error.codex": { version: 1, discovered: ["alpha"] },
        "study-director.career": {
          version: 1,
          started: 5,
          finished: 4,
          bestStars: 5,
        },
        "patty-drive-thru.week-best": 910,
        "for-better-or-bulk.best-times": { level1: 14.5 },
        "retro-labyrinth.profile": {
          crypto: 320,
          unlockedClasses: ["script_kiddie", "cryptanalyst"],
        },
        "retro-labyrinth.quick-run-best": 1400,
        "meme-vault.unlocked": true,
        "meme-vault.echo-best": 11,
        "protocol-drift.efficiency-bests": { queriesPerPatient: 1.2 },
      };

      const profileSlices = ARCADE_PROGRESS_CATALOG.flatMap((entry) =>
        entry.slices.filter((slice) => slice.class === "profile")
      );
      expect(profileSlices).toHaveLength(21);
      expect(Object.keys(fixtures).sort()).toEqual(
        profileSlices.map((slice) => slice.id).sort()
      );

      for (const slice of profileSlices) {
        write(slice, fixtures[slice.id]);
      }

      const exportedJson = serializeArcadeBackup(await exportArcadeBackup());

      await resetAllArcadeProgress();
      for (const slice of profileSlices) {
        expect(localStorage.getItem(slice.key)).toBeNull();
      }

      const parsed = parseArcadeBackup(exportedJson);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const preview = await previewArcadeBackupRestore(parsed.backup);
      expect(preview.hasChanges).toBe(true);
      expect(preview.profileSliceChanges).toHaveLength(21);
      expect(preview.saveConflicts).toHaveLength(0);

      const changedKeys: string[] = [];
      const onChanged = (event: Event) => {
        const detail = (event as CustomEvent<{ key?: string }>).detail;
        if (detail?.key) changedKeys.push(detail.key);
      };
      window.addEventListener(ARCADE_PROGRESS_CHANGED_EVENT, onChanged);

      try {
        const result = await applyArcadeBackupRestore(parsed.backup);
        expect(result.appliedProfileSlices).toBe(21);

        for (const slice of profileSlices) {
          expect(read(slice)).toEqual(fixtures[slice.id]);
          expect(changedKeys).toContain(slice.key);
        }
      } finally {
        window.removeEventListener(ARCADE_PROGRESS_CHANGED_EVENT, onChanged);
      }
    });

    it("merges the four fixed profile slices monotonically without lowering bests or losing unlocks", async () => {
      write(workingWithDuckUnlockedFactsSlice, [1, 5, 10]);
      write(workingWithDuckAccessoriesSlice, {
        unlocked: ["none", "bucket-hat"],
        equipped: "bucket-hat",
      });
      write(laserLoonStarsSlice, {
        "1": { stars: 2, bestSeconds: 35 },
        "2": { stars: 3, bestSeconds: 70 },
      });
      write(protocolDriftEfficiencyBestsSlice, {
        queriesPerPatient: 1.1,
        amendments: 3,
      });
      const backup = await exportArcadeBackup();

      safeStorage.clear();
      localStorage.clear();

      write(workingWithDuckUnlockedFactsSlice, [1, 2]);
      write(workingWithDuckAccessoriesSlice, {
        unlocked: ["none", "bowtie"],
        equipped: "bowtie",
      });
      write(laserLoonStarsSlice, {
        "1": { stars: 3, bestSeconds: 50 },
        "2": { stars: 1, bestSeconds: 55 },
      });
      write(protocolDriftEfficiencyBestsSlice, {
        queriesPerPatient: 1.8,
        amendments: 1,
      });

      const preview = await previewArcadeBackupRestore(backup);
      expect(preview.hasChanges).toBe(true);
      expect(preview.profileSliceChanges.map((c) => c.sliceId).sort()).toEqual([
        "laser-loon.act-stars",
        "protocol-drift.efficiency-bests",
        "working-with-duck.accessories",
        "working-with-duck.unlocked-facts",
      ]);

      const result = await applyArcadeBackupRestore(backup);
      expect(result.appliedProfileSlices).toBe(4);

      expect(read(workingWithDuckUnlockedFactsSlice)).toEqual([1, 2, 5, 10]);
      expect(read(workingWithDuckAccessoriesSlice)).toEqual({
        unlocked: ["bowtie", "bucket-hat", "none"],
        equipped: "bowtie",
      });
      expect(read(laserLoonStarsSlice)).toEqual({
        "1": { stars: 3, bestSeconds: 35 },
        "2": { stars: 3, bestSeconds: 55 },
      });
      expect(read(protocolDriftEfficiencyBestsSlice)).toEqual({
        queriesPerPatient: 1.1,
        amendments: 1,
      });
    });

    it("handles spendable retroLabyrinthProfileSlice safely on empty storage and conflicting local storage", async () => {
      const backupProfile = {
        crypto: 250,
        unlockedClasses: ["script_kiddie", "apt_specialist"],
      };
      write(retroLabyrinthProfileSlice, backupProfile);
      const backup = await exportArcadeBackup();

      // 1. Empty local storage restores automatically.
      safeStorage.clear();
      localStorage.clear();

      const emptyPreview = await previewArcadeBackupRestore(backup);
      expect(emptyPreview.hasChanges).toBe(true);
      expect(emptyPreview.saveConflicts).toHaveLength(0);
      expect(emptyPreview.profileSliceChanges).toEqual([
        {
          sliceId: "retro-labyrinth.profile",
          gameSlug: "retro-labyrinth",
          label: "Retro Labyrinth cyberdeck profile",
        },
      ]);

      const emptyResult = await applyArcadeBackupRestore(backup);
      expect(emptyResult.appliedProfileSlices).toBe(1);
      expect(read(retroLabyrinthProfileSlice)).toEqual(backupProfile);

      // 2. Differing local profile triggers a save-style conflict.
      const localProfile = {
        crypto: 90,
        unlockedClasses: ["script_kiddie"],
      };
      write(retroLabyrinthProfileSlice, localProfile);

      const conflictPreview = await previewArcadeBackupRestore(backup);
      expect(conflictPreview.hasChanges).toBe(true);
      expect(conflictPreview.profileSliceChanges).toHaveLength(0);
      expect(conflictPreview.saveConflicts).toHaveLength(1);
      expect(conflictPreview.saveConflicts[0]).toMatchObject({
        slotId: "profile:retro-labyrinth.profile",
        gameSlug: "retro-labyrinth",
        localSummary: "90 Crypto, 1 class",
        backupSummary: "250 Crypto, 2 classes",
      });

      // Default decision keeps local copy.
      const keepLocalResult = await applyArcadeBackupRestore(backup);
      expect(keepLocalResult.keptLocalConflicts).toBe(1);
      expect(keepLocalResult.appliedProfileSlices).toBe(0);
      expect(read(retroLabyrinthProfileSlice)).toEqual(localProfile);

      // Explicit use-backup overwrites with backup copy.
      const useBackupResult = await applyArcadeBackupRestore(backup, {
        conflictResolutions: {
          "profile:retro-labyrinth.profile": "use-backup",
        },
      });
      expect(useBackupResult.appliedProfileSlices).toBe(1);
      expect(read(retroLabyrinthProfileSlice)).toEqual(backupProfile);
    });

    it("merges Study Director career monotonically from catalogSlices and falls back to legacy v1 saves.slots", async () => {
      const localCareer = {
        version: 1,
        started: 4,
        finished: 1,
        bestStars: 2,
      };
      write(studyDirectorCareerSlice, localCareer);

      const base = await exportArcadeBackup();
      const legacyCareer = {
        version: 1,
        started: 2,
        finished: 6,
        bestStars: 5,
      };
      const unsignedLegacy = {
        format: base.format,
        version: base.version,
        exportedAt: base.exportedAt,
        payload: {
          ...base.payload,
          profile: {
            core: base.payload.profile.core,
            daily: base.payload.profile.daily,
          },
          saves: {
            ...base.payload.saves,
            slots: {
              study_director_career_v1: JSON.stringify(legacyCareer),
            },
          },
        },
      };
      const legacyBackup = {
        ...unsignedLegacy,
        checksum: computeArcadeBackupChecksum(unsignedLegacy),
      };

      const parsed = parseArcadeBackup(serializeArcadeBackup(legacyBackup));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const preview = await previewArcadeBackupRestore(parsed.backup);
      expect(preview.saveConflicts).toHaveLength(0);
      expect(preview.newSaves).toHaveLength(0);
      expect(preview.profileSliceChanges).toEqual([
        {
          sliceId: "study-director.career",
          gameSlug: "study-director",
          label: "Career history",
        },
      ]);

      const result = await applyArcadeBackupRestore(parsed.backup);
      expect(result.appliedProfileSlices).toBe(1);
      expect(read(studyDirectorCareerSlice)).toEqual({
        version: 1,
        started: 4,
        finished: 6,
        bestStars: 5,
      });
    });

    it("ignores unknown or invalid catalogSlices entries safely and emits events for restored save slots", async () => {
      localStorage.setItem(
        "quasi_perfect_puzzler_progress_v1",
        JSON.stringify({ completedLevels: { lvl1: true } })
      );
      const base = await exportArcadeBackup();
      const unsigned = {
        format: base.format,
        version: base.version,
        exportedAt: base.exportedAt,
        payload: {
          ...base.payload,
          profile: {
            ...base.payload.profile,
            catalogSlices: {
              "unknown-game.future-slice": { hello: "world" },
              "working-with-duck.unlocked-facts": ["bad-string-id"],
              "laser-loon.act-stars": { "1": { stars: 99, bestSeconds: -1 } },
            },
          },
        },
      };
      const backup = {
        ...unsigned,
        checksum: computeArcadeBackupChecksum(unsigned),
      };

      safeStorage.clear();
      localStorage.clear();

      const preview = await previewArcadeBackupRestore(backup);
      expect(preview.profileSliceChanges).toHaveLength(0);
      expect(preview.newSaves).toHaveLength(1);

      const changedKeys: string[] = [];
      const onChanged = (event: Event) => {
        const detail = (event as CustomEvent<{ key?: string }>).detail;
        if (detail?.key) changedKeys.push(detail.key);
      };
      window.addEventListener(ARCADE_PROGRESS_CHANGED_EVENT, onChanged);

      try {
        const result = await applyArcadeBackupRestore(backup);
        expect(result.appliedProfileSlices).toBe(0);
        expect(result.appliedSaves).toBe(1);
        expect(changedKeys).toContain("quasi_perfect_puzzler_progress_v1");
      } finally {
        window.removeEventListener(ARCADE_PROGRESS_CHANGED_EVENT, onChanged);
      }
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

  describe("older-backup restore preserves nested local progress across all four games", () => {
    it("exports an older backup and monotonically merges it with newer local progress without overwriting nested data", async () => {
      // 1. Seed older progress across all four affected games and export a backup.
      write(quasiPuzzlerSandboxSlice, {
        binomial: { verified: true, bestRamUsed: 6 },
        decidable: { verified: true, bestRamUsed: 3 },
      });
      write(garminBadgesSlice, {
        v: 1,
        badges: { first5k: "2026-10-01", negsplit: "2026-10-02" },
        runs: [
          {
            day: "2026-10-02",
            mode: "training",
            finished: true,
            timeMs: 330_000,
            meters: 5000,
            te: 3.4,
            kudos: 8,
          },
        ],
        streak: { lastDay: "2026-10-02", days: 2 },
        lastDnfDay: "2026-10-01",
      });
      write(garminBestSplitsSlice, {
        fenix: { totalMs: 265_000, splits: [53_000, 47_000, 52_000] },
        instinct: { totalMs: 270_000, splits: [54_000] },
      });
      write(garminRaceBoardsSlice, {
        "saturday5k:any": [
          {
            timeMs: 295_000,
            at: "2026-10-02T09:00:00.000Z",
            seed: 101,
            version: 2,
          },
        ],
      });
      write(trialAndErrorCodexSlice, {
        version: 2,
        discovered: {
          RELIC: {
            r_old: {
              firstSeen: { actId: "act-1", seed: "S-OLD" },
              via: "SHOP",
            },
          },
        },
        unlocks: { VIRTUAL_BIOTECH: 1, GLOBAL_PHARMA: 1 },
        history: [
          {
            actId: "biostat-ops-campaign",
            seed: "S-CONT",
            sponsorId: "VIRTUAL_BIOTECH",
            stake: 1,
            reached: {
              actIndex: 2,
              actTitle: "Phase III",
              blindIndex: 2,
              blindTitle: "NDA",
              round: null,
            },
            bestHand: { handType: "FLUSH", score: 900 },
            result: "WON",
            campaignWon: true,
            continued: true,
            moves: 28,
            endedOn: "2026-10-05",
          },
        ],
      });
      write(studyDirectorCareerSlice, {
        version: 1,
        started: 3,
        finished: 2,
        bestGrade: "C",
        bestStars: 3,
        bests: {
          standard: { grade: "C", stars: 5 },
          easy: { grade: "B", stars: 4 },
        },
        titles: {
          scientist: { title: "The Scientist", count: 1 },
          firefighter: { title: "The Firefighter", count: 2 },
        },
        history: [
          {
            seed: "2026-10-01-old",
            grade: "C",
            stars: 3,
            profile: "firefighter",
            headline: "Older study",
            difficulty: "standard",
          },
        ],
      });

      const olderBackup = await exportArcadeBackup({
        now: new Date("2026-10-05T12:00:00.000Z"),
      });
      const serializedOlder = serializeArcadeBackup(olderBackup);

      // 2. Advance local progress across all six slices.
      write(quasiPuzzlerSandboxSlice, {
        binomial: { verified: true, bestRamUsed: 3 },
        tautology: { verified: true, bestRamUsed: 2 },
      });
      write(garminBadgesSlice, {
        v: 1,
        badges: { first5k: "2026-10-10", sub5: "2026-10-12" },
        runs: [
          {
            day: "2026-10-12",
            mode: "race",
            finished: true,
            timeMs: 285_000,
            meters: 5000,
            te: 4.5,
            kudos: 15,
          },
        ],
        streak: { lastDay: "2026-10-12", days: 5 },
        lastDnfDay: "2026-10-11",
      });
      write(garminBestSplitsSlice, {
        fenix: { totalMs: 245_000, splits: [49_000, 49_500, 48_000, 47_500] },
      });
      write(garminRaceBoardsSlice, {
        "saturday5k:any": [
          {
            timeMs: 278_000,
            at: "2026-10-12T10:00:00.000Z",
            seed: 101,
            version: 2,
          },
        ],
      });
      write(trialAndErrorCodexSlice, {
        version: 2,
        discovered: {
          RELIC: {
            r_new: {
              firstSeen: { actId: "act-2", seed: "S-NEW" },
              via: "PACK",
            },
          },
        },
        unlocks: { VIRTUAL_BIOTECH: 3, ACADEMIC_CONSORTIUM: 2 },
        history: [
          {
            actId: "biostat-ops-campaign",
            seed: "S-CONT",
            sponsorId: "VIRTUAL_BIOTECH",
            stake: 1,
            reached: {
              actIndex: 2,
              actTitle: "Phase III",
              blindIndex: 2,
              blindTitle: "Post-Marketing",
              round: 4,
            },
            bestHand: { handType: "FULL_HOUSE", score: 2400 },
            result: "FAILED",
            campaignWon: true,
            moves: 42,
            endedOn: "2026-10-05",
          },
        ],
      });
      write(studyDirectorCareerSlice, {
        version: 1,
        started: 9,
        finished: 7,
        bestGrade: "A",
        bestStars: 5,
        bests: {
          standard: { grade: "A", stars: 4 },
          hard: { grade: "B", stars: 3 },
        },
        titles: {
          scientist: { title: "The Scientist", count: 4 },
        },
        history: [
          {
            seed: "2026-10-12-new",
            grade: "A",
            stars: 5,
            profile: "scientist",
            headline: "Newer study",
            difficulty: "standard",
          },
        ],
      });

      // 3. Parse, preview, and apply the older backup.
      const parsed = parseArcadeBackup(serializedOlder);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const preview = await previewArcadeBackupRestore(parsed.backup);
      expect(preview.hasChanges).toBe(true);
      expect(preview.profileSliceChanges.map((c) => c.sliceId)).toEqual(
        expect.arrayContaining([
          "quasi-puzzler.sandbox",
          "garmin-watch.badges",
          "garmin-watch.best-splits",
          "garmin-watch.race-boards",
          "trial-and-error.codex",
          "study-director.career",
        ])
      );

      const applied = await applyArcadeBackupRestore(parsed.backup);
      expect(applied.appliedProfileSlices).toBeGreaterThanOrEqual(6);

      // 4. Verify newer local progress was preserved alongside additive backup entries.
      expect(read(quasiPuzzlerSandboxSlice)).toEqual({
        binomial: { verified: true, bestRamUsed: 3 },
        decidable: { verified: true, bestRamUsed: 3 },
        tautology: { verified: true, bestRamUsed: 2 },
      });

      const badges = read(garminBadgesSlice);
      expect(badges.badges).toEqual({
        first5k: "2026-10-01",
        negsplit: "2026-10-02",
        sub5: "2026-10-12",
      });
      expect(badges.runs).toHaveLength(2);
      expect(badges.streak).toEqual({ lastDay: "2026-10-12", days: 5 });
      expect(badges.lastDnfDay).toBe("2026-10-11");

      expect(read(garminBestSplitsSlice)).toEqual({
        fenix: {
          totalMs: 245_000,
          splits: [49_000, 47_000, 48_000, 47_500],
        },
        instinct: { totalMs: 270_000, splits: [54_000] },
      });

      expect(read(garminRaceBoardsSlice)).toEqual({
        "saturday5k:any": [
          {
            timeMs: 278_000,
            at: "2026-10-12T10:00:00.000Z",
            seed: 101,
            version: 2,
          },
          {
            timeMs: 295_000,
            at: "2026-10-02T09:00:00.000Z",
            seed: 101,
            version: 2,
          },
        ],
      });

      const codex = read(trialAndErrorCodexSlice);
      expect(codex?.discovered).toEqual({
        RELIC: {
          r_new: { firstSeen: { actId: "act-2", seed: "S-NEW" }, via: "PACK" },
          r_old: { firstSeen: { actId: "act-1", seed: "S-OLD" }, via: "SHOP" },
        },
      });
      expect(codex?.unlocks).toEqual({
        ACADEMIC_CONSORTIUM: 2,
        GLOBAL_PHARMA: 1,
        VIRTUAL_BIOTECH: 3,
      });
      expect(codex?.history).toHaveLength(1);
      expect(
        (codex?.history as Array<{ moves: number; continued?: boolean }>)[0]
          .moves
      ).toBe(42);
      expect(
        (codex?.history as Array<{ moves: number; continued?: boolean }>)[0]
          .continued
      ).toBeUndefined();

      expect(read(studyDirectorCareerSlice)).toEqual({
        version: 1,
        started: 9,
        finished: 7,
        bestGrade: "A",
        bestStars: 5,
        bests: {
          easy: { grade: "B", stars: 4 },
          hard: { grade: "B", stars: 3 },
          standard: { grade: "A", stars: 5 },
        },
        titles: {
          firefighter: { title: "The Firefighter", count: 2 },
          scientist: { title: "The Scientist", count: 4 },
        },
        history: [
          {
            seed: "2026-10-12-new",
            grade: "A",
            stars: 5,
            profile: "scientist",
            headline: "Newer study",
            difficulty: "standard",
          },
          {
            seed: "2026-10-01-old",
            grade: "C",
            stars: 3,
            profile: "firefighter",
            headline: "Older study",
            difficulty: "standard",
          },
        ],
      });

      // 5. Re-previewing the same older backup is now a no-op (idempotent).
      const secondPreview = await previewArcadeBackupRestore(parsed.backup);
      expect(secondPreview.hasChanges).toBe(false);
    });
  });
});
