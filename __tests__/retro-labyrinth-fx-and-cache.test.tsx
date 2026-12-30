// @vitest-environment jsdom
import React, { act, type ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, renderHook } from "@testing-library/react";
import { fromAny } from "@total-typescript/shoehorn";
import {
  CabinetPauseProvider,
  createPauseController,
} from "@/components/arcade/pause";
import {
  RetroLabyrinthSessionProvider,
  useOptionalLabyrinthSession,
} from "@/components/retro-labyrinth/RetroLabyrinthSession";
import { LabyrinthLayout } from "@/components/retro-labyrinth/parts/LabyrinthLayout";
import { MazeCanvas } from "@/components/retro-labyrinth/parts/MazeCanvas";
import {
  createFogCache,
  paintMaze,
} from "@/components/retro-labyrinth/parts/paint-maze";
import { HitStopClock } from "@/lib/arcade/polish";
import * as labyrinthArt from "@/components/retro-labyrinth/labyrinth-art";
import * as labyrinthAtlas from "@/components/retro-labyrinth/labyrinth-atlas";
import {
  CRT_THEMES,
  DEFAULT_WEAPONS,
  EMPTY_RUN_BUILD,
  STAGE_1_MAZE,
  fireWeapon,
  generateRoguelikeCampaign,
  type FloatingNotification,
  type ParticleEffect,
} from "@/lib/dungeon";
import { createRng, type ObjectPool } from "@/lib/arcade";
import {
  clearPooledEffects,
  createLabyrinthFloatingTextPool,
  createLabyrinthParticlePool,
  spawnPooledFloatingText,
  spawnPooledParticle,
} from "@/components/retro-labyrinth/effect-pools";
import {
  RUN_SAVE_VERSION,
  requestRunResume,
  type RetroLabyrinthRunSave,
} from "@/lib/retro-labyrinth";
import type { LabyrinthFrame } from "@/components/retro-labyrinth/useRetroLabyrinthSession";

function createBossRoomSave(
  bossRoomId: "faceforge" | "neural_warden"
): RetroLabyrinthRunSave {
  const library = generateRoguelikeCampaign();
  const bossLibraryIndex = library.findIndex((room) => room.id === bossRoomId);
  return {
    version: RUN_SAVE_VERSION,
    seed: "LAB-FX01",
    route: [0, bossLibraryIndex],
    roomIndex: 1,
    hp: 100,
    maxHp: 100,
    ram: 100,
    maxRam: 100,
    crypto: 0,
    ammo: {},
    loadout: EMPTY_RUN_BUILD,
    classId: "script_kiddie",
    activeWeaponId: "npm_install",
    firmware: {
      maxRamTier: 0,
      scanSpeedTier: 0,
      exploitRadiusTier: 0,
      startChipsTier: 0,
    },
    score: 0,
    elapsedMs: 0,
  };
}

vi.mock("@/components/providers/AudioProvider", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/components/providers/AudioProvider")
    >();
  return {
    ...actual,
    useAudio: () => ({
      playSuccess: vi.fn(),
      playNote: vi.fn(),
      playHover: vi.fn(),
      playAutocomplete: vi.fn(),
    }),
    AudioProvider: ({ children }: { children: ReactNode }) => children,
  };
});

vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({ recordEvent: vi.fn().mockResolvedValue(true) }),
}));

vi.mock("@/hooks/useAnnouncer", () => ({
  useAnnouncer: () => ({ announce: vi.fn() }),
}));

function stubRafQueue() {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = nextId++;
    pending.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    pending.delete(id);
  });
  return {
    tick(now: number) {
      const batch = [...pending.entries()];
      pending.clear();
      act(() => {
        for (const [, cb] of batch) cb(now);
      });
    },
  };
}

function makeCanvasMock() {
  const drawImage = vi.fn();
  const fillRect = vi.fn();
  const ctx = new Proxy(
    {
      drawImage,
      fillRect,
      measureText: () => ({ width: 8 }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
    },
    {
      get(target, prop) {
        if (prop in target) return target[prop as keyof typeof target];
        return () => {};
      },
      set: () => true,
    }
  );
  return {
    ctx: fromAny<CanvasRenderingContext2D, unknown>(ctx),
    drawImage,
    fillRect,
  };
}

function makeSampleFrame(overrides?: {
  timestamp?: number;
  reducedMotion?: boolean;
  currentMaze?: string[][];
  currentTheme?: (typeof CRT_THEMES)[keyof typeof CRT_THEMES];
  tspTour?: { x: number; y: number }[];
  bossDefeated?: boolean;
  particlesRef?: { current: ParticleEffect[] };
  floatingTextsRef?: { current: FloatingNotification[] };
  particlePool?: ObjectPool<ParticleEffect>;
  floatingTextPool?: ObjectPool<FloatingNotification>;
  enemies?: LabyrinthFrame["state"]["enemies"];
  drones?: LabyrinthFrame["state"]["drones"];
  items?: LabyrinthFrame["state"]["items"];
}): LabyrinthFrame {
  const maze = overrides?.currentMaze ?? STAGE_1_MAZE;
  const rows = maze.length;
  const cols = maze[0].length;
  const visibleMap = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => true)
  );
  const exploredMap = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => true)
  );
  const tspNodes = [
    {
      id: 1,
      x: 3,
      y: 1,
      label: "N1",
      visited: overrides?.bossDefeated ?? false,
    },
  ];
  const tspTour = overrides?.tspTour ?? [
    { x: 1, y: 1 },
    { x: 3, y: 1 },
    { x: 13, y: 7 },
  ];
  return fromAny<LabyrinthFrame, unknown>({
    timestamp: overrides?.timestamp ?? 1000,
    crtFrame: 1,
    campaignRooms: [],
    particlesRef: overrides?.particlesRef ?? { current: [] },
    floatingTextsRef: overrides?.floatingTextsRef ?? { current: [] },
    particlePool: overrides?.particlePool,
    floatingTextPool: overrides?.floatingTextPool,
    cursor: null,
    state: {
      wallTelegraph: null,
      reducedMotion: overrides?.reducedMotion ?? false,
      currentMaze: maze,
      playerPosition: { x: 1, y: 1 },
      visibleMap,
      exploredMap,
      enemies: overrides?.enemies ?? [],
      drones: overrides?.drones ?? [],
      dronesStunned: false,
      items: overrides?.items ?? [],
      boss: undefined,
      tspNodes,
      tspTour,
      gameMode: "roguelike",
      roomIndex: 0,
      gameStatus: "playing",
      activeSideEffect: null,
      currentTheme: overrides?.currentTheme ?? CRT_THEMES.emerald,
      crtCalibration: {
        scanlineIntensity: 0,
        vignetteIntensity: 0,
        bloomIntensity: 0,
        curvature: 0,
        chromaticAberration: 0,
        flickerIntensity: 0,
      },
      playNote: () => {},
      takeContactHit: () => false,
    },
  });
}

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: 1280,
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
  const storage: Record<string, string> = {};
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    writable: true,
    value: {
      getItem: (k: string) => storage[k] ?? null,
      setItem: (k: string, v: string) => {
        storage[k] = String(v);
      },
      removeItem: (k: string) => {
        delete storage[k];
      },
      clear: () => {},
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Retro Labyrinth tactile FX, boss ref loop, and maze paint cache", () => {
  it("fires useArcadeFx shake and flash on damage bump events in desktop LabyrinthLayout", () => {
    const { ctx } = makeCanvasMock();
    HTMLCanvasElement.prototype.getContext = fromAny(vi.fn(() => ctx));
    const animateSpy = vi.fn();
    HTMLElement.prototype.animate = animateSpy;

    const controller = createPauseController();
    let capturedSession: ReturnType<typeof useOptionalLabyrinthSession> = null;
    function Capture() {
      capturedSession = useOptionalLabyrinthSession();
      return null;
    }

    render(
      <CabinetPauseProvider controller={controller}>
        <RetroLabyrinthSessionProvider active>
          <Capture />
          <LabyrinthLayout />
        </RetroLabyrinthSessionProvider>
      </CabinetPauseProvider>
    );

    expect(capturedSession).not.toBeNull();
    const stageEl = document.querySelector(".arcade-labyrinth-canvas");
    const flashEl = document.querySelector(
      '[data-testid="labyrinth-fx-flash"]'
    );
    expect(stageEl).not.toBeNull();
    expect(flashEl).not.toBeNull();

    // Find a shortest path to the first enemy in Room 1 and step into it so
    // takeContactHit emits a real `bump` event handled by LabyrinthLayout's useArcadeFx.
    const { currentMaze, playerPosition, enemies } =
      capturedSession!.session.view;
    const target = enemies[0];
    expect(target).toBeDefined();

    type Dir = "up" | "down" | "left" | "right";
    const dirs: Array<{ dir: Dir; dx: number; dy: number }> = [
      { dir: "up", dx: 0, dy: -1 },
      { dir: "down", dx: 0, dy: 1 },
      { dir: "left", dx: -1, dy: 0 },
      { dir: "right", dx: 1, dy: 0 },
    ];
    const queue: Array<{ x: number; y: number; path: Dir[] }> = [
      { x: playerPosition.x, y: playerPosition.y, path: [] },
    ];
    const seen = new Set<string>([`${playerPosition.x},${playerPosition.y}`]);
    let pathToEnemy: Dir[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur.x === target.x && cur.y === target.y) {
        pathToEnemy = cur.path;
        break;
      }
      for (const d of dirs) {
        const nx = cur.x + d.dx;
        const ny = cur.y + d.dy;
        const key = `${nx},${ny}`;
        if (
          ny < 0 ||
          ny >= currentMaze.length ||
          nx < 0 ||
          nx >= currentMaze[0].length ||
          seen.has(key) ||
          currentMaze[ny][nx] === "#" ||
          currentMaze[ny][nx] === "W"
        ) {
          continue;
        }
        seen.add(key);
        queue.push({ x: nx, y: ny, path: [...cur.path, d.dir] });
      }
    }
    expect(pathToEnemy.length).toBeGreaterThan(0);

    animateSpy.mockClear();
    for (const dir of pathToEnemy) {
      act(() => {
        capturedSession!.session.intents.move(dir);
      });
    }

    // Both stageRef (shake) and flashRef (flash) animated on contact bump.
    expect(animateSpy).toHaveBeenCalledTimes(2);
  });

  it("does not trigger per-frame React re-renders during active boss combat while advancing boss kinematics", () => {
    const frames = stubRafQueue();
    const controller = createPauseController();
    requestRunResume(createBossRoomSave("faceforge"));

    let renderCount = 0;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <CabinetPauseProvider controller={controller}>
        <RetroLabyrinthSessionProvider active>
          {children}
        </RetroLabyrinthSessionProvider>
      </CabinetPauseProvider>
    );

    const { result } = renderHook(
      () => {
        renderCount += 1;
        return useOptionalLabyrinthSession()!.session;
      },
      { wrapper }
    );

    const paintedRotations: number[] = [];
    act(() => {
      result.current.onFrame((frame) => {
        if (frame.state.boss) {
          paintedRotations.push(frame.state.boss.mesh.rotation.y);
        }
      });
    });

    // First frame sets the opening HUD phaseTitle ("BOOTING :: FIND COVER").
    let now = 1000;
    now += 16;
    frames.tick(now);

    const rendersAfterBoot = renderCount;
    // Run 10 subsequent animation frames with no discrete HUD changes
    for (let i = 0; i < 10; i++) {
      now += 16;
      frames.tick(now);
    }

    expect(paintedRotations.length).toBe(11);
    // Boss mesh rotated across painted frames
    expect(paintedRotations[paintedRotations.length - 1]).not.toBe(
      paintedRotations[0]
    );
    // Zero per-frame React re-renders during continuous boss motion
    expect(renderCount).toBe(rendersAfterBoot);
  });

  it("reuses offscreen static tile canvas and memoized routeDots across unchanged frames", () => {
    const { ctx } = makeCanvasMock();
    HTMLCanvasElement.prototype.getContext = fromAny(vi.fn(() => ctx));

    const drawTileSpy = vi.spyOn(labyrinthAtlas, "drawTile");
    const routeDotsSpy = vi.spyOn(labyrinthArt, "routeDots");

    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 288;
    const cache = createFogCache();
    const frame = makeSampleFrame();

    // First paint builds both the static tile cache and routeDots cache
    paintMaze(canvas, frame, cache);
    const firstDrawTileCalls = drawTileSpy.mock.calls.length;
    expect(firstDrawTileCalls).toBeGreaterThan(0);
    expect(routeDotsSpy).toHaveBeenCalledTimes(1);

    // Second paint with identical inputs reuses both caches
    paintMaze(canvas, frame, cache);
    expect(drawTileSpy).toHaveBeenCalledTimes(firstDrawTileCalls);
    expect(routeDotsSpy).toHaveBeenCalledTimes(1);

    // Changing theme invalidates the tile cache but keeps routeDots memoized
    const amberFrame = makeSampleFrame({
      currentMaze: frame.state.currentMaze,
      currentTheme: CRT_THEMES.amber,
      tspTour: frame.state.tspTour,
    });
    paintMaze(canvas, amberFrame, cache);
    expect(drawTileSpy.mock.calls.length).toBeGreaterThan(firstDrawTileCalls);
    expect(routeDotsSpy).toHaveBeenCalledTimes(1);

    // Changing tspTour recomputes routeDots without rebuilding tiles
    const afterThemeDrawTiles = drawTileSpy.mock.calls.length;
    const newTourFrame = makeSampleFrame({
      currentMaze: frame.state.currentMaze,
      currentTheme: CRT_THEMES.amber,
      tspTour: [
        { x: 1, y: 1 },
        { x: 13, y: 7 },
      ],
    });
    paintMaze(canvas, newTourFrame, cache);
    expect(drawTileSpy).toHaveBeenCalledTimes(afterThemeDrawTiles);
    expect(routeDotsSpy).toHaveBeenCalledTimes(2);

    // Resizing canvas dimensions invalidates the OffscreenSurfaceCache tile layer
    canvas.width = 720;
    canvas.height = 432;
    paintMaze(canvas, newTourFrame, cache);
    expect(drawTileSpy.mock.calls.length).toBeGreaterThan(afterThemeDrawTiles);
  });

  it("falls back to direct tile drawing when offscreen ctx.clip is unavailable and caches sprites via OffscreenSurfaceCache", () => {
    const drawImage = vi.fn();
    const fillRect = vi.fn();
    // Partial mock intentionally omitting `clip`
    const partialCtx = fromAny<CanvasRenderingContext2D, unknown>({
      drawImage,
      fillRect,
      fillText: vi.fn(),
      strokeText: vi.fn(),
      strokeRect: vi.fn(),
      measureText: () => ({ width: 8 }),
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
    });

    // Headless environment: document undefined degrades safely without throwing
    const origDocument = globalThis.document;
    vi.stubGlobal("document", undefined);
    try {
      expect(() =>
        labyrinthAtlas.drawSprite(partialCtx, "player", "#10b981", 16, 16)
      ).not.toThrow();
    } finally {
      vi.stubGlobal("document", origDocument);
    }

    // With full mock context, drawSprite caches offscreen surface and stamps via drawImage
    const { ctx: fullCtx, drawImage: fullDrawImage } = makeCanvasMock();
    HTMLCanvasElement.prototype.getContext = fromAny(vi.fn(() => fullCtx));
    labyrinthAtlas.drawSprite(fullCtx, "coin", "#f59e0b", 24, 24);
    labyrinthAtlas.drawSprite(fullCtx, "coin", "#f59e0b", 32, 32);
    expect(fullDrawImage).toHaveBeenCalledTimes(2);

    // When tileCache cannot build an offscreen surface (missing clip), paintMaze falls back to direct tile drawing
    const drawTileSpy = vi.spyOn(labyrinthAtlas, "drawTile");
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 288;
    const cache = createFogCache();
    const frame = makeSampleFrame();
    HTMLCanvasElement.prototype.getContext = fromAny(vi.fn(() => partialCtx));
    paintMaze(canvas, frame, cache);
    const firstCalls = drawTileSpy.mock.calls.length;
    expect(firstCalls).toBeGreaterThan(0);
    // Second paint also draws directly when offscreen surface is unavailable
    paintMaze(canvas, frame, cache);
    expect(drawTileSpy.mock.calls.length).toBeGreaterThan(firstCalls);
  });

  it("steps HitStopClock deterministically in MazeCanvas and holds frames until freeze elapses", () => {
    const { ctx, fillRect } = makeCanvasMock();
    HTMLCanvasElement.prototype.getContext = fromAny(vi.fn(() => ctx));

    const hitStopClock = new HitStopClock();
    let emitFrame: ((frame: LabyrinthFrame) => void) | null = null;
    const onFrame = vi.fn((paint: (frame: LabyrinthFrame) => void) => {
      emitFrame = paint;
      return () => {
        emitFrame = null;
      };
    });

    render(
      <MazeCanvas
        onFrame={onFrame}
        hitStopClock={hitStopClock}
        scale="integer"
        grid={{ cols: 15, rows: 9 }}
        onPointAt={vi.fn()}
        frameClassName=""
        unfittedClassName=""
        canvasClassName=""
        ariaLabel="Test Maze"
      />
    );

    expect(emitFrame).not.toBeNull();
    const baseFrame = makeSampleFrame();

    // Unfrozen frame paints normally
    fillRect.mockClear();
    emitFrame!({ ...baseFrame, timestamp: 1000, deltaMs: 16 });
    expect(fillRect).toHaveBeenCalled();

    // Trigger 60ms hit-stop; first 30ms frame is held (skipped)
    hitStopClock.trigger(60);
    fillRect.mockClear();
    emitFrame!({ ...baseFrame, timestamp: 1030, deltaMs: 30 });
    expect(fillRect).not.toHaveBeenCalled();
    expect(hitStopClock.isFrozen()).toBe(true);

    // Second 30ms frame completes the 60ms freeze (still held for this step)
    emitFrame!({ ...baseFrame, timestamp: 1060, deltaMs: 30 });
    expect(fillRect).not.toHaveBeenCalled();
    expect(hitStopClock.isFrozen()).toBe(false);

    // Next frame paints again deterministically
    emitFrame!({ ...baseFrame, timestamp: 1076, deltaMs: 16 });
    expect(fillRect).toHaveBeenCalled();
  });

  it("caches each (name, frame, color) offscreen sprite surface once and distinguishes animation frames", () => {
    const { ctx } = makeCanvasMock();
    HTMLCanvasElement.prototype.getContext = fromAny(vi.fn(() => ctx));

    const playerF0a = labyrinthAtlas.getSpriteCanvas("player", "#f4f4f6", 0);
    const playerF0b = labyrinthAtlas.getSpriteCanvas("player", "#f4f4f6", 0);
    const playerF1 = labyrinthAtlas.getSpriteCanvas("player", "#f4f4f6", 1);
    const playerAltColor = labyrinthAtlas.getSpriteCanvas(
      "player",
      "#10b981",
      0
    );

    expect(playerF0a).not.toBeNull();
    expect(playerF0b).toBe(playerF0a);
    expect(playerF1).not.toBeNull();
    expect(playerF1).not.toBe(playerF0a);
    expect(playerAltColor).not.toBe(playerF0a);
    // Frame index wraps modulo 2 and defaults to 0
    expect(labyrinthAtlas.getSpriteCanvas("player", "#f4f4f6")).toBe(playerF0a);
    expect(labyrinthAtlas.getSpriteCanvas("player", "#f4f4f6", 2)).toBe(
      playerF0a
    );
    expect(labyrinthAtlas.getSpriteCanvas("player", "#f4f4f6", 3)).toBe(
      playerF1
    );
  });

  it("alternates sprite frames from timestamp in paintMaze and locks all sprites to frame 0 under reducedMotion", () => {
    const { ctx } = makeCanvasMock();
    HTMLCanvasElement.prototype.getContext = fromAny(vi.fn(() => ctx));
    const drawSpriteSpy = vi.spyOn(labyrinthAtlas, "drawSprite");

    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 288;
    const cache = createFogCache();

    const sharedEntities = {
      enemies: [
        {
          id: "e1",
          type: "zombie" as const,
          x: 5,
          y: 3,
          hp: 40,
          maxHp: 40,
          state: "patrol" as const,
          patrolDir: "right" as const,
          symbol: "Z",
          color: "#f59e0b",
          name: "Bug",
        },
      ],
      drones: [{ x: 6, y: 5, dir: "right" as const, minX: 5, maxX: 9 }],
      items: [
        {
          id: "i1",
          itemId: "coffee" as const,
          name: "Coffee",
          x: 2,
          y: 2,
          symbol: "C",
          color: "#10b981",
          collected: false,
        },
      ],
    };

    // Normal motion: player, enemy, drone, pickup, and node alternate frames as timestamp advances
    const observedFrames = new Map<string, Set<number>>();
    for (const ts of [0, 200, 340, 440, 700]) {
      drawSpriteSpy.mockClear();
      paintMaze(
        canvas,
        makeSampleFrame({
          timestamp: ts,
          reducedMotion: false,
          ...sharedEntities,
        }),
        cache
      );
      for (const call of drawSpriteSpy.mock.calls) {
        const spriteName = call[1];
        const frameIdx = call[5] ?? 0;
        const set = observedFrames.get(spriteName) ?? new Set<number>();
        set.add(frameIdx);
        observedFrames.set(spriteName, set);
      }
    }
    for (const name of ["player", "bug", "drone", "mug", "node"]) {
      expect(observedFrames.get(name), name).toEqual(new Set([0, 1]));
    }

    // Reduced motion: every sprite is locked strictly to frame 0 across all timestamps
    for (const ts of [0, 200, 340, 440, 700]) {
      drawSpriteSpy.mockClear();
      paintMaze(
        canvas,
        makeSampleFrame({
          timestamp: ts,
          reducedMotion: true,
          ...sharedEntities,
        }),
        cache
      );
      expect(drawSpriteSpy.mock.calls.length).toBe(5);
      for (const call of drawSpriteSpy.mock.calls) {
        expect(call[5], `${call[1]} @ ${ts}`).toBe(0);
      }
    }
  });

  it("recycles particles and floating texts via ObjectPool with in-place compaction, FIFO cap, and zero-allocation fireWeapon emission", () => {
    const { ctx } = makeCanvasMock();
    HTMLCanvasElement.prototype.getContext = fromAny(vi.fn(() => ctx));

    const particlePool = createLabyrinthParticlePool(4, 6);
    const floatingTextPool = createLabyrinthFloatingTextPool(2, 4);
    const activeParticles: ParticleEffect[] = [];
    const activeTexts: FloatingNotification[] = [];

    // Zero-allocation fireWeapon pooled emission respects FIFO cap without heap particle array
    const rngA = createRng("weapon-pool-test");
    const rngB = createRng("weapon-pool-test");
    const unpooled = fireWeapon(
      "buffer_overflow",
      DEFAULT_WEAPONS,
      4,
      4,
      100,
      100,
      [],
      undefined,
      1000,
      32,
      0,
      rngA
    );
    expect(unpooled.particles).toHaveLength(30);

    const pooledRes = fireWeapon(
      "buffer_overflow",
      DEFAULT_WEAPONS,
      4,
      4,
      100,
      100,
      [],
      undefined,
      1000,
      32,
      0,
      rngB,
      (x, y, vx, vy, color, alpha, decay, radius, char) => {
        spawnPooledParticle(
          particlePool,
          activeParticles,
          x,
          y,
          vx,
          vy,
          color,
          alpha,
          decay,
          radius,
          char,
          false
        );
      }
    );
    expect(pooledRes.success).toBe(true);
    expect(pooledRes.particles).toHaveLength(0);
    // Bounded by maxCapacity (6) via FIFO eviction without duplicate entries
    expect(activeParticles).toHaveLength(6);
    expect(particlePool.getActiveCount()).toBe(6);
    expect(particlePool.getCapacity()).toBe(6);
    // Deterministic RNG stream stays identical
    expect(rngB.next()).toBe(rngA.next());

    // Calm motion places particles along their path with zero velocity in-place
    clearPooledEffects(particlePool, activeParticles);
    expect(particlePool.getActiveCount()).toBe(0);
    expect(activeParticles).toHaveLength(0);

    const stillP = spawnPooledParticle(
      particlePool,
      activeParticles,
      5,
      5,
      2,
      -1,
      "#38bdf8",
      0.5,
      0.6,
      3,
      "SCAN",
      true
    );
    const keepP = spawnPooledParticle(
      particlePool,
      activeParticles,
      2,
      2,
      1,
      0,
      "#10b981",
      1,
      0.1,
      3,
      "OK",
      false
    );
    expect(stillP).not.toBeNull();
    expect(stillP!.x).toBeCloseTo(5.8);
    expect(stillP!.y).toBeCloseTo(4.6);
    expect(stillP!.vx).toBe(0);
    expect(stillP!.vy).toBe(0);

    const expiringText = spawnPooledFloatingText(
      floatingTextPool,
      activeTexts,
      "ft-1",
      3,
      3,
      "EXPIRE",
      "#ef4444",
      0.01,
      -0.02
    );
    const survivingText = spawnPooledFloatingText(
      floatingTextPool,
      activeTexts,
      "ft-2",
      4,
      4,
      "STAY",
      "#f59e0b",
      1,
      -0.02
    );
    expect(expiringText).not.toBeNull();
    expect(survivingText).not.toBeNull();

    // paintMaze compacts both arrays in-place (preserving exact array references) and releases expired objects
    const particlesRef = { current: activeParticles };
    const floatingTextsRef = { current: activeTexts };
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 288;
    paintMaze(
      canvas,
      makeSampleFrame({
        particlesRef,
        floatingTextsRef,
        particlePool,
        floatingTextPool,
      }),
      createFogCache()
    );

    expect(particlesRef.current).toBe(activeParticles);
    expect(floatingTextsRef.current).toBe(activeTexts);
    expect(activeParticles).toEqual([keepP]);
    expect(particlePool.getActiveCount()).toBe(1);
    expect(activeTexts).toEqual([survivingText]);
    expect(floatingTextPool.getActiveCount()).toBe(1);
  });

  it("clears pooled particles and floating texts on room reset without leaking stale effects across rooms", () => {
    const frames = stubRafQueue();
    const controller = createPauseController();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <CabinetPauseProvider controller={controller}>
        <RetroLabyrinthSessionProvider active>
          {children}
        </RetroLabyrinthSessionProvider>
      </CabinetPauseProvider>
    );

    const { result } = renderHook(
      () => useOptionalLabyrinthSession()!.session,
      { wrapper }
    );

    let lastFrame: LabyrinthFrame | null = null;
    act(() => {
      result.current.onFrame((frame) => {
        lastFrame = frame;
      });
    });

    // Fire a weapon to populate pooled particles and floating text
    act(() => {
      result.current.intents.fireTool(0);
    });
    frames.tick(1000);

    expect(lastFrame).not.toBeNull();
    expect(lastFrame!.particlePool).toBeDefined();
    expect(lastFrame!.floatingTextPool).toBeDefined();
    expect(lastFrame!.particlesRef.current.length).toBeGreaterThan(0);
    expect(lastFrame!.particlePool!.getActiveCount()).toBeGreaterThan(0);

    // Restarting / loading a room clears all stale particles and leaves only the fresh room objective
    act(() => {
      result.current.intents.retry();
    });
    frames.tick(1016);

    expect(lastFrame!.particlesRef.current).toHaveLength(0);
    expect(lastFrame!.particlePool!.getActiveCount()).toBe(0);
    expect(lastFrame!.floatingTextsRef.current).toHaveLength(1);
    expect(lastFrame!.floatingTextPool!.getActiveCount()).toBe(1);
  });
});
