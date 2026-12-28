import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { WorkflowWizardModal } from "@/components/crf/Wizard/WorkflowWizardModal";
import { fromAny, fromPartial } from "@total-typescript/shoehorn";
import { DEMO_301_STUDY, runPipeline } from "@/lib/study-data";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("DEMO-301 eligibility regression (#3019)", () => {
  it("randomizes only subjects with eligible screening and baseline systolic", () => {
    const { datasets } = runPipeline(DEMO_301_STUDY, {
      seed: 301,
      nSubjects: 90,
    });
    const rand = datasets.find(
      (data) => data.layer === "collected" && data.name === "RAND"
    )!;
    const vs = datasets.find(
      (data) => data.layer === "sdtm" && data.name === "VS"
    )!;
    const randomized = new Set(rand.columns.USUBJID);
    const results = vs.columns.VSSTRESN.filter(
      (_, index) =>
        randomized.has(vs.columns.USUBJID[index]) &&
        vs.columns.VSTESTCD[index] === "SYSBP" &&
        ["SCREENING", "BASELINE"].includes(String(vs.columns.VISIT[index]))
    );
    expect(randomized.size).toBe(81);
    expect(results).toHaveLength(randomized.size * 2);
    expect(
      results.every(
        (value) => typeof value === "number" && value >= 140 && value <= 159
      )
    ).toBe(true);
  });
});

import {
  evaluateAst,
  evaluateAstWithTrace,
  formatFormula,
  extractVariables,
  areAstsEqual,
  exportWorkspaceProof,
  getSuggestion,
  PropAst,
} from "@/lib/proof";
import {
  evaluateFormula,
  buildSimulationCellKey,
  splitSimulationCellKeyRepeat,
  parseAndEvaluateFormula,
  explainCalculationDerivation,
  lintFormula,
  evaluateCondition,
  evaluateRule,
  isMissingOrNullFlavor,
  ExpressionEvaluator,
  tokenizeWithSpans,
  computeFormHealthMetrics,
  autoFixAllViolations,
  exportStudyToCdiscOdmXml,
  importStudyFromCdiscOdmXml,
  exportStudyToSas,
  escapeRfc4180Cell,
  formatRfc4180Csv,
  parseRfc4180Csv,
  importStudyFromCsvSpec,
  importFormFromFhirQuestionnaire,
  importStudyFromFhirQuestionnaire,
  detectAndParseStudyFile,
  evaluateVisitWindowConflicts,
  parsePosixShellArgs,
  generateCliCommandForField,
  executeCliString,
  StudyProtocolEngine,
  DEFAULT_FORMAT_CODEC_REGISTRY,
  UniversalJsonCodec,
  StudyAuditor,
  validateStudyCompliance,
  isStudyProtocolShape,
} from "@/lib/crf";
import { EvaluateFormulaHandler } from "@/lib/services";
import { CRFField, CRFForm, StudyProtocol } from "@/lib/crf/types";
import {
  getTacticBlock,
  mergeLevelScore,
  parseGameProgress,
  puzzleLevels,
  resolveResumeLevelIndex,
  tacticDefs,
  type ASTNode,
  type LevelScore,
} from "@/lib/quasi-perfect";
import {
  LOON_MAX_HITS,
  resolveLoonCollision,
  type Target as LoonTarget,
} from "@/lib/laser-loon";
import {
  GROUND_Y,
  PLAYER_HEIGHT,
  PLAYER_X,
  createInitialState,
  updateGameSimulation,
  jettisonOldestVariable,
  triggerGarbageCollection,
  allocateVariable,
  wipeScreenFog,
  startGame,
  pressAction,
  pressJump,
  setRules,
  type GameEngineState,
} from "@/lib/garmin/engine";
import { EMPTY_COURSE, PX_PER_METER, stagePoleX } from "@/lib/garmin/course";
import { FOE_STOMP_SCORE, REPMAX_GRACE_MS } from "@/lib/garmin/foes";
import { PLAN_SEED } from "@/lib/garmin/plan";
import { EMPTY_PROPS } from "@/lib/garmin/props";
import {
  WALL_HP,
  WALL_SPAWN_LEAD,
  findWall,
  spawnWall,
  stepRaceDay,
} from "@/lib/garmin/raceday";
import {
  clampBounds,
  createInitialDuckGameState,
  dragDuckTo,
  stepDuckGame,
  performTrick,
  activeCodeBurst,
  advanceToNextLevel,
  shouldSyncDuckHudState,
  giveTreat,
  applySqueakyToy,
  applyKongToy,
  startDraggingDuck,
  releaseDuck,
  cancelDraggingDuck,
  enterDogPark,
  exitDogPark,
  jumpParkHurdle,
  enterBathtub,
  scrubBathtub,
  rinseBathtub,
  exitBathtub,
  BATHTUB_SCENE_GEOMETRY,
  getBathtubPhase,
  isBathtubComplete,
  isPointOnBathtubCoat,
  BACK_DOOR_BOUNDS,
  BATHTUB_BOUNDS,
  endlessPace,
  type WorkingWithDuckState,
  scrubBelly,
} from "@/lib/working-with-duck";
import { sanitizeError, sanitizeString } from "@/lib/error-sanitization";
import { evaluateCanaryRollout } from "@/scripts/canary-analyzer";
import {
  CheckRecipientEligibilityHandler,
  CheckTelemetryRateLimitHandler,
  GetCaseStudyBySlugHandler,
  ListPublishedCaseStudiesHandler,
  ProcessRetryQueueHandler,
  SendRawEmailHandler,
  _testCache,
  resetResendClient,
} from "@/lib/services";
import { prisma } from "@/lib/db";
import {
  exportToCDISCODMXML,
  generateSDTMDataset,
} from "@/lib/clinical-trial-chaos/engine";
import { ClinicalSubject } from "@/lib/clinical-trial-chaos/types";
import { generateStudyPdf } from "@/lib/crf/export-pdf";
import { ONCOLOGY_RECIST_PRESET } from "@/lib/crf/presets";
import { evaluateQAMetrics } from "@/lib/neuro/qa-engine";
import { SCENARIOS } from "@/lib/neuro/scenarios";
import { DEFAULT_ROI_INTENSITY_TOLERANCE, TOOL_MODES } from "@/lib/neuro";
import {
  generateSyntheticVolume,
  getIndex,
} from "@/lib/neuro/volume-generator";
import { createNearFooterSectionStudy } from "./crf/pdf-export-fixtures";
import { resolveSnippetTerminology } from "@/components/ProjectTeaserGrid";
import { NextRequest } from "next/server";
import { calculateFOV } from "@/lib/dungeon";

/**
 * Clinical Trial Chaos source: the component and, since #3438, the session
 * hook that holds its state and loop.
 */
const readChaosSources = () =>
  [
    "../components/ClinicalTrialChaos.tsx",
    "../components/clinical-trial-chaos/useClinicalChaosSession.ts",
  ]
    .map((file) => fs.readFileSync(path.resolve(__dirname, file), "utf-8"))
    .join("\n");

describe("Defect Remediation & Regression Verification Suite (Invariant #11)", () => {
  describe("Dungeon FOV sparse-matrix fallback", () => {
    it("rebuilds unexplored state instead of throwing on a sparse outer matrix", () => {
      const grid = Array.from({ length: 3 }, () => [" ", " ", " "]);
      const sparseExplored = new Array<boolean[]>(3);
      sparseExplored[0] = [true, true, true];
      sparseExplored[2] = [true, true, true];

      expect(calculateFOV(grid, 1, 1, 0, sparseExplored).explored).toEqual([
        [false, false, false],
        [false, true, false],
        [false, false, false],
      ]);
    });
  });

  describe("Proof AST Solver Resilience & Deep Recursion Guards", () => {
    it("safely evaluates deep AST trees without call stack overflow", () => {
      // Build a nested NOT chain of depth 150
      let ast: PropAst = { type: "var", name: "P" };
      for (let i = 0; i < 150; i++) {
        ast = { type: "not", operand: ast };
      }

      const envTrue = { P: true };
      const envFalse = { P: false };

      expect(evaluateAst(ast, envTrue)).toBe(true);
      expect(evaluateAst(ast, envFalse)).toBe(false);

      const vars = extractVariables(ast);
      expect(vars).toEqual(["P"]);

      const formatted = formatFormula(ast);
      expect(typeof formatted).toBe("string");
      expect(formatted.length).toBeGreaterThan(100);
    });

    it("handles nullish, empty, or malformed AST nodes gracefully", () => {
      expect(evaluateAst(fromAny(null), {})).toBe(false);
      expect(evaluateAst(fromAny(undefined), {})).toBe(false);
      expect(formatFormula(fromAny(null))).toBe("");
      expect(extractVariables(fromAny(null))).toEqual([]);
      expect(areAstsEqual(null, null)).toBe(false);
      expect(areAstsEqual(undefined, { type: "var", name: "A" })).toBe(false);
    });

    it("produces valid hierarchical traces on complex logical formulas", () => {
      const ast: PropAst = {
        type: "implies",
        left: {
          type: "and",
          left: { type: "var", name: "P" },
          right: { type: "var", name: "Q" },
        },
        right: {
          type: "or",
          left: { type: "var", name: "R" },
          right: { type: "var", name: "S" },
        },
      };

      const trace = evaluateAstWithTrace(ast, {
        P: true,
        Q: true,
        R: false,
        S: true,
      });
      expect(trace.value).toBe(true);
      expect(trace.operator).toBe("→");
      expect(trace.children).toBeDefined();
      expect(trace.children?.length).toBe(2);
    });
  });

  describe("CRF Clinical AST Evaluator & Arithmetic Guards", () => {
    const mockFields: CRFField[] = [
      {
        id: "f1",
        variableName: "HEIGHT",
        label: "Height (cm)",
        dataType: "number",
        columnSpan: 6,
        required: true,
      },
      {
        id: "f2",
        variableName: "WEIGHT",
        label: "Weight (kg)",
        dataType: "number",
        columnSpan: 6,
        required: true,
      },
      {
        id: "f3",
        variableName: "ZERO_DIV",
        label: "Zero Field",
        dataType: "number",
        columnSpan: 6,
        required: false,
      },
    ];

    it("safely resolves dynamic division by zero returning explicit null instead of NaN or Infinity", () => {
      // BMI formula: WEIGHT / ((HEIGHT / 100) ^ 2)
      // If HEIGHT is 0
      const resultZeroHeight = evaluateFormula(
        "WEIGHT / ((HEIGHT / 100) ^ 2)",
        { HEIGHT: 0, WEIGHT: 70 },
        mockFields
      );
      expect(resultZeroHeight).toBeNull();

      // Direct division by zero in expression
      const resultDivZero = evaluateFormula(
        "100 / ZERO_DIV",
        { ZERO_DIV: 0 },
        mockFields
      );
      expect(resultDivZero).toBeNull();
    });

    it("handles empty function arguments in min/max returning null without throwing", () => {
      const evaluator = new ExpressionEvaluator(
        [
          { type: "IDENTIFIER", value: "max" },
          { type: "LPAREN", value: "(" },
          { type: "RPAREN", value: ")" },
        ],
        {}
      );
      const res = evaluator.parse();
      expect(res).toBeNull();

      const minEvaluator = new ExpressionEvaluator(
        [
          { type: "IDENTIFIER", value: "min" },
          { type: "LPAREN", value: "(" },
          { type: "RPAREN", value: ")" },
        ],
        {}
      );
      const minRes = minEvaluator.parse();
      expect(minRes).toBeNull();
    });

    it("handles token spans and diagnostics for malformed clinical formulas", () => {
      const tokens = tokenizeWithSpans(
        "round(sqrt(HEIGHT * WEIGHT) / 3600, 2)"
      );
      expect(tokens.length).toBeGreaterThan(5);
      expect(tokens[0].value).toBe("round");
    });

    it("prevents coercive conversion of uncollected and CDISC null flavor fields to zero during condition matching and calculation", () => {
      // 0. Guard function detects CDISC null flavors and missing values
      expect(isMissingOrNullFlavor("ND")).toBe(true);
      expect(isMissingOrNullFlavor(null)).toBe(true);
      expect(isMissingOrNullFlavor(0)).toBe(false);

      // 1. Relational comparisons with missing / null flavor values must evaluate to false
      expect(
        evaluateCondition(
          { fieldId: "f1", operator: "gt", value: 100 },
          { f1: "ND" },
          mockFields
        )
      ).toBe(false);
      expect(
        evaluateCondition(
          { fieldId: "f1", operator: "gte", value: 0 },
          { f1: null },
          mockFields
        )
      ).toBe(false);
      expect(
        evaluateCondition(
          { fieldId: "f1", operator: "lt", value: 50 },
          { f1: "UNK" },
          mockFields
        )
      ).toBe(false);
      expect(
        evaluateCondition(
          { fieldId: "f1", operator: "lte", value: 10 },
          { f1: "" },
          mockFields
        )
      ).toBe(false);

      // 2. Calculations with missing / null flavor inputs must safely return null
      expect(
        evaluateFormula(
          "HEIGHT + WEIGHT",
          { HEIGHT: 180, WEIGHT: "ND" },
          mockFields
        )
      ).toBeNull();
      expect(
        evaluateFormula(
          "HEIGHT - WEIGHT",
          { HEIGHT: "NA", WEIGHT: 70 },
          mockFields
        )
      ).toBeNull();

      // 3. Edit check rules pass without triggering false-positive queries when dependent fields contain null flavors
      const nullFlavorRule = {
        id: "rule_null_flavor",
        name: "Null Flavor Rule",
        description: "Rule check",
        triggerFieldIds: ["f1"],
        actionType: "raise_query" as const,
        targetFieldId: "f1",
        logicalOperator: "AND" as const,
        conditions: [{ fieldId: "f1", operator: "gt" as const, value: 0 }],
      };
      expect(evaluateRule(nullFlavorRule, { f1: "ND" }, mockFields)).toBe(
        false
      );

      // 4. Valid numeric zero must continue to evaluate correctly
      expect(
        evaluateCondition(
          { fieldId: "f1", operator: "gte", value: 0 },
          { f1: 0 },
          mockFields
        )
      ).toBe(true);
      expect(evaluateFormula("HEIGHT + 10", { HEIGHT: 0 }, mockFields)).toBe(
        10
      );
    });
  });

  describe("Garmin Connect IQ Simulation & Telemetry Boundaries", () => {
    it("handles zero, negative, or NaN deltaMs ticks without state corruption", () => {
      const initial = createInitialState("fenix");
      const playing = { ...initial, gameState: "playing" as const };

      const stepZero = updateGameSimulation(playing, 0);
      expect(stepZero.distanceMeters).toBe(0);
      expect(Number.isFinite(stepZero.battery)).toBe(true);

      const stepNaN = updateGameSimulation(playing, NaN);
      expect(Number.isFinite(stepNaN.distanceMeters)).toBe(true);
      expect(Number.isFinite(stepNaN.battery)).toBe(true);

      const stepNeg = updateGameSimulation(playing, -50);
      expect(Number.isFinite(stepNeg.distanceMeters)).toBe(true);
    });

    it("drains the battery with the backlight off instead of rounding each frame's drain away (#1308)", () => {
      let state: GameEngineState = {
        ...createInitialState("fenix"),
        gameState: "playing",
        isLightOn: false,
      };
      for (let frame = 0; frame < 600; frame++) {
        state = { ...updateGameSimulation(state, 1000 / 60), obstacles: [] };
      }
      // 10 s at 0.1%/s
      expect(state.battery).toBeLessThan(99.5);
      expect(state.battery).toBeGreaterThan(98.5);
    });

    it("maintains non-negative RAM bounds and consistent heap allocations under memory pressure", () => {
      const initial = createInitialState("fenix");
      const playing = { ...initial, gameState: "playing" as const };

      const { state: afterJettison } = jettisonOldestVariable(playing);
      expect(afterJettison.allocatedRamKb).toBeGreaterThanOrEqual(0.2);

      const loaded = allocateVariable(playing, "array", "tmp").state;
      const { state: afterGc, freedKb } = triggerGarbageCollection(loaded);
      expect(afterGc.isGcActive).toBe(true);
      expect(freedKb).toBeGreaterThan(0);
      expect(afterGc.allocatedRamKb).toBeGreaterThanOrEqual(0.4);

      const { state: allocState } = allocateVariable(
        playing,
        "string",
        "testVar"
      );
      expect(allocState.allocatedRamKb).toBeGreaterThan(playing.allocatedRamKb);
    });
  });

  describe("Garmin point farming (#1213)", () => {
    const fresh = (): GameEngineState => ({
      ...createInitialState("fenix"),
      gameState: "playing" as const,
    });

    it("never jettisons required app state and awards nothing for a no-op", () => {
      const start = fresh();
      const res = jettisonOldestVariable(start);
      expect(res.popped).toBeUndefined();
      expect(res.state.variables).toEqual(start.variables);
      expect(res.state.score).toBe(0);
      expect(res.reason).toBeTruthy();
      expect(res.state.variables.map((v) => v.name)).toEqual([
        "appCtx",
        "displayGfx",
      ]);
    });

    it("gives no score, freeze, or memory change for empty-heap GC, even repeated", () => {
      let state = fresh();
      for (let i = 0; i < 5; i++) {
        const res = triggerGarbageCollection(state);
        expect(res.freedKb).toBe(0);
        expect(res.state.isGcActive).toBe(false);
        expect(res.state.gcTimerMs).toBe(0);
        expect(res.reason).toBeTruthy();
        state = res.state;
      }
      expect(state.score).toBe(0);
      expect(state.variables).toHaveLength(2);
    });

    it("rewards jettison and GC only when garbage was actually reclaimed", () => {
      const loaded = allocateVariable(fresh(), "string", "tmp").state;
      const j = jettisonOldestVariable(loaded);
      expect(j.popped?.name).toBe("tmp");
      expect(j.state.score).toBeGreaterThan(0);

      const g = triggerGarbageCollection(loaded);
      expect(g.freedKb).toBeGreaterThan(0);
      expect(g.state.isGcActive).toBe(true);
      expect(g.state.score).toBeGreaterThan(0);
      expect(g.state.variables.map((v) => v.name)).toEqual([
        "appCtx",
        "displayGfx",
      ]);

      // A second GC once the heap is clean is a no-op again
      const again = triggerGarbageCollection({
        ...g.state,
        isGcActive: false,
        gcTimerMs: 0,
      });
      expect(again.freedKb).toBe(0);
      expect(again.state.score).toBe(g.state.score);
    });
  });

  describe("Garmin balance pass traps (#2022)", () => {
    // Isolated reproductions live in __tests__/garmin-balance.test.ts.
    const raceState = (over: Partial<GameEngineState>): GameEngineState => ({
      ...startGame(createInitialState("fenix", 0, []), "fenix", undefined, {
        course: "daily",
        category: "any",
        seed: 2022,
      }),
      gpsMs: 0,
      course: EMPTY_COURSE,
      props: EMPTY_PROPS,
      foes: [],
      obstacles: [],
      ...over,
    });

    it("keeps a swimmer in a pool's deep end from passing under the lane", () => {
      const pitX = 10_600;
      let s = raceState({
        stage: 2,
        course: { ...EMPTY_COURSE, gaps: [{ x: pitX, width: 60 }] },
        distanceMeters: (pitX + 10 - 52) / 10,
        playerY: 225,
        playerVy: 0,
        isGrounded: false,
      });
      const lives = s.lives;
      for (let i = 0; i < 120; i++) {
        // A light stroke now and then keeps the swimmer deep in the pit.
        if (i % 24 === 0 && s.playerY > 240) s = pressJump(s);
        s = updateGameSimulation(s, 1000 / 60);
      }
      expect(s.lives).toBe(lives);
      expect(s.playerY).toBeGreaterThan(205);
      // Feet right (camera + 52 + 20 - 5) never pass the gap's far edge.
      expect(s.distanceMeters * 10 + 67).toBeLessThanOrEqual(pitX + 60.01);
    });

    it("spawns no bug while a gym rack is ahead of the runner", () => {
      const cameraX = 22_000;
      const s = raceState({
        stage: 3,
        distanceMeters: cameraX / 10,
        course: {
          ...EMPTY_COURSE,
          ceilings: [{ id: 1, x: cameraX + 150, width: 120, bottom: 178 }],
        },
        simMs: 60_000,
        lastObstacleTime: 0,
      });
      expect(updateGameSimulation(s, 1000 / 60).obstacles).toHaveLength(0);
    });
  });

  describe("Garmin runner held at a station (#2232)", () => {
    // Isolated reproduction in __tests__/garmin-props-engine.test.ts.
    it("scores nothing while the runner goes nowhere", () => {
      let s: GameEngineState = {
        ...startGame(createInitialState("fenix", 0, []), "fenix"),
        gpsMs: 0,
        course: EMPTY_COURSE,
        props: {
          ...EMPTY_PROPS,
          stations: [
            {
              id: 1,
              x: 200,
              width: 30,
              height: 20,
              enterable: false,
              exitX: 900,
            },
          ],
        },
        foes: [],
        obstacles: [],
        lastObstacleTime: Date.now() + 1e9,
        distanceMeters: 10,
      };
      for (let i = 0; i < 300; i++) s = updateGameSimulation(s, 1000 / 60);
      const held = { distance: s.distanceMeters, score: s.score };
      for (let i = 0; i < 60; i++) s = updateGameSimulation(s, 1000 / 60);
      expect(s.distanceMeters).toBe(held.distance);
      expect(s.score).toBe(held.score);
    });
  });

  describe("Working With Duck Deterministic State Machine Hardening", () => {
    it("clampBounds safely recovers from NaN or undefined coordinate inputs", () => {
      const boundedNaN = clampBounds(NaN, NaN);
      expect(Number.isFinite(boundedNaN.x)).toBe(true);
      expect(Number.isFinite(boundedNaN.y)).toBe(true);

      const boundedUndef = clampBounds(fromAny(undefined), fromAny(null));
      expect(Number.isFinite(boundedUndef.x)).toBe(true);
      expect(Number.isFinite(boundedUndef.y)).toBe(true);
    });

    it("dragDuckTo retains finite coordinates when given out-of-bounds or invalid numbers", () => {
      const initial = createInitialDuckGameState(1);
      const dragged = dragDuckTo(initial, 99999, -5000);
      expect(dragged.duck.x).toBeLessThanOrEqual(800 - 40);
      expect(dragged.duck.y).toBeGreaterThanOrEqual(40);

      const draggedNaN = dragDuckTo(initial, NaN, NaN);
      expect(Number.isFinite(draggedNaN.duck.x)).toBe(true);
      expect(Number.isFinite(draggedNaN.duck.y)).toBe(true);
    });

    it("stepDuckGame and performTrick maintain state determinism under repeated actions", () => {
      let state = createInitialDuckGameState(1);
      state = { ...state, status: "running" };

      for (let i = 0; i < 60; i++) {
        state = stepDuckGame(state);
      }
      expect(state.ticks).toBe(60);
      expect(Number.isFinite(state.workProgress)).toBe(true);
      expect(Number.isFinite(state.naughtyVsGood)).toBe(true);

      const trickState = performTrick(state, "SIT");
      expect(trickState.duck.state).toBe("PERFORMING_TRICK");
    });

    it("advanceToNextLevel resumes a running simulation instead of leaving the next sprint idle (#598 D02)", () => {
      // Pre-fix, advanceToNextLevel delegated to createInitialDuckGameState,
      // whose default "idle" status made stepDuckGame's `status !== "running"`
      // guard silently discard every subsequent tick after Proceed/Retry.
      let state = createInitialDuckGameState(1, "campaign");
      state = { ...state, status: "won" };

      const advanced = advanceToNextLevel(state);
      expect(advanced.status).toBe("running");

      const stepped = stepDuckGame(advanced);
      expect(stepped.ticks).toBe(1);
      expect(stepped.workProgress).toBeGreaterThan(0);

      // The final-sprint-to-endless handoff shares the same code path.
      const endless = advanceToNextLevel({
        ...advanced,
        currentLevel: 5,
        status: "won",
      });
      expect(endless.mode).toBe("endless");
      expect(endless.status).toBe("running");
      expect(stepDuckGame(endless).ticks).toBe(1);
    });

    // #1550: Zoomies and Potty preempted each other every tick when both
    // meters were full, so neither timer counted down and the game froze.
    it("full Excitement and Bladder no longer deadlock the urgent-state triggers (#1550)", () => {
      let state: WorkingWithDuckState = {
        ...createInitialDuckGameState(1, "campaign"),
        status: "running",
        excitement: 100,
        bladder: 100,
      };
      const countdowns: number[] = [];
      for (let tick = 0; tick < 5; tick++) {
        state = stepDuckGame(state);
        countdowns.push(state.duck.sniffCountdown);
      }
      expect(state.duck.state).toBe("SNIFFING_POTTY");
      expect(countdowns[4]).toBeLessThan(countdowns[0]);
    });

    // #1307: holding a trick key finished Sprint 1 in about 12 s for 45,000
    // points, and mashing Space finished it in about 7 s.
    it("trick spam neither finishes a sprint nor farms points (#1307)", () => {
      let state: WorkingWithDuckState = {
        ...createInitialDuckGameState(1, "campaign"),
        status: "running",
      };
      for (let tick = 0; tick < 60 * 30; tick++) {
        if (tick % 15 === 0) state = performTrick(state, "HIGH_FIVE");
        state = stepDuckGame(state);
      }
      expect(state.status).toBe("running");
      expect(state.workProgress).toBeLessThan(state.targetWorkProgress / 2);
      expect(state.totalScore).toBeLessThan(2000);
    });

    it("ignores a second trick until Duck finishes the first, and tricks that don't fit an emergency (#1307)", () => {
      const running: WorkingWithDuckState = {
        ...createInitialDuckGameState(1, "campaign"),
        status: "running",
        excitement: 90,
      };
      const tricked = performTrick(running, "SIT");
      expect(performTrick(tricked, "SPIN")).toBe(tricked);

      // A trick that doesn't fit leaves Duck alone and shows a hint instead.
      const expectHintOnly = (
        state: typeof running,
        trick: Parameters<typeof performTrick>[1]
      ) => {
        const next = performTrick(state, trick);
        expect(next.duck).toBe(state.duck);
        expect(next.totalScore).toBe(state.totalScore);
        expect(next.comboStreak).toBe(state.comboStreak);
        expect(next.floatingAlerts.length).toBe(
          state.floatingAlerts.length + 1
        );
        // Pressing again doesn't stack a second copy of the hint.
        expect(performTrick(next, trick)).toBe(next);
      };
      expectHintOnly(
        {
          ...running,
          duck: { ...running.duck, state: "SNIFFING_POTTY" as const },
        },
        "SIT"
      );
      const chewing = {
        ...running,
        duck: { ...running.duck, state: "SNEAKY_CHEW" as const },
      };
      expectHintOnly(chewing, "SPIN");
      expect(performTrick(chewing, "DROP_IT").duck.state).toBe(
        "PERFORMING_TRICK"
      );
      expectHintOnly(running, "DROP_IT");
    });

    it("caps a trick's combo score bonus at 3x (#1307)", () => {
      const state = {
        ...createInitialDuckGameState(1, "campaign"),
        status: "running" as const,
        excitement: 90,
        comboStreak: 20,
      };
      const next = performTrick(state, "HIGH_FIVE");
      expect(next.totalScore - state.totalScore).toBe(45 * 3);
    });

    it("rate-limits code bursts and blocks them during an emergency (#1307)", () => {
      let state: WorkingWithDuckState = {
        ...createInitialDuckGameState(1, "campaign"),
        status: "running",
      };
      for (let tick = 0; tick < 60; tick++) {
        state = activeCodeBurst(state);
        state = { ...state, ticks: state.ticks + 1 };
      }
      expect(state.activeCodeBursts).toBeLessThanOrEqual(6);

      const chewing = {
        ...state,
        ticks: state.ticks + 60,
        duck: { ...state.duck, state: "SNEAKY_CHEW" as const },
      };
      expect(activeCodeBurst(chewing)).toBe(chewing);
    });

    it("shouldSyncDuckHudState always flushes terminal win/fail frames regardless of tick remainder (#598 D01)", () => {
      // Pre-fix, the component's canvas loop only synced React UI state every
      // 4th tick, so a win/fail landing on remainder 1-3 never rendered its
      // victory/failure panel even though the engine had already terminated.
      for (let remainder = 0; remainder < 4; remainder++) {
        const running = {
          ...createInitialDuckGameState(1, "campaign"),
          status: "running" as const,
          ticks: remainder,
        };
        expect(shouldSyncDuckHudState({ ...running, status: "won" })).toBe(
          true
        );
        expect(shouldSyncDuckHudState({ ...running, status: "failed" })).toBe(
          true
        );
      }
      expect(
        shouldSyncDuckHudState({
          ...createInitialDuckGameState(1, "campaign"),
          status: "running",
          ticks: 1,
        })
      ).toBe(false);
    });
  });

  describe("Working With Duck free resets (#1942)", () => {
    it("an unplayed Dog Park trip does not zero excitement and bladder", () => {
      const state = {
        ...createInitialDuckGameState(1),
        status: "running" as const,
        excitement: 52,
        bladder: 37,
      };
      const back = exitDogPark(enterDogPark(state), false);
      expect(back.excitement).toBeGreaterThan(0);
      expect(back.bladder).toBeGreaterThan(0);
      expect(enterDogPark(back).inDogPark).toBe(false);
    });

    it("a bath without mud does not grant the +35 Good Boy wash bonus", () => {
      const state = {
        ...createInitialDuckGameState(1),
        status: "running" as const,
        naughtyVsGood: 15,
      };
      let tub = enterBathtub(state);
      const { x, y } = BATHTUB_SCENE_GEOMETRY.duck;
      for (let i = 0; i < 9; i++) tub = scrubBathtub(tub, x, y);
      for (let i = 0; i < 4; i++) tub = rinseBathtub(tub);
      const done = exitBathtub(tub);
      expect(done.naughtyVsGood - state.naughtyVsGood).toBeLessThan(35);
    });
  });

  describe("Production Error Sanitizer & Security Boundaries", () => {
    it("scrubs nested system paths and cause chains", () => {
      const originalNodeEnv = process.env.NODE_ENV;
      try {
        (process.env as Record<string, string | undefined>).NODE_ENV =
          "production";

        const rawMessage =
          "Failed loading file /Users/fred/Code/portfolio/lib/db.ts: connect ECONNREFUSED";
        const sanitizedStr = sanitizeString(rawMessage);
        expect(sanitizedStr).not.toContain("/Users/fred");
        expect(sanitizedStr).toContain("[scrubbed]");

        const rootError = new Error("Database error at /app/server/secret.key");
        const wrappedError = new Error(
          "Top level failure at /home/ubuntu/app/server.ts"
        );
        wrappedError.cause = rootError;

        const sanitized = sanitizeError(wrappedError) as Error & {
          cause?: unknown;
        };
        expect(sanitized.message).not.toContain("/home/ubuntu");
        expect(sanitized.cause).toBeDefined();
        expect((sanitized.cause as Error).message).not.toContain("/app/server");
      } finally {
        (process.env as Record<string, string | undefined>).NODE_ENV =
          originalNodeEnv;
      }
    });
  });

  describe("Workflow Onboarding Wizard Focus and Keyboard Navigation (Acceptance Criteria)", () => {
    let container: HTMLDivElement;
    let root: Root;
    let mockBtn: HTMLButtonElement;

    beforeEach(() => {
      container = document.createElement("div");
      document.body.appendChild(container);

      // Create initiating element to receive focus on return
      mockBtn = document.createElement("button");
      mockBtn.id = "initiator-btn";
      document.body.appendChild(mockBtn);
      mockBtn.focus();

      root = createRoot(container);
    });

    afterEach(() => {
      act(() => {
        root?.unmount();
      });
      if (container.parentNode) {
        document.body.removeChild(container);
      }
      if (mockBtn.parentNode) {
        document.body.removeChild(mockBtn);
      }
    });

    it("traps focus and restores focus to initiating element upon Esc press", async () => {
      const handleClose = vi.fn();
      await act(async () => {
        root.render(
          React.createElement(WorkflowWizardModal, {
            isOpen: true,
            onClose: handleClose,
            onSwitchMode: vi.fn(),
            onStartSpotlightTour: vi.fn(),
          })
        );
      });

      // Initially focus should be on something inside the modal
      const dialog = container.querySelector('[role="dialog"]') as HTMLElement;
      expect(dialog).toBeDefined();

      // Trigger Escape keydown on the dialog container
      await act(async () => {
        const escEvent = new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
        });
        dialog.dispatchEvent(escEvent);
      });

      expect(handleClose).toHaveBeenCalled();
    });

    it("navigates wizard stages on arrow keys when focused inside, but not on input fields", async () => {
      await act(async () => {
        root.render(
          React.createElement(WorkflowWizardModal, {
            isOpen: true,
            onClose: vi.fn(),
            onSwitchMode: vi.fn(),
            onStartSpotlightTour: vi.fn(),
          })
        );
      });

      const dialog = container.querySelector('[role="dialog"]') as HTMLElement;
      expect(container.textContent).toContain("Stage 1 of 5");

      // Dispatch ArrowRight keydown
      await act(async () => {
        const arrowRight = new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
        });
        dialog.dispatchEvent(arrowRight);
      });
      expect(container.textContent).toContain("Stage 2 of 5");

      // Dispatch ArrowLeft keydown
      await act(async () => {
        const arrowLeft = new KeyboardEvent("keydown", {
          key: "ArrowLeft",
          bubbles: true,
        });
        dialog.dispatchEvent(arrowLeft);
      });
      expect(container.textContent).toContain("Stage 1 of 5");

      // Now create and focus a text input inside the body to simulate user focusing an input inside the dialog
      const input = document.createElement("input");
      input.type = "text";
      dialog.appendChild(input);
      input.focus();

      // Dispatch ArrowRight keydown from inside the text input
      await act(async () => {
        const arrowRight = new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
        });
        input.dispatchEvent(arrowRight);
      });
      // The stage should NOT change because focus is on an input
      expect(container.textContent).toContain("Stage 1 of 5");

      // Clean up input
      dialog.removeChild(input);
    });
  });

  describe("Automated Canary Analysis Rate Normalization & Window Mismatch Guards", () => {
    it("prevents false-positive approval when canary has fewer total exceptions but higher rate over shorter window", () => {
      const evaluation = evaluateCanaryRollout(
        {
          totalRequests: 10000,
          serverErrors5xx: 0,
          p95LatencyMs: 120,
          sentryExceptionCount: 8, // 8 exceptions in 10 mins = 0.8/min
          windowDurationMinutes: 10,
        },
        {
          totalRequests: 60000,
          serverErrors5xx: 0,
          p95LatencyMs: 120,
          sentryExceptionCount: 15, // 15 exceptions in 60 mins = 0.25/min
          windowDurationMinutes: 60,
        }
      );

      // Raw counts: 8 < 15, but per-min rate: 0.8 / 0.25 = 3.2x > 2.0x threshold
      expect(evaluation.decision).toBe("ROLLBACK_REQUIRED");
      expect(evaluation.rollbackTriggered).toBe(true);
      expect(evaluation.canaryMetrics.exceptionRatePerMinute).toBe(0.8);
      expect(evaluation.baselineMetrics?.exceptionRatePerMinute).toBe(0.25);
      expect(evaluation.metricsComparison.exceptionRatio).toBe(3.2);
    });
  });

  describe("DOM Boundary Attribute Guarding (Requirement 1-4)", () => {
    it("prevents global manual help shortcuts ('h', '?') when target is inside a keyboard boundary container", () => {
      let isManualTriggered = false;

      const handleGlobalKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        if (
          !target ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.closest?.("[data-keyboard-boundary]")
        ) {
          return;
        }

        if (e.key === "?" || e.key === "h") {
          isManualTriggered = true;
        }
      };

      const containerBoundary = document.createElement("div");
      containerBoundary.setAttribute("data-keyboard-boundary", "true");
      const innerCanvasControl = document.createElement("button");
      containerBoundary.appendChild(innerCanvasControl);
      document.body.appendChild(containerBoundary);

      // Event target inside simulator boundary
      const eventInside = new KeyboardEvent("keydown", {
        key: "?",
        bubbles: true,
      });
      innerCanvasControl.dispatchEvent(eventInside);
      handleGlobalKeyDown(eventInside);

      expect(isManualTriggered).toBe(false);

      // Event target outside boundary
      const outsideButton = document.createElement("button");
      document.body.appendChild(outsideButton);
      const eventOutside = new KeyboardEvent("keydown", {
        key: "?",
        bubbles: true,
      });
      outsideButton.dispatchEvent(eventOutside);
      handleGlobalKeyDown(eventOutside);

      expect(isManualTriggered).toBe(true);

      document.body.removeChild(containerBoundary);
      document.body.removeChild(outsideButton);
    });

    it("prevents global tool switches and snapping toggles when target is inside a keyboard boundary container", () => {
      let isSnappingToggled = false;
      let isToolSwitched = false;

      const handleProofKeyDown = (e: KeyboardEvent) => {
        const targetEl = e.target as HTMLElement | null;
        const targetTag = targetEl?.tagName?.toLowerCase();
        if (
          targetTag === "input" ||
          targetTag === "textarea" ||
          targetEl?.isContentEditable ||
          targetEl?.closest?.("[data-keyboard-boundary]")
        ) {
          return;
        }
        if (e.key === "g" || e.key === "G") {
          isSnappingToggled = true;
        }
      };

      const handleNeuroKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        if (
          !target ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.closest?.("[data-keyboard-boundary]")
        ) {
          return;
        }
        if (e.key === "1" || e.key === "2") {
          isToolSwitched = true;
        }
      };

      const simulatorBoundary = document.createElement("div");
      simulatorBoundary.setAttribute("data-keyboard-boundary", "true");
      const canvasTarget = document.createElement("div");
      canvasTarget.tabIndex = 0;
      simulatorBoundary.appendChild(canvasTarget);
      document.body.appendChild(simulatorBoundary);

      const eventG = new KeyboardEvent("keydown", { key: "g", bubbles: true });
      canvasTarget.dispatchEvent(eventG);
      handleProofKeyDown(eventG);
      expect(isSnappingToggled).toBe(false);

      const event1 = new KeyboardEvent("keydown", { key: "1", bubbles: true });
      canvasTarget.dispatchEvent(event1);
      handleNeuroKeyDown(event1);
      expect(isToolSwitched).toBe(false);

      document.body.removeChild(simulatorBoundary);
    });
  });

  describe("Case Study Serverless Prerender Resilience & Fallback Invariant", () => {
    it("safely retrieves static case studies when serverless database is missing records or offline", async () => {
      const studyRes = await new GetCaseStudyBySlugHandler().execute({
        slug: "laser-loon",
      });
      const study = studyRes.success ? studyRes.data : null;
      expect(study).not.toBeNull();
      expect(study?.slug).toBe("laser-loon");
      expect(study?.title).toContain("Laser Loon");

      const allStudiesRes =
        await new ListPublishedCaseStudiesHandler().execute();
      const allStudies = allStudiesRes.success ? allStudiesRes.data : [];
      expect(allStudies.length).toBeGreaterThan(0);
      expect(allStudies.some((s) => s.slug === "laser-loon")).toBe(true);

      const allSlugs = allStudies.map((s) => s.slug);
      expect(allSlugs).toContain("laser-loon");
    });
  });

  describe("CDISC Auto-Fix Cryptographic UUID Identifier Generation (Targeted UUID Autofix Repair)", () => {
    it("ensures batch auto-fix generates unique cryptographic UUID identifiers across synchronous execution loops", () => {
      const mockProtocol: StudyProtocol = {
        id: "study_test_autofix",
        studyName: "Test Protocol",
        sponsor: "Test Pharma",
        therapeuticArea: "Oncology",
        phase: "Phase I",
        protocolNumber: "PROTOCOL-001",
        version: "1.0",
        lastModified: "2026-08-20",
        codelists: [],
        branding: {
          primaryColor: "#000000",
          accentColor: "#000000",
          organizationName: "Test Pharma",
          footerText: "Confidential",
        },
        forms: [
          {
            id: "form_demographics_empty",
            name: "Demographics",
            domain: "DM",
            description: "Demographics domain missing all core variables",
            version: "1.0",
            rules: [],
            sections: [],
          },
          {
            id: "form_vitals_empty",
            name: "Vital Signs",
            domain: "VS",
            description: "Vital signs domain missing all core variables",
            version: "1.0",
            rules: [],
            sections: [],
          },
        ],
        visits: [
          {
            id: "v1",
            oid: "SE.V1",
            name: "Screening",
            visitType: "Scheduled",
            targetDay: 0,
            windowBefore: 0,
            windowAfter: 0,
            assignedFormIds: ["form_demographics_empty", "form_vitals_empty"],
          },
        ],
      };

      const { updatedStudy, fixedCount } = autoFixAllViolations(mockProtocol);
      expect(fixedCount).toBeGreaterThan(0);

      const generatedFieldIds = updatedStudy.forms
        .flatMap((f) => f.sections)
        .flatMap((s) => s.fields)
        .map((f) => f.id);

      const generatedSectionIds = updatedStudy.forms
        .flatMap((f) => f.sections)
        .map((s) => s.id);

      // Verify no duplicate field or section IDs exist
      const uniqueFieldIds = new Set(generatedFieldIds);
      const uniqueSectionIds = new Set(generatedSectionIds);

      expect(uniqueFieldIds.size).toBe(generatedFieldIds.length);
      expect(uniqueSectionIds.size).toBe(generatedSectionIds.length);

      // Verify high-entropy UUID format
      const uuidPattern =
        /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;
      generatedFieldIds.forEach((id) => {
        expect(id).toMatch(uuidPattern);
      });
      generatedSectionIds.forEach((id) => {
        expect(id).toMatch(uuidPattern);
      });
    });
  });

  describe("RetroLabyrinth Canvas Loop Pathfinding Memoization", () => {
    it("ensures Traveling Salesman pathfinding tour calculation is memoized at component level", () => {
      // The game's code lives in its session since #2376.
      const retroLabyrinthPath = path.resolve(
        __dirname,
        "../components/retro-labyrinth/useRetroLabyrinthSession.ts"
      );
      const code = fs.readFileSync(retroLabyrinthPath, "utf-8");

      expect(code).toContain("useMemo");
      expect(code).toContain("const tspTour = useMemo(");
      expect(code).toContain("computeShortestTour(");
      expect(code).toContain("tspTour,");

      // Verify computeShortestTour is not invoked inside the real-time canvas drawing loop
      const loopStart = code.indexOf(
        "useAnimationFrame(",
        code.indexOf("// Main Real-Time Game Loop")
      );
      const loopEnd = code.indexOf("isActive: isLoopActive", loopStart);
      expect(loopStart).toBeGreaterThan(-1);
      expect(loopEnd).toBeGreaterThan(loopStart);
      const loopBody = code.slice(loopStart, loopEnd);

      expect(loopBody).not.toContain("computeShortestTour(");
      // The loop hands the memoized tour to the painter, which draws it as is.
      const painter = fs.readFileSync(
        path.resolve(
          __dirname,
          "../components/retro-labyrinth/parts/paint-maze.ts"
        ),
        "utf-8"
      );
      expect(painter).toContain("const tour = tspTour;");
      expect(painter).not.toContain("computeShortestTour(");
    });
  });

  describe("CDISC ODM XML Subject Matching & Attribute Escaping Protocol (Requirement 1-4)", () => {
    it("guarantees complete subject record isolation without substring data leaks across subject IDs", () => {
      const subj1: ClinicalSubject = {
        id: "s-1",
        subjectLabel: "1",
        studySite: "Site 001 (Main)",
        observations: [
          {
            id: "o-1",
            field: "Weight",
            rawValue: "70",
            currentValue: "70 kg",
            destination: "VS",
            isResolved: true,
          },
        ],
        status: "submitted",
        timeRemaining: 30,
        maxTime: 30,
        createdAt: 1000,
      };

      const subj10: ClinicalSubject = {
        id: "s-10",
        subjectLabel: "10",
        studySite: "Site 001 (Main)",
        observations: [
          {
            id: "o-10",
            field: "Weight",
            rawValue: "85",
            currentValue: "85 kg (subj 10 data)",
            destination: "VS",
            isResolved: true,
          },
        ],
        status: "submitted",
        timeRemaining: 30,
        maxTime: 30,
        createdAt: 1000,
      };

      const subj11: ClinicalSubject = {
        id: "s-11",
        subjectLabel: "11",
        studySite: "Site 001 (Main)",
        observations: [
          {
            id: "o-11",
            field: "Weight",
            rawValue: "92",
            currentValue: "92 kg (subj 11 data)",
            destination: "VS",
            isResolved: true,
          },
        ],
        status: "submitted",
        timeRemaining: 30,
        maxTime: 30,
        createdAt: 1000,
      };

      const sdtmDataset = generateSDTMDataset([subj1, subj10, subj11]);
      const xmlSubj1 = exportToCDISCODMXML([subj1], sdtmDataset);

      expect(xmlSubj1).toContain('SubjectKey="1"');
      expect(xmlSubj1).toContain("70 kg");
      expect(xmlSubj1).not.toContain("85 kg (subj 10 data)");
      expect(xmlSubj1).not.toContain("92 kg (subj 11 data)");
    });

    it("guarantees 100% valid XML entity escaping across exported attributes containing reserved XML characters", () => {
      const specialStudy = {
        ...ONCOLOGY_RECIST_PRESET,
        protocolNumber: 'P&1<2>"3"',
        version: 'v&1"2"',
        visits: [
          {
            id: "v_&1<2>",
            oid: "SE.VIS&1<2>",
            name: "Visit &1",
            visitType: "Scheduled" as const,
            targetDay: 1,
            windowBefore: 0,
            windowAfter: 0,
            assignedFormIds: ["f_&1<2>"],
          },
        ],
        forms: [
          {
            id: "f_&1<2>",
            name: "Form &1",
            description: "Special test form",
            domain: "DM&LB",
            version: "1.0",
            rules: [],
            sections: [
              {
                id: "sec_&1",
                title: "Section &1",
                fields: [
                  {
                    id: "field_&1",
                    variableName: 'VAR_&1<2>"3"',
                    label: "Label &1 <2>",
                    dataType: "text" as const,
                    columnSpan: 6,
                    required: true,
                    codelistId: "CL_&1",
                  },
                ],
              },
            ],
          },
        ],
      };

      const xml = exportStudyToCdiscOdmXml(specialStudy);

      expect(xml).toContain('FileOID="ODM.P&amp;1&lt;2&gt;&quot;3&quot;.');
      expect(xml).toContain('Study OID="STUDY.P_1_2__3_"');
      expect(xml).toContain('MetaDataVersion OID="MDV.v&amp;1&quot;2&quot;"');
      expect(xml).toContain(
        'StudyEventRef StudyEventOID="SE.VIS&amp;1&lt;2&gt;"'
      );
      expect(xml).toContain('FormRef FormOID="FORM.f_&amp;1&lt;2&gt;"');
      expect(xml).toContain('FormDef OID="FORM.f_&amp;1&lt;2&gt;"');
      expect(xml).toContain(
        'ItemGroupRef ItemGroupOID="IG.DM&amp;LB.sec_&amp;1"'
      );
      expect(xml).toContain('ItemGroupDef OID="IG.DM&amp;LB.sec_&amp;1"');
      expect(xml).toContain(
        'ItemRef ItemOID="IT.f_&amp;1&lt;2&gt;.VAR_&amp;1&lt;2&gt;&quot;3&quot;"'
      );
      expect(xml).toContain(
        'ItemDef OID="IT.f_&amp;1&lt;2&gt;.VAR_&amp;1&lt;2&gt;&quot;3&quot;"'
      );
      expect(xml).toContain('CodeListOID="CL_&amp;1"');
    });
  });

  describe("Homepage Teaser Snippet Terminology Swap & Post-Substitution Truncation", () => {
    it("synchronously resolves compiled terminology tags prior to character truncation and strips raw markup", () => {
      const sampleContent =
        'An enterprise-grade **TypeScript** mapping pipeline that transforms raw `<span data-key="edc" data-term="digital trial forms" data-definition="def">Electronic Data Capture (EDC)</span>` datasets into compliant **<span data-key="cdisc-sdtm" data-term="standardized study domain tables" data-definition="Format for study datasets.">CDISC SDTM</span>** domains.';

      const simplifiedText = resolveSnippetTerminology(sampleContent, true);
      expect(simplifiedText).toContain("standardized study domain tables");
      expect(simplifiedText).toContain("digital trial forms");
      expect(simplifiedText).not.toContain("CDISC SDTM");
      expect(simplifiedText).not.toContain("data-key=");
      expect(simplifiedText).not.toContain("<span");

      const technicalText = resolveSnippetTerminology(sampleContent, false);
      expect(technicalText).toContain("CDISC SDTM");
      expect(technicalText).toContain("Electronic Data Capture (EDC)");
      expect(technicalText).not.toContain("standardized study domain tables");
      expect(technicalText).not.toContain("data-key=");
      expect(technicalText).not.toContain("<span");
    });
  });

  describe("CRF Health Calculator Safe Property Guard (Targeted Safe Property Guard)", () => {
    it("safely computes form health metrics for draft forms containing fields with undefined, null, or empty variable names", () => {
      const draftForm: CRFForm = {
        id: "form_draft",
        name: "Draft Vital Signs",
        domain: "VS",
        description: "Draft form with unassigned variable names",
        version: "1.0",
        sections: [
          {
            id: "sec_vs",
            title: "Measurements",
            fields: [
              fromPartial<CRFField>({
                id: "f1",
                label: "Systolic BP",
                dataType: "number",
                required: true,
                columnSpan: 6,
                // variableName undefined
              }),
              {
                id: "f2",
                variableName: fromAny(null),
                label: "Diastolic BP",
                dataType: "number",
                required: false,
                columnSpan: 6,
              },

              {
                id: "f3",
                variableName: "",
                label: "Heart Rate",
                dataType: "number",
                required: false,
                columnSpan: 6,
              },
              {
                id: "f4",
                variableName: "VSTESTCD",
                label: "Vital Signs Test Short Name",
                dataType: "text",
                required: true,
                columnSpan: 6,
              },
            ],
          },
        ],
        rules: [],
      };

      let metrics;
      expect(() => {
        metrics = computeFormHealthMetrics(draftForm);
      }).not.toThrow();

      expect(metrics).toBeDefined();
      expect(metrics!.totalFields).toBe(4);
      expect(metrics!.mandatoryFields).toBe(2);
      // VS core variables: ["VSTESTCD", "VSORRES", "VSDTC"]
      // Present: "VSTESTCD". Missing: "VSORRES", "VSDTC".
      expect(metrics!.missingCoreVariables).toEqual(["VSORRES", "VSDTC"]);
      // 1 of 3 core variables present = 33% conformance
      expect(metrics!.cdashConformancePercentage).toBe(33);
    });
  });

  describe("Telemetry Rate Limiter Circuit Breaker & Cooldown Fallback", () => {
    beforeEach(() => {
      _testCache.reset();
    });

    it("verifies 30-second circuit breaker cooldown prevents unhandled exception cascade on remote rate limit failure", async () => {
      const req = new NextRequest("http://localhost:3000/api/telemetry", {
        method: "POST",
        headers: { "x-forwarded-for": "192.0.2.55" },
      });

      const now = Date.now();
      const rlRes = await new CheckTelemetryRateLimitHandler().execute({
        request: req,
      });
      expect(rlRes.success).toBe(true);
      const res = rlRes.success
        ? rlRes.data
        : { limited: true, headers: undefined };

      // Verify valid rate limit object returned with fallback headers
      expect(res.limited).toBe(false);
      expect(res.headers).toBeDefined();
      expect(res.headers?.["X-RateLimit-Limit"]).toBe("100");
      expect(res.headers?.["X-RateLimit-Remaining"]).toBe("99");

      // Verify circuit breaker timestamp
      expect(_testCache.circuitBreakerCooldownUntil).toBeGreaterThanOrEqual(
        now
      );
    });
  });

  describe("WebSocket BufferUtil Masking & Neon Serverless Build Environment Guard", () => {
    it("guarantees WS_NO_BUFFER_UTIL and WS_NO_UTF_8_VALIDATE are set so frame masking never calls missing native bufferutil.mask", async () => {
      // Importing lib/db ensures environment initialization
      await import("@/lib/db");

      expect(process.env.WS_NO_BUFFER_UTIL).toBe("1");
      expect(process.env.WS_NO_UTF_8_VALIDATE).toBe("1");

      // Test pure JS frame masking implementation with buffer length >= 48 bytes
      // (the exact threshold where ws would otherwise call bufferUtil.mask)
      const bufferUtilPath = path.resolve(
        process.cwd(),
        "node_modules/ws/lib/buffer-util.js"
      );
      const bufferUtil =
        (await import(bufferUtilPath)).default ||
        (await import(bufferUtilPath));
      expect(typeof bufferUtil.mask).toBe("function");

      const source = Buffer.alloc(64, 0x41); // 64 bytes of 'A'
      const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
      const output = Buffer.alloc(64);

      expect(() => {
        bufferUtil.mask(source, mask, output, 0, 64);
      }).not.toThrow();

      // Verify masking XOR logic
      expect(output[0]).toBe(0x41 ^ 0x12);
      expect(output[1]).toBe(0x41 ^ 0x34);
    });
  });

  describe("Fog-State Prioritized Gesture Isolation & Defogging Regression", () => {
    it("ensures wipeScreenFog reduces fog level monotonically towards 0", () => {
      const state = createInitialState("fenix");
      state.fogLevel = 0.8;

      const wiped1 = wipeScreenFog(state, 140, 140, 35);
      expect(wiped1.fogLevel).toBeLessThan(0.8);
      expect(wiped1.fogLevel).toBeCloseTo(0.58, 2);

      const wiped2 = wipeScreenFog(wiped1, 140, 140, 35);
      expect(wiped2.fogLevel).toBeLessThan(wiped1.fogLevel);

      const wiped3 = wipeScreenFog(wiped2, 140, 140, 35);
      const wiped4 = wipeScreenFog(wiped3, 140, 140, 35);
      expect(wiped4.fogLevel).toBe(0);
    });
  });

  describe("Working With Duck - Interruption Suspension & State Preservation Regression (#602)", () => {
    it("preserves work progress, bladder, and excitement invariantly when game status is paused", () => {
      const state = createInitialDuckGameState(1);
      state.status = "running";
      state.workProgress = 42;
      state.excitement = 75;
      state.bladder = 30;

      // In paused status, stepping must not advance progress or decay stats
      const pausedState = { ...state, status: "paused" as const };
      const afterPauseStep = stepDuckGame(pausedState);

      expect(afterPauseStep.status).toBe("paused");
      expect(afterPauseStep.workProgress).toBe(42);
      expect(afterPauseStep.excitement).toBe(75);
      expect(afterPauseStep.bladder).toBe(30);
    });

    it("ensures terminal win and failed states cannot be unpaused or mutated by stepping", () => {
      const wonState = createInitialDuckGameState(1);
      wonState.status = "won";
      wonState.workProgress = 100;
      const steppedWon = stepDuckGame(wonState);
      expect(steppedWon.status).toBe("won");
      expect(steppedWon.workProgress).toBe(100);

      const failedState = createInitialDuckGameState(1);
      failedState.status = "failed";
      failedState.workProgress = 15;
      const steppedFailed = stepDuckGame(failedState);
      expect(steppedFailed.status).toBe("failed");
      expect(steppedFailed.workProgress).toBe(15);
    });
  });

  describe("Telemetry Raw and Daily Rollup Reconciliation (#1111)", () => {
    it("includes historical rollups and still counts live raw events without a database", async () => {
      const rawGroupBy = vi.fn().mockResolvedValue([
        {
          projectSlug: "/legacy",
          eventType: "page_view",
          _count: { id: 5 },
        },
      ]);
      const rollupGroupBy = vi.fn().mockResolvedValue([
        {
          projectSlug: "/legacy",
          eventType: "page_view",
          _sum: { count: 8 },
        },
        {
          projectSlug: "/archived",
          eventType: "project_click",
          _sum: { count: 3 },
        },
      ]);
      const transactionClient = {
        telemetryEvent: { groupBy: rawGroupBy },
        telemetryDailyRollup: { groupBy: rollupGroupBy },
      };
      const transaction = vi.fn(
        async (callback: (client: typeof transactionClient) => unknown) =>
          callback(transactionClient)
      );
      vi.stubEnv("PLAYWRIGHT_TEST", "");
      vi.doMock("@/lib/db", () => ({ prisma: { $transaction: transaction } }));
      vi.resetModules();

      try {
        const { ComputeTelemetryAggregateStatsHandler } =
          await import("@/lib/services");

        await expect(
          new ComputeTelemetryAggregateStatsHandler().execute()
        ).resolves.toEqual({
          success: true,
          data: {
            "/legacy": { views: 13, clicks: 0 },
            "/archived": { views: 0, clicks: 3 },
          },
        });
        expect(transaction).toHaveBeenCalledTimes(1);
      } finally {
        vi.doUnmock("@/lib/db");
        vi.resetModules();
        vi.unstubAllEnvs();
      }
    });
  });

  describe("Working With Duck - idle play cannot win a sprint (#1176)", () => {
    it("fails or stalls Sprint 1 when the player never touches Duck", () => {
      let seed = 42;
      const random = vi.spyOn(Math, "random").mockImplementation(() => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      });
      try {
        let state: ReturnType<typeof createInitialDuckGameState> = {
          ...createInitialDuckGameState(1),
          status: "running",
        };
        for (let t = 0; t < 60 * 300 && state.status === "running"; t++) {
          state = stepDuckGame(state);
        }
        expect(state.status).not.toBe("won");
      } finally {
        random.mockRestore();
      }
    });
  });

  describe("CRF SAS codelist comments regression (#1201)", () => {
    it("keeps the Yes/No format definition active after its NCI metadata", () => {
      const sas = exportStudyToSas(ONCOLOGY_RECIST_PRESET);

      expect(sas).toContain(
        "/* Codelist: No Yes Response (NY) | NCI Codelist: C66742 */\n  VALUE $NYF"
      );
      expect(sas).not.toContain("*/ */");
    });
  });

  describe("Neuro QA duplicate-edit regression (#1217)", () => {
    it("does not award a resolved case for repeated edits to one defect voxel", () => {
      const scenario = SCENARIOS.dura_inclusion;
      const volume = generateSyntheticVolume("dura_inclusion");
      const { min, max } = volume.defectRegion;
      let location: { x: number; y: number; z: number } | undefined;
      for (let z = min.z; z <= max.z && !location; z++) {
        for (let y = min.y; y <= max.y && !location; y++) {
          for (let x = min.x; x <= max.x; x++) {
            if (volume.labels[getIndex(x, y, z)] === 5) {
              location = { x, y, z };
              break;
            }
          }
        }
      }
      expect(location).toBeDefined();
      const edits = Array.from({ length: scenario.initialDefects }, () => ({
        ...location!,
        layer: "brainmask" as const,
        originalValue: 1,
        newValue: 0,
      }));

      const metrics = evaluateQAMetrics(scenario, volume, [], edits);
      expect(metrics.isResolved).toBe(false);
      expect(metrics.defectCount).toBeGreaterThan(0);
    });
  });

  describe("Proof workspace export regression (#1227)", () => {
    it("removes the generated Lean theorem when a completed graph is pruned", () => {
      const edges = [
        { source: "A", target: "C" },
        { source: "B", target: "C" },
        { source: "C", target: "E" },
        { source: "D", target: "E" },
      ];

      expect(exportWorkspaceProof("lean", edges, "modus-ponens")).toContain(
        "theorem modus_ponens_pipeline"
      );
      expect(
        exportWorkspaceProof("lean", edges.slice(0, -1), "modus-ponens")
      ).not.toContain("theorem modus_ponens_pipeline");
    });
  });

  describe("CRF PDF section page-break regression (#1101)", () => {
    it("allocates a new page before a section heading that lacks footer clearance", async () => {
      const study = createNearFooterSectionStudy();

      const blob = await generateStudyPdf(study, {
        mode: "blank",
        scope: "all",
        includeTableOfContents: false,
        includeSdtmAppendix: false,
      });
      const pdfSource = await blob.text();
      const pageCount = Number(pdfSource.match(/\/Count\s+(\d+)\b/)?.[1]);

      expect(pageCount).toBe(3);
    });
  });

  describe("Laser Loon - enemy contact costs the loon a hit (#1186)", () => {
    it("an enemy touching the loon takes a hit, and the shield absorbs it", () => {
      const enemy = fromPartial<LoonTarget>({
        x: 120,
        y: 180,
        radius: 20,
        hp: 1,
        frozenTimer: 0,
      });
      const input = {
        targets: [enemy],
        loonX: 120,
        loonY: 180,
        hitsLeft: LOON_MAX_HITS,
        invulnerableUntil: 0,
        now: 1000,
        shielded: false,
      };

      const hit = resolveLoonCollision(input);
      expect(hit.outcome).toBe("hit");
      expect(hit.hitsLeft).toBe(LOON_MAX_HITS - 1);

      const blocked = resolveLoonCollision({ ...input, shielded: true });
      expect(blocked.outcome).toBe("blocked");
      expect(blocked.hitsLeft).toBe(LOON_MAX_HITS);
    });
  });
});

describe("Sandbox target regression (#1234)", () => {
  it("does not discharge a root goal when ring targets a child variable", async () => {
    const { SandboxMode } =
      await import("@/components/QuasiPerfectPuzzler/SandboxMode");
    const { render, screen, fireEvent, cleanup } =
      await import("@testing-library/react/pure");
    try {
      render(React.createElement(SandboxMode));
      fireEvent.click(screen.getByRole("button", { name: /^Tactic ring\./ }));
      fireEvent.click(
        screen.getAllByRole("button", {
          name: "Variable node with value a. Expression: a",
        })[0]
      );
      expect(screen.queryByText("Q.E.D. (Proof Complete)")).toBeNull();
      expect(
        screen.getByRole("button", { name: /^Goal\. Equality node/ })
      ).toBeDefined();
    } finally {
      cleanup();
    }
  });
});

describe("Custom Proof session regression (#1225)", () => {
  it("exports changed visitor formulas instead of the shared default theorem", async () => {
    const { createCustomTheorem } = await import("@/lib/proof-custom");
    const theorem = createCustomTheorem(["A", "A -> B", "B -> C"], "C");
    const output = exportWorkspaceProof("markdown", [], theorem);
    expect(output).toContain("A -> B");
    expect(output).not.toContain("P → Q");
  });
});

describe("Mermaid proof export encodes labels (#3827)", () => {
  it("cannot let a quote in a label end the node and add syntax", async () => {
    const { THEOREMS } = await import("@/lib/proof");
    const base = THEOREMS["modus-ponens"];
    const output = exportWorkspaceProof("mermaid", [], {
      ...base,
      nodes: [{ ...base.nodes[0], id: "A", label: 'P"] --> X["owned' }],
    });
    expect(output).toContain(
      'Node_A["✔ [Node A] P#quot;] --#62; X[#quot;owned'
    );
    expect(output).not.toContain("Node_X");
    expect(output).not.toContain('\\"');
  });
});

describe("Garmin setup options reach the engine (#1209)", () => {
  it("maps difficulty and loadout ids to distinct, testable engine parameters", async () => {
    const { resolveRunTuning, DEFAULT_RUN_TUNING } =
      await import("@/lib/garmin/engine");
    expect(resolveRunTuning("normal", "standard-ram")).toEqual(
      DEFAULT_RUN_TUNING
    );
    expect(resolveRunTuning("nope", "nope")).toEqual(DEFAULT_RUN_TUNING);
    const casual = resolveRunTuning("casual", "standard-ram");
    const hard = resolveRunTuning("hard", "standard-ram");
    expect(casual.obstacleSpeedScale).toBeLessThan(1);
    expect(hard.obstacleSpeedScale).toBeGreaterThan(1);
    expect(casual.obstacleIntervalScale).toBeGreaterThan(1);
    expect(hard.allocIntervalScale).toBeLessThan(1);
    expect(resolveRunTuning("normal", "low-power").gcFreezeMs).toBe(350);
    expect(resolveRunTuning("normal", "overclocked").gcBonusFreedKb).toBe(2);
  });

  it("startGame carries the tuning into the run and keeps it on restart", async () => {
    const { createInitialState, startGame, resolveRunTuning } =
      await import("@/lib/garmin/engine");
    const tuning = resolveRunTuning("hard", "low-power");
    const run = startGame(createInitialState("fenix", 0), "fenix", tuning);
    expect(run.gameState).toBe("playing");
    expect(run.tuning).toEqual(tuning);
    expect(startGame(run).tuning).toEqual(tuning);
  });

  it("the loadout changes GC freeze length and battery drain", async () => {
    const {
      createInitialState,
      startGame,
      resolveRunTuning,
      triggerGarbageCollection,
      updateGameSimulation,
    } = await import("@/lib/garmin/engine");
    const run = (loadout: string) =>
      startGame(
        createInitialState("fenix", 0),
        "fenix",
        resolveRunTuning("normal", loadout)
      );
    // GC is a no-op on an empty heap (#1213), so seed collectible garbage.
    const withGarbage = (state: ReturnType<typeof run>) => ({
      ...state,
      variables: [
        ...state.variables,
        {
          id: 9001,
          name: "leakedBuffer",
          type: "array" as const,
          sizeKb: 8,
          allocatedAt: 0,
        },
      ],
    });
    expect(
      triggerGarbageCollection(withGarbage(run("standard-ram"))).state.gcTimerMs
    ).toBe(500);
    expect(
      triggerGarbageCollection(withGarbage(run("low-power"))).state.gcTimerMs
    ).toBe(350);
    const drained = (loadout: string) =>
      100 -
      updateGameSimulation({ ...run(loadout), lastAllocTime: Date.now() }, 1000)
        .battery;
    expect(drained("low-power")).toBeLessThan(drained("standard-ram"));
    expect(drained("overclocked")).toBeGreaterThan(drained("standard-ram"));
  });

  it("the difficulty changes obstacle speed", async () => {
    const {
      createInitialState,
      startGame,
      resolveRunTuning,
      updateGameSimulation,
    } = await import("@/lib/garmin/engine");
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const speed = (difficulty: string) => {
        const state = startGame(
          createInitialState("fenix", 0),
          "fenix",
          resolveRunTuning(difficulty, "standard-ram")
        );
        const next = updateGameSimulation(
          { ...state, lastAllocTime: Date.now(), lastObstacleTime: 0 },
          16
        );
        return next.obstacles[0]?.speed ?? 0;
      };
      expect(speed("casual")).toBeGreaterThan(0);
      expect(speed("casual")).toBeLessThan(speed("normal"));
      expect(speed("hard")).toBeGreaterThan(speed("normal"));
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe("Garmin NV flash clear survives a restart (#1210)", () => {
  it("does not re-seed the default flash entry after a clear", async () => {
    const store: Record<string, string> = {};
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => {
          store[k] = String(v);
        },
        removeItem: (k: string) => {
          delete store[k];
        },
      },
    });
    const { createInitialState, clearFlashStorage } =
      await import("@/lib/garmin/engine");
    // First boot seeds sys_log.dat.
    const first = createInitialState("fenix", 0);
    expect(first.allocatedFlashKb).toBe(4);
    const cleared = clearFlashStorage(first);
    expect(cleared.flashVariables).toEqual([]);
    expect(cleared.flashFiles).toEqual([]);
    // A fresh initialization must stay empty.
    const reboot = createInitialState("fenix", 0);
    expect(reboot.allocatedFlashKb).toBe(0);
    expect(reboot.flashVariables).toEqual([]);
    expect(reboot.flashFiles).toEqual([]);
  });
});

describe("Quasi-Perfect progress: best score survives weaker replays (#1230)", () => {
  const mk = (over: Partial<LevelScore>): LevelScore => ({
    levelId: 1,
    completed: true,
    usedSorry: false,
    remainingRam: 20,
    stars: 2,
    morality: 100,
    timestamp: 1,
    ...over,
  });

  it("never lets a sorry replay erase an honest proof", () => {
    const honest = mk({});
    const sorry = mk({
      usedSorry: true,
      stars: 0,
      morality: -100,
      timestamp: 2,
    });
    expect(mergeLevelScore(honest, sorry)).toBe(honest);
  });

  it("lets an honest proof replace a sorry admission", () => {
    const sorry = mk({ usedSorry: true, stars: 0, morality: -100 });
    const honest = mk({ timestamp: 2 });
    expect(mergeLevelScore(sorry, honest)).toBe(honest);
  });

  it("keeps higher stars, then more RAM, and ignores equal replays", () => {
    const base = mk({});
    expect(mergeLevelScore(base, mk({ stars: 1 }))).toBe(base);
    const better = mk({ stars: 3 });
    expect(mergeLevelScore(base, better)).toBe(better);
    const moreRam = mk({ remainingRam: 25 });
    expect(mergeLevelScore(base, moreRam)).toBe(moreRam);
    expect(mergeLevelScore(base, mk({ timestamp: 9 }))).toBe(base);
  });

  it("accepts the first score", () => {
    const first = mk({});
    expect(mergeLevelScore(undefined, first)).toBe(first);
  });
});

describe("Quasi-Perfect resume level and RAM rules (#1650, #1651)", () => {
  it("resumes a saved level and falls back to Level 1 on a corrupt index", () => {
    const levels = puzzleLevels;
    expect(
      resolveResumeLevelIndex(
        parseGameProgress('{"completedLevels":{},"currentLevelIndex":4}'),
        levels
      )
    ).toBe(4);
    expect(
      resolveResumeLevelIndex(
        parseGameProgress('{"completedLevels":{},"currentLevelIndex":-3}'),
        levels
      )
    ).toBe(0);
    expect(resolveResumeLevelIndex(parseGameProgress("not json"), levels)).toBe(
      0
    );
  });

  it("refuses sorry at 0 GB and allows it while RAM remains", () => {
    expect(getTacticBlock(tacticDefs.sorry, 0)?.reason).toBe("exhausted");
    expect(getTacticBlock(tacticDefs.sorry, 0.5)).toBeNull();
  });

  it("reports simp's no-progress charge from its failureCost", () => {
    const x: ASTNode = { id: "x", type: "Variable", value: "x" };
    const result = tacticDefs.simp.execute(x, x, []);
    expect(result.ramConsumed).toBe(tacticDefs.simp.failureCost);
    expect(result.message).toContain(`${tacticDefs.simp.failureCost} GB`);
  });
});

describe("Garmin progression is refresh-rate independent (#1212)", () => {
  const simulate = (hz: number, seconds: number, isLightOn = false) => {
    const step = 1000 / hz;
    let state: GameEngineState = {
      ...startGame(createInitialState("fenix", 0), "fenix"),
      isLightOn,
      // No course gaps, course foes or props for a runner that never jumps
      // (#1950, #1991, #1992).
      course: EMPTY_COURSE,
      props: EMPTY_PROPS,
      foes: [],
    };
    for (let i = 0; i < Math.round(seconds * hz); i++) {
      // Keep the run alive: no spawns, no random allocation crashes.
      state = updateGameSimulation(
        {
          ...state,
          obstacles: [],
          lastAllocTime: Date.now(),
          lastObstacleTime: Date.now() + 60_000,
        },
        step
      );
    }
    return state;
  };

  it("gives equal score and distance after equal time at 30, 60 and 120 Hz", () => {
    const runs = [30, 60, 120].map((hz) => simulate(hz, 10));
    for (const run of runs) {
      expect(run.score).toBeGreaterThanOrEqual(598);
      expect(run.score).toBeLessThanOrEqual(602);
      expect(run.distanceMeters).toBeCloseTo(150, 0);
    }
  });

  it("drains the battery at 0.1 percent a second with the light off at any rate", () => {
    for (const hz of [30, 60, 120]) {
      expect(100 - simulate(hz, 10).battery).toBeCloseTo(1, 1);
    }
  });

  it("drains 0.4 percent a second with the backlight on at any rate", () => {
    for (const hz of [30, 60, 120]) {
      expect(100 - simulate(hz, 10, true).battery).toBeCloseTo(4, 1);
    }
  });

  it("reaches power loss through normal ticks, not only the debug drain", () => {
    let state: GameEngineState = {
      ...startGame(createInitialState("fenix", 0), "fenix"),
      isLightOn: true,
      battery: 0.5,
    };
    for (let i = 0; i < 600 && state.gameState === "playing"; i++) {
      state = updateGameSimulation(
        {
          ...state,
          obstacles: [],
          lastAllocTime: Date.now(),
          lastObstacleTime: Date.now() + 60_000,
        },
        1000 / 60
      );
    }
    expect(state.gameState).toBe("shutdown");
    expect(state.crashReport?.errorType).toBe("Power Loss");
  });

  it("keeps sub-tick thermal decay from stalling at high refresh rates", () => {
    let state: GameEngineState = {
      ...startGame(createInitialState("fenix", 0), "fenix"),
      thermalStress: 0.5,
      fogLevel: 0.5,
      course: EMPTY_COURSE,
    };
    for (let i = 0; i < 120 * 4; i++) {
      state = updateGameSimulation(
        {
          ...state,
          obstacles: [],
          lastAllocTime: Date.now(),
          lastObstacleTime: Date.now() + 60_000,
        },
        1000 / 120
      );
    }
    // 4 s at 1/14900 per ms is about 0.27 of decay.
    expect(state.thermalStress).toBeLessThan(0.3);
  });
});

describe("Garmin obstacles crash with their own type (#1318)", () => {
  it("maps NULL to Null Pointer and STK to Stack Overflow", async () => {
    const { createInitialState, startGame, updateGameSimulation, GROUND_Y } =
      await import("@/lib/garmin/engine");
    const crash = (type: "null_pointer" | "stack_overflow", label: string) =>
      updateGameSimulation(
        {
          ...startGame(createInitialState("fenix", 0), "fenix"),
          // On the last life a hit ends the run with its own report (#1988).
          lives: 1,
          lastObstacleTime: Date.now() + 60_000,
          obstacles: [
            {
              id: 1,
              x: 52,
              y: GROUND_Y - 20,
              width: 16,
              height: 20,
              type,
              label,
              speed: 2.2,
            },
          ],
        },
        16.6
      ).crashReport?.errorType;
    expect(crash("null_pointer", "NULL")).toBe("Null Pointer");
    expect(crash("stack_overflow", "STK")).toBe("Stack Overflow");
  });
});

describe("Clinical Trial Chaos phase-clear report counts the final CRF (#1609)", () => {
  it("reports a 100% clean rate when every CRF of the phase was clean", async () => {
    const {
      buildInspectionReport,
      createInitialAuditorState,
      createInitialScoreState,
      PHASE_TARGETS,
      settleSubmission,
    } = await import("@/lib/clinical-trial-chaos");
    const clean = (id: string): ClinicalSubject => ({
      id,
      subjectLabel: id,
      studySite: "Site 001",
      observations: [
        {
          id: `${id}-obs`,
          field: "Weight",
          rawValue: "70 kg",
          currentValue: "70 kg",
          destination: "VS",
          isResolved: true,
        },
      ],
      status: "queued",
      timeRemaining: 30,
      maxTime: 60,
      createdAt: 1,
    });

    let score = createInitialScoreState();
    let phaseCleared = false;
    for (let i = 0; i < PHASE_TARGETS[1]; i++) {
      const outcome = settleSubmission(
        score,
        clean(`S-${i}`),
        true,
        "campaign",
        1
      );
      score = outcome.scoreState;
      phaseCleared = outcome.phaseCleared;
    }
    expect(phaseCleared).toBe(true);
    expect(
      buildInspectionReport(
        score,
        createInitialAuditorState(),
        [],
        [],
        null,
        []
      ).cleanRate
    ).toBe(100);

    // The component grades the phase on the settled score, not on the score
    // before the final CRF with only the submission count bumped.
    const code = readChaosSources();
    expect(code).not.toContain(
      "subjectsSubmitted: scoreState.subjectsSubmitted + 1"
    );
  });
});

describe("Clinical Trial Chaos auditor resumes after a Coffee Break (#1610)", () => {
  it("un-freezes the auditor when a wrong fix raised suspicion during the break", async () => {
    const {
      createInitialAuditorState,
      createInitialPowerUpInventory,
      createInitialScoreState,
      raiseAuditorSuspicion,
      spendPowerUp,
      startCoffeeBreak,
      tickShiftClocks,
    } = await import("@/lib/clinical-trial-chaos");
    const auditor = raiseAuditorSuspicion(
      startCoffeeBreak(createInitialAuditorState()),
      10
    );
    const tick = tickShiftClocks(
      {
        subjects: [],
        auditor,
        scoreState: createInitialScoreState(),
        powerUps: spendPowerUp(
          createInitialPowerUpInventory(),
          "fda-coffee-break"
        ),
        amendment: null,
      },
      9
    );
    expect(tick.coffeeBreakEnded).toBe(true);
    expect(tick.auditor.behavior).toBe("patrolling");
    expect(tick.auditor.isPaused).toBe(false);
  });
});

// Behavioural reproductions live in __tests__/arcade-animation-loops.test.tsx.
describe("Arcade loops read current state (#1628)", () => {
  // Retro Labyrinth's loop lives in its session since #2376.
  const readLabyrinthSession = () =>
    fs.readFileSync(
      path.resolve(
        __dirname,
        "../components/retro-labyrinth/useRetroLabyrinthSession.ts"
      ),
      "utf-8"
    );
  const loopBody = (code: string, marker: string, end: string) => {
    const start = code.indexOf("useAnimationFrame(", code.indexOf(marker));
    const stop = code.indexOf(end, start);
    expect(start).toBeGreaterThan(-1);
    expect(stop).toBeGreaterThan(start);
    return code.slice(start, stop);
  };

  it("expires Retro Labyrinth side effects on the clock that stamps them", async () => {
    const { fireWeapon, DEFAULT_WEAPONS } = await import("@/lib/dungeon");
    const nowMs = 1_800_000_000_000;
    const res = fireWeapon(
      "npm_install",
      DEFAULT_WEAPONS,
      1,
      1,
      80,
      80,
      [],
      undefined,
      nowMs,
      32
    );
    expect(res.activeSideEffect?.expiresAt).toBe(nowMs + 4000);

    const labyrinth = readLabyrinthSession();
    expect(labyrinth).toContain("const simNowMs = simClockMsRef.current;");
    const body = loopBody(
      labyrinth,
      "// Main Real-Time Game Loop",
      "isActive: isLoopActive"
    );
    expect(body).toContain("const timestamp = simClockMsRef.current;");
    expect(body).toContain("activeSideEffect.expiresAt <= timestamp");
  });

  it("reads the current Retro Labyrinth rooms and Clinical Chaos subjects", () => {
    const labyrinth = readLabyrinthSession();
    expect(labyrinth).not.toContain("loopCampaignRoomsRef");
    expect(labyrinth).toContain("campaignRoomsRef.current = campaignRooms;");

    const chaos = readChaosSources();
    expect(chaos).not.toContain("loopStartSubjects");
    const body = loopBody(
      chaos,
      "// 17. Main Game Loop Tick",
      "isActive: playState"
    );
    expect(body).toContain("renderedLoopStateRef.current");
  });
});

describe("Working With Duck - a paused sprint ignores player actions (#1645)", () => {
  const paused = (): WorkingWithDuckState => ({
    ...createInitialDuckGameState(1),
    status: "paused",
    excitement: 42,
    totalScore: 1046,
  });

  it("treats, tricks, drags and scene entry are no-ops while paused", () => {
    const state = paused();
    expect(giveTreat(state)).toBe(state);
    expect(performTrick(state, "SIT")).toBe(state);
    expect(startDraggingDuck(state)).toBe(state);
    expect(dragDuckTo(state, 700, 400)).toBe(state);
    expect(enterDogPark(state)).toBe(state);
  });

  it("does not bank the Back Door potty bonus while paused", () => {
    const base = paused();
    const held: WorkingWithDuckState = {
      ...base,
      // The trip only pays when Duck needed to go.
      bladder: 80,
      duck: {
        ...base.duck,
        state: "DRAGGED",
        x: BACK_DOOR_BOUNDS.x + 10,
        y: BACK_DOOR_BOUNDS.y + 10,
      },
    };
    expect(releaseDuck(held).totalScore).toBe(1046);
    expect(
      releaseDuck({ ...held, status: "running" }).totalScore
    ).toBeGreaterThan(1046);
  });
});

describe("Working With Duck: an emergency cannot be lifted away", () => {
  it("resumes a potty countdown when Duck is picked up and put down", () => {
    const base = createInitialDuckGameState(1, "campaign");
    const sniffing: WorkingWithDuckState = {
      ...base,
      status: "running",
      bladder: 100,
      duck: { ...base.duck, state: "SNIFFING_POTTY", sniffCountdown: 40 },
    };
    const down = releaseDuck(startDraggingDuck(sniffing));
    expect(down.duck.state).toBe("SNIFFING_POTTY");
    expect(down.duck.sniffCountdown).toBe(40);
  });
});

describe("Retro Labyrinth pass-4 playtest (#1665, #1667, #1668, #1669)", () => {
  // The view and, since #2376, the session that holds the game's rules.
  const labyrinth = () =>
    [
      "../components/retro-labyrinth/parts/LabyrinthLayout.tsx",
      "../components/retro-labyrinth/useRetroLabyrinthSession.ts",
    ]
      .map((file) => fs.readFileSync(path.resolve(__dirname, file), "utf-8"))
      .join("\n");

  it("charges HP for enemy contact without ending the run (#1665)", async () => {
    const { updateEnemyAI } = await import("@/lib/dungeon");
    const grid = Array.from({ length: 9 }, () => Array(15).fill(" "));
    const res = updateEnemyAI(
      [
        fromPartial({
          id: "d",
          type: "drone",
          x: 4,
          y: 4,
          hp: 40,
          maxHp: 40,
          state: "patrol",
          patrolDir: "right",
        }),
      ],
      grid,
      5,
      4,
      333
    );
    expect(res.damageToPlayer).toBe(25);
    expect(res.updatedEnemies[0]).toMatchObject({ x: 4, y: 4 });
    expect(labyrinth()).not.toContain("caughtPlayer");
  });

  it("keeps patrols on the floor and moves up patrols up (#1665)", async () => {
    const { updateEnemyAI, isEnemyWalkable, generateRoguelikeCampaign } =
      await import("@/lib/dungeon");
    for (const room of generateRoguelikeCampaign()) {
      let enemies = room.enemies;
      for (let step = 0; step < 60; step++) {
        enemies = updateEnemyAI(enemies, room.grid, 0, 0, 333).updatedEnemies;
        for (const e of enemies) {
          expect(isEnemyWalkable(room.grid, e.x, e.y), room.id).toBe(true);
        }
      }
    }
  });

  it("leaves no static drone copy in campaign rooms (#1665)", () => {
    const code = labyrinth();
    const branchStart = code.indexOf(
      "const activeRunMode = targetRunMode ?? runModeRef.current;"
    );
    const branchEnd = code.indexOf("const fov = calculateFOV(", branchStart);
    expect(branchStart).toBeGreaterThan(-1);
    expect(branchEnd).toBeGreaterThan(branchStart);
    const roguelikeBranch = code.slice(branchStart, branchEnd);
    // Sweeping drones come only from the room's own list (#2273), never as a
    // copy of its patrol drones.
    expect(roguelikeBranch).toContain("setDrones(currentRoom.drones ?? []);");
    expect(roguelikeBranch).not.toContain('filter((e) => e.type === "drone")');
  });

  it("moves enemies and boss volleys on elapsed time (#1665)", async () => {
    const {
      createFaceForgeBoss,
      updateFaceForgeBoss,
      BOSS_REFERENCE_FRAME_MS,
    } = await import("@/lib/dungeon");
    const fired = updateFaceForgeBoss(
      createFaceForgeBoss(7, 4),
      1,
      4,
      5000,
      15,
      9,
      undefined,
      0
    ).updatedBoss;
    const full = updateFaceForgeBoss(
      fired,
      1,
      4,
      5001,
      15,
      9,
      undefined,
      BOSS_REFERENCE_FRAME_MS
    );
    const half = updateFaceForgeBoss(
      fired,
      1,
      4,
      5001,
      15,
      9,
      undefined,
      BOSS_REFERENCE_FRAME_MS / 2
    );
    const dFull = Math.abs(
      full.updatedBoss.projectiles[0].x - fired.projectiles[0].x
    );
    const dHalf = Math.abs(
      half.updatedBoss.projectiles[0].x - fired.projectiles[0].x
    );
    expect(dHalf).toBeCloseTo(dFull / 2, 6);
    expect(labyrinth()).not.toContain("Math.random() < 0.05");
    expect(labyrinth()).not.toContain("Math.random() < 0.04");
  });

  it("restores weapon ammo on retry (#1667)", () => {
    const code = labyrinth();
    const restart = code.slice(
      code.indexOf("const handleRestart = useCallback("),
      code.indexOf("}, [gameMode, stage, roomIndex, loadRoom]);")
    );
    expect(restart).toContain("setWeapons(entry.weapons);");
  });

  it("scores each crypto coin once at the exit (#1668)", async () => {
    const { computeRoomExitScore } = await import("@/lib/dungeon");
    const room1 = computeRoomExitScore(900, 5, 200);
    expect(computeRoomExitScore(room1, 5, 0)).toBe(room1 + 900);
    expect(labyrinth()).not.toContain(
      "score + Math.max(100, 1000 - nextMoves * 20) + cryptoBounty"
    );
  });

  it("pauses for the manual and swallows overlay keys (#1669)", () => {
    const code = labyrinth();
    expect(code).toContain('data-field-manual="retro-labyrinth"');
    expect(code).toContain("onOpenChange={handleManualOpenChange}");
    expect(code).toContain("OVERLAY_CONSUMED_KEYS.has(event.key)");
  });
});

describe("Clinical Trial Chaos pass-4 fixes (#1670, #1671, #1672, #1673)", () => {
  const readChaos = () => readChaosSources();

  it("#1670: reports expired subjects as expiries, not as submissions", async () => {
    const {
      createInitialAuditorState,
      createInitialScoreState,
      generateBIMOReport,
      getViolationBreakdown,
      recordExpiredSubjects,
    } = await import("@/lib/clinical-trial-chaos");
    const score = recordExpiredSubjects(
      {
        ...createInitialScoreState(),
        subjectsSubmitted: 5,
        cleanSubmissions: 5,
      },
      4
    );
    const report = generateBIMOReport(score, createInitialAuditorState(), []);
    expect(report.expiredCRFs).toBe(4);
    expect(report.findings.map((f) => f.description).join(" ")).not.toContain(
      "submitted with unresolved"
    );
    expect(getViolationBreakdown(score, 0)).toMatchObject({
      expired: 4,
      misrouted: 0,
      total: 4,
    });
  });

  it("#1671: the fix, signature and pause dialogs use the shared focus trap", () => {
    const code = readChaos();
    expect(code).toContain('from "@/hooks/useFocusTrap"');
    for (const ref of [
      "ref={fixDialogRef}",
      "ref={signatureDialogRef}",
      "ref={pauseDialogRef}",
    ]) {
      expect(code).toContain(ref);
    }
  });

  it("#1672: a pause or the Field Manual holds the shift clocks", async () => {
    const { getShiftTickSeconds, isShiftClockHalted } =
      await import("@/lib/clinical-trial-chaos");
    expect(
      getShiftTickSeconds(80, isShiftClockHalted({ userPaused: true }))
    ).toBe(0);
    expect(
      getShiftTickSeconds(80, isShiftClockHalted({ manualOpen: true }))
    ).toBe(0);
    expect(readChaos()).toContain("onOpenChange={setIsManualOpen}");
  });

  it("#1673: lifelines skip a clean dossier and each phase counts from zero", async () => {
    const {
      canActivatePowerUp,
      createInitialPowerUpInventory,
      createInitialScoreState,
      getNextShiftScoreState,
      getPhaseProgress,
      PHASE_TARGETS,
    } = await import("@/lib/clinical-trial-chaos");
    const inventory = createInitialPowerUpInventory();
    inventory["auto-clean"] = {
      ...inventory["auto-clean"],
      charge: inventory["auto-clean"].maxCharge,
    };
    expect(
      canActivatePowerUp(inventory, "auto-clean", true, { observations: [] })
    ).toBe(false);
    const phase2 = getNextShiftScoreState(
      {
        ...createInitialScoreState(),
        subjectsSubmitted: 5,
      },
      true,
      0
    );
    // Only the display is per phase: Phase 2 still clears at 8 in total.
    expect(getPhaseProgress(phase2, "campaign", 2)).toEqual({
      locked: 0,
      target: PHASE_TARGETS[2] - PHASE_TARGETS[1],
    });
  });
  describe("CRF native Universal JSON format detection (#1785)", () => {
    it("labels the studio's own JSON export as Universal CRF JSON, not USDM", async () => {
      const {
        detectAndParseStudyFile,
        exportUniversalCrfJson,
        exportStudyToUsdm,
      } = await import("@/lib/crf");
      const native = exportUniversalCrfJson(ONCOLOGY_RECIST_PRESET);
      const nativeResult = detectAndParseStudyFile(native, "study.json");
      expect(nativeResult.format).toBe("json_universal");
      expect(nativeResult.formatLabel).toBe("Universal CRF JSON");

      const usdm = exportStudyToUsdm(ONCOLOGY_RECIST_PRESET);
      expect(detectAndParseStudyFile(usdm, "study.json").format).toBe(
        "json_usdm"
      );
    });
  });
});

describe("Garmin first obstacle waits for the player (#1945)", () => {
  it("spawns nothing on the first frames of a new run", () => {
    const now = 7_000_000;
    const spy = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const started = startGame(createInitialState("fenix", 0, []), "fenix");
      expect(started.lastObstacleTime).toBe(now);
      expect(started.lastAllocTime).toBe(now);
      const next = updateGameSimulation(started, 1000 / 60);
      expect(next.obstacles).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("Working With Duck facts 6-10 are reachable (#2050)", () => {
  it("unlocks facts 6-10 from banked sprint stars, since the campaign stops at sprint 5", () => {
    const perfect = { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 };
    const state = createInitialDuckGameState(
      1,
      "campaign",
      undefined,
      [1],
      perfect
    );
    expect(state.unlockedFacts).toEqual(
      expect.arrayContaining([6, 7, 8, 9, 10])
    );
  });
});

describe("Working With Duck endless keeps getting harder (#2328)", () => {
  it("keeps the endless pace climbing past Y2 without passing its ceiling", () => {
    expect(endlessPace(8).impulseInterval).toBeLessThan(
      endlessPace(6).impulseInterval
    );
    expect(endlessPace(20).meterLevel).toBeGreaterThan(
      endlessPace(13).meterLevel
    );
    const far = endlessPace(1_000_000);
    expect(far.meterLevel).toBeLessThanOrEqual(16);
    expect(far.impulseInterval).toBeGreaterThanOrEqual(40);
  });

  it("holds a due endless surprise until Duck is calm instead of skipping it", () => {
    const spy = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const base = createInitialDuckGameState(5, "endless");
      const interval = endlessPace(2).surpriseInterval;
      const busy: WorkingWithDuckState = {
        ...base,
        status: "running",
        endlessQuarter: 2,
        workProgress: 120,
        ticks: interval - 1,
        duck: {
          ...base.duck,
          state: "DRINKING_WATER",
          stateTimer: 10_000,
          maxStateTimer: 10_000,
        },
      };
      const due = stepDuckGame(busy);
      expect(due.activeSurpriseEvent).toBeNull();
      expect(due.surpriseDue).toBe(true);

      const calm = stepDuckGame({
        ...due,
        duck: {
          ...due.duck,
          state: "IDLE_ROAM",
          stateTimer: 10_000,
          maxStateTimer: 10_000,
        },
      });
      expect(calm.activeSurpriseEvent).not.toBeNull();
      expect(calm.surpriseDue).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("ROI analytics requests survive a worker crash (#2532)", () => {
  it("settles an in-flight histogram through the main-thread fallback and replaces the worker", async () => {
    const workers: {
      onerror: ((event: unknown) => void) | null;
      terminated: boolean;
    }[] = [];
    vi.stubGlobal(
      "Worker",
      class {
        onmessage = null;
        onerror: ((event: unknown) => void) | null = null;
        terminated = false;
        constructor() {
          workers.push(this);
        }
        postMessage() {}
        terminate() {
          this.terminated = true;
        }
      }
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      vi.resetModules();
      const neuro = await import("@/lib/neuro");
      const data = new Uint8Array([3, 3, 7]);

      const pending = neuro.requestHistogramAsync(data);
      workers[0].onerror?.(new Error("worker crashed"));

      await expect(pending).resolves.toEqual(
        neuro.compute256BinHistogram(data)
      );
      expect(workers[0].terminated).toBe(true);

      void neuro.requestHistogramAsync(data);
      expect(workers).toHaveLength(2);
    } finally {
      warn.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe("Superseded ROI requests settle with typed supersession error without applying stale output (#3797)", () => {
  it("settles an obsolete histogram request instead of leaving it pending when superseded", async () => {
    const workers: {
      onmessage: ((event: { data: unknown }) => void) | null;
      onerror: ((event: unknown) => void) | null;
      posted: unknown[];
      terminated: boolean;
    }[] = [];
    vi.stubGlobal(
      "Worker",
      class {
        onmessage = null;
        onerror = null;
        posted: unknown[] = [];
        terminated = false;
        constructor() {
          workers.push(this);
        }
        postMessage(msg: unknown) {
          this.posted.push(msg);
        }
        terminate() {
          this.terminated = true;
        }
      }
    );
    try {
      vi.resetModules();
      const neuro = await import("@/lib/neuro");
      const data1 = new Uint8Array([1, 2, 3]);
      const data2 = new Uint8Array([4, 5, 6]);

      const first = neuro.requestHistogramAsync(data1);
      const firstRejection = expect(first).rejects.toSatisfy((err) =>
        neuro.isRoiRequestSupersededError(err)
      );
      const firstReq = workers[0].posted[0] as {
        id: string;
        seq: number;
        type: string;
      };
      const second = neuro.requestHistogramAsync(data2);
      const secondReq = workers[0].posted[1] as {
        id: string;
        seq: number;
        type: string;
      };

      const staleHist = neuro.compute256BinHistogram(data1);
      const freshHist = neuro.compute256BinHistogram(data2);

      // Reply to first after second has been dispatched (first is superseded)
      workers[0].onmessage?.({
        data: {
          id: firstReq.id,
          seq: firstReq.seq,
          type: firstReq.type,
          success: true,
          histogram: staleHist,
        },
      });

      // Reply to second
      workers[0].onmessage?.({
        data: {
          id: secondReq.id,
          seq: secondReq.seq,
          type: secondReq.type,
          success: true,
          histogram: freshHist,
        },
      });

      // First must settle by rejecting with supersession error (never hung pending)
      await firstRejection;

      // Second must resolve with its fresh output
      await expect(second).resolves.toEqual(freshHist);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("Proof console autocomplete never offers whitespace (#2532)", () => {
  it("returns no suggestion after a bare connect, so Tab moves focus", () => {
    expect(getSuggestion("connect ")).toBe("");
    expect(getSuggestion("disconnect ")).toBe("");
    expect(getSuggestion("connect A")).toBe("connect A ");
  });
});

describe("Offline queue keeps every write it cannot send (#2552)", () => {
  async function loadQueue() {
    vi.resetModules();
    const { apiClient } = await import("@/lib/api-client");
    const queue = await import("@/hooks/useOfflineQueue");
    await queue.clearOfflineQueue();
    await queue.clearDLQ();
    return { apiClient, queue };
  }

  function setOnline(value: boolean) {
    Object.defineProperty(navigator, "onLine", {
      value,
      writable: true,
      configurable: true,
    });
  }

  afterEach(() => {
    setOnline(true);
    vi.restoreAllMocks();
  });

  it("dead-letters a retryable write once its retries run out instead of dropping it", async () => {
    const { apiClient, queue } = await loadQueue();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const post = vi
      .spyOn(apiClient, "post")
      .mockResolvedValue(
        fromPartial({ ok: false, status: 503, error: "Service Unavailable" })
      );

    setOnline(false);
    await queue.enqueueOfflineRequest({
      type: "feedback",
      endpoint: "/api/case-studies/feedback",
      body: { caseStudySlug: "s" },
      maxRetries: 1,
    });
    setOnline(true);
    await queue.flushOfflineQueue();

    expect(post).toHaveBeenCalledTimes(1);
    expect(queue.getOfflineQueueLength()).toBe(0);
    expect(queue.getDLQ()).toEqual([
      expect.objectContaining({
        statusCode: 503,
        failureReason: "Service Unavailable",
      }),
    ]);
    await queue.clearDLQ();
  });

  it("sends the newer body when a second write reuses a queued id", async () => {
    const { apiClient, queue } = await loadQueue();
    const post = vi
      .spyOn(apiClient, "post")
      .mockResolvedValue(fromPartial({ ok: true, status: 200 }));

    setOnline(false);
    const write = { type: "reaction", endpoint: "/api/r", id: "same" };
    await queue.enqueueOfflineRequest({ ...write, body: { v: 1 } });
    await queue.enqueueOfflineRequest({ ...write, body: { v: 2 } });
    setOnline(true);
    await queue.flushOfflineQueue();

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toEqual({ v: 2 });
  });
});

import { PlayCabinet } from "@/components/arcade/PlayCabinet";

describe("Arcade cabinet launch recovery regression (#3794)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    if (container.parentNode) {
      document.body.removeChild(container);
    }
    vi.useRealTimers();
  });

  it("terminates launch in failed/retryable state when component import rejects instead of indefinite warmup", async () => {
    const importError = new Error("Chunk load failed");
    const importComponent = vi.fn().mockRejectedValue(importError);

    await act(async () => {
      root.render(
        React.createElement(
          PlayCabinet,
          {
            gameId: "test-game",
            title: "Test Game",
            icon: React.createElement("span", null, "🎮"),
            instructions: "Instructions",
            controls: [{ key: "Space", action: "Jump" }],
            importComponent,
          },
          React.createElement("div", null, "Game Running")
        )
      );
    });

    const launchBtn = container.querySelector(
      "button.arcade-launch-button"
    ) as HTMLButtonElement;
    expect(launchBtn).not.toBeNull();

    await act(async () => {
      launchBtn.click();
      await Promise.resolve();
    });

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("Failed to Load Game Module");
    expect(alert?.textContent).toContain("Chunk load failed");

    const buttons = Array.from(alert?.querySelectorAll("button") ?? []);
    const retryBtn = buttons.find((btn) => btn.textContent?.includes("Retry"));
    const exitBtn = buttons.find((btn) => btn.textContent?.includes("Exit"));
    expect(retryBtn).toBeDefined();
    expect(exitBtn).toBeDefined();
  });
});

describe("Email queue preservation when production transport is unconfigured (#3793)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetResendClient();
    vi.restoreAllMocks();
  });

  it("never marks queued mail DELIVERED and returns TRANSPORT_UNCONFIGURED failure when production transport credentials are absent", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "");
    resetResendClient();

    const now = new Date(10000);
    const mockRow = {
      id: "queue_regression_3793",
      to: "client@example.com",
      from: "Frederick de Ruiter <notifications@deruiter.dev>",
      replyTo: null,
      subject: "Preserve queued message",
      html: "<p>Durable</p>",
      text: null,
      tags: null,
      headers: null,
      attempts: 1,
      status: "RETRYING" as const,
      nextRetryAt: new Date(now.getTime() - 1000),
      lastError: null,
      dueAt: new Date(now.getTime() - 1000),
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };

    const querySpy = vi
      .spyOn(prisma, "$queryRaw")
      .mockResolvedValue([mockRow] as never);
    const updateSpy = vi
      .spyOn(prisma.outboundEmailQueue, "update")
      .mockResolvedValue(mockRow as never);

    const result = await new ProcessRetryQueueHandler().execute({ now });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.code).toBe("TRANSPORT_UNCONFIGURED");
    }
    expect(querySpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).not.toHaveBeenCalled();

    // Known eligible, so the inline send reaches the transport check (#3806).
    vi.spyOn(prisma.suppressionList, "findMany").mockResolvedValue([] as never);
    const rawResult = await new SendRawEmailHandler().execute({
      to: "client@example.com",
      subject: "Direct send attempt",
      html: "<p>Unconfigured inline send</p>",
      skipQueue: true,
    });
    expect(rawResult.success).toBe(false);
    if (!rawResult.success) {
      expect(rawResult.error.code).toBe("TRANSPORT_UNCONFIGURED");
      expect(rawResult.error.message).toContain("unconfigured");
    }
  });
});

describe("Study data pipeline disposal rejects pending requests (#3798)", () => {
  it("rejects pending in-flight requests with PipelineDisposedError when disposed", async () => {
    const {
      createPipelineClient,
      PipelineDisposedError,
      PipelineCancelledError,
    } = await import("@/components/study-data/pipeline-client");
    const workers: {
      onmessage: ((event: MessageEvent) => void) | null;
      onerror: ((event: ErrorEvent) => void) | null;
      posted: unknown[];
      terminated: boolean;
      postMessage(data: unknown): void;
      terminate(): void;
    }[] = [];

    vi.stubGlobal(
      "Worker",
      class {
        onmessage = null;
        onerror = null;
        posted: unknown[] = [];
        terminated = false;
        constructor() {
          workers.push(this);
        }
        postMessage(data: unknown) {
          this.posted.push(data);
        }
        terminate() {
          this.terminated = true;
        }
      }
    );

    try {
      const client = createPipelineClient();
      const first = client.request({ type: "run", seed: 301, nSubjects: 10 });
      const second = client.request({ type: "run", seed: 302, nSubjects: 10 });

      expect(workers).toHaveLength(1);
      expect(workers[0].terminated).toBe(false);

      client.dispose();

      expect(workers[0].terminated).toBe(true);
      await expect(first).rejects.toBeInstanceOf(PipelineDisposedError);
      await expect(first).rejects.toBeInstanceOf(PipelineCancelledError);
      await expect(second).rejects.toBeInstanceOf(PipelineDisposedError);

      // Settle attempt after disposal must not trigger second rejection or throw
      workers[0].onmessage?.({
        data: { id: 1, ok: true, result: "stale" },
      } as MessageEvent);

      // Client remains usable: subsequent request starts a fresh worker
      const third = client.request({ type: "run", seed: 303, nSubjects: 10 });
      expect(workers).toHaveLength(2);
      expect(workers[1].terminated).toBe(false);

      workers[1].onmessage?.({
        data: { id: 3, ok: true, result: "fresh-result" },
      } as MessageEvent);
      await expect(third).resolves.toBe("fresh-result");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("REDCap CSV parser HTML entity decoding regression (#3899)", () => {
  it("prevents double-unescaping of HTML entities in labels and notes", () => {
    const csvContent = `"Variable / Field Name","Form Name","Section Header","Field Type","Field Label","Choices, Calculations, OR Slider Labels","Field Note","Text Validation Type OR Show Slider Number","Text Validation Min","Text Validation Max","Identifier?","Branching Logic (Show field only if...)","Required?","Custom Alignment","Question Number (surveys only)","Matrix Group Name","Matrix Ranking?","Field Annotation"
"test_var","adverse_events","<h3>Adverse Events &amp; Reactions</h3>","text","Reported &amp;lt;Term&amp;gt;","","Note with &amp;quot;quotes&amp;quot; &amp;amp; &amp;lt;tags&amp;gt;","","","","","","y","","","","",""`;

    const study = importStudyFromCsvSpec(csvContent);
    const form = study.forms[0];
    expect(form.sections[0].title).toBe("Adverse Events & Reactions");
    expect(form.domain).toBe("");
    expect(form.needsReview).toBe(true);

    const field = form.sections[0].fields[0];
    expect(field.label).toBe("Reported &lt;Term&gt;");
    expect(field.description).toBe(
      "Note with &quot;quotes&quot; &amp; &lt;tags&gt;"
    );
  });
});

describe("Central monitoring KRI profile regression (#3221)", () => {
  it("leaves a site with two scheduled visits out of the profile instead of flagging it", async () => {
    const { buildWarehouse, centralMonitoring, generatePortfolio } =
      await import("@/lib/clinical-platform");
    const run = centralMonitoring(
      buildWarehouse(generatePortfolio({ seed: 2 })),
      "DEV-402"
    );
    expect(
      run.results.some(
        (r) => r.siteId === "DEV-402-CA-122" && r.testId === "csm-kri-profile"
      )
    ).toBe(false);
    expect(
      run.excluded.find(
        (e) => e.siteId === "DEV-402-CA-122" && e.testId === "csm-kri-profile"
      )?.reason
    ).toMatch(/2 scheduled visits/);
  });
});

describe("Oncology preset visit-window regression (#3138)", () => {
  it("opens with no window conflicts, because unscheduled visits are skipped", () => {
    expect(
      evaluateVisitWindowConflicts(ONCOLOGY_RECIST_PRESET.visits).hasConflicts
    ).toBe(false);
  });
});

describe("TypeDoc comment Markdown regression (#3791)", () => {
  it("keeps the CdashVariableMetadata and withAgentsSection comments lint-valid", () => {
    const read = (file: string) =>
      fs.readFileSync(path.resolve(__dirname, "..", file), "utf-8");

    expect(read("lib/crf/types.ts")).not.toMatch(/^\s*\* #\d/m);
    expect(read("lib/dx/doctor.ts")).not.toContain("` (AGENTS.md section N)`");
  });
});

describe("Unknown suppression eligibility never sends (#3806)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    resetResendClient();
  });

  it("returns unknown, not eligible, when the suppression lookup throws", async () => {
    vi.spyOn(prisma.suppressionList, "findMany").mockRejectedValue(
      new Error("Neon unreachable")
    );
    await expect(
      new CheckRecipientEligibilityHandler().execute({
        recipients: ["someone@example.com"],
      })
    ).resolves.toEqual({
      success: true,
      data: {
        status: "unknown",
        code: "SUPPRESSION_LOOKUP_FAILED",
      },
    });
  });

  it("makes no provider call and no success claim when lookup and queue both fail", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "re_regression_key");
    resetResendClient();
    vi.spyOn(prisma.suppressionList, "findMany").mockRejectedValue(
      new Error("Neon unreachable")
    );
    vi.spyOn(prisma.outboundEmailQueue, "create").mockRejectedValue(
      new Error("Neon unreachable")
    );

    const result = await new SendRawEmailHandler().execute({
      to: "someone@example.com",
      subject: "Regression",
      html: "<p>Regression</p>",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.code).toBe("RECIPIENT_ELIGIBILITY_UNKNOWN");
    }
  });
});

describe("Sandbox Proof LaTeX complete backslash escaping (CodeQL #43)", () => {
  it("escapes backslashes and TeX metacharacters when serializing AST identifiers", async () => {
    const { createSandboxTheorem } = await import("@/lib/proof-custom");
    const theorem = createSandboxTheorem([
      {
        id: "P1",
        label: "P1",
        ast: { type: "var", name: "a\\input{evil}_1" },
        type: "premise",
        description: "Premise",
        meaning: "Premise",
        x: 100,
        y: 100,
      },
      {
        id: "G1",
        label: "G1",
        ast: { type: "not", operand: { type: "var", name: "b_2" } },
        type: "conclusion",
        description: "Goal",
        meaning: "Goal",
        x: 300,
        y: 100,
      },
    ]);

    expect(theorem.latexCode).not.toContain("\\input{evil}");
    expect(theorem.latexCode).toContain(
      "a\\textbackslash{}input\\{evil\\}\\_1"
    );
    expect(theorem.latexCode).toContain("\\neg b\\_2");
  });
});

describe("Typed formula evaluation and CLI error contracts", () => {
  const fields: CRFField[] = [
    fromPartial<CRFField>({
      id: "f_weight",
      variableName: "WEIGHT",
      label: "Weight",
      dataType: "number",
      columnSpan: 6,
      required: true,
    }),
    fromPartial<CRFField>({
      id: "f_height",
      variableName: "HEIGHT",
      label: "Height",
      dataType: "number",
      columnSpan: 6,
      required: true,
    }),
  ];

  it("rejects invalid characters, adjacent operands, and unknown functions with typed errors across evaluator, service, linter, and derivation trace", () => {
    const handler = new EvaluateFormulaHandler();

    const invalidEq = handler.execute({
      formula: "WEIGHT == 70",
      fieldValues: { WEIGHT: 78 },
      fieldsList: fields,
    });
    expect(invalidEq.success).toBe(false);
    if (!invalidEq.success) {
      expect(invalidEq.error.code).toBe("SYNTAX_ERROR");
    }

    const trailingToken = parseAndEvaluateFormula(
      "WEIGHT 70",
      { WEIGHT: 78 },
      fields
    );
    expect(trailingToken.success).toBe(false);
    if (!trailingToken.success) {
      expect(trailingToken.error.code).toBe("SYNTAX_ERROR");
    }

    const unknownFn = handler.execute({
      formula: "typoFn(WEIGHT, 100)",
      fieldValues: { WEIGHT: 78 },
      fieldsList: fields,
    });
    expect(unknownFn.success).toBe(false);
    if (!unknownFn.success) {
      expect(unknownFn.error.code).toBe("UNKNOWN_FUNCTION");
    }

    const missingClinicalInput = handler.execute({
      formula: "WEIGHT / ((HEIGHT / 100) ^ 2)",
      fieldValues: { WEIGHT: "ND", HEIGHT: 180 },
      fieldsList: fields,
    });
    expect(missingClinicalInput).toEqual({
      success: true,
      data: {
        value: null,
        formula: "WEIGHT / ((HEIGHT / 100) ^ 2)",
        isCalculated: false,
      },
    });

    const lintAdj = lintFormula("WEIGHT 70", fields);
    expect(lintAdj.isValid).toBe(false);
    expect(lintAdj.diagnostics.some((d) => d.code === "UNEXPECTED_TOKEN")).toBe(
      true
    );

    const trace = explainCalculationDerivation(
      "typoFn(WEIGHT, 100)",
      { WEIGHT: 78 },
      fields
    );
    expect(trace.status).toBe("syntax_error");
  });

  it("keeps formula linting and evaluation aligned on grouped and omitted arguments", () => {
    const validFormula = "sqrt((16))";
    expect(lintFormula(validFormula, fields).isValid).toBe(true);
    expect(parseAndEvaluateFormula(validFormula, {}, fields)).toEqual({
      success: true,
      value: 4,
    });

    const invalidFormula = "sqrt(16,)";
    expect(lintFormula(invalidFormula, fields).isValid).toBe(false);
    expect(parseAndEvaluateFormula(invalidFormula, {}, fields)).toMatchObject({
      success: false,
      error: { code: "SYNTAX_ERROR" },
    });
  });

  it("round-trips POSIX-quoted generateCliCommandForField commands and emits ANSI-free JSON failure envelopes", () => {
    const baseStudy = StudyProtocolEngine.addForm(
      StudyProtocolEngine.createInitialStudy({
        protocolNumber: "REG-001",
        studyName: "Regression Study",
      }),
      "VS"
    ).study;

    const cmd = generateCliCommandForField("VS", {
      id: "f_bmider",
      variableName: "BMIDER",
      label: "Subject's BMI (kg/m2)",
      dataType: "calculated",
      columnSpan: 12,
      required: true,
      calculationFormula: "round(WEIGHT / ((HEIGHT / 100) ^ 2), 1)",
    });

    expect(parsePosixShellArgs(cmd).success).toBe(true);
    const added = executeCliString(baseStudy, cmd);
    expect(added.success).toBe(true);
    expect(added.data).toMatchObject({
      variableName: "BMIDER",
      label: "Subject's BMI (kg/m2)",
      columnSpan: 12,
      calculationFormula: "round(WEIGHT / ((HEIGHT / 100) ^ 2), 1)",
    });

    const unclosed = executeCliString(
      baseStudy,
      "crf add field VS --label 'unclosed",
      { json: true }
    );
    expect(unclosed.success).toBe(false);
    expect(unclosed.document).not.toMatch(/\x1b\[/);
    expect(JSON.parse(unclosed.document).success).toBe(false);
  });

  describe("NeuroRecon ROI hash allowlist parity", () => {
    it("derives HASH_TOOLS from TOOL_MODES including roi_select so #tool=roi_select never falls back to brush edits", () => {
      expect(TOOL_MODES).toEqual([
        "inspect",
        "control_point",
        "paint",
        "erase",
        "roi_select",
      ]);

      const clientSrc = fs.readFileSync(
        path.resolve(__dirname, "../components/neuro/NeuroReconClient.tsx"),
        "utf8"
      );
      expect(clientSrc).toContain(
        "const HASH_TOOLS: readonly string[] = TOOL_MODES;"
      );

      expect(DEFAULT_ROI_INTENSITY_TOLERANCE).toBe(15);
      const toolbarSrc = fs.readFileSync(
        path.resolve(__dirname, "../components/neuro/NeuroToolbar.tsx"),
        "utf8"
      );
      expect(toolbarSrc).toContain(
        "roiTolerance = DEFAULT_ROI_INTENSITY_TOLERANCE,"
      );
    });
  });
});

describe("GitHub Actions workflow security and determinism hardening", () => {
  const workflowDir = path.join(process.cwd(), ".github/workflows");
  const workflowFiles = fs
    .readdirSync(workflowDir)
    .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))
    .sort();
  const readWorkflow = (name: string) =>
    fs.readFileSync(path.join(workflowDir, name), "utf8");

  it("enforces explicit checkout credential policy, concurrency controls, and lockfile-pinned npm caching across all 16 workflows", () => {
    expect(workflowFiles).toHaveLength(16);

    for (const file of workflowFiles) {
      const content = readWorkflow(file);
      expect(content, `${file} declares concurrency`).toMatch(
        /^\s*concurrency:\s*$/m
      );

      const checkouts = content
        .split(/\n\s+-\s+name:\s+/)
        .slice(1)
        .filter((step) => step.includes("uses: actions/checkout@"));
      for (const step of checkouts) {
        const stepTitle = step.split("\n")[0];
        expect(step, `${file} -> ${stepTitle}`).toContain(
          "persist-credentials: false"
        );
      }

      const cachedSetupNode = content
        .split(/\n\s+-\s+name:\s+/)
        .slice(1)
        .filter(
          (step) =>
            step.includes("uses: actions/setup-node@") &&
            step.includes('cache: "npm"')
        );
      for (const step of cachedSetupNode) {
        const stepTitle = step.split("\n")[0];
        expect(step, `${file} -> ${stepTitle}`).toContain(
          'cache-dependency-path: "package-lock.json"'
        );
      }
    }
  });

  it("isolates PR incremental caching to restore-only and saves only on uncached main pushes", () => {
    const ci = readWorkflow("ci.yml");
    const staticGate = ci.slice(
      ci.indexOf("  static-gate:"),
      ci.indexOf("  unit-gate:")
    );
    expect(staticGate).not.toMatch(/uses: actions\/cache@/);
    expect(staticGate).not.toMatch(/uses: actions\/cache\/save@/);
    expect(staticGate).toMatch(
      /id: eslint-cache\n\s+if: github\.event_name != 'workflow_dispatch'\n\s+uses: actions\/cache\/restore@/
    );

    const cacheWarm = ci.slice(ci.indexOf("  cache-warm:"));
    expect(cacheWarm).not.toMatch(/uses: actions\/cache@/);
    expect(cacheWarm).toMatch(
      /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/
    );
    expect(cacheWarm).toMatch(
      /id: eslint-cache\n\s+uses: actions\/cache\/restore@/
    );
    expect(cacheWarm).toMatch(
      /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main' && steps\.eslint-cache\.outputs\.cache-hit != 'true'\n\s+uses: actions\/cache\/save@/
    );

    const mutationGate = ci.slice(
      ci.indexOf("  mutation-gate:"),
      ci.indexOf("  security-gate:")
    );
    expect(mutationGate).not.toMatch(/uses: actions\/cache@/);
    expect(mutationGate).toMatch(
      /id: stryker-cache\n\s+if: github\.event_name != 'workflow_dispatch'\n\s+uses: actions\/cache\/restore@/
    );
    expect(mutationGate).toMatch(
      /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main' && steps\.stryker-cache\.outputs\.cache-hit != 'true'\n\s+uses: actions\/cache\/save@/
    );
  });

  it("eliminates unsafe run-block expression interpolation and scopes job-level write permissions across workflows", () => {
    const synthetic = readWorkflow("synthetic-probes.yml");
    expect(synthetic).toMatch(
      /^concurrency:\n\s+group: synthetic-probes-\$\{\{ github\.event_name \}\}-\$\{\{ github\.ref \}\}/m
    );
    expect(synthetic).toContain(
      "cancel-in-progress: ${{ github.event_name != 'workflow_call' }}"
    );
    expect(synthetic).not.toMatch(
      /\$\{\{\s*steps\.target\.outputs\.url\s*\}\}\s*"/
    );
    expect(synthetic).toContain(
      "PROBE_TARGET: ${{ steps.target.outputs.url }}"
    );
    expect(synthetic).toContain("PROBES_OUTCOME: ${{ steps.probes.outcome }}");

    const scheduledAudit = readWorkflow("scheduled-security-audit.yml");
    const scheduledHeader = scheduledAudit.slice(
      0,
      scheduledAudit.indexOf("\njobs:\n")
    );
    expect(scheduledHeader).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(scheduledHeader).not.toContain("issues: write");
    expect(scheduledAudit).toMatch(
      /^ {4}permissions:\n {6}contents: read\n {6}issues: write$/m
    );

    for (const file of ["cdisc-library-sync.yml", "standards-watch.yml"]) {
      const wf = readWorkflow(file);
      const header = wf.slice(0, wf.indexOf("\njobs:\n"));
      expect(header, file).toMatch(/^permissions:\n {2}contents: read$/m);
      expect(header, file).not.toContain("write");
      expect(wf, file).toMatch(/^ {4}permissions:\n/m);
    }

    for (const file of ["cdisc-library-sync.yml", "standards-watch.yml"]) {
      expect(readWorkflow(file), file).toContain(
        "gh auth setup-git --hostname github.com --force"
      );
    }

    const issueHygiene = readWorkflow("issue-hygiene.yml");
    expect(issueHygiene).toMatch(/^permissions: \{\}$/m);
    expect(issueHygiene).toMatch(/^ {4}permissions:\n/m);

    const weeklyTrain = readWorkflow("weekly-train.yml");
    expect(weeklyTrain).toMatch(/^permissions: \{\}$/m);
    expect(weeklyTrain).not.toMatch(/run:.*\$\{\{/);
    expect(weeklyTrain).toContain("MATRIX_SHARD: ${{ matrix.shard }}");
    const trainJobsBlock = weeklyTrain.slice(weeklyTrain.indexOf("\njobs:"));
    const trainJobNames = [
      ...trainJobsBlock.matchAll(/^ {2}([a-z][a-z0-9-]*):$/gm),
    ].map((m) => m[1]);
    expect(trainJobNames).toEqual([
      "gate",
      "rc-build",
      "rc-browser",
      "rc-browser-report",
      "rc-failed",
      "attest-release",
      "train",
      "probe",
      "publish",
      "hold-after-probe",
    ]);
    const jobPermBlocks = trainJobsBlock.match(/^ {4}permissions:\n/gm) ?? [];
    expect(jobPermBlocks).toHaveLength(trainJobNames.length);
  });
});

describe("FHIR Questionnaire item recursion depth bound (#4127)", () => {
  const buildDeepQuestionnaire = (
    nestedLevels: number,
    repeats: boolean
  ): Record<string, unknown> => {
    let current: Record<string, unknown> = {
      linkId: "DEEP_LEAF",
      text: "Leaf Question",
      type: "string",
    };
    for (let level = nestedLevels; level >= 1; level--) {
      current = {
        linkId: `GRP_${level}`,
        text: `Group ${level}`,
        type: "group",
        ...(repeats ? { repeats: true } : {}),
        item: [current],
      };
    }
    return {
      resourceType: "Questionnaire",
      id: "deep-recursion-guard",
      status: "active",
      item: [current],
    };
  };

  it("rejects deeply nested group and repeating_table item trees with a bounded import error instead of overflowing the call stack", () => {
    expect(() =>
      importFormFromFhirQuestionnaire(buildDeepQuestionnaire(3000, false))
    ).toThrow("Questionnaire items are nested more than 32 levels deep.");

    expect(() =>
      importStudyFromFhirQuestionnaire(buildDeepQuestionnaire(3000, true))
    ).toThrow("Questionnaire items are nested more than 32 levels deep.");

    expect(() =>
      detectAndParseStudyFile(
        JSON.stringify(buildDeepQuestionnaire(100, false)),
        "deep-questionnaire.json"
      )
    ).toThrow(
      "HL7 FHIR R4 Parsing Error: Questionnaire items are nested more than 32 levels deep."
    );
  });
});

describe("ODM-XML zero-DOM parser & single-pass entity boundary (#4147)", () => {
  it("parses ODM-XML metadata and clinical data without invoking DOMParser or double-unescaping entities", () => {
    const domParserSpy = vi
      .spyOn(globalThis, "DOMParser")
      .mockImplementation(() => {
        throw new Error("DOMParser must not be invoked during ODM-XML import");
      });

    try {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ODM xmlns="http://www.cdisc.org/ns/odm/v1.3" ODMVersion="1.3.2" CreationDateTime="2026-11-27T00:00:00Z">
  <Study OID="STUDY.ZERO_DOM">
    <GlobalVariables>
      <StudyName>Trial &amp;lt;img src=x onerror=alert(1)&amp;gt;</StudyName>
      <StudyDescription>Zero DOM check</StudyDescription>
      <ProtocolName>ZERO-DOM-01</ProtocolName>
    </GlobalVariables>
    <MetaDataVersion OID="MDV.1" Name="v1">
      <FormDef OID="FORM.VS" Name="Vital Signs" Repeating="No">
        <ItemGroupRef ItemGroupOID="IG.VS" OrderNumber="1" Mandatory="Yes"/>
      </FormDef>
      <ItemGroupDef OID="IG.VS" Name="Vitals" Repeating="No">
        <ItemRef ItemOID="IT.VS.NOTE" OrderNumber="1" Mandatory="No"/>
      </ItemGroupDef>
      <ItemDef OID="IT.VS.NOTE" Name="NOTE" DataType="text">
        <Description><TranslatedText xml:lang="en">Clinical Note</TranslatedText></Description>
      </ItemDef>
    </MetaDataVersion>
  </Study>
  <ClinicalData StudyOID="STUDY.ZERO_DOM" MetaDataVersionOID="MDV.1">
    <SubjectData SubjectKey="SUBJ-01">
      <StudyEventData StudyEventOID="SE.UNSCHED">
        <FormData FormOID="FORM.VS">
          <ItemGroupData ItemGroupOID="IG.VS">
            <ItemData ItemOID="IT.VS.NOTE" Value="&lt;script&gt;alert(1)&lt;/script&gt;"/>
          </ItemGroupData>
        </FormData>
      </StudyEventData>
    </SubjectData>
  </ClinicalData>
</ODM>`;

      const study = importStudyFromCdiscOdmXml(xml);
      expect(domParserSpy).not.toHaveBeenCalled();
      expect(study.studyName).toBe("Trial &lt;img src=x onerror=alert(1)&gt;");
      expect(Object.values(study.simulationState?.formValues ?? {})).toContain(
        "<script>alert(1)</script>"
      );
    } finally {
      domParserSpy.mockRestore();
    }
  });

  it("neutralizes CWE-1236 CSV formula triggers and preserves user-typed leading single quotes on round-trip", () => {
    expect(escapeRfc4180Cell("=1+1")).toBe("'=1+1");
    expect(escapeRfc4180Cell("@cmd")).toBe("'@cmd");
    expect(escapeRfc4180Cell("-1.5")).toBe("-1.5");
    expect(escapeRfc4180Cell(-1.5)).toBe("-1.5");
    expect(escapeRfc4180Cell(-Infinity)).toBe("'-Infinity");
    expect(escapeRfc4180Cell("'=x")).toBe("''=x");

    const csv = formatRfc4180Csv(
      ["col1", "col2", "col3", "col4", "col5", "col6"],
      [["=1+1", "@cmd", "-1.5", "'=x", "\t=1+1", "\r=1+1"]]
    );
    expect(parseRfc4180Csv(csv)).toEqual([
      ["col1", "col2", "col3", "col4", "col5", "col6"],
      ["=1+1", "@cmd", "-1.5", "'=x", "\t=1+1", "\r=1+1"],
    ]);
  });
});

describe("Canonical CRF codecs and declarative conformance rule-pack regressions", () => {
  it("isolates invalid Universal CRF JSON from USDM fallback, validates CanonicalCrfDocument on encode, clears invalid date defaults deterministically, and quarantines malformed draft arrays", () => {
    const invalidNative = JSON.stringify({
      $schema: "https://deruiter.dev/schemas/crf/v1/universal-crf.schema.json",
      id: "study_bad_native",
      protocolNumber: "BAD-01",
      forms: "invalid",
    });
    expect(() =>
      DEFAULT_FORMAT_CODEC_REGISTRY.decodeAuto({
        raw: invalidNative,
        fileName: "bad.crf.json",
      })
    ).toThrow();
    expect(() =>
      detectAndParseStudyFile(invalidNative, "bad.crf.json")
    ).toThrow(/Universal CRF validation failed/);

    expect(
      isStudyProtocolShape({
        id: "draft_corrupt",
        forms: ["corrupt_form_entry"],
        visits: [],
        codelists: [],
      })
    ).toBe(false);

    const studyWithBadDate: StudyProtocol = {
      id: "study_reg_date",
      protocolNumber: "REG-DATE-01",
      studyName: "Regression Date Study",
      phase: "Phase II",
      sponsor: "Sponsor",
      therapeuticArea: "Oncology",
      version: "1.0",
      lastModified: "2026-08-15T00:00:00.000Z",
      codelists: [],
      visits: [
        {
          id: "v1",
          oid: "SE.V1",
          name: "Screening",
          visitType: "Scheduled",
          targetDay: 0,
          windowBefore: 0,
          windowAfter: 0,
          assignedFormIds: ["f_dm"],
        },
      ],
      forms: [
        {
          id: "f_dm",
          name: "Demographics",
          domain: "DM",
          description: "DM",
          version: "1.0",
          rules: [],
          sections: [
            {
              id: "s1",
              title: "Main",
              fields: [
                {
                  id: "fld_dt",
                  variableName: "ICDAT",
                  label: "Consent Date",
                  dataType: "date",
                  defaultValue: "not-iso-date",
                  columnSpan: 6,
                  required: true,
                },
              ],
            },
          ],
        },
      ],
    };

    const engineRes = StudyProtocolEngine.validateProtocol(studyWithBadDate);
    const compRes = validateStudyCompliance(studyWithBadDate);
    const auditRes = StudyAuditor.audit(studyWithBadDate);
    expect(engineRes.errors.length).toBe(
      compRes.filter((v) => v.severity === "error").length
    );
    expect(engineRes.errors.length).toBe(auditRes.summary.errors);

    const { updatedStudy } = autoFixAllViolations(studyWithBadDate);
    expect(updatedStudy.forms[0].sections[0].fields[0].defaultValue).toBe("");
    expect(() =>
      UniversalJsonCodec.encode({
        ...DEFAULT_FORMAT_CODEC_REGISTRY.decodeWith(
          "json_universal",
          StudyProtocolEngine.exportProtocol(updatedStudy, "json").output
        ),
        metadata: {
          id: "study_reg_date",
          protocolNumber: "",
          studyName: "Broken",
          phase: "Phase II",
          sponsor: "Sponsor",
          therapeuticArea: "Oncology",
          version: "1.0",
          lastModified: "2026-08-15T00:00:00.000Z",
        },
      })
    ).toThrow();
  });
});

describe("Pure Part 11 EDC simulation reducer & effect-free LiveEdcSimulator (#4173)", () => {
  it("eliminates useEffect and window.alert in LiveEdcSimulator, builds EdcUnlockRevocationModal on ModalContainer, and deterministically revokes Data Lock signatures on FORM_UNLOCK", () => {
    const liveEdcSource = fs.readFileSync(
      path.resolve(__dirname, "../components/crf/Modes/LiveEdcSimulator.tsx"),
      "utf-8"
    );
    expect(liveEdcSource).not.toMatch(/\buseEffect\b/);
    expect(liveEdcSource).not.toMatch(/\b(?:window\.)?alert\s*\(/);

    const unlockModalSource = fs.readFileSync(
      path.resolve(
        __dirname,
        "../components/crf/Modes/EdcUnlockRevocationModal.tsx"
      ),
      "utf-8"
    );
    expect(unlockModalSource).toContain("ModalContainer");

    const engineSource = fs.readFileSync(
      path.resolve(__dirname, "../lib/crf/internal/edc-simulation-engine.ts"),
      "utf-8"
    );
    expect(engineSource).not.toMatch(/\bnew\s+Date\b/);

    const visitId = ONCOLOGY_RECIST_PRESET.visits[0]!.id;
    const vsForm = ONCOLOGY_RECIST_PRESET.forms.find((f) => f.domain === "VS")!;
    const lockedStudy = StudyProtocolEngine.dispatchSimulationAction(
      ONCOLOGY_RECIST_PRESET,
      {
        type: "LOCK_FORM",
        subjectId: "001-101",
        visitId,
        formId: vsForm.id,
        role: "Principal Investigator",
      },
      "2026-08-15T11:00:00Z"
    );
    const lockedStudyRepeat = StudyProtocolEngine.dispatchSimulationAction(
      ONCOLOGY_RECIST_PRESET,
      {
        type: "LOCK_FORM",
        subjectId: "001-101",
        visitId,
        formId: vsForm.id,
        role: "Principal Investigator",
      },
      "2026-08-15T11:00:00Z"
    );
    expect(lockedStudy.simulationState).toEqual(
      lockedStudyRepeat.simulationState
    );
    expect(
      StudyProtocolEngine.getFormSignatureStatus(
        lockedStudy.simulationState,
        "001-101",
        visitId,
        vsForm.id
      ).isSigned
    ).toBe(true);

    const unlockedStudy = StudyProtocolEngine.dispatchSimulationAction(
      lockedStudy,
      {
        type: "UNLOCK_FORM",
        subjectId: "001-101",
        visitId,
        formId: vsForm.id,
        role: "Principal Investigator",
        reasonForChange: "Amend vital signs after source chart check",
      },
      "2026-08-15T11:05:00Z"
    );
    const afterUnlock = StudyProtocolEngine.getFormSignatureStatus(
      unlockedStudy.simulationState,
      "001-101",
      visitId,
      vsForm.id
    );
    expect(afterUnlock.isLocked).toBe(false);
    expect(afterUnlock.isSigned).toBe(false);
    expect(unlockedStudy.simulationState?.auditLog?.[0]?.actionType).toBe(
      "FORM_UNLOCK"
    );
  });
});

import {
  THEOREMS as PROOF_THEOREMS,
  canConnect as canConnectProof,
  evaluateProofStatus as evaluateDirectedProofStatus,
  type TheoremId as ProofTheoremKey,
} from "@/lib/proof";
import {
  decodeGuidedEdgesHash,
  parseProofWorkspaceJson,
} from "@/lib/proof-custom";
import { resolveWorkerSimulationSteps } from "@/app/proof/proof-worker";

describe("Proof Studio directed validation, consensus worker, and legacy edge normalization regression", () => {
  it("rejects reverse edges E -> C, E -> D, C -> A, and C -> B across all 12 theorems and never marks E proven on reverse edges", () => {
    for (const id of Object.keys(PROOF_THEOREMS) as ProofTheoremKey[]) {
      const th = PROOF_THEOREMS[id];
      expect(canConnectProof("C", "A", [], th).allowed).toBe(false);
      expect(canConnectProof("C", "B", [], th).allowed).toBe(false);
      expect(canConnectProof("E", "C", th.initialEdges, th).allowed).toBe(
        false
      );
      expect(canConnectProof("E", "D", th.initialEdges, th).allowed).toBe(
        false
      );

      const status = evaluateDirectedProofStatus(
        [
          { source: "A", target: "C" },
          { source: "B", target: "C" },
          { source: "E", target: "C" },
          { source: "E", target: "D" },
        ],
        th
      );
      expect(status.isC_Proven).toBe(true);
      expect(status.isE_Proven).toBe(false);
    }
  });

  it("emits consensus theorem steps from proof-worker and normalizes legacy reversed pairs in URL hashes and guided .proof.json snapshots", () => {
    for (const id of ["paxos-synod", "paxos-phase2b", "bft-quorum"] as const) {
      const steps = resolveWorkerSimulationSteps(id);
      expect(steps).toEqual(PROOF_THEOREMS[id].simulationSteps);
      expect(steps.length).toBeGreaterThan(0);
    }

    const mp = PROOF_THEOREMS["modus-ponens"];

    expect(decodeGuidedEdgesHash("C>A:MP,C>B:MP,E>C:MP,E>D:MP", mp)).toEqual([
      { source: "A", target: "C", ruleApplied: "MP" },
      { source: "B", target: "C", ruleApplied: "MP" },
      { source: "C", target: "E", ruleApplied: "MP" },
      { source: "D", target: "E", ruleApplied: "MP" },
    ]);

    expect(decodeGuidedEdgesHash("A>C:MP,C>B:MP,E>C,A>E", mp)).toEqual([
      { source: "A", target: "C", ruleApplied: "MP" },
      { source: "B", target: "C", ruleApplied: "MP" },
      { source: "C", target: "E" },
    ]);

    expect(decodeGuidedEdgesHash("A>E,B>D", mp)).toBeNull();

    const parsedGuided = parseProofWorkspaceJson(
      JSON.stringify({
        version: 1,
        mode: "guided",
        theoremId: "modus-ponens",
        nodes: mp.nodes,
        edges: [
          { source: "C", target: "A", ruleApplied: "MP" },
          { source: "E", target: "C", ruleApplied: "MP" },
          { source: "A", target: "E", ruleApplied: "MP" },
        ],
      })
    );
    expect(parsedGuided.edges).toEqual([
      { source: "A", target: "C", ruleApplied: "MP" },
      { source: "C", target: "E", ruleApplied: "MP" },
    ]);
  });
});

describe("Editorial widget degraded write states & Clerk subroute scoping regression", () => {
  it("scopes isClerkRoute to exact /api/case-studies mutations while bypassing public feedback and reaction subroutes", async () => {
    const { isClerkRoute } = await import("@/proxy");

    expect(
      isClerkRoute(
        new NextRequest("http://localhost:3000/api/case-studies", {
          method: "POST",
        })
      )
    ).toBe(true);
    expect(
      isClerkRoute(
        new NextRequest("http://localhost:3000/api/case-studies/feedback", {
          method: "POST",
        })
      )
    ).toBe(false);
    expect(
      isClerkRoute(
        new NextRequest("http://localhost:3000/api/case-studies/reactions", {
          method: "POST",
        })
      )
    ).toBe(false);
  });

  it("surfaces STORAGE_UNAVAILABLE on case-study outages without silent volatile fallback and omits empty counts on stateless blog 429", async () => {
    const {
      SubmitCaseStudyFeedbackHandler,
      SubmitCaseStudyReactionHandler,
      SubmitBlogReactionHandler,
      createFailure,
    } = await import("@/lib/services");
    const { POST: blogReactionPOST } =
      await import("@/app/api/blog/reactions/route");

    const fbResult = await new SubmitCaseStudyFeedbackHandler({
      feedback: {
        findFirst: vi.fn().mockRejectedValue(new Error("DB offline")),
        create: vi.fn(),
      },
    }).execute({
      caseStudySlug: "oxidizemath",
      takeaways: ["Architecture & System Design"],
      comments: "Constructive resilience observation.",
      connectionHash: "reg-hash-1",
    });

    expect(fbResult.success).toBe(false);
    if (!fbResult.success) {
      expect(fbResult.error.code).toBe("STORAGE_UNAVAILABLE");
    }

    const rxResult = await new SubmitCaseStudyReactionHandler({
      reactions: {
        createMany: vi.fn().mockRejectedValue(new Error("DB offline")),
        groupBy: vi.fn(),
        findMany: vi.fn(),
      },
    }).execute({
      caseStudySlug: "oxidizemath",
      reactionType: "thorough",
      connectionHash: "reg-hash-1",
    });

    expect(rxResult.success).toBe(false);
    if (!rxResult.success) {
      expect(rxResult.error.code).toBe("STORAGE_UNAVAILABLE");
    }

    const spy = vi
      .spyOn(SubmitBlogReactionHandler.prototype, "execute")
      .mockResolvedValueOnce(
        createFailure("RATE_LIMITED", "Sliding window exceeded", {
          recoverable: true,
        })
      );
    try {
      const res = await blogReactionPOST(
        new NextRequest("http://localhost:3000/api/blog/reactions", {
          method: "POST",
          headers: {
            "x-forwarded-for": "10.77.77.1",
            "user-agent": "regression-429-agent",
          },
          body: JSON.stringify({
            blogPostSlug: "cdisc-crf-compiler-architecture",
            reactionType: "thorough",
          }),
        })
      );
      expect(res.status).toBe(429);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.counts).toBeUndefined();
      expect(body.userReactions).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it("escapes ::rk: delimiters inside CRF fieldId/subjectId/visitId so crafted IDs never collide with real repeat keys (#4212)", () => {
    const craftedDefault = buildSimulationCellKey(
      "SUBJ-001",
      "v1",
      "fld_x::rk:2:3::target",
      1,
      1
    );
    const realRepeat = buildSimulationCellKey(
      "SUBJ-001",
      "v1_fld_x",
      "target",
      2,
      3
    );
    expect(craftedDefault).not.toBe(realRepeat);

    const parsedCrafted = splitSimulationCellKeyRepeat(craftedDefault);
    expect(parsedCrafted).toEqual({
      legacyCompositeKey: "SUBJ-001_v1_fld_x::rk:2:3::target",
      formRepeatKey: "1",
      itemGroupRepeatKey: "1",
      hasExplicitRepeatToken: false,
    });

    const parsedReal = splitSimulationCellKeyRepeat(realRepeat);
    expect(parsedReal).toEqual({
      legacyCompositeKey: "SUBJ-001_v1_fld_x_target",
      formRepeatKey: "2",
      itemGroupRepeatKey: "3",
      hasExplicitRepeatToken: true,
    });
  });
});

describe("CRF EDC staged clinical import, Snapshot CSV & statistical export regressions", () => {
  it("clears omitted locks on Snapshot CSV restore, gates locked overwrites behind PI unlock confirmation, and emits SAS CARDS4 + R character null flavors", async () => {
    const { ONCOLOGY_RECIST_PRESET } = await import("@/lib/crf/presets");
    const {
      MAX_EDC_IMPORT_FILE_SIZE_BYTES,
      commitStagedEdcImport,
      exportSimulationSnapshotCsv,
      exportStudyToR,
      exportStudyToSas,
      importSimulationSnapshotCsv,
      parseEdcImportPayload,
      reduceEdcSimulationState,
      seedEdcSimulationState,
      stageEdcClinicalImport,
    } = await import("@/lib/crf");

    const study = ONCOLOGY_RECIST_PRESET;
    expect(() =>
      parseEdcImportPayload(
        "<ODM/>",
        "oversized.xml",
        study,
        undefined,
        MAX_EDC_IMPORT_FILE_SIZE_BYTES + 1
      )
    ).toThrow(/exceeds the 5 MB clinical staging limit/);
    const visitId = study.visits[0]!.id;
    const dmForm = study.forms.find((f) => f.domain === "DM")!;
    const brthyrField = dmForm.sections
      .flatMap((s) => s.fields)
      .find((f) => f.variableName === "BRTHYR")!;
    const lockKey = `001-101_${visitId}_${dmForm.id}`;

    const lockedSim = reduceEdcSimulationState(
      study,
      seedEdcSimulationState(study),
      {
        type: "LOCK_FORM",
        subjectId: "001-101",
        visitId,
        formId: dmForm.id,
        role: "Principal Investigator",
        timestamp: "2026-11-30T10:00:00Z",
      }
    );
    expect(lockedSim.lockedForms?.[lockKey]?.locked).toBe(true);

    const unlockedCsv = exportSimulationSnapshotCsv({
      ...study,
      simulationState: {
        ...lockedSim,
        formValues: {
          ...lockedSim.formValues,
          [`001-101_${visitId}_${brthyrField.id}`]: "UNK",
        },
        lockedForms: {},
        signatures: [],
      },
    });
    const restored = importSimulationSnapshotCsv(unlockedCsv, study, lockedSim);
    expect(restored.lockedForms?.[lockKey]).toBeUndefined();

    const payload = parseEdcImportPayload(unlockedCsv, "snapshot.csv", study);
    const coordPlan = stageEdcClinicalImport({
      study,
      currentSimulationState: lockedSim,
      payload,
      role: "Site Coordinator",
    });
    expect(coordPlan.roleGate.allowed).toBe(false);

    const piPlan = stageEdcClinicalImport({
      study,
      currentSimulationState: lockedSim,
      payload,
      role: "Principal Investigator",
    });
    expect(piPlan.roleGate.requiresUnlockConfirmation).toBe(true);
    const committed = commitStagedEdcImport({
      plan: piPlan,
      role: "Principal Investigator",
      actorName: "Dr. E. Vance, MD (Principal Investigator)",
      reasonForChange: "Approved snapshot amendment",
      confirmUnlock: true,
      timestamp: "2026-11-30T10:05:00Z",
    });
    expect(committed.simulationState.lockedForms?.[lockKey]).toBeUndefined();

    const updatedStudy = {
      ...study,
      simulationState: committed.simulationState,
    };
    const sas = exportStudyToSas(updatedStudy);
    expect(sas).toContain("INFILE DATALINES4 DSD DLM=',' TRUNCOVER;");
    expect(sas).toContain("CARDS4;");
    const rCode = exportStudyToR(updatedStudy);
    expect(rCode).toContain('"UNK"');
  });
});

describe("Working With Duck bathtub geometry, phase order, and completion rewards (#3903)", () => {
  it("rejects off-coat scrubs, enforces lather-before-rinse, preserves mud and calm buff on early exit, and awards completion exactly once", () => {
    const start = {
      ...createInitialDuckGameState(1, "campaign"),
      status: "running" as const,
      isMuddy: true,
      naughtyVsGood: 15,
      calmBuffTimer: 320,
    };

    // Paused or non-running states cannot enter or act in the bathtub
    const pausedStart = { ...start, status: "paused" as const };
    expect(enterBathtub(pausedStart)).toBe(pausedStart);

    // Enter while running
    let state = enterBathtub(start);
    expect(state.inBathtub).toBe(true);
    expect(getBathtubPhase(state.bathtubState)).toBe("soap");
    expect(isBathtubComplete(state.bathtubState)).toBe(false);

    // Off-coat and non-finite scrubs add no progress
    for (const [bx, by] of [
      [0, 0],
      [200, 150],
      [Number.NaN, 240],
      [400, Number.POSITIVE_INFINITY],
    ] as const) {
      expect(isPointOnBathtubCoat(bx, by)).toBe(false);
      expect(scrubBathtub(state, bx, by)).toBe(state);
    }

    // Rinsing at zero or partial lather is a no-op
    expect(rinseBathtub(state)).toBe(state);
    const { x, y } = BATHTUB_SCENE_GEOMETRY.duck;
    const partial = scrubBathtub(state, x, y);
    expect(getBathtubPhase(partial.bathtubState)).toBe("scrub");
    expect(rinseBathtub(partial)).toBe(partial);

    // Early muddy exit retains mud, preserves existing calmBuffTimer, grants zero rewards
    const leftEarly = exitBathtub(partial);
    expect(leftEarly.inBathtub).toBe(false);
    expect(leftEarly.isMuddy).toBe(true);
    expect(leftEarly.calmBuffTimer).toBe(320);
    expect(leftEarly.totalScore).toBe(start.totalScore);
    expect(leftEarly.naughtyVsGood).toBe(15);
    expect(leftEarly.bathtubState.status).toBe("idle");
    // Repeated exit outside the tub is a no-op
    expect(exitBathtub(leftEarly)).toBe(leftEarly);

    // Re-enter and complete a valid bath (lather -> rinse -> clean -> exit)
    state = enterBathtub(leftEarly);
    for (let i = 0; i < 9; i++) state = scrubBathtub(state, x, y);
    expect(state.bathtubState.soapLather).toBe(100);
    expect(getBathtubPhase(state.bathtubState)).toBe("rinse");

    // Paused actions mid-bath remain no-ops
    const pausedInBath = { ...state, status: "paused" as const };
    expect(scrubBathtub(pausedInBath, x, y)).toBe(pausedInBath);
    expect(rinseBathtub(pausedInBath)).toBe(pausedInBath);
    expect(exitBathtub(pausedInBath)).toBe(pausedInBath);

    for (let i = 0; i < 4; i++) state = rinseBathtub(state);
    expect(state.bathtubState.rinseLevel).toBe(100);
    expect(getBathtubPhase(state.bathtubState)).toBe("clean");
    expect(isBathtubComplete(state.bathtubState)).toBe(true);

    const finished = exitBathtub(state);
    expect(finished.inBathtub).toBe(false);
    expect(finished.isMuddy).toBe(false);
    expect(finished.totalScore - start.totalScore).toBe(120);
    expect(finished.naughtyVsGood).toBe(50);
    expect(finished.calmBuffTimer).toBe(1200);
    expect(finished.bathtubState.status).toBe("idle");

    // Repeated exit or stale rinse after completion cannot reward again
    expect(exitBathtub(finished)).toBe(finished);
    expect(rinseBathtub(finished)).toBe(finished);
  });

  it("cancels a dragged Duck without committing back-door scoring or bathtub entry (#3904)", () => {
    const base: WorkingWithDuckState = {
      ...createInitialDuckGameState(1, "campaign"),
      status: "running",
      bladder: 85,
      totalScore: 100,
    };

    // Non-dragged state is a pure no-op
    expect(cancelDraggingDuck(base)).toBe(base);

    // Drag over Back Door
    const overBackDoor = dragDuckTo(
      startDraggingDuck(base),
      BACK_DOOR_BOUNDS.x + BACK_DOOR_BOUNDS.width / 2,
      BACK_DOOR_BOUNDS.y + BACK_DOOR_BOUNDS.height / 2
    );
    expect(overBackDoor.duck.state).toBe("DRAGGED");

    // Paused cancel is a pure no-op (deferred until resume by session hook)
    const pausedOverDoor: WorkingWithDuckState = {
      ...overBackDoor,
      status: "paused",
    };
    expect(cancelDraggingDuck(pausedOverDoor)).toBe(pausedOverDoor);

    // Running cancel returns Duck to IDLE_ROAM without scoring or clearing bladder
    const cancelledDoor = cancelDraggingDuck(overBackDoor);
    expect(cancelledDoor.duck.state).toBe("IDLE_ROAM");
    expect(cancelledDoor.totalScore).toBe(100);
    expect(cancelledDoor.bladder).toBe(85);
    expect(cancelledDoor.isMuddy).toBe(false);
    expect(cancelledDoor.floatingAlerts).toHaveLength(
      overBackDoor.floatingAlerts.length
    );

    // Contrast: releaseDuck commits the back-door potty drop
    const releasedDoor = releaseDuck(overBackDoor);
    expect(releasedDoor.totalScore).toBe(175);
    expect(releasedDoor.bladder).toBe(0);

    // Drag over Bathtub
    const overTub = dragDuckTo(
      startDraggingDuck(base),
      BATHTUB_BOUNDS.x + BATHTUB_BOUNDS.width / 2,
      BATHTUB_BOUNDS.y + BATHTUB_BOUNDS.height / 2
    );
    const cancelledTub = cancelDraggingDuck(overTub);
    expect(cancelledTub.duck.state).toBe("IDLE_ROAM");
    expect(cancelledTub.inBathtub).toBe(false);

    // Contrast: releaseDuck enters the bathtub
    const releasedTub = releaseDuck(overTub);
    expect(releasedTub.inBathtub).toBe(true);
  });

  it("blocks toys during active emergencies and enforces per-toy cooldowns", () => {
    const emergencyBase: WorkingWithDuckState = {
      ...createInitialDuckGameState(1, "campaign"),
      status: "running",
      ticks: 60,
    };

    for (const emergency of [
      "SNIFFING_POTTY",
      "ZOOMIES",
      "NO_TAKE_THROW",
    ] as const) {
      const state: WorkingWithDuckState = {
        ...emergencyBase,
        duck: { ...emergencyBase.duck, state: emergency },
      };
      expect(applySqueakyToy(state, 300, 200)).toBe(state);
      expect(applyKongToy(state, 300, 200)).toBe(state);
    }

    // Repeated Kong presses within cooldown cannot farm Good Boy multiplier
    const firstKong = applyKongToy(emergencyBase, 300, 200);
    expect(firstKong.naughtyVsGood).toBe(35);
    expect(firstKong.comboTimer).toBe(0);
    expect(applyKongToy(firstKong, 300, 200)).toBe(firstKong);
  });

  it("blocks midair Dog Park re-jumps and preserves prior office mud on exit", () => {
    const muddyOffice: WorkingWithDuckState = {
      ...createInitialDuckGameState(4, "campaign"),
      status: "running",
      isMuddy: true,
      excitement: 52,
      bladder: 37,
    };

    const inPark = enterDogPark(muddyOffice);
    const jumped = jumpParkHurdle({ ...inPark, soundCueQueue: [] });
    expect(jumped.parkState.duckIsJumping).toBe(true);
    expect(jumped.parkState.jumpHeight).toBe(28);

    const airborne = stepDuckGame({ ...jumped, soundCueQueue: [] });
    expect(jumpParkHurdle(airborne)).toBe(airborne);

    const exitedEarly = exitDogPark(airborne, false);
    expect(exitedEarly.inDogPark).toBe(false);
    expect(exitedEarly.isMuddy).toBe(true);
    expect(exitedEarly.excitement).toBe(37);
    expect(exitedEarly.bladder).toBe(17);
  });
});

describe("Working With Duck belly rub aim (#3911)", () => {
  it("counts a rub aimed at Duck's own position and ignores the old fixed point", () => {
    const start = createInitialDuckGameState(1, "campaign");
    const flopped = {
      ...start,
      status: "running" as const,
      duck: { ...start.duck, state: "THE_FLOP" as const, x: 600, y: 300 },
    };
    expect(scrubBelly(flopped, 400, 250)).toBe(flopped);
    expect(
      scrubBelly(flopped, flopped.duck.x, flopped.duck.y).bellyRubProgress
    ).toBeGreaterThan(0);
  });
});

describe("Monkey C Mayhem thrown medicine ball against The Wall", () => {
  it("routes wall hits through damageFoe instead of deleting and respawning The Wall at 3 HP", () => {
    const plan = { stage: 5, seed: PLAN_SEED, raceDay: true };
    const cameraX = stagePoleX(plan.stage) - WALL_SPAWN_LEAD - PLAYER_X + 10;
    const base = startGame(
      setRules(createInitialState("fenix", 0, []), "fitness"),
      "fenix",
      undefined,
      undefined,
      plan
    );
    const startScore = base.score;
    let state: GameEngineState = pressAction({
      ...base,
      course: {
        ...EMPTY_COURSE,
        poles: [{ stage: plan.stage, x: stagePoleX(plan.stage) }],
      },
      props: EMPTY_PROPS,
      foes: [
        { ...spawnWall(cameraX), x: cameraX + PLAYER_X + 60, hp: WALL_HP },
      ],
      obstacles: [],
      gpsMs: 0,
      distanceMeters: cameraX / PX_PER_METER,
      playerY: GROUND_Y - PLAYER_HEIGHT,
      playerVy: 0,
      isGrounded: true,
      carrying: true,
      carryingId: 7,
      lastObstacleTime: Date.now() + 1e9,
      lastAllocTime: Date.now() + 1e9,
    });
    const frame = 1000 / 60;
    let frames = 0;
    while (state.thrownBall && frames < 120) {
      const next = updateGameSimulation(state, frame);
      state = stepRaceDay(state, next, frame);
      frames += 1;
    }
    const wall = findWall(state.foes);
    expect(wall?.hp).toBe(2);
    expect(wall?.graceMs).toBe(REPMAX_GRACE_MS);
    expect(state.wallDown).toBeFalsy();
    expect(state.score).toBe(startScore + FOE_STOMP_SCORE + frames);
  });
});
