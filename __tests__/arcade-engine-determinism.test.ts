import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createFreshNumericSeed,
  createFreshSeed,
  createRng,
  createStepClock,
  readRunSnapshot,
  readSeedFromUrl,
  stepChance,
  writeRunSnapshot,
  type RunSnapshotStorage,
} from "@/lib/arcade";
import {
  ARCADE_DAILY_GAMES,
  ARCADE_DAILY_GAME_IDS,
  arcadeDailyHref,
  arcadeDailyTag,
  parseArcadeDailyTag,
} from "@/lib/arcade/daily";
import {
  activeCodeBurst,
  createInitialDuckGameState,
  stepDuckGame,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck-engine";
import {
  createIceBlock,
  spawnPowerUp,
  spawnTarget,
  updateBossAttack,
  updateMinionFire,
} from "@/lib/laser-loon";
import {
  INITIAL_SUBJECT_SEQ,
  createSubjectSequence,
  generateClinicalSubject,
  triggerRandomAmendment,
} from "@/lib/clinical-trial-chaos";
import {
  DEFAULT_WEAPONS,
  fireWeapon,
  generateHexMatrixPuzzle,
  updateEnemyAI,
  type Enemy,
} from "@/lib/dungeon";
import { parseRunSave, RUN_SAVE_VERSION } from "@/lib/retro-labyrinth";

function createMemoryStorage(): RunSnapshotStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe("Arcade engine seeded determinism and snapshot restore", () => {
  describe("Working With Duck", () => {
    function runDuckSimulation(seed: string, ticks: number) {
      const rng = createRng(seed);
      const cosmeticRng = createRng(`${seed}:cosmetic`);
      let state: WorkingWithDuckState = {
        ...createInitialDuckGameState(2, "campaign"),
        status: "running",
      };
      for (let i = 0; i < ticks; i++) {
        state = stepDuckGame(state, rng, cosmeticRng);
      }
      return { state, rngState: rng.getState() };
    }

    it("reproduces identical gameplay state for the same seed", () => {
      const runA = runDuckSimulation("duck-replay-seed-42", 720);
      const runB = runDuckSimulation("duck-replay-seed-42", 720);

      expect(runA.rngState).toBe(runB.rngState);
      expect(runA.state.duck).toEqual(runB.state.duck);
      expect(runA.state.excitement).toBe(runB.state.excitement);
      expect(runA.state.activeHazardTarget).toBe(runB.state.activeHazardTarget);
      expect(runA.state.totalScore).toBe(runB.state.totalScore);
    });

    it("keeps cosmetic particle draws isolated from the gameplay RNG stream", () => {
      const rngA = createRng("duck-cosmetic-isolation");
      const rngB = createRng("duck-cosmetic-isolation");
      const cosmeticA = createRng("cosmetic-a");
      const cosmeticB = createRng("cosmetic-b");

      let stateA: WorkingWithDuckState = {
        ...createInitialDuckGameState(2, "campaign"),
        status: "running",
      };
      let stateB: WorkingWithDuckState = {
        ...createInitialDuckGameState(2, "campaign"),
        status: "running",
      };

      for (let i = 0; i < 600; i++) {
        if (i === 50) {
          // Cosmetic particle burst with a different cosmetic stream.
          stateA = activeCodeBurst(stateA, cosmeticA);
          stateB = activeCodeBurst(stateB, cosmeticB);
        }
        stateA = stepDuckGame(stateA, rngA, cosmeticA);
        stateB = stepDuckGame(stateB, rngB, cosmeticB);
      }

      expect(rngA.getState()).toBe(rngB.getState());
      expect(stateA.duck).toEqual(stateB.duck);
      expect(stateA.excitement).toBe(stateB.excitement);
    });

    it("continues identically after saving and restoring rngState in RunSnapshot", () => {
      const fullRng = createRng("duck-snapshot-seed");
      const fullCosmetic = createRng("duck-snapshot-cosmetic");
      let fullState: WorkingWithDuckState = {
        ...createInitialDuckGameState(2, "campaign"),
        status: "running",
      };

      const splitTick = 300;
      const totalTicks = 650;
      let savedSnapshotState: WorkingWithDuckState | null = null;
      const storage = createMemoryStorage();

      for (let i = 0; i < totalTicks; i++) {
        fullState = stepDuckGame(fullState, fullRng, fullCosmetic);
        if (i === splitTick) {
          savedSnapshotState = fullState;
          writeRunSnapshot(storage, "working-with-duck", {
            schema: 1,
            savedAt: 1000,
            view: "desktop",
            tuning: {},
            state: { ticks: fullState.ticks },
            rngState: fullRng.getState(),
          });
        }
      }

      const loaded = readRunSnapshot(storage, "working-with-duck", {
        schema: 1,
        state: z.object({ ticks: z.number() }),
      });
      expect(loaded.status).toBe("ok");
      if (loaded.status !== "ok" || !savedSnapshotState) return;

      const resumedRng = createRng("different-initial-seed");
      resumedRng.setState(loaded.snapshot.rngState!);
      let resumedState = savedSnapshotState;
      for (let i = splitTick + 1; i < totalTicks; i++) {
        resumedState = stepDuckGame(
          resumedState,
          resumedRng,
          createRng("other")
        );
      }

      expect(resumedRng.getState()).toBe(fullRng.getState());
      expect(resumedState.duck).toEqual(fullState.duck);
      expect(resumedState.excitement).toBe(fullState.excitement);
    });
  });

  describe("Laser Loon", () => {
    function runLoonSpawns(seed: string) {
      const rng = createRng(seed);
      const clock = createStepClock();
      let targets = spawnTarget(
        [],
        1,
        768,
        420,
        undefined,
        1,
        rng
      ).updatedTargets;
      let nextId = 2;
      let powerUps = spawnPowerUp(
        [],
        1,
        768,
        420,
        undefined,
        rng
      ).updatedPowerUps;
      let nextPowerId = 2;

      for (let frame = 0; frame < 180; frame++) {
        const steps = clock.advance(1 / 60);
        for (let s = 0; s < steps; s++) {
          if (
            targets.length < 5 &&
            rng.chance(stepChance(0.032 * 60, clock.dt))
          ) {
            const res = spawnTarget(
              targets,
              nextId,
              768,
              420,
              undefined,
              2,
              rng
            );
            targets = res.updatedTargets;
            nextId = res.nextId;
          }
          if (
            powerUps.length < 2 &&
            rng.chance(stepChance(0.005 * 60, clock.dt))
          ) {
            const res = spawnPowerUp(
              powerUps,
              nextPowerId,
              768,
              420,
              undefined,
              rng
            );
            powerUps = res.updatedPowerUps;
            nextPowerId = res.nextId;
          }
        }
      }
      const ice = createIceBlock(
        120,
        180,
        420,
        180,
        1,
        undefined,
        rng
      ).iceBlock;
      const bossAttack = updateBossAttack(
        targets,
        1 / 60,
        120,
        180,
        2,
        nextId,
        rng
      );
      const minionFire = updateMinionFire(
        bossAttack.targets,
        1 / 60,
        120,
        180,
        2,
        bossAttack.nextId,
        rng
      );
      return {
        targets: minionFire.targets,
        powerUps,
        ice,
        rngState: rng.getState(),
        step: clock.getStep(),
      };
    }

    it("produces identical fixed-step spawns and projectiles for the same seed", () => {
      const runA = runLoonSpawns("loon-daily-2026-10-14");
      const runB = runLoonSpawns("loon-daily-2026-10-14");

      expect(runA).toEqual(runB);
      expect(runA.step).toBe(180);
    });

    it("restores rngState and step count identically across RunSnapshot resume", () => {
      const rng = createRng("loon-resume-seed");
      const clock = createStepClock();
      for (let i = 0; i < 60; i++) {
        clock.advance(1 / 60);
        rng.chance(stepChance(0.032 * 60, clock.dt));
      }

      const savedState = rng.getState();
      const savedStep = clock.getStep();

      const nextExpected = spawnTarget([], 10, 768, 420, undefined, 2, rng);

      const resumedRng = createRng("unused");
      resumedRng.setState(savedState);
      const resumedClock = createStepClock({ step: savedStep });
      expect(resumedClock.getStep()).toBe(60);

      const nextResumed = spawnTarget(
        [],
        10,
        768,
        420,
        undefined,
        2,
        resumedRng
      );
      expect(nextResumed).toEqual(nextExpected);
    });
  });

  describe("Clinical Trial Chaos", () => {
    it("produces identical SUBJ- identifiers and observation errors without cross-run leakage", () => {
      const runSimulation = (seed: string) => {
        const rng = createRng(seed);
        const seq = createSubjectSequence(INITIAL_SUBJECT_SEQ);
        const subjects = [
          generateClinicalSubject(
            0.6,
            false,
            seq.next(),
            ["DM", "VS", "AE", "LB"],
            rng
          ),
          generateClinicalSubject(
            0.6,
            true,
            seq.next(),
            ["DM", "VS", "AE", "LB"],
            rng
          ),
          generateClinicalSubject(
            0.6,
            false,
            seq.next(),
            ["DM", "VS", "AE", "LB"],
            rng
          ),
        ];
        const amendment = triggerRandomAmendment(rng);
        return {
          subjects,
          amendment,
          rngState: rng.getState(),
          nextSeq: seq.get(),
        };
      };

      const run1 = runSimulation("ctc-audit-seed-99");
      const run2 = runSimulation("ctc-audit-seed-99");

      expect(run1).toEqual(run2);
      expect(run1.subjects.map((s) => s.subjectLabel)).toEqual([
        "SUBJ-1004",
        "SUBJ-1005",
        "SUBJ-1006",
      ]);
      expect(run1.nextSeq).toBe(1007);
    });
  });

  describe("Retro Labyrinth & lib/dungeon/", () => {
    const openGrid = Array.from({ length: 7 }, () => Array(7).fill("."));

    it("produces identical confused AI steps, hex puzzles, and weapon particles for the same seed", () => {
      const runDungeon = (seed: string) => {
        const rng = createRng(seed);
        const cosmeticRng = createRng(`${seed}:cosmetic`);
        const confusedEnemy: Enemy = {
          id: "e1",
          type: "sentinel_daemon",
          name: "Sentinel",
          symbol: "S",
          color: "#00ff88",
          x: 3,
          y: 3,
          hp: 50,
          maxHp: 50,
          state: "confused",
          confusedMs: 4000,
          patrolDir: "right",
          minX: 1,
          maxX: 5,
          cve: "OUTDATED_TLS",
        };
        const aiStep1 = updateEnemyAI(
          [confusedEnemy],
          openGrid,
          0,
          0,
          250,
          rng
        );
        const aiStep2 = updateEnemyAI(
          aiStep1.updatedEnemies,
          openGrid,
          0,
          0,
          250,
          rng
        );
        const puzzle = generateHexMatrixPuzzle(2, 1, rng);
        const weaponRes = fireWeapon(
          "npm_install",
          DEFAULT_WEAPONS,
          3,
          3,
          100,
          100,
          aiStep2.updatedEnemies,
          undefined,
          1000,
          32,
          0,
          cosmeticRng
        );
        return {
          enemies: aiStep2.updatedEnemies,
          puzzle,
          particles: weaponRes.particles,
          rngState: rng.getState(),
        };
      };

      const runA = runDungeon("lab-seed-777");
      const runB = runDungeon("lab-seed-777");
      expect(runA).toEqual(runB);
    });

    it("parses RetroLabyrinthRunSave both with and without optional rngState", () => {
      const baseSave = {
        version: RUN_SAVE_VERSION,
        seed: "LAB-TEST01",
        route: [0, 1],
        roomIndex: 1,
        hp: 80,
        maxHp: 100,
        ram: 24,
        maxRam: 32,
        crypto: 50,
        ammo: { npm_install: 10 },
        loadout: { bonusWeapons: [], passives: [] },
        classId: "cryptanalyst",
        activeWeaponId: "npm_install",
        firmware: {
          maxRamTier: 0,
          scanSpeedTier: 0,
          exploitRadiusTier: 0,
          startChipsTier: 0,
        },
        score: 400,
        elapsedMs: 12000,
      };

      const legacy = parseRunSave(JSON.stringify(baseSave));
      expect(legacy).not.toBeNull();
      expect(legacy?.rngState).toBeUndefined();

      const withRng = parseRunSave(
        JSON.stringify({
          ...baseSave,
          rngState: createRng("LAB-TEST01").getState(),
        })
      );
      expect(withRng).not.toBeNull();
      expect(withRng?.rngState).toBe(createRng("LAB-TEST01").getState());
    });
  });

  describe("Arcade Daily onboarding & seed helpers", () => {
    it("includes working-with-duck, laser-loon, and retro-labyrinth in Arcade Daily (7 games total)", () => {
      expect(ARCADE_DAILY_GAME_IDS).toHaveLength(7);
      expect(ARCADE_DAILY_GAMES).toHaveLength(7);
      expect(ARCADE_DAILY_GAME_IDS).toContain("working-with-duck");
      expect(ARCADE_DAILY_GAME_IDS).toContain("laser-loon");
      expect(ARCADE_DAILY_GAME_IDS).toContain("retro-labyrinth");
      expect(ARCADE_DAILY_GAME_IDS).not.toContain("clinical-chaos");

      for (const game of [
        "working-with-duck",
        "laser-loon",
        "retro-labyrinth",
      ] as const) {
        const href = arcadeDailyHref(game, "2026-10-14");
        const tag = arcadeDailyTag("2026-10-14", game);
        expect(href).toBe(`/arcade/${game}?seed=${tag}`);
        expect(parseArcadeDailyTag(tag, game)).toBe("2026-10-14");
        expect(readSeedFromUrl(`?seed=${tag}`)).toBe(tag);
      }
    });

    it("generates valid fresh string and numeric seeds without Math.random()", () => {
      const s1 = createFreshSeed("duck");
      const s2 = createFreshSeed("duck");
      expect(s1).toMatch(/^duck-[0-9a-z]+$/);
      expect(s2).toMatch(/^duck-[0-9a-z]+$/);
      const n = createFreshNumericSeed();
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThan(1_000_000_000);
    });
  });
});
