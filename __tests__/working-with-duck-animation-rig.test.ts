// @vitest-environment node
import { fromAny } from "@total-typescript/shoehorn";
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawBathtubScene } from "@/components/working-with-duck/bath-art";
import {
  computeBathRig,
  computeDuckFrame,
  computeStrideRig,
  createBathAnimState,
  createDuckAnimState,
  createDuckSceneRig,
  createOfficeFloorEffectsState,
  isIdleBlinking,
  poseFor,
  stepOfficeFloorEffects,
} from "@/components/working-with-duck/duck-rig";
import {
  drawDuck,
  drawOfficeScene,
} from "@/components/working-with-duck/office-art";
import { drawDogParkScene } from "@/components/working-with-duck/park-art";
import {
  createInitialDuckGameState,
  enterBathtub,
  enterDogPark,
  rinseBathtub,
  scrubBathtub,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck-engine";

interface RecordedCall {
  op: string;
  args: unknown[];
  fillStyle?: string;
  strokeStyle?: string;
  globalAlpha?: number;
}

/** A recording Canvas 2D stub that captures transforms, paths, and styles. */
function createRecordingCanvas() {
  const calls: RecordedCall[] = [];
  const gradient = () => ({ addColorStop: () => {} });
  const target: Record<string, unknown> = {
    fillStyle: "#000000",
    strokeStyle: "#000000",
    globalAlpha: 1,
    measureText: (text: string) => ({ width: (text || "").length * 8 }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    translate: (...args: unknown[]) => calls.push({ op: "translate", args }),
    scale: (...args: unknown[]) => calls.push({ op: "scale", args }),
    rotate: (...args: unknown[]) => calls.push({ op: "rotate", args }),
    ellipse: (...args: unknown[]) => calls.push({ op: "ellipse", args }),
    arc: (...args: unknown[]) => calls.push({ op: "arc", args }),
    moveTo: (...args: unknown[]) => calls.push({ op: "moveTo", args }),
    lineTo: (...args: unknown[]) => calls.push({ op: "lineTo", args }),
    fill: () =>
      calls.push({
        op: "fill",
        args: [],
        fillStyle: String(target.fillStyle),
        globalAlpha: Number(target.globalAlpha),
      }),
    stroke: () =>
      calls.push({
        op: "stroke",
        args: [],
        strokeStyle: String(target.strokeStyle),
        globalAlpha: Number(target.globalAlpha),
      }),
    fillRect: (...args: unknown[]) =>
      calls.push({
        op: "fillRect",
        args,
        fillStyle: String(target.fillStyle),
      }),
    fillText: (...args: unknown[]) => calls.push({ op: "fillText", args }),
  };

  const ctx = new Proxy(target, {
    get: (t, key: string) => (key in t ? t[key] : () => {}),
    set: (t, key: string, value) => {
      t[key] = value;
      return true;
    },
  });

  return {
    ctx: fromAny<CanvasRenderingContext2D, typeof ctx>(ctx),
    calls,
  };
}

describe("Duck stateless animation rig", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("multi-instance isolation", () => {
    it("isolates facing, pose transitions, and mud across two independent Duck instances", () => {
      const duckA = createDuckAnimState();
      const duckB = createDuckAnimState();

      const recA = createRecordingCanvas();
      const recB = createRecordingCanvas();

      // Duck A faces left and is muddy in ZOOMIES.
      drawDuck(
        recA.ctx,
        {
          x: 150,
          y: 220,
          angle: Math.PI,
          state: "ZOOMIES",
          isCarryingBall: false,
        },
        { ticks: 10, isMuddy: true, animState: duckA }
      );

      // Duck B faces right and is clean in IDLE_ROAM.
      drawDuck(
        recB.ctx,
        {
          x: 450,
          y: 220,
          angle: 0,
          state: "IDLE_ROAM",
          isCarryingBall: false,
        },
        { ticks: 10, isMuddy: false, animState: duckB }
      );

      expect(duckA.facing).toBe(-1);
      expect(duckA.lastPose).toBe("run");
      expect(duckB.facing).toBe(1);
      expect(duckB.lastPose).toBe("stand");

      // Duck B's clean render must not inherit Duck A's mud.
      const mudColors = new Set(["#5c3f24", "#7a5531", "#6f4c2c"]);
      expect(
        recA.calls.some(
          (c) =>
            (c.op === "fill" && mudColors.has(c.fillStyle ?? "")) ||
            (c.op === "stroke" && mudColors.has(c.strokeStyle ?? ""))
        )
      ).toBe(true);
      expect(
        recB.calls.some(
          (c) =>
            (c.op === "fill" && mudColors.has(c.fillStyle ?? "")) ||
            (c.op === "stroke" && mudColors.has(c.strokeStyle ?? ""))
        )
      ).toBe(false);
    });
  });

  describe("4-leg sinusoidal stride continuity", () => {
    it("produces smooth multi-phase leg motion when walking and running", () => {
      const walkSamples = [0, 3, 6, 9, 12].map((t) =>
        computeStrideRig("stand", "IDLE_ROAM", t, false, 1.5)
      );
      const runSamples = [0, 2, 4, 6, 8].map((t) =>
        computeStrideRig("run", "ZOOMIES", t, false, 4.5)
      );

      // Each of the 4 legs should vary smoothly across ticks (not stuck at 0 or static +/-8).
      const uniqueNearFrontWalk = new Set(
        walkSamples.map((s) => s.nearFront.lean.toFixed(3))
      );
      const uniqueNearFrontRun = new Set(
        runSamples.map((s) => s.nearFront.lean.toFixed(3))
      );
      expect(uniqueNearFrontWalk.size).toBeGreaterThanOrEqual(4);
      expect(uniqueNearFrontRun.size).toBeGreaterThanOrEqual(4);

      // Opposite pairs should be out of phase at the same tick.
      const midRun = runSamples[1];
      expect(midRun.nearFront.lean).not.toBeCloseTo(midRun.farFront.lean, 2);
      expect(midRun.nearBack.lean).not.toBeCloseTo(midRun.farBack.lean, 2);

      // Stride lift is non-negative and active during swing.
      expect(runSamples.some((s) => s.nearFront.lift > 0.5)).toBe(true);
      expect(runSamples.some((s) => s.bob < 0)).toBe(true);
    });

    it("suppresses stride bob, ear flap, and leg motion under reduced motion", () => {
      const calmRun = computeStrideRig("run", "ZOOMIES", 7, true, 5);
      expect(calmRun.bob).toBe(0);
      expect(calmRun.earFlap).toBe(0);
      expect(calmRun.nearFront).toEqual({ lean: 0, lift: 0 });
      expect(calmRun.farBack).toEqual({ lean: 0, lift: 0 });
    });
  });

  describe("expressive frames", () => {
    it("maps DRAGGED to the dangled pose and renders dangling legs", () => {
      expect(poseFor("DRAGGED", null)).toBe("dragged");
      const rec = createRecordingCanvas();
      drawDuck(
        rec.ctx,
        {
          x: 200,
          y: 200,
          angle: 0,
          state: "DRAGGED",
          isCarryingBall: false,
        },
        { ticks: 12, animState: createDuckAnimState() }
      );
      // Dangling legs extend to y = 29..30 (lower than standing legs at 22..23).
      const deepLegLines = rec.calls.filter(
        (c) => c.op === "lineTo" && Number(c.args[1]) >= 28
      );
      expect(deepLegLines.length).toBeGreaterThanOrEqual(4);
    });

    it("renders bark mouth cavity and sound arcs when barking", () => {
      const rec = createRecordingCanvas();
      drawDuck(
        rec.ctx,
        {
          x: 200,
          y: 200,
          angle: 0,
          state: "IDLE_ROAM",
          isCarryingBall: false,
        },
        { ticks: 15, isBarking: true, animState: createDuckAnimState() }
      );
      expect(
        rec.calls.some((c) => c.op === "fill" && c.fillStyle === "#5b2323")
      ).toBe(true);
      expect(
        rec.calls.some(
          (c) =>
            c.op === "stroke" && c.strokeStyle === "rgba(251, 191, 36, 0.75)"
        )
      ).toBe(true);
    });

    it("computes animated chewing jaw motion for SNEAKY_CHEW and EATING_KIBBLE", () => {
      const anim = createDuckAnimState();
      const frameA = computeDuckFrame(
        { angle: 0, state: "SNEAKY_CHEW" },
        { ticks: 0 },
        anim,
        false
      );
      const frameB = computeDuckFrame(
        { angle: 0, state: "SNEAKY_CHEW" },
        { ticks: 4 },
        anim,
        false
      );
      expect(frameA.chewOpen).toBeGreaterThan(0);
      expect(frameB.chewOpen).toBeGreaterThan(0);
      expect(frameA.chewOpen).not.toBeCloseTo(frameB.chewOpen, 2);
    });

    it("applies hiccup jolt offset when motion is enabled and suppresses it in calm mode", () => {
      const active = computeDuckFrame(
        { angle: 0, state: "IDLE_ROAM" },
        { ticks: 5, isHiccuping: true },
        createDuckAnimState(),
        false
      );
      const calm = computeDuckFrame(
        { angle: 0, state: "IDLE_ROAM" },
        { ticks: 5, isHiccuping: true },
        createDuckAnimState(),
        true
      );
      expect(active.hiccupJoltY).toBeLessThan(-2);
      expect(calm.hiccupJoltY).toBe(0);
    });

    it("blinks deterministically on periodic idle frames and stays open in calm mode", () => {
      expect(isIdleBlinking(10, false)).toBe(false);
      expect(isIdleBlinking(176, false)).toBe(true);
      expect(isIdleBlinking(176, true)).toBe(false);
    });
  });

  describe("anchored jump shadow", () => {
    it("anchors the ground shadow at duck.y and translates the body by -jumpHeight", () => {
      const grounded = createRecordingCanvas();
      const airborne = createRecordingCanvas();

      drawDuck(
        grounded.ctx,
        {
          x: 300,
          y: 260,
          angle: 0,
          state: "FETCHING_BALL",
          isCarryingBall: false,
        },
        { ticks: 20, jumpHeight: 0, animState: createDuckAnimState() }
      );
      drawDuck(
        airborne.ctx,
        {
          x: 300,
          y: 260,
          angle: 0,
          state: "FETCHING_BALL",
          isCarryingBall: false,
        },
        { ticks: 20, jumpHeight: 48, animState: createDuckAnimState() }
      );

      // Both start by translating to the ground coordinate (300, 260).
      expect(grounded.calls[0]).toEqual({ op: "translate", args: [300, 260] });
      expect(airborne.calls[0]).toEqual({ op: "translate", args: [300, 260] });

      // First ellipse in each is the ground contact shadow at local y = 24;
      // airborne shadow has smaller radii than grounded shadow.
      const groundShadow = grounded.calls.find((c) => c.op === "ellipse");
      const airShadow = airborne.calls.find((c) => c.op === "ellipse");
      expect(groundShadow?.args[1]).toBe(24);
      expect(airShadow?.args[1]).toBe(24);
      expect(Number(airShadow?.args[2])).toBeLessThan(
        Number(groundShadow?.args[2])
      );

      // After the shadow, airborne translates the body upward by -48.
      expect(
        airborne.calls.some(
          (c) => c.op === "translate" && c.args[0] === 0 && c.args[1] === -48
        )
      ).toBe(true);
    });

    it("passes ground park.duckY and jumpHeight from drawDogParkScene", () => {
      const state = enterDogPark({
        ...createInitialDuckGameState(),
        status: "running",
      });
      state.parkState.duckX = 280;
      state.parkState.duckY = 250;
      state.parkState.jumpHeight = 40;

      const rec = createRecordingCanvas();
      drawDogParkScene(
        rec.ctx,
        state,
        null,
        1,
        false,
        false,
        false,
        createDuckSceneRig()
      );

      // Duck's root translate is at ground (280, 250), not (280, 210), followed by -40 lift.
      expect(
        rec.calls.some(
          (c) => c.op === "translate" && c.args[0] === 280 && c.args[1] === 250
        )
      ).toBe(true);
      expect(
        rec.calls.some(
          (c) => c.op === "translate" && c.args[0] === 0 && c.args[1] === -40
        )
      ).toBe(true);
    });
  });

  describe("reduced-motion tail suppression", () => {
    it("zeroes tailWagAngle under prefers-reduced-motion even when engine populates it", () => {
      vi.stubGlobal("window", {
        matchMedia: () => ({ matches: true }),
      });

      const calmRec = createRecordingCanvas();
      const activeRec = createRecordingCanvas();

      drawDuck(
        calmRec.ctx,
        {
          x: 200,
          y: 200,
          angle: 0,
          state: "IDLE_ROAM",
          isCarryingBall: false,
          tailWagAngle: 0.9,
        },
        { ticks: 10, animState: createDuckAnimState() }
      );

      drawDuck(
        activeRec.ctx,
        {
          x: 200,
          y: 200,
          angle: 0,
          state: "IDLE_ROAM",
          isCarryingBall: false,
          tailWagAngle: 0.9,
        },
        { ticks: 10, reducedMotion: false, animState: createDuckAnimState() }
      );

      // First rotate call inside drawStanding is the tail: `-0.5 - lift + wag * 0.6`.
      const calmTailRot = calmRec.calls.find((c) => c.op === "rotate")
        ?.args[0] as number;
      const activeTailRot = activeRec.calls.find((c) => c.op === "rotate")
        ?.args[0] as number;

      expect(calmTailRot).toBeCloseTo(-0.5, 5);
      expect(activeTailRot).toBeCloseTo(-0.5 + 0.9 * 0.6, 5);
    });
  });

  describe("cosmetic office floor effects", () => {
    it("spawns zoomies dust puffs and muddy paw prints deterministically and suppresses puffs in calm mode", () => {
      const fx = createOfficeFloorEffectsState("test-seed");
      stepOfficeFloorEffects(
        fx,
        { x: 200, y: 200, angle: 0, state: "ZOOMIES" },
        { ticks: 3, isMuddy: true, calm: false }
      );
      expect(fx.dustPuffs.length).toBe(1);
      expect(fx.pawPrints.length).toBe(1);

      // Moving further spawns another muddy paw print while earlier ones fade.
      const firstAlpha = fx.pawPrints[0].alpha;
      stepOfficeFloorEffects(
        fx,
        { x: 230, y: 200, angle: 0, state: "ZOOMIES" },
        { ticks: 6, isMuddy: true, calm: false }
      );
      expect(fx.pawPrints.length).toBe(2);
      expect(fx.pawPrints[0].alpha).toBeLessThan(firstAlpha);

      // Reduced motion suppresses dust puffs cleanly.
      const calmFx = createOfficeFloorEffectsState("test-seed");
      stepOfficeFloorEffects(
        calmFx,
        { x: 200, y: 200, angle: 0, state: "ZOOMIES" },
        { ticks: 3, isMuddy: false, calm: true }
      );
      expect(calmFx.dustPuffs.length).toBe(0);
    });

    it("renders floor effects in drawOfficeScene without mutating gameplay state", () => {
      const base = createInitialDuckGameState();
      const state: WorkingWithDuckState = {
        ...base,
        status: "running",
        ticks: 6,
        isMuddy: true,
        duck: { ...base.duck, state: "ZOOMIES", x: 300, y: 240 },
      };
      const snapshot = JSON.stringify(state);
      const rig = createDuckSceneRig("scene-seed");
      const rec = createRecordingCanvas();

      drawOfficeScene(rec.ctx, state, 1, false, false, false, rig);

      expect(JSON.stringify(state)).toBe(snapshot);
      expect(rig.floorEffects.dustPuffs.length).toBeGreaterThan(0);
      expect(rig.floorEffects.pawPrints.length).toBeGreaterThan(0);
      expect(
        rec.calls.some((c) => c.op === "fill" && c.fillStyle === "#e7dfd1")
      ).toBe(true);
    });
  });

  describe("bathtub drip, scrub wiggle, and rinse shake-off", () => {
    it("animates falling water drips across ticks and holds them static in calm mode", () => {
      const anim = createBathAnimState();
      const t0 = computeBathRig(
        {
          ticks: 0,
          calm: false,
          phase: "soap",
          lather: 0,
          clean: false,
          scrubCount: 0,
        },
        anim
      );
      const t20 = computeBathRig(
        {
          ticks: 20,
          calm: false,
          phase: "soap",
          lather: 0,
          clean: false,
          scrubCount: 0,
        },
        anim
      );

      expect(t20.drips[0].y).toBeGreaterThan(t0.drips[0].y);

      const calm0 = computeBathRig(
        {
          ticks: 0,
          calm: true,
          phase: "soap",
          lather: 0,
          clean: false,
          scrubCount: 0,
        },
        createBathAnimState()
      );
      const calm20 = computeBathRig(
        {
          ticks: 20,
          calm: true,
          phase: "soap",
          lather: 0,
          clean: false,
          scrubCount: 0,
        },
        createBathAnimState()
      );
      expect(calm0.drips).toEqual(calm20.drips);
    });

    it("triggers scrub wiggle while lathering and shake-off on rinse completion when not calm", () => {
      const anim = createBathAnimState();
      const scrubbing = computeBathRig(
        {
          ticks: 5,
          calm: false,
          phase: "scrub",
          lather: 0.4,
          clean: false,
          scrubCount: 2,
        },
        anim
      );
      expect(Math.abs(scrubbing.wiggleAngle)).toBeGreaterThan(0);
      expect(Math.abs(scrubbing.wiggleX)).toBeGreaterThan(0);

      // Transition to clean starts the shake-off cycle.
      computeBathRig(
        {
          ticks: 40,
          calm: false,
          phase: "clean",
          lather: 0,
          clean: true,
          scrubCount: 9,
        },
        anim
      );
      const shaking = computeBathRig(
        {
          ticks: 43,
          calm: false,
          phase: "clean",
          lather: 0,
          clean: true,
          scrubCount: 9,
        },
        anim
      );
      expect(Math.abs(shaking.shakeAngle)).toBeGreaterThan(0);
      expect(shaking.shakeSpray).toBeGreaterThan(0);

      // Calm mode suppresses both scrub wiggle and shake-off.
      const calmAnim = createBathAnimState();
      const calmScrub = computeBathRig(
        {
          ticks: 5,
          calm: true,
          phase: "scrub",
          lather: 0.4,
          clean: false,
          scrubCount: 2,
        },
        calmAnim
      );
      const calmClean = computeBathRig(
        {
          ticks: 43,
          calm: true,
          phase: "clean",
          lather: 0,
          clean: true,
          scrubCount: 9,
        },
        calmAnim
      );
      expect(calmScrub.wiggleAngle).toBe(0);
      expect(calmClean.shakeAngle).toBe(0);
      expect(calmClean.shakeSpray).toBe(0);
    });

    it("renders bath rinse shake-off spray through drawBathtubScene without mutating state", () => {
      let state = enterBathtub({
        ...createInitialDuckGameState(),
        status: "running",
        isMuddy: true,
      });
      const rig = createDuckSceneRig();
      const recBefore = createRecordingCanvas();
      drawBathtubScene(recBefore.ctx, state, 1, false, rig);

      for (let i = 0; i < 9; i++) state = scrubBathtub(state, 400, 240);
      for (let i = 0; i < 4; i++) state = rinseBathtub(state);
      const cleanState: WorkingWithDuckState = { ...state, ticks: 100 };
      const snapshot = JSON.stringify(cleanState);

      const recClean = createRecordingCanvas();
      drawBathtubScene(recClean.ctx, cleanState, 1, false, rig);

      expect(JSON.stringify(cleanState)).toBe(snapshot);
      expect(rig.bathAnim.shakeStartTick).toBe(100);
      expect(
        recClean.calls.some(
          (c) =>
            c.op === "fill" &&
            (c.fillStyle ?? "").startsWith("rgba(186, 230, 253,")
        )
      ).toBe(true);
    });
  });
});
