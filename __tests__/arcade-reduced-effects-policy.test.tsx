// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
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
import { MemeVaultClient } from "@/components/arcade/MemeVaultClient";
import { PlayCabinet } from "@/components/arcade/PlayCabinet";
import { useArcadeCalmMotion } from "@/hooks/useArcadeCalmMotion";
import { useArcadeFx } from "@/hooks/useArcadeFx";
import { DEFAULT_DEVICE_SETTINGS, setDeviceSettings } from "@/lib/arcade";
import { resolveReducedEffectsPolicy } from "@/lib/arcade/polish";
import { LaserLoon } from "@/components/LaserLoon";
import { TacticCard } from "@/components/QuasiPerfectPuzzler/TacticCard";
import {
  BOOTH_CAMERA,
  BoothWorld,
} from "@/components/patty-drive-thru/BoothWorld";
import { PattyDriveThruGame } from "@/components/patty-drive-thru/PattyDriveThruGame";
import { createBoothStore } from "@/components/patty-drive-thru/store";
import {
  useRetroLabyrinthSession,
  type LabyrinthFrame,
} from "@/components/retro-labyrinth/useRetroLabyrinthSession";
import { useTeMotion } from "@/components/trial-and-error/useTeMotion";
import { revealInView } from "@/components/study-director-world/DayCards";
import { CeremonyPlayback } from "@/components/for-better-or-bulk/CeremonyPlayback";
import { ReplayControls } from "@/components/for-better-or-bulk/ReplayControls";
import {
  prefersReducedMotion as fbbPrefersReducedMotion,
  scrollBelowNavbar,
} from "@/components/for-better-or-bulk/scroll";
import {
  DEFAULT_SETUP as FBB_DEFAULT_SETUP,
  IDLE_FRAME as FBB_IDLE_FRAME,
  createLevel as createFbbLevel,
  stepGame as stepFbbGame,
  type Frame as FbbFrame,
  type GameState as FbbGameState,
} from "@/lib/for-better-or-bulk";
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
    setMuted: vi.fn(),
    bypassActive: false,
    bypassReason: null,
    setReducedMotionOptIn: vi.fn(),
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

  it("useArcadeCalmMotion combines CabinetSetupContext, deviceSettings.reducedEffects, and OS prefers-reduced-motion", () => {
    const media = installMatchMedia(false, 1280);
    const { result } = renderHook(() => useArcadeCalmMotion());
    expect(result.current).toBe(false);

    act(() => {
      setDeviceSettings({ reducedEffects: true });
    });
    expect(result.current).toBe(true);

    act(() => {
      setDeviceSettings({ reducedEffects: false });
    });
    expect(result.current).toBe(false);

    act(() => {
      media.setReducedMotion(true);
    });
    expect(result.current).toBe(true);
  });

  it("disables Trial & Error loudEffectsEnabled when cabinet reducedEffects is active without OS reduced motion", () => {
    const { result } = renderHook(() => useTeMotion());
    expect(result.current.reducedMotion).toBe(false);
    expect(result.current.loudEffectsEnabled).toBe(true);

    act(() => {
      setDeviceSettings({ reducedEffects: true });
    });
    expect(result.current.reducedMotion).toBe(true);
    expect(result.current.loudEffectsEnabled).toBe(false);
  });

  it("uses instant auto scroll in Study Director World DayCards.revealInView when cabinet reducedEffects is active", () => {
    const el = document.createElement("div");
    const scrollIntoView = vi.fn();
    el.scrollIntoView = scrollIntoView;
    el.getBoundingClientRect = () =>
      ({
        top: -120,
        bottom: -40,
        height: 80,
        left: 0,
        right: 300,
        width: 300,
        x: 0,
        y: -120,
        toJSON: () => ({}),
      }) as DOMRect;

    revealInView(el);
    expect(scrollIntoView).toHaveBeenLastCalledWith({
      block: "start",
      behavior: "smooth",
    });

    setDeviceSettings({ reducedEffects: true });
    revealInView(el);
    expect(scrollIntoView).toHaveBeenLastCalledWith({
      block: "start",
      behavior: "auto",
    });
  });

  it("auto-switches Patty Drive-Thru to flat view when cabinet reducedEffects is active even with WebGL", () => {
    const fakeGl = {
      getExtension: () => ({ loseContext: vi.fn() }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      (contextId: string) =>
        contextId === "webgl2" || contextId === "webgl"
          ? fromAny<RenderingContext, unknown>(fakeGl)
          : null
    );

    // Baseline: reducedEffects off -> autoView picks 3D (toggle button offers "Flat view")
    const first = render(<PattyDriveThruGame />);
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /Clock in/i }));
    });
    expect(screen.getByRole("button", { name: /Flat view/i })).toBeDefined();
    first.unmount();

    // Cabinet reducedEffects on (OS prefers-reduced-motion still false) -> autoView picks flat (toggle offers "3D booth")
    act(() => {
      setDeviceSettings({ reducedEffects: true });
    });
    render(<PattyDriveThruGame />);
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /Clock in/i }));
    });
    expect(screen.getByRole("button", { name: /3D booth/i })).toBeDefined();
  });

  it("suppresses Clinical Trial Chaos imperative reduced-effects policy checks when cabinet reducedEffects is active", () => {
    expect(resolveReducedEffectsPolicy().reduced).toBe(false);
    expect(resolveReducedEffectsPolicy().allowHitStop).toBe(true);

    setDeviceSettings({ reducedEffects: true });
    expect(resolveReducedEffectsPolicy().reduced).toBe(true);
    expect(resolveReducedEffectsPolicy().allowHitStop).toBe(false);
  });

  it("switches For Better or Bulk CeremonyPlayback, ReplayControls, and scroll helpers to calm mode under cabinet reducedEffects", () => {
    let state: FbbGameState = createFbbLevel(FBB_DEFAULT_SETUP);
    for (let i = 0; i < 20000 && state.phase !== "done"; i++) {
      const frame: FbbFrame =
        state.phase === "brothers"
          ? {
              ...FBB_IDLE_FRAME,
              decision: { choice: "stay", commitment: null },
            }
          : FBB_IDLE_FRAME;
      state = stepFbbGame(state, frame).state;
    }

    // CeremonyPlayback: motion when reducedEffects is false, static when true
    const motionPlayback = render(
      <CeremonyPlayback state={state} onDone={vi.fn()} />
    );
    expect(screen.getByTestId("fbb-playback").getAttribute("data-mode")).toBe(
      "motion"
    );
    motionPlayback.unmount();

    act(() => {
      setDeviceSettings({ reducedEffects: true });
    });
    const calmPlayback = render(
      <CeremonyPlayback state={state} onDone={vi.fn()} />
    );
    expect(screen.getByTestId("fbb-playback").getAttribute("data-mode")).toBe(
      "static"
    );
    calmPlayback.unmount();

    // ReplayControls: auto scroll when reducedEffects is true
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    render(
      <ReplayControls
        clock="9:40"
        playing={false}
        finished={false}
        speed={1}
        announcement=""
        onTogglePlay={vi.fn()}
        onRestart={vi.fn()}
        onSpeedChange={vi.fn()}
        onExit={vi.fn()}
      />
    );
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "nearest",
      behavior: "auto",
    });

    // scroll.ts helpers
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;
    const target = document.createElement("div");
    expect(fbbPrefersReducedMotion()).toBe(true);
    scrollBelowNavbar(target);
    expect(scrollTo).toHaveBeenLastCalledWith(
      expect.objectContaining({ behavior: "auto" })
    );

    act(() => {
      setDeviceSettings({ reducedEffects: false });
    });
    expect(fbbPrefersReducedMotion()).toBe(false);
    scrollBelowNavbar(target);
    expect(scrollTo).toHaveBeenLastCalledWith(
      expect.objectContaining({ behavior: "smooth" })
    );
  });

  it("sets and removes data-calm-motion on PlayCabinet root without touching document roots", async () => {
    vi.useFakeTimers();
    const media = installMatchMedia(false, 1280);

    const { container } = render(
      <PlayCabinet
        gameId="laser-loon"
        title="Laser Loon"
        icon={<div />}
        instructions="Test"
        controls={[]}
        importComponent={vi.fn().mockResolvedValue({})}
      >
        <div>Stage</div>
      </PlayCabinet>
    );

    await act(async () => {
      fireEvent.click(screen.getByText(/Launch Cabinet/i));
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });

    const cabinet = container.querySelector<HTMLElement>(
      '[data-arcade-cabinet="laser-loon"]'
    );
    expect(cabinet).not.toBeNull();
    expect(cabinet?.hasAttribute("data-calm-motion")).toBe(false);
    expect(document.documentElement.hasAttribute("data-calm-motion")).toBe(
      false
    );
    expect(document.body.hasAttribute("data-calm-motion")).toBe(false);

    // Open Setup and toggle Reduced effects ON
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /^Setup$/i }));
    });
    const dialog = screen.getByRole("dialog", { name: "Setup" });
    const toggle = within(dialog).getByRole("switch", {
      name: "Reduced effects",
    });

    act(() => {
      fireEvent.click(toggle);
    });
    expect(cabinet?.getAttribute("data-calm-motion")).toBe("true");
    expect(document.documentElement.hasAttribute("data-calm-motion")).toBe(
      false
    );
    expect(document.body.hasAttribute("data-calm-motion")).toBe(false);

    // Toggle Reduced effects OFF -> attribute is omitted again
    act(() => {
      fireEvent.click(toggle);
    });
    expect(cabinet?.hasAttribute("data-calm-motion")).toBe(false);

    // OS prefers-reduced-motion ON -> attribute is set
    act(() => {
      media.setReducedMotion(true);
    });
    expect(cabinet?.getAttribute("data-calm-motion")).toBe("true");
  });

  it("uses instant auto scroll on PlayCabinet launch when reducedEffects is enabled without OS reduced motion", async () => {
    vi.useFakeTimers();
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;

    const mockRect = (): DOMRect =>
      ({
        top: 240,
        bottom: 840,
        height: 600,
        left: 0,
        right: 800,
        width: 800,
        x: 0,
        y: 240,
        toJSON: () => ({}),
      }) as DOMRect;

    const origGetRect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        if (this.hasAttribute("data-arcade-cabinet")) {
          return mockRect();
        }
        return origGetRect.call(this);
      }
    );

    // Baseline: reducedEffects false, OS reduced motion false -> smooth scroll
    const first = render(
      <PlayCabinet
        gameId="laser-loon"
        title="Laser Loon"
        icon={<div />}
        instructions="Test"
        controls={[]}
        importComponent={vi.fn().mockResolvedValue({})}
      >
        <div>Stage</div>
      </PlayCabinet>
    );

    await act(async () => {
      fireEvent.click(screen.getByText(/Launch Cabinet/i));
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: "smooth" })
    );
    first.unmount();

    // reducedEffects true, OS reduced motion false -> auto scroll
    scrollTo.mockClear();
    act(() => {
      setDeviceSettings({ reducedEffects: true });
    });

    render(
      <PlayCabinet
        gameId="laser-loon"
        title="Laser Loon"
        icon={<div />}
        instructions="Test"
        controls={[]}
        importComponent={vi.fn().mockResolvedValue({})}
      >
        <div>Stage</div>
      </PlayCabinet>
    );

    await act(async () => {
      fireEvent.click(screen.getByText(/Launch Cabinet/i));
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: "auto" })
    );
  });

  it("sets data-calm-motion on MemeVaultClient root when reducedEffects or OS reduced motion is active", () => {
    const media = installMatchMedia(false, 1280);
    const { container } = render(<MemeVaultClient />);

    const root = container.querySelector<HTMLElement>(
      '[data-game="meme-vault"]'
    );
    expect(root).not.toBeNull();
    expect(root?.hasAttribute("data-calm-motion")).toBe(false);

    act(() => {
      setDeviceSettings({ reducedEffects: true });
    });
    expect(root?.getAttribute("data-calm-motion")).toBe("true");

    act(() => {
      setDeviceSettings({ reducedEffects: false });
    });
    expect(root?.hasAttribute("data-calm-motion")).toBe(false);

    act(() => {
      media.setReducedMotion(true);
    });
    expect(root?.getAttribute("data-calm-motion")).toBe("true");
  });

  it('pairs every prefers-reduced-motion animated selector in arcade.css and garmin-touch.css with a [data-calm-motion="true"] rule', () => {
    const cssFiles = [
      path.resolve(process.cwd(), "app/arcade/arcade.css"),
      path.resolve(process.cwd(), "components/garmin-watch/garmin-touch.css"),
    ];

    const normalize = (value: string) =>
      value
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\s+/g, " ")
        .trim();

    for (const filePath of cssFiles) {
      const raw = fs.readFileSync(filePath, "utf8");
      const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, "");

      // Extract all top-level calm-motion selector -> declaration blocks
      const calmRules: Array<{ selectors: string[]; body: string }> = [];
      const calmRegex = /([^{}@]+)\{([^{}]+)\}/g;
      for (const match of stripped.matchAll(calmRegex)) {
        const prelude = normalize(match[1]);
        if (!prelude.includes('[data-calm-motion="true"]')) continue;
        calmRules.push({
          selectors: prelude.split(",").map((s) => normalize(s)),
          body: normalize(match[2]),
        });
      }

      const allCalmSelectors = new Set(
        calmRules.flatMap((rule) => rule.selectors)
      );

      // Find every @media block mentioning prefers-reduced-motion
      const mediaRegex = /@media[^{]*prefers-reduced-motion[^{]*\{/g;
      let mediaCount = 0;
      for (const mediaMatch of stripped.matchAll(mediaRegex)) {
        mediaCount += 1;
        const start = (mediaMatch.index ?? 0) + mediaMatch[0].length;
        let depth = 1;
        let cursor = start;
        while (cursor < stripped.length && depth > 0) {
          if (stripped[cursor] === "{") depth += 1;
          else if (stripped[cursor] === "}") depth -= 1;
          cursor += 1;
        }
        const mediaBody = stripped.slice(start, cursor - 1);

        // Parse inner rules inside this @media block
        const innerRuleRegex = /([^{}]+)\{([^{}]+)\}/g;
        for (const innerMatch of mediaBody.matchAll(innerRuleRegex)) {
          const innerBody = normalize(innerMatch[2]);
          // Hit-stop rules only pause active animations; they do not introduce motion.
          if (
            innerBody === "animation-play-state: paused;" ||
            innerBody === "animation-play-state: paused"
          ) {
            continue;
          }
          const touchesMotion =
            /\b(animation|animation-timing-function|transition|transition-duration|transform)\s*:/.test(
              innerBody
            ) || /\bdisplay\s*:\s*none\b/.test(innerBody);
          if (!touchesMotion) continue;

          const selectors = normalize(innerMatch[1])
            .split(",")
            .map((s) => normalize(s));

          for (const selector of selectors) {
            let expected: string;
            if (selector.startsWith("[data-te-cabinet] ")) {
              const rest = selector.slice("[data-te-cabinet] ".length);
              expected = `[data-te-cabinet] [data-calm-motion="true"] ${rest}`;
            } else if (selector === ".qp-card-lift:hover") {
              expected =
                '[data-calm-motion="true"] .qp-card-lift:not([data-selected="true"]):hover';
            } else if (selector === ".qp-card-lift:focus-within") {
              expected =
                '[data-calm-motion="true"] .qp-card-lift:not([data-selected="true"]):focus-within';
            } else {
              expected = `[data-calm-motion="true"] ${selector}`;
            }

            expect(
              allCalmSelectors.has(expected),
              `Missing calm-motion CSS override "${expected}" in ${path.relative(process.cwd(), filePath)}`
            ).toBe(true);
          }
        }
      }

      expect(mediaCount).toBeGreaterThan(0);

      // Trial & Error's [data-te-cabinet] wraps PlayCabinet, so never expect it inside [data-calm-motion="true"]
      expect(
        stripped.includes('[data-calm-motion="true"] [data-te-cabinet]')
      ).toBe(false);
    }
  });
});
