// @vitest-environment jsdom
import React, { useEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { fromAny } from "@total-typescript/shoehorn";
import type { PointLight } from "three";
import {
  CabinetSetupContext,
  useCabinetSetup,
} from "@/components/arcade/CabinetSetupContext";
import { PlayCabinet } from "@/components/arcade/PlayCabinet";
import { useArcadeFx } from "@/hooks/useArcadeFx";
import { DEFAULT_DEVICE_SETTINGS, setDeviceSettings } from "@/lib/arcade";
import { LaserLoon } from "@/components/LaserLoon";
import { TacticCard } from "@/components/QuasiPerfectPuzzler/TacticCard";
import {
  BOOTH_CAMERA,
  BoothWorld,
} from "@/components/patty-drive-thru/BoothWorld";
import { createBoothStore } from "@/components/patty-drive-thru/store";
import {
  useRetroLabyrinthSession,
  type LabyrinthFrame,
} from "@/components/retro-labyrinth/useRetroLabyrinthSession";
import type { TacticDef } from "@/lib/quasi-perfect/types";

const capturedMotionProps: Array<Record<string, unknown>> = [];

vi.mock("framer-motion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("framer-motion")>();
  const MockMotionDiv = React.forwardRef<
    HTMLDivElement,
    Record<string, unknown> & { children?: React.ReactNode }
  >(function MockMotionDiv(props, ref) {
    capturedMotionProps.push(props);
    const {
      children,
      drag: _drag,
      dragSnapToOrigin: _dragSnapToOrigin,
      whileDrag: _whileDrag,
      whileTap: _whileTap,
      onDragStart: _onDragStart,
      onDragEnd: _onDragEnd,
      ...rest
    } = props;
    return (
      <div ref={ref} {...(rest as React.HTMLAttributes<HTMLDivElement>)}>
        {children as React.ReactNode}
      </div>
    );
  });
  return {
    ...actual,
    motion: {
      ...actual.motion,
      div: MockMotionDiv,
    },
  };
});

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: vi.fn(),
    playHover: vi.fn(),
    playSubmit: vi.fn(),
    playSuccess: vi.fn(),
    playLaser: vi.fn(),
    playKeystroke: vi.fn(),
    volume: 0.3,
    muted: false,
  }),
}));

vi.mock("@/hooks/useAnnouncer", () => ({
  useAnnouncer: () => ({ announce: vi.fn() }),
}));

vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({ recordEvent: vi.fn().mockResolvedValue(true) }),
}));

interface MediaController {
  setReducedMotion: (next: boolean) => void;
}

function installMatchMedia(
  initialReduced = false,
  width = 1280
): MediaController {
  let reduced = initialReduced;
  const listeners = new Map<string, Set<() => void>>();

  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: width,
  });

  window.matchMedia = vi.fn().mockImplementation((query: string) => {
    const matchesQuery = () => {
      if (query.includes("prefers-reduced-motion: reduce") && reduced) {
        return true;
      }
      if (query.includes("max-width: 767px") && window.innerWidth <= 767) {
        return true;
      }
      return false;
    };
    const set = listeners.get(query) ?? new Set<() => void>();
    listeners.set(query, set);
    return {
      get matches() {
        return matchesQuery();
      },
      media: query,
      onchange: null,
      addEventListener: (_event: string, cb: () => void) => set.add(cb),
      removeEventListener: (_event: string, cb: () => void) => set.delete(cb),
      addListener: (cb: () => void) => set.add(cb),
      removeListener: (cb: () => void) => set.delete(cb),
      dispatchEvent: () => true,
    };
  }) as unknown as typeof window.matchMedia;

  return {
    setReducedMotion(next: boolean) {
      reduced = next;
      for (const [query, cbs] of listeners.entries()) {
        if (query.includes("prefers-reduced-motion")) {
          for (const cb of [...cbs]) cb();
        }
      }
    },
  };
}

const SAMPLE_TACTIC: TacticDef = {
  id: "rfl",
  name: "rfl",
  label: "rfl",
  description: "Close a reflexive equality goal.",
  baseRamCost: 1,
  failureCost: 0,
  execute: vi.fn(),
};

describe("Unified reduced-effects policy across cabinet and arcade games", () => {
  const r3fRenderers: Array<
    Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>
  > = [];

  beforeEach(() => {
    capturedMotionProps.length = 0;
    localStorage.clear();
    setDeviceSettings({ ...DEFAULT_DEVICE_SETTINGS, reducedEffects: false });
    installMatchMedia(false, 1280);
  });

  afterEach(async () => {
    while (r3fRenderers.length > 0) {
      await r3fRenderers.pop()?.unmount();
    }
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("updates CabinetSetupContext and suppresses useArcadeFx shake and flash when reducedEffects is toggled in CabinetSetupSheet", async () => {
    vi.useFakeTimers();
    const animateStage = vi.fn();
    const animateFlash = vi.fn();
    let latestCalmFromContext: boolean | undefined;
    const latestFx: { current: ReturnType<typeof useArcadeFx> | null } = {
      current: null,
    };

    function Probe() {
      const setup = useCabinetSetup();
      const fx = useArcadeFx();
      latestCalmFromContext = setup?.calmMotion;
      latestFx.current = fx;

      useEffect(() => {
        const stage = document.createElement("div");
        const flash = document.createElement("div");
        stage.animate = animateStage as unknown as typeof stage.animate;
        flash.animate = animateFlash as unknown as typeof flash.animate;
        fx.stageRef.current = stage;
        fx.flashRef.current = flash;
      }, [fx]);

      return <div data-testid="probe">{String(fx.calmMotion)}</div>;
    }

    render(
      <PlayCabinet
        gameId="laser-loon"
        title="Laser Loon"
        icon={<div />}
        instructions="Test"
        controls={[]}
        importComponent={vi.fn().mockResolvedValue({})}
      >
        <Probe />
      </PlayCabinet>
    );

    await act(async () => {
      fireEvent.click(screen.getByText(/Launch Cabinet/i));
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });

    expect(latestCalmFromContext).toBe(false);
    expect(latestFx.current?.calmMotion).toBe(false);

    latestFx.current?.shake(6);
    latestFx.current?.flash("#ffffff");
    expect(animateStage).toHaveBeenCalledTimes(1);
    expect(animateFlash).toHaveBeenCalledTimes(1);

    // Open CabinetSetupSheet and toggle Reduced effects ON
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /^Setup$/i }));
    });
    const dialog = screen.getByRole("dialog", { name: "Setup" });
    act(() => {
      fireEvent.click(
        within(dialog).getByRole("switch", { name: "Reduced effects" })
      );
    });

    expect(latestCalmFromContext).toBe(true);
    expect(latestFx.current?.calmMotion).toBe(true);

    animateStage.mockClear();
    animateFlash.mockClear();
    latestFx.current?.shake(6);
    latestFx.current?.flash("#ffffff");
    expect(animateStage).not.toHaveBeenCalled();
    expect(animateFlash).not.toHaveBeenCalled();
  });

  it("reacts to live prefers-reduced-motion changes in Laser Loon without reload", () => {
    const media = installMatchMedia(false, 1280);
    render(<LaserLoon />);

    // Screen shake starts ON when prefers-reduced-motion is false at mount
    expect(screen.getByText(/Screen Shake: ON/i)).toBeDefined();

    // Flip OS reduced motion ON mid-session
    act(() => {
      media.setReducedMotion(true);
    });

    expect(screen.getByText(/Screen Shake: OFF/i)).toBeDefined();

    // Flip OS reduced motion OFF again
    act(() => {
      media.setReducedMotion(false);
    });

    expect(screen.getByText(/Screen Shake: ON/i)).toBeDefined();
  });

  it("omits TacticCard drag scale, tap scale, and dragSnapToOrigin under reducedEffects or prefers-reduced-motion", () => {
    // Baseline: calm motion OFF
    render(
      <TacticCard
        tactic={SAMPLE_TACTIC}
        isSelected={false}
        disabled={false}
        onSelect={vi.fn()}
      />
    );
    const activeProps = capturedMotionProps.at(-1);
    expect(activeProps?.dragSnapToOrigin).toBe(true);
    expect(activeProps?.whileDrag).toEqual(
      expect.objectContaining({ scale: 1.08 })
    );
    expect(activeProps?.whileTap).toEqual({ scale: 0.97 });
    cleanup();

    // reducedEffects ON via device settings
    act(() => {
      setDeviceSettings({ reducedEffects: true });
    });
    render(
      <TacticCard
        tactic={SAMPLE_TACTIC}
        isSelected={false}
        disabled={false}
        onSelect={vi.fn()}
      />
    );
    const reducedEffectsProps = capturedMotionProps.at(-1);
    expect(reducedEffectsProps?.dragSnapToOrigin).toBe(false);
    expect(reducedEffectsProps?.whileDrag).toEqual({
      zIndex: 50,
      cursor: "grabbing",
    });
    expect(reducedEffectsProps?.whileTap).toBeUndefined();
    cleanup();

    // prefers-reduced-motion ON with reducedEffects OFF
    act(() => {
      setDeviceSettings({ reducedEffects: false });
    });
    installMatchMedia(true, 1280);
    render(
      <TacticCard
        tactic={SAMPLE_TACTIC}
        isSelected={false}
        disabled={false}
        onSelect={vi.fn()}
      />
    );
    const osReducedProps = capturedMotionProps.at(-1);
    expect(osReducedProps?.dragSnapToOrigin).toBe(false);
    expect(osReducedProps?.whileDrag).toEqual({
      zIndex: 50,
      cursor: "grabbing",
    });
    expect(osReducedProps?.whileTap).toBeUndefined();
  });

  it("keeps Patty Drive-Thru FluorescentLights steady during manager yells when calm motion is active", async () => {
    const store = createBoothStore({ seed: "yell-test-1", durationSec: 180 });
    store.getState().clockIn();

    // Enable reducedEffects via CabinetSetupContext
    const renderer = await ReactThreeTestRenderer.create(
      <CabinetSetupContext.Provider
        value={{
          config: {
            difficulty: "normal",
            loadout: "",
            screenShake: "high",
            crtFilter: "off",
            bezelStyle: "classic",
          },
          runRevision: 0,
          isSetupOpen: false,
          skipTitleScreen: true,
          calmMotion: true,
        }}
      >
        <BoothWorld store={store} onOpenRegister={vi.fn()} />
      </CabinetSetupContext.Provider>,
      { camera: BOOTH_CAMERA }
    );
    r3fRenderers.push(renderer);

    const pointLights = renderer.scene
      .findAll((node) => node.type === "PointLight")
      .map((node) => fromAny<PointLight, unknown>(node.instance));
    expect(pointLights.length).toBeGreaterThan(0);
    const initialIntensities = pointLights.map((light) => light.intensity);

    // Trigger a manager yell
    await ReactThreeTestRenderer.act(async () => {
      store.setState((state) => ({ ...state, yells: state.yells + 1 }));
    });

    // Intensities remain steady (no 0.35x stutter drop)
    expect(pointLights.map((light) => light.intensity)).toEqual(
      initialIntensities
    );
  });

  it("halts Retro Labyrinth crtFrameRef increments when calm motion is active", () => {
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

    const stepFrame = (nowMs: number) => {
      const entries = [...pending.entries()];
      pending.clear();
      for (const [, cb] of entries) {
        cb(nowMs);
      }
    };

    const frames: number[] = [];

    // Enable reducedEffects via device settings
    setDeviceSettings({ reducedEffects: true });

    const { result } = renderHook(() =>
      useRetroLabyrinthSession({
        active: true,
        reducedMotion: false,
      })
    );

    let unregister: () => void = () => {};
    act(() => {
      unregister = result.current.onFrame((frame: LabyrinthFrame) => {
        frames.push(frame.crtFrame);
      });
    });

    act(() => {
      stepFrame(16);
      stepFrame(32);
      stepFrame(48);
    });

    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every((f) => f === 0)).toBe(true);

    // Turning reducedEffects OFF allows crtFrame to advance
    act(() => {
      setDeviceSettings({ reducedEffects: false });
    });

    const beforeCount = frames.length;
    act(() => {
      stepFrame(64);
      stepFrame(80);
    });

    expect(frames.length).toBeGreaterThan(beforeCount);
    expect(frames.at(-1)).toBeGreaterThan(0);

    unregister();
  });
});
