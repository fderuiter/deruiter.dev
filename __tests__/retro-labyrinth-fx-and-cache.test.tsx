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
import {
  createFogCache,
  paintMaze,
} from "@/components/retro-labyrinth/parts/paint-maze";
import * as labyrinthArt from "@/components/retro-labyrinth/labyrinth-art";
import * as labyrinthAtlas from "@/components/retro-labyrinth/labyrinth-atlas";
import {
  CRT_THEMES,
  EMPTY_RUN_BUILD,
  generateRoguelikeCampaign,
  STAGE_1_MAZE,
} from "@/lib/dungeon";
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
  currentMaze?: string[][];
  currentTheme?: (typeof CRT_THEMES)[keyof typeof CRT_THEMES];
  tspTour?: { x: number; y: number }[];
  bossDefeated?: boolean;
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
    timestamp: 1000,
    crtFrame: 1,
    campaignRooms: [],
    particlesRef: { current: [] },
    floatingTextsRef: { current: [] },
    cursor: null,
    state: {
      wallTelegraph: null,
      reducedMotion: false,
      currentMaze: maze,
      playerPosition: { x: 1, y: 1 },
      visibleMap,
      exploredMap,
      enemies: [],
      drones: [],
      dronesStunned: false,
      items: [],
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
  });
});
