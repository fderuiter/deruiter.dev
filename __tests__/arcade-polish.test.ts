// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { fromAny } from "@total-typescript/shoehorn";
import {
  CameraImpulse,
  DEFAULT_REDUCED_EFFECTS_POLICY,
  FloatingTextPool,
  HitStopClock,
  OffscreenSurfaceCache,
  ParticleEmitter,
  ReducedEffectsPolicy,
  resolveReducedEffectsPolicy,
} from "@/lib/arcade/polish";

function createMockCtx(options: { withClip?: boolean } = {}) {
  const { withClip = true } = options;
  const ctx: Record<string, unknown> = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    shadowColor: "",
    shadowBlur: 0,
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
  };
  if (withClip) {
    ctx.clip = vi.fn();
  }
  return ctx;
}

function mockMatchMedia(reduce: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("OffscreenSurfaceCache", () => {
  it("caches surfaces by key, reuses on hit, and invalidates on scale or dimension changes", () => {
    const createdCtxs: Array<ReturnType<typeof createMockCtx>> = [];
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "canvas") {
        const offCtx = createMockCtx({ withClip: true });
        createdCtxs.push(offCtx);
        return fromAny({
          width: 0,
          height: 0,
          getContext: () => offCtx,
        });
      }
      return document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    });

    const cache = new OffscreenSurfaceCache<[string, number]>({
      maxEntries: 2,
    });
    const paint = vi.fn();

    const first = cache.getOrCreate(["office", 1], 800, 500, paint, 1);
    expect(first).not.toBeNull();
    expect(paint).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(1);
    expect(cache.has(["office", 1])).toBe(true);

    // Hit with same key, dimensions, and scale
    const hit = cache.getOrCreate(["office", 1], 800, 500, paint, 1);
    expect(hit).toBe(first);
    expect(paint).toHaveBeenCalledTimes(1);

    // Same key but changed scale invalidates and repaints
    const scaled = cache.getOrCreate(["office", 1], 800, 500, paint, 2);
    expect(scaled).not.toBe(first);
    expect(paint).toHaveBeenCalledTimes(2);
    expect(createdCtxs[1].scale).toHaveBeenCalledWith(2, 2);

    // Second distinct key fits within maxEntries = 2
    cache.getOrCreate(["bath", 2], 800, 500, paint, 2);
    expect(cache.size).toBe(2);

    // Third key evicts least recently used entry
    cache.getOrCreate(["park", 2], 800, 500, paint, 2);
    expect(cache.size).toBe(2);
    expect(cache.has(["office", 1])).toBe(false);
    expect(cache.has(["bath", 2])).toBe(true);
    expect(cache.has(["park", 2])).toBe(true);

    // Explicit invalidate and clear
    cache.invalidate(["bath", 2]);
    expect(cache.has(["bath", 2])).toBe(false);
    expect(cache.size).toBe(1);

    cache.clear();
    expect(cache.size).toBe(0);
  });

  it("degrades safely to null when ctx.clip is absent or document is undefined", () => {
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

    const strictCache = new OffscreenSurfaceCache<number>({
      requireClip: true,
    });
    const paint = vi.fn();
    expect(strictCache.getOrCreate(1, 400, 300, paint, 1)).toBeNull();
    expect(paint).not.toHaveBeenCalled();

    const relaxedCache = new OffscreenSurfaceCache<number>({
      requireClip: false,
    });
    expect(relaxedCache.getOrCreate(1, 400, 300, paint, 1)).not.toBeNull();
    expect(paint).toHaveBeenCalledTimes(1);

    const originalDoc = globalThis.document;
    vi.stubGlobal("document", undefined);
    try {
      expect(relaxedCache.getOrCreate(2, 400, 300, paint, 1)).toBeNull();
    } finally {
      vi.stubGlobal("document", originalDoc);
    }
  });

  it("uses OffscreenCanvas when preferOffscreenCanvas is true and available", () => {
    const offscreenCtx = createMockCtx({ withClip: true });
    class MockOffscreenCanvas {
      public width: number;
      public height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }
      public getContext(type: string) {
        return type === "2d" ? offscreenCtx : null;
      }
    }

    const createElementSpy = vi.spyOn(document, "createElement");
    vi.stubGlobal("OffscreenCanvas", MockOffscreenCanvas);
    try {
      const cache = new OffscreenSurfaceCache<string>({
        preferOffscreenCanvas: true,
      });
      const paint = vi.fn();

      const surface = cache.getOrCreate("bg", 320, 180, paint, 2);
      expect(surface).toBeInstanceOf(MockOffscreenCanvas);
      expect(surface?.width).toBe(640);
      expect(surface?.height).toBe(360);
      expect(offscreenCtx.scale).toHaveBeenCalledWith(2, 2);
      expect(paint).toHaveBeenCalledTimes(1);
      expect(createElementSpy).not.toHaveBeenCalledWith("canvas");

      // Reuses cached OffscreenCanvas on hit
      const hit = cache.getOrCreate("bg", 320, 180, paint, 2);
      expect(hit).toBe(surface);
      expect(paint).toHaveBeenCalledTimes(1);

      // Still works when document is undefined (worker/headless environment)
      const originalDoc = globalThis.document;
      vi.stubGlobal("document", undefined);
      try {
        const workerSurface = cache.getOrCreate("worker", 100, 100, paint, 1);
        expect(workerSurface).toBeInstanceOf(MockOffscreenCanvas);
      } finally {
        vi.stubGlobal("document", originalDoc);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back to HTMLCanvasElement when preferOffscreenCanvas is true but OffscreenCanvas is unavailable or unusable", () => {
    const htmlCtx = createMockCtx({ withClip: true });
    const createElementSpy = vi
      .spyOn(document, "createElement")
      .mockImplementation((tag: string) => {
        if (tag === "canvas") {
          return fromAny({
            width: 0,
            height: 0,
            getContext: () => htmlCtx,
          });
        }
        return document.createElementNS("http://www.w3.org/1999/xhtml", tag);
      });

    // Case 1: OffscreenCanvas is undefined
    vi.stubGlobal("OffscreenCanvas", undefined);
    try {
      const cache = new OffscreenSurfaceCache<string>({
        preferOffscreenCanvas: true,
      });
      const paint = vi.fn();
      const surface = cache.getOrCreate("fallback-undef", 200, 100, paint, 1);
      expect(surface).not.toBeNull();
      expect(createElementSpy).toHaveBeenCalledWith("canvas");
      expect(paint).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }

    // Case 2: OffscreenCanvas returns null 2D context
    class NullCtxOffscreenCanvas {
      public width: number;
      public height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }
      public getContext() {
        return null;
      }
    }
    vi.stubGlobal("OffscreenCanvas", NullCtxOffscreenCanvas);
    try {
      const cache = new OffscreenSurfaceCache<string>({
        preferOffscreenCanvas: true,
      });
      const paint = vi.fn();
      const surface = cache.getOrCreate("fallback-null", 200, 100, paint, 1);
      expect(surface).not.toBeNull();
      expect(paint).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("ParticleEmitter", () => {
  it("recycles pooled particles deterministically without growing beyond capacity", () => {
    const emitterA = new ParticleEmitter({
      capacity: 6,
      overflowPolicy: "fifo",
      seed: "burst-seed-42",
    });
    const emitterB = new ParticleEmitter({
      capacity: 6,
      overflowPolicy: "fifo",
      seed: "burst-seed-42",
    });

    const spawnedA = emitterA.emit({
      x: 100,
      y: 200,
      count: 10,
      color: ["#fbbf24", "#4ade80"],
      lifeMin: 0.4,
      lifeMax: 0.4,
      gravity: 100,
      drag: 0.2,
      shape: "spark",
    });
    const spawnedB = emitterB.emit({
      x: 100,
      y: 200,
      count: 10,
      color: ["#fbbf24", "#4ade80"],
      lifeMin: 0.4,
      lifeMax: 0.4,
      gravity: 100,
      drag: 0.2,
      shape: "spark",
    });

    expect(spawnedA).toBe(10);
    expect(spawnedB).toBe(10);
    expect(emitterA.capacity).toBe(6);
    expect(emitterA.activeCount).toBe(6);

    emitterA.update(0.2);
    emitterB.update(0.2);

    const positionsA: Array<[number, number, string]> = [];
    const positionsB: Array<[number, number, string]> = [];
    emitterA.forEachActive((p) => positionsA.push([p.x, p.y, p.color]));
    emitterB.forEachActive((p) => positionsB.push([p.x, p.y, p.color]));
    expect(positionsA).toEqual(positionsB);

    // Render active particles to a 2D context
    const ctx = createMockCtx();
    emitterA.render(fromAny(ctx));
    expect(ctx.stroke).toHaveBeenCalledTimes(6);

    // Advance past lifetime so all particles recycle cleanly
    emitterA.update(0.3);
    expect(emitterA.activeCount).toBe(0);

    // Direct spawn and clear
    const single = emitterA.spawn({ x: 10, y: 20, shape: "circle", life: 0.5 });
    expect(single).not.toBeNull();
    expect(emitterA.activeCount).toBe(1);
    emitterA.render(fromAny(ctx));
    expect(ctx.arc).toHaveBeenCalledTimes(1);
    emitterA.clear();
    expect(emitterA.activeCount).toBe(0);
  });

  it("scales burst counts down when reducedEffects or policy is active", () => {
    mockMatchMedia(false);
    const emitter = new ParticleEmitter({ capacity: 32, seed: "reduced" });

    const reducedCount = emitter.emit({
      x: 0,
      y: 0,
      count: 10,
      reducedEffects: true,
    });
    expect(reducedCount).toBe(5);
    expect(emitter.activeCount).toBe(5);

    emitter.clear();
    const policy = new ReducedEffectsPolicy({ reducedParticleScale: 0.25 });
    const snap = policy.evaluate({
      reducedEffects: true,
      prefersReducedMotion: false,
    });
    const policyCount = emitter.emit({
      x: 0,
      y: 0,
      count: 12,
      policy: snap,
    });
    expect(policyCount).toBe(3);
  });
});

describe("FloatingTextPool", () => {
  it("spawns, drifts, fades, renders, and recycles callouts without growing capacity", () => {
    const pool = new FloatingTextPool({ capacity: 3, overflowPolicy: "fifo" });

    pool.spawn({ text: "+100", x: 100, y: 120, color: "#4ade80", life: 0.5 });
    pool.spawn({ text: "+200", x: 150, y: 120, color: "#fbbf24", life: 1.0 });
    pool.spawn({ text: "+300", x: 200, y: 120, life: 1.0 });
    pool.spawn({ text: "+400", x: 250, y: 120, life: 1.0 });

    // FIFO evicted "+100"
    expect(pool.capacity).toBe(3);
    expect(pool.activeCount).toBe(3);

    const labels: string[] = [];
    pool.forEachActive((item) => labels.push(item.text));
    expect(labels).toEqual(["+200", "+300", "+400"]);

    pool.update(0.5);
    expect(pool.activeCount).toBe(3);

    const ctx = createMockCtx();
    pool.render(fromAny(ctx));
    expect(ctx.fillText).toHaveBeenCalledTimes(3);

    // Advance past remaining 0.5s lifetime
    pool.update(0.6);
    expect(pool.activeCount).toBe(0);

    // Reject policy returns null when full
    const strictPool = new FloatingTextPool({
      capacity: 1,
      overflowPolicy: "reject",
    });
    expect(strictPool.spawn({ text: "A", x: 0, y: 0 })).not.toBeNull();
    expect(strictPool.spawn({ text: "B", x: 0, y: 0 })).toBeNull();
    strictPool.clear();
    expect(strictPool.activeCount).toBe(0);
  });
});

describe("CameraImpulse and HitStopClock", () => {
  it("produces deterministic shake offsets and keyframes for identical seeds", () => {
    const camA = new CameraImpulse({ seed: "duck-shake", maxOffsetPx: 6 });
    const camB = new CameraImpulse({ seed: "duck-shake", maxOffsetPx: 6 });

    expect(camA.sampleKeyframes(20)).toEqual(camB.sampleKeyframes(20));

    camA.trigger(12, 0.2);
    camB.trigger(12, 0.2);
    expect(camA.isActive).toBe(true);

    const step1A = { ...camA.update(0.05) };
    const step1B = { ...camB.update(0.05) };
    expect(step1A).toEqual(step1B);
    expect(Math.abs(step1A.x)).toBeLessThanOrEqual(6);
    expect(Math.abs(step1A.y)).toBeLessThanOrEqual(6);

    // Decays cleanly to (0, 0) once duration elapses
    camA.update(0.2);
    expect(camA.isActive).toBe(false);
    expect(camA.offset).toEqual({ x: 0, y: 0 });

    camB.reset();
    expect(camB.isActive).toBe(false);
    expect(camB.offset).toEqual({ x: 0, y: 0 });
  });

  it("steps HitStopClock deterministically at fixed 60fps dt", () => {
    const clock = new HitStopClock();
    expect(clock.isFrozen()).toBe(false);
    expect(clock.step(1 / 60)).toBe(false);

    // Trigger 50ms hit-stop (3 fixed 60Hz steps = 50ms)
    clock.trigger(50);
    expect(clock.isFrozen()).toBe(true);
    expect(clock.remainingMs).toBeCloseTo(50, 5);

    // Shorter trigger does not shorten active freeze
    clock.trigger(20);
    expect(clock.remainingMs).toBeCloseTo(50, 5);

    expect(clock.step(1 / 60)).toBe(true);
    expect(clock.step(1 / 60)).toBe(true);
    expect(clock.step(1 / 60)).toBe(true);
    expect(clock.isFrozen()).toBe(false);
    expect(clock.step(1 / 60)).toBe(false);

    // Seconds API and reset
    clock.triggerSeconds(0.1);
    expect(clock.remainingSeconds).toBeCloseTo(0.1, 5);
    clock.reset();
    expect(clock.isFrozen()).toBe(false);
  });
});

describe("ReducedEffectsPolicy", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    window.localStorage.clear();
  });

  it("allows full effects by default and suppresses cues under prefers-reduced-motion or deviceSettings.reducedEffects", () => {
    const full = resolveReducedEffectsPolicy();
    expect(full).toEqual({
      reduced: false,
      prefersReducedMotion: false,
      deviceReducedEffects: false,
      allowShake: true,
      allowFlash: true,
      allowHitStop: true,
      particleScale: 1,
    });

    // OS prefers-reduced-motion: reduce
    mockMatchMedia(true);
    const osReduced = DEFAULT_REDUCED_EFFECTS_POLICY.evaluate();
    expect(osReduced.reduced).toBe(true);
    expect(osReduced.prefersReducedMotion).toBe(true);
    expect(osReduced.allowShake).toBe(false);
    expect(osReduced.allowFlash).toBe(false);
    expect(osReduced.allowHitStop).toBe(false);
    expect(osReduced.particleScale).toBe(0.5);

    // Persisted deviceSettings.reducedEffects
    mockMatchMedia(false);
    window.localStorage.setItem(
      "arcade_device_settings_v1",
      JSON.stringify({ version: 1, reducedEffects: true })
    );
    window.dispatchEvent(
      new StorageEvent("storage", { key: "arcade_device_settings_v1" })
    );
    const deviceReduced = resolveReducedEffectsPolicy();
    expect(deviceReduced.reduced).toBe(true);
    expect(deviceReduced.deviceReducedEffects).toBe(true);
    expect(DEFAULT_REDUCED_EFFECTS_POLICY.scaleParticleCount(10)).toBe(5);
    expect(DEFAULT_REDUCED_EFFECTS_POLICY.isReduced()).toBe(true);
  });
});
