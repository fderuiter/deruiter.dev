import { describe, expect, it } from "vitest";
import {
  clinicalChaosEndlessBestSlice,
  forBetterOrBulkBestTimesSlice,
  garminBadgesSlice,
  garminBestSplitsSlice,
  garminRaceBoardsSlice,
  garminTrainingPlanSlice,
  getTrialAndErrorRunSaveSlice,
  laserLoonStarsSlice,
  memeVaultEchoBestSlice,
  memeVaultUnlockedSlice,
  pattyDriveThruWeekBestSlice,
  pattyDriveThruWeekSaveSlice,
  protocolDriftEfficiencyBestsSlice,
  quasiPuzzlerCustomTheoremsSlice,
  quasiPuzzlerSandboxSlice,
  retroLabyrinthProfileSlice,
  retroLabyrinthQuickRunBestSlice,
  retroLabyrinthRunSaveSlice,
  studyDirectorCareerSlice,
  studyDirectorSaveSlice,
  studyDirectorWorldSaveSlice,
  trialAndErrorAct1SaveSlice,
  trialAndErrorAct2SaveSlice,
  trialAndErrorAct3SaveSlice,
  trialAndErrorCampaignSaveSlice,
  trialAndErrorCodexSlice,
  workingWithDuckAccessoriesSlice,
  workingWithDuckBestStarsSlice,
  workingWithDuckEndlessBestSlice,
  workingWithDuckSprintBestsSlice,
  workingWithDuckUnlockedFactsSlice,
} from "@/lib/arcade";

describe("per-game arcade progress slices (ADR 0064)", () => {
  describe("Working With Duck slices", () => {
    it("validates and merges sprint bests and best stars maps while skipping __proto__", () => {
      const payload = JSON.parse('{"sprint1":120,"__proto__":999}');
      expect(workingWithDuckSprintBestsSlice.validate(payload)).toEqual({
        sprint1: 120,
      });
      expect(workingWithDuckSprintBestsSlice.validate("bad")).toBeNull();
      expect(workingWithDuckSprintBestsSlice.validate({ a: NaN })).toBeNull();
      expect(
        workingWithDuckSprintBestsSlice.merge(
          { sprint1: 120, sprint2: 80 },
          { sprint1: 90, sprint2: 140, sprint3: 50 }
        )
      ).toEqual({ sprint1: 120, sprint2: 140, sprint3: 50 });
      expect(workingWithDuckSprintBestsSlice.empty()).toEqual({});

      expect(workingWithDuckBestStarsSlice.validate({ lvl1: 3 })).toEqual({
        lvl1: 3,
      });
      expect(workingWithDuckBestStarsSlice.validate({ lvl1: "3" })).toBeNull();
      expect(
        workingWithDuckBestStarsSlice.merge({ lvl1: 2 }, { lvl1: 3, lvl2: 1 })
      ).toEqual({ lvl1: 3, lvl2: 1 });
      expect(workingWithDuckBestStarsSlice.empty()).toEqual({});
    });

    it("validates and merges endless best score", () => {
      expect(workingWithDuckEndlessBestSlice.validate(42)).toBe(42);
      expect(workingWithDuckEndlessBestSlice.validate(-1)).toBeNull();
      expect(workingWithDuckEndlessBestSlice.validate(Infinity)).toBeNull();
      expect(workingWithDuckEndlessBestSlice.merge(15, 42)).toBe(42);
      expect(workingWithDuckEndlessBestSlice.empty()).toBe(0);
    });

    it("validates and merges unlocked facts as sorted integer sets and accessories as wardrobe records", () => {
      expect(workingWithDuckUnlockedFactsSlice.validate([10, 2, 1])).toEqual([
        10, 2, 1,
      ]);
      expect(
        workingWithDuckUnlockedFactsSlice.validate("not-array")
      ).toBeNull();
      expect(workingWithDuckUnlockedFactsSlice.validate(["f1", 2])).toBeNull();
      expect(workingWithDuckUnlockedFactsSlice.validate([1, 2.5])).toBeNull();
      expect(
        workingWithDuckUnlockedFactsSlice.merge([10, 2], [3, 2, 1])
      ).toEqual([1, 2, 3, 10]);
      expect(workingWithDuckUnlockedFactsSlice.empty()).toEqual([]);

      expect(
        workingWithDuckAccessoriesSlice.validate({
          unlocked: ["none", "bucket-hat"],
          equipped: "bucket-hat",
        })
      ).toEqual({
        unlocked: ["none", "bucket-hat"],
        equipped: "bucket-hat",
      });
      expect(workingWithDuckAccessoriesSlice.validate(["hat"])).toBeNull();
      expect(
        workingWithDuckAccessoriesSlice.validate({
          unlocked: [null],
          equipped: "none",
        })
      ).toBeNull();
      expect(
        workingWithDuckAccessoriesSlice.validate({
          unlocked: ["none"],
          equipped: 42,
        })
      ).toBeNull();
      expect(
        workingWithDuckAccessoriesSlice.merge(
          { unlocked: ["none", "bowtie"], equipped: "bowtie" },
          { unlocked: ["none", "bucket-hat"], equipped: "bucket-hat" }
        )
      ).toEqual({
        unlocked: ["bowtie", "bucket-hat", "none"],
        equipped: "bowtie",
      });
      expect(
        workingWithDuckAccessoriesSlice.merge(
          { unlocked: [], equipped: "none" },
          { unlocked: ["none", "bucket-hat"], equipped: "bucket-hat" }
        )
      ).toEqual({
        unlocked: ["bucket-hat", "none"],
        equipped: "bucket-hat",
      });
      expect(
        workingWithDuckAccessoriesSlice.merge(
          { unlocked: ["none"], equipped: "witch-hat" },
          { unlocked: ["none"], equipped: "none" }
        )
      ).toEqual({
        unlocked: ["none"],
        equipped: "witch-hat",
      });
      expect(workingWithDuckAccessoriesSlice.empty()).toEqual({
        unlocked: [],
        equipped: "none",
      });
    });
  });

  describe("Laser Loon and Quasi-Perfect Puzzler slices", () => {
    it("validates and merges Laser Loon act stars with max stars and min bestSeconds", () => {
      const actPayload = JSON.parse(
        '{"1":{"stars":2,"bestSeconds":45},"__proto__":{"stars":3,"bestSeconds":1}}'
      );
      expect(laserLoonStarsSlice.validate(actPayload)).toEqual({
        "1": { stars: 2, bestSeconds: 45 },
      });
      expect(laserLoonStarsSlice.validate([1, 2])).toBeNull();
      expect(laserLoonStarsSlice.validate({ "1": 2 })).toBeNull();
      expect(
        laserLoonStarsSlice.validate({ "1": { stars: 4, bestSeconds: 30 } })
      ).toBeNull();
      expect(
        laserLoonStarsSlice.validate({ "1": { stars: 2, bestSeconds: -5 } })
      ).toBeNull();
      expect(
        laserLoonStarsSlice.merge(
          {
            "1": { stars: 3, bestSeconds: 60 },
            "2": { stars: 1, bestSeconds: 40 },
          },
          {
            "1": { stars: 2, bestSeconds: 42 },
            "2": { stars: 3, bestSeconds: 55 },
            "3": { stars: 2, bestSeconds: 38 },
          }
        )
      ).toEqual({
        "1": { stars: 3, bestSeconds: 42 },
        "2": { stars: 3, bestSeconds: 40 },
        "3": { stars: 2, bestSeconds: 38 },
      });
      expect(laserLoonStarsSlice.empty()).toEqual({});
    });

    it("validates and merges Quasi-Perfect Puzzler sandbox and custom theorems", () => {
      expect(quasiPuzzlerSandboxSlice.validate({ nodes: 4 })).toEqual({
        nodes: 4,
      });
      expect(quasiPuzzlerSandboxSlice.validate(null)).toBeNull();
      expect(quasiPuzzlerSandboxSlice.merge({ a: 1 }, { b: 2 })).toEqual({
        a: 1,
        b: 2,
      });
      expect(quasiPuzzlerSandboxSlice.empty()).toEqual({});

      expect(quasiPuzzlerCustomTheoremsSlice.validate([{ id: "t1" }])).toEqual([
        { id: "t1" },
      ]);
      expect(quasiPuzzlerCustomTheoremsSlice.validate({})).toBeNull();
      expect(
        quasiPuzzlerCustomTheoremsSlice.merge(
          [{ id: "t1", name: "old" }, "raw-note"],
          [
            { id: "t1", name: "new" },
            { id: "t2", name: "second" },
          ]
        )
      ).toEqual([
        { id: "t1", name: "new" },
        { id: "t2", name: "second" },
        "raw-note",
      ]);
      expect(quasiPuzzlerCustomTheoremsSlice.empty()).toEqual([]);
    });
  });

  describe("Garmin Watch and Clinical Trial Chaos slices", () => {
    it("validates and merges Garmin Watch plan, badges, splits, and race boards", () => {
      const planA = { week: 1 };
      const planB = { week: 2 };
      expect(garminTrainingPlanSlice.validate(planA)).toEqual(planA);
      expect(garminTrainingPlanSlice.validate(42)).toBeNull();
      expect(garminTrainingPlanSlice.merge(planA, planB)).toEqual(planA);
      expect(garminTrainingPlanSlice.empty()).toBeNull();

      for (const slice of [
        garminBadgesSlice,
        garminBestSplitsSlice,
        garminRaceBoardsSlice,
      ]) {
        expect(slice.validate({ fenix: 1 })).toEqual({ fenix: 1 });
        expect(slice.validate([])).toBeNull();
        expect(slice.merge({ a: 1 }, { b: 2 })).toEqual({ a: 1, b: 2 });
        expect(slice.empty()).toEqual({});
      }
    });

    it("validates and merges Clinical Trial Chaos endless best by highest score", () => {
      expect(clinicalChaosEndlessBestSlice.validate({ score: 500 })).toEqual({
        score: 500,
      });
      expect(clinicalChaosEndlessBestSlice.validate("bad")).toBeNull();
      expect(clinicalChaosEndlessBestSlice.merge(null, { score: 100 })).toEqual(
        { score: 100 }
      );
      expect(clinicalChaosEndlessBestSlice.merge({ score: 100 }, null)).toEqual(
        { score: 100 }
      );
      expect(
        clinicalChaosEndlessBestSlice.merge({ score: 250 }, { score: 100 })
      ).toEqual({ score: 250 });
      expect(
        clinicalChaosEndlessBestSlice.merge({ score: 100 }, { score: 250 })
      ).toEqual({ score: 250 });
      expect(
        clinicalChaosEndlessBestSlice.merge({ note: "no-score" }, { score: 5 })
      ).toEqual({ score: 5 });
      expect(
        clinicalChaosEndlessBestSlice.merge({ score: 5 }, { note: "no-score" })
      ).toEqual({ score: 5 });
      expect(clinicalChaosEndlessBestSlice.empty()).toBeNull();
    });
  });

  describe("Trial & Error and Study Director slices", () => {
    it("resolves registered and custom Trial & Error run-save slices and validates codex", () => {
      expect(getTrialAndErrorRunSaveSlice("act-1-phase-1")).toBe(
        trialAndErrorAct1SaveSlice
      );
      expect(getTrialAndErrorRunSaveSlice("act-2-phase-2")).toBe(
        trialAndErrorAct2SaveSlice
      );
      expect(getTrialAndErrorRunSaveSlice("act-3-phase-3")).toBe(
        trialAndErrorAct3SaveSlice
      );
      expect(getTrialAndErrorRunSaveSlice("biostat-ops-campaign")).toBe(
        trialAndErrorCampaignSaveSlice
      );

      const customSlice = getTrialAndErrorRunSaveSlice("custom-act-99");
      expect(getTrialAndErrorRunSaveSlice("custom-act-99")).toBe(customSlice);
      expect(customSlice.key).toBe("te:run-save:custom-act-99");
      const validRun = {
        version: 1,
        actId: "custom-act-99",
        seed: "SEED",
        actions: [],
      };
      expect(customSlice.validate(validRun)).toEqual(validRun);
      expect(customSlice.validate({ version: 0 })).toBeNull();
      expect(customSlice.merge(validRun, null)).toEqual(validRun);
      expect(customSlice.empty()).toBeNull();

      const codexA = { version: 1, runs: 2 };
      const codexB = { version: 1, runs: 5, extra: true };
      expect(trialAndErrorCodexSlice.validate(codexA)).toEqual(codexA);
      expect(trialAndErrorCodexSlice.validate({ version: 0 })).toBeNull();
      expect(trialAndErrorCodexSlice.merge(null, codexB)).toEqual(codexB);
      expect(trialAndErrorCodexSlice.merge(codexA, null)).toEqual(codexA);
      expect(trialAndErrorCodexSlice.merge(codexA, codexB)).toEqual({
        version: 1,
        runs: 5,
        extra: true,
      });
      expect(trialAndErrorCodexSlice.empty()).toBeNull();
    });

    it("validates and merges Study Director save, career, and world-save slices", () => {
      const save = {
        version: 1,
        seed: "sd-1",
        day: 3,
        team: [],
        sites: [],
        log: [],
        handled: [],
      };
      expect(studyDirectorSaveSlice.validate(save)).toEqual(save);
      expect(studyDirectorSaveSlice.validate({ version: 2 })).toBeNull();
      expect(studyDirectorSaveSlice.merge(save, null)).toEqual(save);
      expect(studyDirectorSaveSlice.empty()).toBeNull();

      const careerA = { version: 1, started: 4, finished: 2, bestStars: 3 };
      const careerB = { version: 1, started: 2, finished: 5 };
      expect(studyDirectorCareerSlice.validate(careerA)).toEqual(careerA);
      expect(studyDirectorCareerSlice.validate({ version: 1 })).toBeNull();
      expect(studyDirectorCareerSlice.merge(null, careerB)).toEqual(careerB);
      expect(studyDirectorCareerSlice.merge(careerA, null)).toEqual(careerA);
      expect(studyDirectorCareerSlice.merge(careerA, careerB)).toEqual({
        version: 1,
        started: 4,
        finished: 5,
        bestStars: 3,
      });
      expect(studyDirectorCareerSlice.empty()).toBeNull();

      const world = { version: 1, region: "EU" };
      expect(studyDirectorWorldSaveSlice.validate(world)).toEqual(world);
      expect(studyDirectorWorldSaveSlice.validate("invalid")).toBeNull();
      expect(studyDirectorWorldSaveSlice.merge(world, null)).toEqual(world);
      expect(studyDirectorWorldSaveSlice.empty()).toBeNull();
    });
  });

  describe("Patty's Drive-Thru, For Better or Bulk, Retro Labyrinth, Meme Vault, and Protocol Drift slices", () => {
    it("validates and merges Patty's Drive-Thru week save and week best", () => {
      const week = { version: 1, seed: "s", days: [{ day: "mon" }] };
      expect(pattyDriveThruWeekSaveSlice.validate(week)).toEqual(week);
      expect(
        pattyDriveThruWeekSaveSlice.validate({
          version: 1,
          seed: "",
          days: [],
        })
      ).toBeNull();
      expect(pattyDriveThruWeekSaveSlice.merge(week, null)).toEqual(week);
      expect(pattyDriveThruWeekSaveSlice.empty()).toBeNull();

      expect(pattyDriveThruWeekBestSlice.validate(400)).toBe(400);
      expect(pattyDriveThruWeekBestSlice.validate(-5)).toBeNull();
      expect(pattyDriveThruWeekBestSlice.merge(null, 200)).toBe(200);
      expect(pattyDriveThruWeekBestSlice.merge(200, null)).toBe(200);
      expect(pattyDriveThruWeekBestSlice.merge(200, 350)).toBe(350);
      expect(pattyDriveThruWeekBestSlice.empty()).toBeNull();
    });

    it("validates and merges For Better or Bulk best times using min", () => {
      expect(forBetterOrBulkBestTimesSlice.validate({ lv1: 12.5 })).toEqual({
        lv1: 12.5,
      });
      expect(forBetterOrBulkBestTimesSlice.validate("bad")).toBeNull();
      expect(
        forBetterOrBulkBestTimesSlice.merge(
          { lv1: 20, lv2: 15 },
          { lv1: 12, lv2: 18, lv3: 9 }
        )
      ).toEqual({ lv1: 12, lv2: 15, lv3: 9 });
      expect(forBetterOrBulkBestTimesSlice.empty()).toEqual({});
    });

    it("validates and merges Retro Labyrinth profile, quick run best, and run save optional fields", () => {
      const profile = { crypto: 50 };
      expect(retroLabyrinthProfileSlice.validate(profile)).toEqual(profile);
      expect(retroLabyrinthProfileSlice.validate("bad")).toBeNull();
      expect(retroLabyrinthProfileSlice.merge(profile, { crypto: 99 })).toEqual(
        profile
      );
      expect(retroLabyrinthProfileSlice.empty()).toBeNull();

      expect(retroLabyrinthQuickRunBestSlice.validate(900)).toBe(900);
      expect(retroLabyrinthQuickRunBestSlice.validate(-1)).toBeNull();
      expect(retroLabyrinthQuickRunBestSlice.merge(400, 900)).toBe(900);
      expect(retroLabyrinthQuickRunBestSlice.empty()).toBe(0);

      const baseRun = {
        version: 1,
        seed: "RUN-1",
        route: [0, 1, 2],
        roomIndex: 1,
        hp: 80,
        maxHp: 100,
        ram: 40,
        maxRam: 100,
        crypto: 5,
        ammo: { gun: 10 },
        loadout: { bonusWeapons: ["w1"], passives: ["p1"] },
        classId: "hacker",
        activeWeaponId: "gun",
        firmware: {
          maxRamTier: 1,
          scanSpeedTier: 0,
          exploitRadiusTier: 0,
          startChipsTier: 0,
        },
        score: 100,
        elapsedMs: 5000,
        runLength: 5,
        runDamage: 20,
        runMode: "quick",
        rngState: 12345,
      };
      expect(retroLabyrinthRunSaveSlice.validate(baseRun)).toEqual(baseRun);
      expect(
        retroLabyrinthRunSaveSlice.validate({
          ...baseRun,
          runMode: "full",
        })
      ).toEqual({ ...baseRun, runMode: "full" });
      expect(
        retroLabyrinthRunSaveSlice.validate({
          ...baseRun,
          runMode: "invalid",
        })
      ).toBeNull();
      expect(
        retroLabyrinthRunSaveSlice.validate({
          ...baseRun,
          runLength: 1,
        })
      ).toBeNull();
      expect(retroLabyrinthRunSaveSlice.merge(baseRun, null)).toEqual(baseRun);
      expect(retroLabyrinthRunSaveSlice.empty()).toBeNull();
    });

    it("validates and merges Meme Vault and Protocol Drift slices", () => {
      expect(memeVaultUnlockedSlice.validate(true)).toBe(true);
      expect(memeVaultUnlockedSlice.validate("yes")).toBeNull();
      expect(memeVaultUnlockedSlice.merge(false, true)).toBe(true);
      expect(memeVaultUnlockedSlice.merge(false, false)).toBe(false);
      expect(memeVaultUnlockedSlice.empty()).toBe(false);

      expect(memeVaultEchoBestSlice.validate(7)).toBe(7);
      expect(memeVaultEchoBestSlice.validate(1.5)).toBeNull();
      expect(memeVaultEchoBestSlice.merge(3, 7)).toBe(7);
      expect(memeVaultEchoBestSlice.empty()).toBe(0);

      expect(protocolDriftEfficiencyBestsSlice.validate({ s1: 92 })).toEqual({
        s1: 92,
      });
      expect(protocolDriftEfficiencyBestsSlice.validate(null)).toBeNull();
      expect(
        protocolDriftEfficiencyBestsSlice.merge({ s1: 80 }, { s1: 95, s2: 70 })
      ).toEqual({ s1: 80, s2: 70 });
      expect(
        protocolDriftEfficiencyBestsSlice.merge({ s1: 80 }, { s1: 65, s2: 70 })
      ).toEqual({ s1: 65, s2: 70 });
      expect(protocolDriftEfficiencyBestsSlice.empty()).toEqual({});
    });
  });
});
