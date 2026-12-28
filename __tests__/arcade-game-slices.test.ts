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

  describe("domain-aware monotonic joins for nested profile slices", () => {
    it("merges Quasi-Perfect Puzzler sandbox proofs by verified OR and min bestRamUsed with join laws and prototype safety", () => {
      const a = {
        binomial: { verified: true, bestRamUsed: 3 },
        tautology: { verified: false, bestRamUsed: 6 },
      };
      const b = {
        binomial: { verified: true, bestRamUsed: 5 },
        tautology: { verified: true, bestRamUsed: 4 },
        decidable: { verified: true, bestRamUsed: 2 },
      };
      const c = {
        binomial: { verified: true, bestRamUsed: 2 },
        decidable: { verified: true, bestRamUsed: 3 },
      };

      const ab = quasiPuzzlerSandboxSlice.merge(a, b);
      expect(ab).toEqual({
        binomial: { verified: true, bestRamUsed: 3 },
        tautology: { verified: true, bestRamUsed: 4 },
        decidable: { verified: true, bestRamUsed: 2 },
      });

      // Commutativity, associativity, idempotency, empty handling
      expect(quasiPuzzlerSandboxSlice.merge(b, a)).toEqual(ab);
      expect(
        quasiPuzzlerSandboxSlice.merge(quasiPuzzlerSandboxSlice.merge(a, b), c)
      ).toEqual(
        quasiPuzzlerSandboxSlice.merge(a, quasiPuzzlerSandboxSlice.merge(b, c))
      );
      expect(quasiPuzzlerSandboxSlice.merge(a, a)).toEqual(a);
      expect(quasiPuzzlerSandboxSlice.merge(ab, ab)).toEqual(ab);
      expect(quasiPuzzlerSandboxSlice.merge({}, a)).toEqual(a);
      expect(quasiPuzzlerSandboxSlice.merge(a, {})).toEqual(a);

      // Prototype pollution safety
      const untrusted = JSON.parse(
        '{"__proto__":{"verified":true,"bestRamUsed":1},"constructor":{"verified":true,"bestRamUsed":1},"prototype":{"verified":true,"bestRamUsed":1},"binomial":{"verified":true,"bestRamUsed":4}}'
      );
      const safe = quasiPuzzlerSandboxSlice.merge(a, untrusted);
      expect(Object.prototype.hasOwnProperty.call(safe, "__proto__")).toBe(
        false
      );
      expect(Object.prototype.hasOwnProperty.call(safe, "constructor")).toBe(
        false
      );
      expect(Object.prototype.hasOwnProperty.call(safe, "prototype")).toBe(
        false
      );
      expect(safe.binomial).toEqual({ verified: true, bestRamUsed: 3 });
    });

    it("merges Garmin badges with earliest badge day, capped deduplicated runs, latest lastDnfDay, and streak join", () => {
      const makeRun = (day: string, timeMs: number) => ({
        day,
        mode: "race",
        finished: true,
        timeMs,
        meters: 5000,
        te: 4.1,
        kudos: 12,
      });

      const local = {
        v: 1,
        badges: {
          first5k: "2026-10-05",
          sub5: "2026-10-12",
        },
        runs: [makeRun("2026-10-12", 290_000), makeRun("2026-10-05", 315_000)],
        streak: { lastDay: "2026-10-12", days: 4 },
        lastDnfDay: "2026-10-11",
      };
      const olderBackup = {
        v: 1,
        badges: {
          first5k: "2026-10-01",
          negsplit: "2026-10-03",
        },
        runs: [makeRun("2026-10-05", 315_000), makeRun("2026-10-01", 340_000)],
        streak: { lastDay: "2026-10-03", days: 7 },
        lastDnfDay: "2026-10-02",
      };
      const tieStreak = {
        v: 1,
        badges: {
          sub5: "2026-10-10",
        },
        runs: [makeRun("2026-10-13", 285_000)],
        streak: { lastDay: "2026-10-12", days: 6 },
        lastDnfDay: null,
      };

      const merged = garminBadgesSlice.merge(local, olderBackup);
      expect(merged.badges).toEqual({
        first5k: "2026-10-01",
        negsplit: "2026-10-03",
        sub5: "2026-10-12",
      });
      expect(merged.runs).toEqual([
        makeRun("2026-10-12", 290_000),
        makeRun("2026-10-05", 315_000),
        makeRun("2026-10-01", 340_000),
      ]);
      expect(merged.streak).toEqual({ lastDay: "2026-10-12", days: 4 });
      expect(merged.lastDnfDay).toBe("2026-10-11");

      // Streak tie preserves max days
      const mergedWithTie = garminBadgesSlice.merge(merged, tieStreak);
      expect(mergedWithTie.streak).toEqual({ lastDay: "2026-10-12", days: 6 });

      // Runs cap at 20 newest entries
      const manyA = {
        v: 1,
        runs: Array.from({ length: 15 }, (_, i) =>
          makeRun(`2026-10-${String(i + 1).padStart(2, "0")}`, 300_000 + i)
        ),
        badges: {},
        streak: { lastDay: null, days: 0 },
        lastDnfDay: null,
      };
      const manyB = {
        v: 1,
        runs: Array.from({ length: 15 }, (_, i) =>
          makeRun(`2026-10-${String(i + 10).padStart(2, "0")}`, 300_000 + i + 9)
        ),
        badges: {},
        streak: { lastDay: null, days: 0 },
        lastDnfDay: null,
      };
      const capped = garminBadgesSlice.merge(manyA, manyB);
      expect(capped.runs).toHaveLength(20);
      expect((capped.runs as Array<{ day: string }>)[0].day).toBe("2026-10-24");
      expect((capped.runs as Array<{ day: string }>)[19].day).toBe(
        "2026-10-05"
      );

      // Commutativity, associativity, idempotency, empty handling
      expect(garminBadgesSlice.merge(olderBackup, local)).toEqual(merged);
      expect(
        garminBadgesSlice.merge(
          garminBadgesSlice.merge(local, olderBackup),
          tieStreak
        )
      ).toEqual(
        garminBadgesSlice.merge(
          local,
          garminBadgesSlice.merge(olderBackup, tieStreak)
        )
      );
      expect(garminBadgesSlice.merge(local, local)).toEqual(local);
      expect(garminBadgesSlice.merge(merged, merged)).toEqual(merged);
      expect(garminBadgesSlice.merge({}, local)).toEqual(local);
      expect(garminBadgesSlice.merge(local, {})).toEqual(local);

      // Prototype pollution safety
      const untrusted = JSON.parse(
        '{"__proto__":{"polluted":true},"constructor":1,"prototype":2,"v":1,"badges":{"__proto__":"2020-01-01","constructor":"2020-01-01","first5k":"2026-09-01"}}'
      );
      const safe = garminBadgesSlice.merge(local, untrusted);
      expect(Object.prototype.hasOwnProperty.call(safe, "__proto__")).toBe(
        false
      );
      expect(Object.prototype.hasOwnProperty.call(safe, "constructor")).toBe(
        false
      );
      expect(Object.prototype.hasOwnProperty.call(safe, "prototype")).toBe(
        false
      );
      expect(
        Object.prototype.hasOwnProperty.call(
          safe.badges as Record<string, unknown>,
          "__proto__"
        )
      ).toBe(false);
      expect((safe.badges as Record<string, unknown>).first5k).toBe(
        "2026-09-01"
      );
    });

    it("merges Garmin best splits per device with min positive totalMs and element-wise min splits up to 5 laps", () => {
      const a = {
        fenix: { totalMs: 245_000, splits: [50_000, 48_000, 49_000] },
        forerunner: { splits: [55_000, 54_000] },
      };
      const b = {
        fenix: {
          totalMs: 252_000,
          splits: [49_000, 50_000, 47_500, 48_500, 46_000, 45_000],
        },
        instinct: { totalMs: 260_000, splits: [52_000] },
      };
      const c = {
        fenix: { totalMs: 240_000, splits: [51_000, 47_000] },
      };

      const ab = garminBestSplitsSlice.merge(a, b);
      expect(ab).toEqual({
        fenix: {
          totalMs: 245_000,
          splits: [49_000, 48_000, 47_500, 48_500, 46_000],
        },
        forerunner: { splits: [55_000, 54_000] },
        instinct: { totalMs: 260_000, splits: [52_000] },
      });

      // Non-positive values ignored
      expect(
        garminBestSplitsSlice.merge(
          { fenix: { totalMs: -10, splits: [50_000, 0, 40_000] } },
          { fenix: { totalMs: 250_000, splits: [51_000, 49_000] } }
        )
      ).toEqual({
        fenix: { totalMs: 250_000, splits: [50_000, 49_000] },
      });

      // Commutativity, associativity, idempotency, empty handling
      expect(garminBestSplitsSlice.merge(b, a)).toEqual(ab);
      expect(
        garminBestSplitsSlice.merge(garminBestSplitsSlice.merge(a, b), c)
      ).toEqual(
        garminBestSplitsSlice.merge(a, garminBestSplitsSlice.merge(b, c))
      );
      expect(garminBestSplitsSlice.merge(a, a)).toEqual(a);
      expect(garminBestSplitsSlice.merge(ab, ab)).toEqual(ab);
      expect(garminBestSplitsSlice.merge({}, a)).toEqual(a);
      expect(garminBestSplitsSlice.merge(a, {})).toEqual(a);

      // Prototype pollution safety
      const untrusted = JSON.parse(
        '{"__proto__":{"totalMs":1,"splits":[1]},"constructor":{"totalMs":1,"splits":[1]},"prototype":{"totalMs":1,"splits":[1]},"fenix":{"totalMs":244000,"splits":[49500]}}'
      );
      const safe = garminBestSplitsSlice.merge(a, untrusted);
      expect(Object.prototype.hasOwnProperty.call(safe, "__proto__")).toBe(
        false
      );
      expect(Object.prototype.hasOwnProperty.call(safe, "constructor")).toBe(
        false
      );
      expect(Object.prototype.hasOwnProperty.call(safe, "prototype")).toBe(
        false
      );
      expect(safe.fenix).toEqual({
        totalMs: 244_000,
        splits: [49_500, 48_000, 49_000],
      });
    });

    it("merges Garmin race boards by deduplicating (seed, version, timeMs, at), sorting fastest-first, and keeping top 5 per group", () => {
      const e = (timeMs: number, at: string, seed = 101, version = 2) => ({
        timeMs,
        at,
        seed,
        version,
      });

      const a = {
        "saturday5k:any": [
          e(280_000, "2026-10-02T10:00:00.000Z"),
          e(295_000, "2026-10-02T11:00:00.000Z"),
          e(310_000, "2026-10-02T12:00:00.000Z"),
        ],
      };
      const b = {
        "saturday5k:any": [
          e(280_000, "2026-10-02T10:00:00.000Z"), // duplicate
          e(275_000, "2026-10-01T09:00:00.000Z"),
          e(285_000, "2026-10-01T10:00:00.000Z"),
          e(290_000, "2026-10-01T11:00:00.000Z"),
          e(305_000, "2026-10-01T12:00:00.000Z"),
          e(260_000, "2026-09-01T12:00:00.000Z", 202, 2), // separate seed group
        ],
      };
      const c = {
        "saturday5k:any": [
          e(270_000, "2026-10-03T10:00:00.000Z"),
          e(320_000, "2026-10-03T11:00:00.000Z"),
        ],
      };

      const ab = garminRaceBoardsSlice.merge(a, b);
      expect(ab["saturday5k:any"]).toEqual([
        e(275_000, "2026-10-01T09:00:00.000Z"),
        e(280_000, "2026-10-02T10:00:00.000Z"),
        e(285_000, "2026-10-01T10:00:00.000Z"),
        e(290_000, "2026-10-01T11:00:00.000Z"),
        e(295_000, "2026-10-02T11:00:00.000Z"),
        e(260_000, "2026-09-01T12:00:00.000Z", 202, 2),
      ]);

      // Commutativity, associativity, idempotency, empty handling
      expect(garminRaceBoardsSlice.merge(b, a)).toEqual(ab);
      expect(
        garminRaceBoardsSlice.merge(garminRaceBoardsSlice.merge(a, b), c)
      ).toEqual(
        garminRaceBoardsSlice.merge(a, garminRaceBoardsSlice.merge(b, c))
      );
      expect(garminRaceBoardsSlice.merge(a, a)).toEqual(a);
      expect(garminRaceBoardsSlice.merge(ab, ab)).toEqual(ab);
      expect(garminRaceBoardsSlice.merge({}, a)).toEqual(a);
      expect(garminRaceBoardsSlice.merge(a, {})).toEqual(a);

      // Prototype pollution safety
      const untrusted = JSON.parse(
        '{"__proto__":[],"constructor":[],"prototype":[],"saturday5k:any":[{"timeMs":279000,"at":"2026-10-02T09:00:00.000Z","seed":101,"version":2}]}'
      );
      const safe = garminRaceBoardsSlice.merge(a, untrusted);
      expect(Object.prototype.hasOwnProperty.call(safe, "__proto__")).toBe(
        false
      );
      expect(Object.prototype.hasOwnProperty.call(safe, "constructor")).toBe(
        false
      );
      expect(Object.prototype.hasOwnProperty.call(safe, "prototype")).toBe(
        false
      );
      expect(
        (safe["saturday5k:any"] as Array<{ timeMs: number }>)[0].timeMs
      ).toBe(279_000);
    });

    it("merges Trial & Error Codex by higher version, unioned discoveries, max unlocks, and finished-over-continued history capped at 10", () => {
      const makeHistory = (
        seed: string,
        endedOn: string,
        overrides: Record<string, unknown> = {}
      ) => ({
        actId: "biostat-ops-campaign",
        seed,
        sponsorId: "VIRTUAL_BIOTECH",
        stake: 1,
        reached: {
          actIndex: 2,
          actTitle: "Phase III",
          blindIndex: 2,
          blindTitle: "FDA Panel",
          round: null,
        },
        bestHand: { handType: "FLUSH", score: 1200 },
        result: "WON",
        campaignWon: true,
        moves: 30,
        endedOn,
        ...overrides,
      });

      const local = {
        version: 2,
        discovered: {
          RELIC: {
            r_local: { firstSeen: { actId: "act-1", seed: "S1" }, via: "SHOP" },
          },
          SPONSOR: {
            VIRTUAL_BIOTECH: {
              firstSeen: { actId: "act-1", seed: "S1" },
              via: "SPONSOR",
            },
          },
        },
        unlocks: { VIRTUAL_BIOTECH: 3, ACADEMIC_CONSORTIUM: 2 },
        history: [
          makeHistory("RUN-CONT", "2026-11-10", {
            moves: 45,
            result: "FAILED",
            campaignWon: true,
          }),
          makeHistory("RUN-LOCAL", "2026-11-09"),
        ],
      };

      const olderBackup = {
        version: 1,
        discovered: {
          RELIC: {
            r_backup: {
              firstSeen: { actId: "act-1", seed: "S0" },
              via: "PACK",
            },
          },
          BOSS: {
            b_audit: {
              firstSeen: { actId: "act-1", seed: "S0" },
              via: "BOSS",
            },
          },
        },
        unlocks: { VIRTUAL_BIOTECH: 1, GLOBAL_PHARMA: 1 },
        history: [
          makeHistory("RUN-CONT", "2026-11-10", {
            moves: 30,
            result: "WON",
            campaignWon: true,
            continued: true,
          }),
          makeHistory("RUN-OLD", "2026-11-01"),
        ],
      };

      const third = {
        version: 2,
        discovered: {
          RELIC: {
            r_third: {
              firstSeen: { actId: "act-2", seed: "S3" },
              via: "REWARD",
            },
          },
        },
        unlocks: { VIRTUAL_BIOTECH: 4 },
        history: [makeHistory("RUN-THIRD", "2026-11-12")],
      };

      const merged = trialAndErrorCodexSlice.merge(local, olderBackup);
      expect(merged).not.toBeNull();
      expect(merged?.version).toBe(2);
      expect(merged?.discovered).toEqual({
        BOSS: {
          b_audit: { firstSeen: { actId: "act-1", seed: "S0" }, via: "BOSS" },
        },
        RELIC: {
          r_backup: { firstSeen: { actId: "act-1", seed: "S0" }, via: "PACK" },
          r_local: { firstSeen: { actId: "act-1", seed: "S1" }, via: "SHOP" },
        },
        SPONSOR: {
          VIRTUAL_BIOTECH: {
            firstSeen: { actId: "act-1", seed: "S1" },
            via: "SPONSOR",
          },
        },
      });
      expect(merged?.unlocks).toEqual({
        ACADEMIC_CONSORTIUM: 2,
        GLOBAL_PHARMA: 1,
        VIRTUAL_BIOTECH: 3,
      });
      // Finished RUN-CONT supersedes continued: true RUN-CONT
      expect(merged?.history).toEqual([
        makeHistory("RUN-CONT", "2026-11-10", {
          moves: 45,
          result: "FAILED",
          campaignWon: true,
        }),
        makeHistory("RUN-LOCAL", "2026-11-09"),
        makeHistory("RUN-OLD", "2026-11-01"),
      ]);

      // History capped at 10 runs
      const tenA = {
        version: 2,
        history: Array.from({ length: 8 }, (_, i) =>
          makeHistory(`A-${i}`, `2026-11-${String(i + 1).padStart(2, "0")}`)
        ),
      };
      const tenB = {
        version: 2,
        history: Array.from({ length: 8 }, (_, i) =>
          makeHistory(`B-${i}`, `2026-11-${String(i + 10).padStart(2, "0")}`)
        ),
      };
      const capped = trialAndErrorCodexSlice.merge(tenA, tenB);
      expect(capped?.history).toHaveLength(10);
      expect((capped?.history as Array<{ endedOn: string }>)[0].endedOn).toBe(
        "2026-11-17"
      );

      // Commutativity, associativity, idempotency, null handling
      expect(trialAndErrorCodexSlice.merge(olderBackup, local)).toEqual(merged);
      expect(
        trialAndErrorCodexSlice.merge(
          trialAndErrorCodexSlice.merge(local, olderBackup),
          third
        )
      ).toEqual(
        trialAndErrorCodexSlice.merge(
          local,
          trialAndErrorCodexSlice.merge(olderBackup, third)
        )
      );
      expect(trialAndErrorCodexSlice.merge(local, local)).toEqual(local);
      expect(trialAndErrorCodexSlice.merge(merged, merged)).toEqual(merged);
      expect(trialAndErrorCodexSlice.merge(null, null)).toBeNull();
      expect(trialAndErrorCodexSlice.merge(null, local)).toEqual(local);
      expect(trialAndErrorCodexSlice.merge(local, null)).toEqual(local);

      // Prototype pollution safety
      const untrusted = JSON.parse(
        '{"version":2,"__proto__":{"x":1},"constructor":1,"prototype":1,"discovered":{"__proto__":{"bad":1},"RELIC":{"__proto__":{"bad":1}}},"unlocks":{"__proto__":99,"constructor":99,"prototype":99,"VIRTUAL_BIOTECH":5}}'
      );
      const safe = trialAndErrorCodexSlice.merge(local, untrusted);
      expect(
        Object.prototype.hasOwnProperty.call(safe ?? {}, "__proto__")
      ).toBe(false);
      expect(
        Object.prototype.hasOwnProperty.call(
          (safe?.unlocks as Record<string, unknown>) ?? {},
          "__proto__"
        )
      ).toBe(false);
      expect((safe?.unlocks as Record<string, unknown>).VIRTUAL_BIOTECH).toBe(
        5
      );
    });

    it("merges Study Director career with grade ordering, per-difficulty bests, profile title counts, and deduplicated history capped at 12", () => {
      const makeCareerRun = (
        seed: string,
        grade: "F" | "D" | "C" | "B" | "A",
        stars: number
      ) => ({
        seed,
        grade,
        stars,
        profile: "scientist",
        headline: `Headline ${seed}`,
        difficulty: "standard",
      });

      const local = {
        version: 1,
        started: 8,
        finished: 6,
        bestGrade: "A",
        bestStars: 5,
        bests: {
          standard: { grade: "A", stars: 4 },
          hard: { grade: "B", stars: 3 },
        },
        titles: {
          scientist: { title: "The Scientist", count: 4 },
          operator: { title: "The Operator", count: 2 },
        },
        history: [
          makeCareerRun("2026-11-10-s1", "A", 5),
          makeCareerRun("2026-11-05-s2", "B", 3),
        ],
      };

      const olderBackup = {
        version: 1,
        started: 5,
        finished: 4,
        bestGrade: "C",
        bestStars: 3,
        bests: {
          standard: { grade: "B", stars: 5 },
          easy: { grade: "A", stars: 5 },
        },
        titles: {
          scientist: { title: "The Scientist", count: 2 },
          firefighter: { title: "The Firefighter", count: 3 },
        },
        history: [
          makeCareerRun("2026-11-05-s2", "B", 3),
          makeCareerRun("2026-11-01-s3", "C", 2),
        ],
      };

      const third = {
        version: 1,
        started: 10,
        finished: 7,
        bestGrade: "B",
        bestStars: 4,
        bests: {
          hard: { grade: "A", stars: 2 },
        },
        titles: {
          operator: { title: "The Operator", count: 5 },
        },
        history: [makeCareerRun("2026-11-12-s4", "A", 4)],
      };

      const merged = studyDirectorCareerSlice.merge(local, olderBackup);
      expect(merged).toEqual({
        version: 1,
        started: 8,
        finished: 6,
        bestGrade: "A",
        bestStars: 5,
        bests: {
          easy: { grade: "A", stars: 5 },
          hard: { grade: "B", stars: 3 },
          standard: { grade: "A", stars: 5 },
        },
        titles: {
          firefighter: { title: "The Firefighter", count: 3 },
          operator: { title: "The Operator", count: 2 },
          scientist: { title: "The Scientist", count: 4 },
        },
        history: [
          makeCareerRun("2026-11-10-s1", "A", 5),
          makeCareerRun("2026-11-05-s2", "B", 3),
          makeCareerRun("2026-11-01-s3", "C", 2),
        ],
      });

      // Grade ordering F < D < C < B < A and null handling
      expect(
        studyDirectorCareerSlice.merge(
          { version: 1, started: 1, finished: 1, bestGrade: "F", bestStars: 1 },
          { version: 1, started: 1, finished: 1, bestGrade: "D", bestStars: 1 }
        )?.bestGrade
      ).toBe("D");
      expect(
        studyDirectorCareerSlice.merge(
          {
            version: 1,
            started: 1,
            finished: 1,
            bestGrade: null,
            bestStars: 0,
          },
          { version: 1, started: 1, finished: 1, bestGrade: "F", bestStars: 1 }
        )?.bestGrade
      ).toBe("F");

      // History capped at 12 runs
      const manyA = {
        version: 1,
        started: 10,
        finished: 10,
        bestStars: 5,
        history: Array.from({ length: 8 }, (_, i) =>
          makeCareerRun(`2026-11-${String(i + 1).padStart(2, "0")}`, "B", 3)
        ),
      };
      const manyB = {
        version: 1,
        started: 10,
        finished: 10,
        bestStars: 5,
        history: Array.from({ length: 8 }, (_, i) =>
          makeCareerRun(`2026-11-${String(i + 10).padStart(2, "0")}`, "A", 4)
        ),
      };
      const capped = studyDirectorCareerSlice.merge(manyA, manyB);
      expect(capped?.history).toHaveLength(12);

      // Commutativity, associativity, idempotency, null handling
      expect(studyDirectorCareerSlice.merge(olderBackup, local)).toEqual(
        merged
      );
      expect(
        studyDirectorCareerSlice.merge(
          studyDirectorCareerSlice.merge(local, olderBackup),
          third
        )
      ).toEqual(
        studyDirectorCareerSlice.merge(
          local,
          studyDirectorCareerSlice.merge(olderBackup, third)
        )
      );
      expect(studyDirectorCareerSlice.merge(local, local)).toEqual(local);
      expect(studyDirectorCareerSlice.merge(merged, merged)).toEqual(merged);
      expect(studyDirectorCareerSlice.merge(null, null)).toBeNull();
      expect(studyDirectorCareerSlice.merge(null, local)).toEqual(local);
      expect(studyDirectorCareerSlice.merge(local, null)).toEqual(local);

      // Prototype pollution safety
      const untrusted = JSON.parse(
        '{"version":1,"started":1,"finished":1,"__proto__":{"bad":1},"constructor":1,"prototype":1,"bests":{"__proto__":{"grade":"A","stars":5}},"titles":{"__proto__":{"title":"Bad","count":99}}}'
      );
      const safe = studyDirectorCareerSlice.merge(local, untrusted);
      expect(
        Object.prototype.hasOwnProperty.call(safe ?? {}, "__proto__")
      ).toBe(false);
      expect(
        Object.prototype.hasOwnProperty.call(
          (safe?.bests as Record<string, unknown>) ?? {},
          "__proto__"
        )
      ).toBe(false);
      expect(
        Object.prototype.hasOwnProperty.call(
          (safe?.titles as Record<string, unknown>) ?? {},
          "__proto__"
        )
      ).toBe(false);
    });
  });
});
