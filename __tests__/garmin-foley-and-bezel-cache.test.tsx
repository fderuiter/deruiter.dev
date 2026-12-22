// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { fromAny } from "@total-typescript/shoehorn";
import { getSoundEngine } from "@/lib/audio";
import { DEFAULT_DEVICE_SETTINGS, setDeviceSettings } from "@/lib/arcade";
import {
  createInitialState,
  startGame,
  updateGameSimulation,
  playMonkeyCCollisionFoley,
  playMonkeyCGroundSlamFoley,
  playMonkeyCJumpFoley,
  playMonkeyCKudosPickupFoley,
  playMonkeyCLandingFoley,
  playMonkeyCLapSplitFoley,
  playMonkeyCRamPickupFoley,
  playMonkeyCStompFoley,
  type GameEngineState,
} from "@/lib/garmin";
import { renderWatchFace } from "@/components/garmin-watch/watch-face-art";
import { useMonkeyCSession } from "@/components/garmin-watch/useMonkeyCSession";
import { safeClear } from "@/lib/safe-storage";

const frame = vi.hoisted(() => ({
  cb: null as null | ((deltaMs: number) => void),
}));

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: vi.fn(),
    playSuccess: vi.fn(),
    playHover: vi.fn(),
  }),
}));

vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({ recordEvent: vi.fn().mockResolvedValue(true) }),
}));

vi.mock("@/hooks/useAnimationFrame", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/hooks/useAnimationFrame")>();
  return {
    ...actual,
    useAnimationFrame: (callback: (deltaMs: number) => void) => {
      frame.cb = callback;
    },
  };
});

vi.mock("@/lib/garmin/engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/garmin/engine")>();
  return {
    ...actual,
    updateGameSimulation: vi.fn(actual.updateGameSimulation),
  };
});

function createSpyContext(withDrawImage = true) {
  const drawImage = vi.fn();
  const scale = vi.fn();
  const arc = vi.fn();
  const gradient = { addColorStop: vi.fn() };
  const state: Record<string, unknown> = {
    font: "10px monospace",
    textAlign: "start",
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: "butt",
  };
  const ctx = fromAny<CanvasRenderingContext2D, unknown>(
    new Proxy(state, {
      get(target, key: string) {
        if (key in target) return target[key];
        if (key === "drawImage") return withDrawImage ? drawImage : undefined;
        if (key === "scale") return scale;
        if (key === "arc") return arc;
        if (key === "measureText") return () => ({ width: 24 });
        if (key === "createLinearGradient" || key === "createRadialGradient") {
          return () => gradient;
        }
        return () => {};
      },
      set(target, key: string, value) {
        target[key] = value;
        return true;
      },
    })
  );
  return { ctx, drawImage, scale, arc };
}

function runningState(over: Partial<GameEngineState> = {}): GameEngineState {
  return {
    ...startGame(createInitialState("fenix", 0), "fenix"),
    obstacles: [
      {
        id: 1,
        x: 160,
        y: 170,
        width: 18,
        height: 18,
        type: "null_pointer",
        label: "null",
        speed: 1,
      },
    ],
    ...over,
  };
}

beforeEach(() => {
  frame.cb = null;
  safeClear();
  vi.mocked(updateGameSimulation).mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Monkey C Mayhem procedural foley", () => {
  it("routes all foley cues through SoundEngine.playTone and playNoise when unmuted", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const toneSpy = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const noiseSpy = vi.spyOn(engine, "playNoise").mockImplementation(() => {});

    playMonkeyCJumpFoley();
    playMonkeyCStompFoley(2);
    playMonkeyCKudosPickupFoley();
    playMonkeyCRamPickupFoley();
    playMonkeyCGroundSlamFoley();
    playMonkeyCLandingFoley(true);
    playMonkeyCLapSplitFoley();
    playMonkeyCCollisionFoley(true);

    expect(toneSpy.mock.calls.length).toBeGreaterThanOrEqual(11);
    expect(noiseSpy.mock.calls.length).toBeGreaterThanOrEqual(6);
  });

  it("stays silent when SoundEngine mute governance disallows sound", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(false);
    const toneSpy = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const noiseSpy = vi.spyOn(engine, "playNoise").mockImplementation(() => {});

    playMonkeyCJumpFoley();
    playMonkeyCStompFoley();
    playMonkeyCKudosPickupFoley();
    playMonkeyCRamPickupFoley();
    playMonkeyCGroundSlamFoley();
    playMonkeyCLandingFoley();
    playMonkeyCLapSplitFoley();
    playMonkeyCCollisionFoley();

    expect(toneSpy).not.toHaveBeenCalled();
    expect(noiseSpy).not.toHaveBeenCalled();
  });
});

describe("watch-face-art offscreen caching and impact juice", () => {
  it("reuses offscreen bezel, scenery, and obstacle caches across frames", () => {
    const { ctx, drawImage } = createSpyContext(true);
    const createElSpy = vi.spyOn(document, "createElement");
    const state = runningState();

    renderWatchFace(ctx, state);
    const canvasesAfterFirstFrame = createElSpy.mock.calls.filter(
      ([tag]) => tag === "canvas"
    ).length;
    const blitsFirstFrame = drawImage.mock.calls.length;

    renderWatchFace(ctx, state);
    const canvasesAfterSecondFrame = createElSpy.mock.calls.filter(
      ([tag]) => tag === "canvas"
    ).length;

    expect(blitsFirstFrame).toBeGreaterThan(0);
    expect(drawImage.mock.calls.length).toBe(blitsFirstFrame * 2);
    expect(canvasesAfterSecondFrame).toBe(canvasesAfterFirstFrame);
  });

  it("falls back safely when ctx.drawImage is unavailable", () => {
    const { ctx } = createSpyContext(false);
    expect(() => renderWatchFace(ctx, runningState())).not.toThrow();
  });

  it("suppresses runner squash-and-stretch and impact particles under reducedMotion", () => {
    const normal = createSpyContext(false);
    const reduced = createSpyContext(false);
    const state = runningState();
    const particles = [
      { x: 90, y: 180, radius: 2, color: "#f59e0b", alpha: 0.9 },
    ];
    const squash = { scaleX: 1.3, scaleY: 0.7 };

    renderWatchFace(normal.ctx, state, undefined, {
      reducedMotion: false,
      impactParticles: particles,
      runnerSquash: squash,
    });
    renderWatchFace(reduced.ctx, state, undefined, {
      reducedMotion: true,
      impactParticles: particles,
      runnerSquash: squash,
    });

    expect(
      normal.scale.mock.calls.some(([sx, sy]) => Math.abs(sx - sy) > 0.05)
    ).toBe(true);
    expect(
      reduced.scale.mock.calls.some(([sx, sy]) => Math.abs(sx - sy) > 0.05)
    ).toBe(false);
    expect(normal.arc.mock.calls.length).toBeGreaterThan(
      reduced.arc.mock.calls.length
    );
  });
});

describe("useMonkeyCSession foley and hitStop triggers", () => {
  it("emits stomp foley and briefly pauses simulation via hitStop when reduced motion is off", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const toneSpy = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const noiseSpy = vi.spyOn(engine, "playNoise").mockImplementation(() => {});

    const { result } = renderHook(() =>
      useMonkeyCSession({ prefersReducedMotion: false })
    );
    act(() => result.current.handleStartStop());

    vi.mocked(updateGameSimulation).mockImplementationOnce((s) => ({
      ...s,
      stompChain: (s.stompChain ?? 0) + 1,
      playerVy: -5,
    }));

    act(() => frame.cb?.(16.67));
    expect(toneSpy).toHaveBeenCalled();
    expect(noiseSpy).toHaveBeenCalled();

    const callsAfterStomp = vi.mocked(updateGameSimulation).mock.calls.length;
    // Immediately following frame within the 35ms hitStop window skips stepping.
    act(() => frame.cb?.(16.67));
    expect(vi.mocked(updateGameSimulation).mock.calls.length).toBe(
      callsAfterStomp
    );
  });

  it("skips hitStop when prefersReducedMotion is true", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    vi.spyOn(engine, "playTone").mockImplementation(() => {});
    vi.spyOn(engine, "playNoise").mockImplementation(() => {});

    const { result } = renderHook(() =>
      useMonkeyCSession({ prefersReducedMotion: true })
    );
    act(() => result.current.handleStartStop());

    vi.mocked(updateGameSimulation).mockImplementationOnce((s) => ({
      ...s,
      stompChain: (s.stompChain ?? 0) + 1,
      playerVy: -5,
    }));

    act(() => frame.cb?.(16.67));
    const callsAfterStomp = vi.mocked(updateGameSimulation).mock.calls.length;
    act(() => frame.cb?.(16.67));
    expect(vi.mocked(updateGameSimulation).mock.calls.length).toBe(
      callsAfterStomp + 1
    );
  });

  it("skips hitStop when cabinet reducedEffects is true even if prefersReducedMotion is false", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    vi.spyOn(engine, "playTone").mockImplementation(() => {});
    vi.spyOn(engine, "playNoise").mockImplementation(() => {});

    setDeviceSettings({ ...DEFAULT_DEVICE_SETTINGS, reducedEffects: true });
    try {
      const { result } = renderHook(() =>
        useMonkeyCSession({ prefersReducedMotion: false })
      );
      act(() => result.current.handleStartStop());

      vi.mocked(updateGameSimulation).mockImplementationOnce((s) => ({
        ...s,
        stompChain: (s.stompChain ?? 0) + 1,
        playerVy: -5,
      }));

      act(() => frame.cb?.(16.67));
      const callsAfterStomp = vi.mocked(updateGameSimulation).mock.calls.length;
      act(() => frame.cb?.(16.67));
      expect(vi.mocked(updateGameSimulation).mock.calls.length).toBe(
        callsAfterStomp + 1
      );
    } finally {
      setDeviceSettings({ ...DEFAULT_DEVICE_SETTINGS, reducedEffects: false });
    }
  });

  it("emits foley on kudos pickup, ground slam, lap split, and collision", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const toneSpy = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const noiseSpy = vi.spyOn(engine, "playNoise").mockImplementation(() => {});

    const { result } = renderHook(() =>
      useMonkeyCSession({ prefersReducedMotion: true })
    );
    act(() => result.current.handleStartStop());

    // Kudos pickup
    toneSpy.mockClear();
    vi.mocked(updateGameSimulation).mockImplementationOnce((s) => ({
      ...s,
      kudos: (s.kudos ?? 0) + 1,
    }));
    act(() => frame.cb?.(16.67));
    expect(toneSpy).toHaveBeenCalled();

    // Ground slam landing
    toneSpy.mockClear();
    noiseSpy.mockClear();
    vi.mocked(updateGameSimulation).mockImplementationOnce((s) => ({
      ...s,
      slamming: true,
      isGrounded: false,
    }));
    act(() => frame.cb?.(16.67));
    vi.mocked(updateGameSimulation).mockImplementationOnce((s) => ({
      ...s,
      slamming: false,
      isGrounded: true,
    }));
    act(() => frame.cb?.(16.67));
    expect(toneSpy).toHaveBeenCalled();
    expect(noiseSpy).toHaveBeenCalled();

    // Lap split
    toneSpy.mockClear();
    vi.mocked(updateGameSimulation).mockImplementationOnce((s) => ({
      ...s,
      stage: (s.stage ?? 1) + 1,
      lapSplits: [...(s.lapSplits ?? []), 45_000],
    }));
    act(() => frame.cb?.(16.67));
    expect(toneSpy).toHaveBeenCalled();

    // Fatal collision
    toneSpy.mockClear();
    noiseSpy.mockClear();
    vi.mocked(updateGameSimulation).mockImplementationOnce((s) => ({
      ...s,
      gameState: "crashed",
    }));
    act(() => frame.cb?.(16.67));
    expect(toneSpy).toHaveBeenCalled();
    expect(noiseSpy).toHaveBeenCalled();
  });
});
