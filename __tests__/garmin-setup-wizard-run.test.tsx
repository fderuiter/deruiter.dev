/* eslint-disable @typescript-eslint/no-explicit-any */
// @vitest-environment jsdom
//
// Regression for #1209: completing the Pre-Game Setup Wizard on
// /arcade/garmin-watch used to close the wizard and leave the watch idle,
// ignoring difficulty, loadout, shake and CRT choices. This drives the real
// cabinet, wizard and simulator together: launch -> setup -> play.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import {
  render,
  screen,
  fireEvent,
  act,
  cleanup,
} from "@testing-library/react";
import { PlayCabinet } from "@/components/arcade/PlayCabinet";
import { GarminWatchSimulator } from "@/components/GarminWatchSimulator";
import { GROUND_Y, startGame, updateGameSimulation } from "@/lib/garmin/engine";
import { newPlan } from "@/lib/garmin/plan";
import { loadPlan, savePlan } from "@/lib/garmin/plan-store";
import { BASE_HEIGHT } from "@/lib/garmin/powerups";
import { PLAN_RUN_MODE, RACE_MODE_KEY } from "@/lib/garmin/race-store";
import { GARMIN_TUTORIAL } from "@/lib/garmin/tutorial";
import { safeClear, safeSetRawItem } from "@/lib/safe-storage";

import { getByTooltip } from "./helpers/tooltip";
global.ResizeObserver = class {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
} as any;

const mockCtx = new Proxy(
  {
    measureText: () => ({ width: 40 }),
    createRadialGradient: () => ({ addColorStop: vi.fn() }),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
  } as Record<string, unknown>,
  { get: (t, k: string) => t[k] ?? vi.fn(), set: () => true }
);
HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCtx as any);

const announce = vi.fn();
const downloadFile = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/lib/download", () => ({ downloadFile }));
vi.mock("@/hooks/useAnnouncer", () => ({ useAnnouncer: () => ({ announce }) }));
vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: vi.fn(),
    playSuccess: vi.fn(),
    playHover: vi.fn(),
    playSubmit: vi.fn(),
    playKeystroke: vi.fn(),
    volume: 0.3,
    muted: false,
  }),
}));
vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({ recordEvent: vi.fn().mockResolvedValue(true) }),
}));
vi.mock("@/lib/garmin/engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/garmin/engine")>();
  return {
    ...actual,
    startGame: vi.fn(actual.startGame),
    updateGameSimulation: vi.fn(actual.updateGameSimulation),
  };
});

const face = () =>
  screen.getByRole("img", { name: /Smartwatch display simulator/ });

const status = () =>
  face()
    .getAttribute("aria-label")
    ?.match(/Status: (\w+)/)?.[1];

async function launch(options?: { withTutorial?: boolean }) {
  render(
    <PlayCabinet
      gameId="garmin-watch"
      title="Monkey C Mayhem"
      icon={<span />}
      instructions="x"
      controls={[]}
      tutorial={options?.withTutorial ? GARMIN_TUTORIAL : undefined}
      importComponent={() => Promise.resolve({})}
    >
      <GarminWatchSimulator />
    </PlayCabinet>
  );
  const launchBtn = screen.getByRole("button", { name: /Launch Cabinet/i });
  await act(async () => {
    fireEvent.mouseEnter(launchBtn);
    await Promise.resolve();
  });
  await act(async () => {
    fireEvent.click(launchBtn);
    await Promise.resolve();
  });
  act(() => {
    vi.advanceTimersByTime(2000);
  });
}

async function pickOption(name: RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

async function next() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /Next Step/i }));
  });
}

async function openSetupWizard() {
  await act(async () => {
    fireEvent.click(getByTooltip("Setup"));
  });
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: /Game setup: difficulty/ })
    );
  });
}

async function confirmSetupWizard() {
  await next();
  await next();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /Start Game/i }));
  });
  act(() => {
    vi.advanceTimersByTime(10);
  });
}

describe("Garmin cabinet setup wizard starts the run (#1209)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    safeClear();
    localStorage.clear();
    announce.mockClear();
    downloadFile.mockClear();
    vi.mocked(startGame).mockClear();
    vi.mocked(updateGameSimulation).mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("START GAME moves the watch from idle to playing and focuses the controls", async () => {
    await launch();
    expect(status()).toBe("idle");

    await act(async () => {
      fireEvent.click(getByTooltip("Setup"));
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Game setup: difficulty/ })
      );
    });
    await pickOption(/Hard/);
    await next();
    await pickOption(/Heavy Scanlines/);
    await next();
    expect(
      screen.getByTestId("wizard-summary-difficulty-effect")
    ).toBeDefined();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Start Game/i }));
    });
    act(() => {
      vi.advanceTimersByTime(10);
    });

    expect(status()).toBe("playing");
    expect(screen.queryByText(/START SIMULATION/i)).toBeNull();
    expect(document.activeElement?.getAttribute("data-keyboard-boundary")).toBe(
      "true"
    );
    expect(
      screen.getByTestId("garmin-crt-overlay").getAttribute("data-garmin-crt")
    ).toBe("scanlines");
  });

  it("reopening Setup mid-run pauses, and skipping holds pause until explicit resume", async () => {
    await launch();
    await act(async () => {
      fireEvent.click(screen.getByText(/START SIMULATION/i));
    });
    expect(status()).toBe("playing");

    await act(async () => {
      fireEvent.click(getByTooltip("Setup"));
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Game setup: difficulty/ })
      );
    });
    expect(status()).toBe("paused");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Skip Setup/i }));
    });
    // Closing Setup clears only the setup reason; explicit resume is required (#4403).
    expect(status()).toBe("paused");

    const boundary = document.querySelector("[data-keyboard-boundary='true']");
    expect(boundary).not.toBeNull();
    await act(async () => {
      fireEvent.keyDown(boundary as Element, { key: "Escape" });
    });
    expect(status()).toBe("playing");
  });

  it("reopening Setup mid-run and confirming restarts with the new options", async () => {
    await launch();
    await act(async () => {
      fireEvent.click(screen.getByText(/START SIMULATION/i));
    });
    await act(async () => {
      fireEvent.click(getByTooltip("Setup"));
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Game setup: difficulty/ })
      );
    });
    expect(status()).toBe("paused");
    await next();
    await next();
    expect(screen.getByTestId("wizard-apply-note").textContent).toMatch(
      /fresh run/i
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Start Game/i }));
    });
    expect(status()).toBe("playing");
  });

  it("confirming Setup mid-run resets telemetry samples and start time", async () => {
    vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
    const originalStartGame = vi.mocked(startGame).getMockImplementation()!;
    const clearLane = (...args: Parameters<typeof startGame>) => ({
      ...originalStartGame(...args),
      gpsMs: 0,
      obstacles: [],
      foes: [],
      lastObstacleTime: Date.now() + 600_000,
      lastAllocTime: Date.now() + 600_000,
      isGrounded: true,
      playerY: GROUND_Y - BASE_HEIGHT,
    });
    vi.mocked(startGame)
      .mockImplementationOnce(clearLane)
      .mockImplementationOnce(clearLane);

    await launch();
    await act(async () => {
      fireEvent.click(screen.getByText(/START SIMULATION/i));
    });
    expect(status()).toBe("playing");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3200);
    });
    expect(screen.getByText(/[1-9]\d* samples?/)).toBeDefined();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Download CSV/i }));
    });
    expect(downloadFile).toHaveBeenCalledTimes(1);
    const firstCall = downloadFile.mock.calls[0] as unknown[];
    const firstCsv = String(firstCall[0]);
    const firstName = String(firstCall[1]);
    expect(firstCsv.trim().split("\n").length).toBeGreaterThanOrEqual(4);

    // Advance wall clock before restarting via Setup so the filename timestamp changes.
    vi.setSystemTime(new Date("2026-06-01T10:05:00Z"));
    await openSetupWizard();
    expect(status()).toBe("paused");
    await confirmSetupWizard();
    expect(status()).toBe("playing");

    // Telemetry samples must be cleared immediately on restart.
    expect(screen.getByText(/0 samples/)).toBeDefined();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });
    downloadFile.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Download CSV/i }));
    });
    expect(downloadFile).toHaveBeenCalledTimes(1);
    const secondCall = downloadFile.mock.calls[0] as unknown[];
    const secondCsv = String(secondCall[0]);
    const secondName = String(secondCall[1]);
    const dataRows = secondCsv.trim().split("\n").slice(1);
    expect(dataRows.length).toBe(1);
    expect(dataRows[0]).toMatch(/^1,/);
    expect(secondName).not.toBe(firstName);
  });

  it("confirming Setup on a Training Plan screen keeps the plan, announces, and restores focus", async () => {
    savePlan({ ...newPlan(5), packed: ["gel"] });
    safeSetRawItem(RACE_MODE_KEY, PLAN_RUN_MODE);

    await launch();
    expect(face().getAttribute("aria-label")).toContain("Morning Report");

    announce.mockClear();
    await openSetupWizard();
    await confirmSetupWizard();

    expect(face().getAttribute("aria-label")).toContain("Morning Report");
    expect(status()).toBeUndefined();
    expect(loadPlan()?.packed).toEqual(["gel"]);
    expect(announce).toHaveBeenCalledWith(
      "Setup options apply to the next workout.",
      "polite"
    );
    expect(document.activeElement?.getAttribute("data-keyboard-boundary")).toBe(
      "true"
    );
  });

  it("confirming Setup mid-Training-Plan workout preserves workout, packed gear, pause, and runOver settlement", async () => {
    savePlan({ ...newPlan(5), lives: 5, packed: ["gel"] });
    safeSetRawItem(RACE_MODE_KEY, PLAN_RUN_MODE);

    const originalStartGame = vi.mocked(startGame).getMockImplementation()!;
    vi.mocked(startGame).mockImplementationOnce((...args) => ({
      ...originalStartGame(...args),
      gpsMs: 0,
      obstacles: [],
      foes: [],
      lastObstacleTime: Date.now() + 600_000,
      lastAllocTime: Date.now() + 600_000,
      isGrounded: true,
      playerY: GROUND_Y - BASE_HEIGHT,
    }));

    await launch();
    const boundary = document.querySelector("[data-keyboard-boundary='true']");
    expect(boundary).not.toBeNull();

    // Morning Report -> Map -> Easy Run workout (consumes packed gear into active run).
    await act(async () => {
      fireEvent.keyDown(boundary as Element, { key: "Enter" });
    });
    await act(async () => {
      fireEvent.keyDown(boundary as Element, { key: "Enter" });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(status()).toBe("playing");
    expect(face().getAttribute("aria-label")).toContain("lives 5");
    expect(loadPlan()?.packed).toEqual([]);

    announce.mockClear();
    const startCallsBeforeSetup = vi.mocked(startGame).mock.calls.length;
    await openSetupWizard();
    expect(status()).toBe("paused");
    await confirmSetupWizard();

    // Workout stays paused, no replacement run started, focus restored, polite announcement made.
    expect(status()).toBe("paused");
    expect(vi.mocked(startGame).mock.calls.length).toBe(startCallsBeforeSetup);
    expect(face().getAttribute("aria-label")).toContain("lives 5");
    expect(announce).toHaveBeenCalledWith(
      "Setup options apply to the next workout.",
      "polite"
    );
    expect(document.activeElement?.getAttribute("data-keyboard-boundary")).toBe(
      "true"
    );

    // Explicitly resume and inspect the live state to verify plan & packed gear survived.
    let observedPlan: unknown;
    let observedGel: boolean | undefined;
    let observedLives: number | undefined;
    vi.mocked(updateGameSimulation).mockImplementationOnce((s) => {
      observedPlan = s.plan;
      observedGel = s.loadout?.gel;
      observedLives = s.lives;
      return {
        ...s,
        gameState: "summary",
        runClockMs: 64_500,
        lapSplits: [64_500],
        score: 1800,
        lives: s.lives,
      };
    });

    await act(async () => {
      fireEvent.keyDown(boundary as Element, { key: "Escape" });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(observedPlan).toBeDefined();
    expect(observedGel).toBe(true);
    expect(observedLives).toBe(5);
    expect(loadPlan()?.cleared).toEqual(["easy"]);
    expect(face().getAttribute("aria-label")).toContain(
      "Easy Run done in 1:04.50"
    );
  });

  it("confirming Setup while Tutorial is active with Training Plan stored starts a tutorial-safe run", async () => {
    savePlan(newPlan(5));
    safeSetRawItem(RACE_MODE_KEY, PLAN_RUN_MODE);

    await launch({ withTutorial: true });
    await act(async () => {
      fireEvent.click(getByTooltip("Tutorial"));
    });

    announce.mockClear();
    await openSetupWizard();
    await confirmSetupWizard();

    expect(status()).toBe("playing");
    expect(announce).toHaveBeenCalledWith(
      "New run started with your setup options.",
      "polite"
    );
    expect(screen.getByText(/0 samples/)).toBeDefined();
  });
});
