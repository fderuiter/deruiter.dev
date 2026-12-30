// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { fromAny } from "@total-typescript/shoehorn";
import { drawDogParkScene } from "@/components/working-with-duck/park-art";
import { drawBathtubScene } from "@/components/working-with-duck/bath-art";
import { drawParticles } from "@/components/working-with-duck/particles-art";
import {
  emitDuckStepFx,
  type DuckStepFxSink,
} from "@/components/working-with-duck/fx-triggers";
import {
  createInitialDuckGameState,
  enterBathtub,
  type Particle,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck";

function createMockCtx(
  options: { withClip?: boolean; withDrawImage?: boolean } = {}
) {
  const { withClip = true, withDrawImage = true } = options;
  const gradient = () => ({ addColorStop: vi.fn() });
  const ctx: Record<string, unknown> = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    shadowColor: "",
    shadowBlur: 0,
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arcTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    roundRect: vi.fn(),
    rect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn(() => ({ width: 40 })),
    createLinearGradient: vi.fn(gradient),
    createRadialGradient: vi.fn(gradient),
  };
  if (withClip) {
    ctx.clip = vi.fn();
  }
  if (withDrawImage) {
    ctx.drawImage = vi.fn();
  }
  return ctx;
}

function makeParkState(
  overrides: Partial<WorkingWithDuckState["parkState"]> = {},
  stateOverrides: Partial<WorkingWithDuckState> = {}
): WorkingWithDuckState {
  const base = createInitialDuckGameState(1);
  return {
    ...base,
    status: "running",
    inDogPark: true,
    ...stateOverrides,
    parkState: {
      ...base.parkState,
      ...overrides,
    },
  };
}

function makeParticle(
  shape: Particle["shape"],
  overrides: Partial<Particle> = {}
): Particle {
  return {
    id: 1,
    x: 120,
    y: 140,
    vx: 2,
    vy: -1.5,
    alpha: 0.9,
    color: "#38bdf8",
    decay: 0.02,
    size: 12,
    shape,
    ...overrides,
  };
}

const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Dog Park offscreen painter (park-art.ts)", () => {
  it("reuses the scale-keyed offscreen ground cache across frames and rebuilds on scale change", () => {
    const offscreenCtxs: Array<ReturnType<typeof createMockCtx>> = [];
    const createElementSpy = vi
      .spyOn(document, "createElement")
      .mockImplementation((tag: string) => {
        if (tag === "canvas") {
          const offCtx = createMockCtx({ withClip: true, withDrawImage: true });
          offscreenCtxs.push(offCtx);
          return fromAny({
            width: 0,
            height: 0,
            getContext: () => offCtx,
          });
        }
        return document.createElementNS("http://www.w3.org/1999/xhtml", tag);
      });

    const ctx = createMockCtx();
    const state = makeParkState();

    // Use unique scales not previously cached in this worker
    drawDogParkScene(fromAny(ctx), state, null, 1.37);
    const createdAfterFirst = offscreenCtxs.length;
    expect(createdAfterFirst).toBe(1);
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);

    // Second frame at same scale reuses cached offscreen canvas
    drawDogParkScene(fromAny(ctx), state, null, 1.37);
    expect(offscreenCtxs.length).toBe(1);
    expect(ctx.drawImage).toHaveBeenCalledTimes(2);

    // New scale triggers a fresh offscreen build
    drawDogParkScene(fromAny(ctx), state, null, 2.37);
    expect(offscreenCtxs.length).toBe(2);
    expect(ctx.drawImage).toHaveBeenCalledTimes(3);

    createElementSpy.mockRestore();
  });

  it("falls back cleanly when offscreen ctx.clip or drawImage is unavailable", () => {
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "canvas") {
        const partialCtx = createMockCtx({ withClip: false });
        return fromAny({
          width: 0,
          height: 0,
          getContext: () => partialCtx,
        });
      }
      return document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    });

    const ctx = createMockCtx({ withDrawImage: true });
    drawDogParkScene(fromAny(ctx), makeParkState(), null, 3.11);
    expect(ctx.drawImage).not.toHaveBeenCalled();
    expect(ctx.fillRect).toHaveBeenCalled();

    const noDrawImageCtx = createMockCtx({ withDrawImage: false });
    expect(() =>
      drawDogParkScene(fromAny(noDrawImageCtx), makeParkState(), null, 1)
    ).not.toThrow();
  });

  it("renders zero OS emoji glyphs across all Dog Park states", () => {
    const statuses: Array<WorkingWithDuckState["parkState"]["status"]> = [
      "aim",
      "thrown",
      "retrieving",
      "success",
      "muddy",
    ];

    for (const status of statuses) {
      const ctx = createMockCtx({ withDrawImage: false });
      const base = makeParkState({
        status,
        bonesCollected: 2,
        hurdlesCleared: 1,
        ballVx: 10,
        ballVy: -2,
      });
      const friends = base.parkState.friends.map((f, i) => ({
        ...f,
        greeted: i === 0,
      }));
      const state = {
        ...base,
        parkState: { ...base.parkState, friends },
      };

      drawDogParkScene(
        fromAny(ctx),
        state,
        { x: 400, y: 200 },
        1,
        false,
        false
      );
      drawDogParkScene(fromAny(ctx), state, { x: 400, y: 200 }, 1, true, false);

      const texts = (ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.map(
        (call) => String(call[0])
      );
      expect(texts.length).toBeGreaterThan(0);
      for (const text of texts) {
        expect(text).not.toMatch(EMOJI_PATTERN);
      }
    }
  });

  it("stops pulsing bone rings when reducedEffects is true", () => {
    const bone = { id: 1, x: 350, y: 220, collected: false };
    const collectBoneRingRadii = (ticks: number, reducedEffects: boolean) => {
      const ctx = createMockCtx({ withDrawImage: false });
      const state = makeParkState(
        { bones: [bone], puddles: [], hurdles: [], friends: [] },
        { ticks }
      );
      drawDogParkScene(
        fromAny(ctx),
        state,
        null,
        1,
        false,
        false,
        reducedEffects
      );
      return (ctx.arc as ReturnType<typeof vi.fn>).mock.calls
        .filter(([x, y]) => x === bone.x && y === bone.y)
        .map(([, , r]) => Number(r));
    };

    const animatedAt0 = collectBoneRingRadii(0, false)[0];
    const animatedAt15 = collectBoneRingRadii(15, false)[0];
    expect(animatedAt15).not.toBeCloseTo(animatedAt0, 2);

    const calmAt0 = collectBoneRingRadii(0, true)[0];
    const calmAt15 = collectBoneRingRadii(15, true)[0];
    expect(calmAt0).toBe(14);
    expect(calmAt15).toBe(14);
  });

  it("renders state.particles and an arcing ground shadow for thrown ball and frisbee", () => {
    const ctx = createMockCtx({ withDrawImage: false });
    const state = makeParkState(
      {
        status: "thrown",
        mode: "ball",
        ballX: 420,
        ballY: 240,
        ballVx: 10,
        ballVy: 0,
        puddles: [],
        hurdles: [],
        friends: [],
        bones: [],
      },
      {
        particles: [makeParticle("bone", { x: 260, y: 180, size: 14 })],
      }
    );

    drawDogParkScene(fromAny(ctx), state, null, 1, false, false, false);

    // Ground shadow drawn near (ballX, ballY + 7)
    const shadowCalls = (
      ctx.ellipse as ReturnType<typeof vi.fn>
    ).mock.calls.filter(([x, y]) => x === 420 && y === 247);
    expect(shadowCalls.length).toBeGreaterThanOrEqual(1);

    // Bone particle shaft drawn at particle position
    const boneRectCalls = (
      ctx.fillRect as ReturnType<typeof vi.fn>
    ).mock.calls.filter(
      ([x, y]) =>
        Math.abs(Number(x) - 260) < 10 && Math.abs(Number(y) - 180) < 10
    );
    expect(boneRectCalls.length).toBeGreaterThanOrEqual(1);
  });
});

describe("Bathtub offscreen painter and water gradient cache (bath-art.ts)", () => {
  const makeBathState = () =>
    enterBathtub({
      ...createInitialDuckGameState(1),
      status: "running",
      isMuddy: true,
    });

  it("blits paintRoom from a scale-keyed offscreen canvas and caches the water gradient per context and scale", () => {
    const offscreenCtxs: Array<ReturnType<typeof createMockCtx>> = [];
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "canvas") {
        const offCtx = createMockCtx({ withClip: true, withDrawImage: true });
        offscreenCtxs.push(offCtx);
        return fromAny({
          width: 0,
          height: 0,
          getContext: () => offCtx,
        });
      }
      return document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    });

    const ctx = createMockCtx();
    const state = makeBathState();

    drawBathtubScene(fromAny(ctx), state, 1.53, false);
    expect(offscreenCtxs.length).toBe(1);
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
    expect(ctx.createLinearGradient).toHaveBeenCalledTimes(1);

    // Subsequent frame at same context & scale reuses both offscreen room and water gradient
    drawBathtubScene(fromAny(ctx), { ...state, ticks: 20 }, 1.53, false);
    expect(offscreenCtxs.length).toBe(1);
    expect(ctx.drawImage).toHaveBeenCalledTimes(2);
    expect(ctx.createLinearGradient).toHaveBeenCalledTimes(1);

    // New scale rebuilds room cache and allocates a scale-keyed water gradient
    drawBathtubScene(fromAny(ctx), { ...state, ticks: 40 }, 2.53, false);
    expect(offscreenCtxs.length).toBe(2);
    expect(ctx.drawImage).toHaveBeenCalledTimes(3);
    expect(ctx.createLinearGradient).toHaveBeenCalledTimes(2);
  });

  it("keeps water highlights stationary when reducedEffects is true", () => {
    const moveToXs = (ticks: number, reducedEffects: boolean) => {
      const ctx = createMockCtx({ withDrawImage: false });
      const state = { ...makeBathState(), ticks };
      drawBathtubScene(fromAny(ctx), state, 1, reducedEffects);
      return (ctx.moveTo as ReturnType<typeof vi.fn>).mock.calls
        .filter(([, y]) => y === 170)
        .map(([x]) => Number(x));
    };

    expect(moveToXs(0, false)[0]).not.toBeCloseTo(moveToXs(40, false)[0], 2);
    expect(moveToXs(0, true)[0]).toBe(250);
    expect(moveToXs(40, true)[0]).toBe(250);
  });
});

describe("Shared particle renderer (particles-art.ts)", () => {
  const ALL_SHAPES: readonly Particle["shape"][] = [
    "heart",
    "circle",
    "sweat",
    "star",
    "spark",
    "bone",
    "bubble",
    "mud",
    "water",
  ];

  it("dispatches distinct Canvas 2D drawing commands across all nine particle shapes", () => {
    const signatures = new Map<Particle["shape"], string>();

    for (const shape of ALL_SHAPES) {
      const ctx = createMockCtx();
      drawParticles(fromAny(ctx), [makeParticle(shape)]);
      const sig = [
        `arc:${(ctx.arc as ReturnType<typeof vi.fn>).mock.calls.length}`,
        `ellipse:${(ctx.ellipse as ReturnType<typeof vi.fn>).mock.calls.length}`,
        `bezier:${(ctx.bezierCurveTo as ReturnType<typeof vi.fn>).mock.calls.length}`,
        `quad:${(ctx.quadraticCurveTo as ReturnType<typeof vi.fn>).mock.calls.length}`,
        `line:${(ctx.lineTo as ReturnType<typeof vi.fn>).mock.calls.length}`,
        `fillRect:${(ctx.fillRect as ReturnType<typeof vi.fn>).mock.calls.length}`,
        `stroke:${(ctx.stroke as ReturnType<typeof vi.fn>).mock.calls.length}`,
        `rotate:${(ctx.rotate as ReturnType<typeof vi.fn>).mock.calls.length}`,
      ].join("|");
      signatures.set(shape, sig);
    }

    // All 9 variants must have distinct draw signatures
    expect(new Set(signatures.values()).size).toBe(ALL_SHAPES.length);
  });

  it("renders snore-coloured stars as 'z' and scales down bursts when reduced is true", () => {
    const snoreCtx = createMockCtx();
    drawParticles(fromAny(snoreCtx), [
      makeParticle("star", { color: "#c084fc", size: 11 }),
    ]);
    expect(snoreCtx.fillText).toHaveBeenCalledWith("z", 120, 140);

    const burst = Array.from({ length: 8 }, (_, i) =>
      makeParticle("circle", { id: i + 1 })
    );
    const fullCtx = createMockCtx();
    drawParticles(fromAny(fullCtx), burst, { reduced: false });
    const reducedCtx = createMockCtx();
    drawParticles(fromAny(reducedCtx), burst, { reduced: true });

    expect(
      (fullCtx.ellipse as ReturnType<typeof vi.fn>).mock.calls.length
    ).toBe(8);
    expect(
      (reducedCtx.ellipse as ReturnType<typeof vi.fn>).mock.calls.length
    ).toBe(4);
  });
});

describe("60fps tactile FX triggers (fx-triggers.ts)", () => {
  function makeFxSink() {
    return {
      shake: vi.fn<(px: number) => void>(),
      flash: vi.fn<(color?: string) => void>(),
      hitStop: vi.fn<(ms: number) => void>(),
      haptic:
        vi.fn<
          (pattern: "tap" | "success" | "warning" | "heavy" | "fail") => void
        >(),
    } satisfies DuckStepFxSink;
  }

  it("triggers shake, flash, hitStop, and named haptics on chewed props, hurdle clears, mud splashes, and round outcomes", () => {
    const base = {
      ...createInitialDuckGameState(1),
      status: "running" as const,
    };

    // Chewed prop
    const fxChew = makeFxSink();
    const chewedNext: WorkingWithDuckState = {
      ...base,
      hazards: base.hazards.map((h, i) =>
        i === 0 ? { ...h, isChewed: true } : h
      ),
    };
    emitDuckStepFx(base, chewedNext, fxChew, false);
    expect(fxChew.shake).toHaveBeenCalledWith(4);
    expect(fxChew.flash).toHaveBeenCalledWith("#fb7185");
    expect(fxChew.hitStop).toHaveBeenCalledWith(55);
    expect(fxChew.haptic).toHaveBeenCalledWith("heavy");

    // Hurdle cleared
    const fxHurdle = makeFxSink();
    const hurdleNext: WorkingWithDuckState = {
      ...base,
      parkState: {
        ...base.parkState,
        hurdlesCleared: base.parkState.hurdlesCleared + 1,
      },
    };
    emitDuckStepFx(base, hurdleNext, fxHurdle, false);
    expect(fxHurdle.shake).toHaveBeenCalledWith(2.5);
    expect(fxHurdle.flash).toHaveBeenCalledWith("#4ade80");
    expect(fxHurdle.hitStop).toHaveBeenCalledWith(40);
    expect(fxHurdle.haptic).toHaveBeenCalledWith("success");

    // Mud splash
    const fxMud = makeFxSink();
    const mudNext: WorkingWithDuckState = {
      ...base,
      parkState: { ...base.parkState, status: "muddy" },
    };
    emitDuckStepFx(base, mudNext, fxMud, false);
    expect(fxMud.shake).toHaveBeenCalledWith(4.5);
    expect(fxMud.flash).toHaveBeenCalledWith("#b45309");
    expect(fxMud.hitStop).toHaveBeenCalledWith(60);
    expect(fxMud.haptic).toHaveBeenCalledWith("heavy");

    // Round failed
    const fxFail = makeFxSink();
    emitDuckStepFx(base, { ...base, status: "failed" }, fxFail, false);
    expect(fxFail.shake).toHaveBeenCalledWith(5);
    expect(fxFail.flash).toHaveBeenCalledWith("#fb7185");
    expect(fxFail.hitStop).toHaveBeenCalledWith(70);
    expect(fxFail.haptic).toHaveBeenCalledWith("fail");

    // Round won
    const fxWon = makeFxSink();
    emitDuckStepFx(base, { ...base, status: "won" }, fxWon, false);
    expect(fxWon.flash).toHaveBeenCalledWith("#fbbf24");
    expect(fxWon.hitStop).toHaveBeenCalledWith(60);
    expect(fxWon.haptic).toHaveBeenCalledWith("success");
  });

  it("suppresses shake, flash, and hitStop when reducedEffects is true while still emitting named haptics", () => {
    const base = {
      ...createInitialDuckGameState(1),
      status: "running" as const,
    };
    const fx = makeFxSink();
    emitDuckStepFx(base, { ...base, status: "failed" }, fx, true);
    expect(fx.shake).not.toHaveBeenCalled();
    expect(fx.flash).not.toHaveBeenCalled();
    expect(fx.hitStop).not.toHaveBeenCalled();
    expect(fx.haptic).toHaveBeenCalledWith("fail");
  });
});
