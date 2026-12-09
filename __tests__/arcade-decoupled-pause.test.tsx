// @vitest-environment jsdom
//
// Decoupled PlayCabinet pause services without full three-view `views` hosting:
// - `pauseService` enables useCabinetAutoPause, P/Escape, PauseOverlay, and Setup pause
// - real-time games hold wake lock via useCabinetRunActive and release on pause
// - turn-based games subscribe to pause & run snapshots without activating wake lock
// - `arcade_run_<slug>_v1` writes on pause and `pagehide` and recovers from schema mismatch
import React, { useMemo, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { z } from "zod";
import { PlayCabinet } from "@/components/arcade/PlayCabinet";
import {
  CabinetPauseProvider,
  DISCARDED_RUN_NOTICE,
  createPauseController,
  useCabinetPause,
  useCabinetRunActive,
  useRunSnapshot,
} from "@/components/arcade/pause";
import { useQuasiSession } from "@/components/QuasiPerfectPuzzler/useQuasiSession";
import { useStudyDirectorWorldSession } from "@/components/study-director-world/useStudyDirectorWorldSession";
import { useArcadeFx } from "@/hooks/useArcadeFx";
import { runSnapshotKey } from "@/lib/arcade";
import { resetMockStorage } from "./helpers/storage-mock";

const announce = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAnnouncer", () => ({
  useAnnouncer: () => ({ announce }),
}));

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: vi.fn(),
    playHover: vi.fn(),
    playSubmit: vi.fn(),
    playSuccess: vi.fn(),
    volume: 0.3,
    muted: true,
  }),
}));

const TEST_SNAPSHOT_FORMAT = {
  schema: 1,
  state: z.object({ score: z.number().int().min(0) }),
} as const;

function MockRealtimeGame({
  onPausedChange,
}: {
  onPausedChange?: (paused: boolean) => void;
}) {
  const [score, setScore] = useState(42);
  const { paused, reasons } = useCabinetPause();
  useCabinetRunActive(!paused);

  React.useEffect(() => {
    onPausedChange?.(paused);
  }, [paused, onPausedChange]);

  const session = useMemo(
    () => ({
      snapshot: () => ({ score }),
      restore: (raw: unknown) => {
        const parsed = TEST_SNAPSHOT_FORMAT.state.parse(raw);
        setScore(parsed.score);
      },
    }),
    [score]
  );

  const runSnapshot = useRunSnapshot(session, TEST_SNAPSHOT_FORMAT);

  return (
    <div data-testid="mock-realtime-game" data-paused={String(paused)}>
      <span data-testid="game-score">{score}</span>
      <span data-testid="pause-reasons">{[...reasons].join(",")}</span>
      {runSnapshot.notice && (
        <span data-testid="snapshot-notice">{runSnapshot.notice}</span>
      )}
      {runSnapshot.saved && (
        <button type="button" onClick={runSnapshot.resumeSaved}>
          Restore Saved
        </button>
      )}
    </div>
  );
}

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: hidden ? "hidden" : "visible",
  });
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: hidden,
  });
}

async function launchCabinet() {
  vi.useFakeTimers();
  const button = screen.getByRole("button", { name: /Launch Cabinet/i });
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
  act(() => {
    vi.advanceTimersByTime(2000);
  });
  vi.useRealTimers();
  await act(async () => {
    await Promise.resolve();
  });
}

describe("PlayCabinet decoupled pauseService", () => {
  const releaseWakeLock = vi.fn().mockResolvedValue(undefined);
  const requestWakeLock = vi.fn().mockResolvedValue({
    released: false,
    release: releaseWakeLock,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });

  beforeEach(() => {
    resetMockStorage();
    announce.mockClear();
    releaseWakeLock.mockClear();
    requestWakeLock.mockClear();
    setDocumentHidden(false);
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: { request: requestWakeLock },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    setDocumentHidden(false);
  });

  it("opens PauseOverlay on P, freezes the game, and writes arcade_run_<slug>_v1 without views", async () => {
    const pausedHistory: boolean[] = [];
    render(
      <PlayCabinet
        gameId="clinical-chaos"
        title="Clinical Trial Chaos"
        instructions="Keep the shift moving."
        controls={[{ key: "P", action: "Pause" }]}
        importComponent={() => Promise.resolve({})}
        pauseService
      >
        <MockRealtimeGame onPausedChange={(p) => pausedHistory.push(p)} />
      </PlayCabinet>
    );
    await launchCabinet();

    expect(
      screen.getByTestId("mock-realtime-game").getAttribute("data-paused")
    ).toBe("false");

    // Pressing P opens the shared PauseOverlay and freezes the child game.
    fireEvent.keyDown(screen.getByTestId("mock-realtime-game"), { key: "p" });

    expect(
      screen.getByTestId("mock-realtime-game").getAttribute("data-paused")
    ).toBe("true");
    expect(screen.getByRole("button", { name: /^Resume$/i })).toBeTruthy();

    // Snapshot written under arcade_run_clinical-chaos_v1 on pause.
    const raw = window.localStorage.getItem(runSnapshotKey("clinical-chaos"));
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!) as {
      schema: number;
      state: { score: number };
    };
    expect(parsed.schema).toBe(1);
    expect(parsed.state).toEqual({ score: 42 });

    // Resume unpauses the game.
    fireEvent.click(screen.getByRole("button", { name: /^Resume$/i }));
    expect(
      screen.getByTestId("mock-realtime-game").getAttribute("data-paused")
    ).toBe("false");
    expect(pausedHistory).toContain(true);
  });

  it("pauses on visibilitychange to hidden and saves on pagehide on desktop", async () => {
    render(
      <PlayCabinet
        gameId="working-with-duck"
        title="Working With Duck"
        instructions="Care for Duck."
        controls={[{ key: "P", action: "Pause" }]}
        importComponent={() => Promise.resolve({})}
        pauseService
      >
        <MockRealtimeGame />
      </PlayCabinet>
    );
    await launchCabinet();

    expect(
      window.localStorage.getItem(runSnapshotKey("working-with-duck"))
    ).toBeNull();

    // pagehide triggers suspend -> writes versioned snapshot.
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(
      window.localStorage.getItem(runSnapshotKey("working-with-duck"))
    ).not.toBeNull();

    // visibilitychange to hidden auto-pauses the game on desktop too.
    act(() => {
      setDocumentHidden(true);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(
      screen.getByTestId("mock-realtime-game").getAttribute("data-paused")
    ).toBe("true");
    expect(screen.getByTestId("pause-reasons").textContent).toContain("hidden");
  });

  it("discards a schema-mismatched snapshot cleanly without throwing", async () => {
    window.localStorage.setItem(
      runSnapshotKey("garmin-watch"),
      JSON.stringify({
        schema: 99,
        savedAt: Date.now(),
        view: "desktop",
        tuning: {},
        state: { score: 10 },
      })
    );

    render(
      <PlayCabinet
        gameId="garmin-watch"
        title="Monkey C Mayhem"
        instructions="Manage the watch."
        controls={[{ key: "P", action: "Pause" }]}
        importComponent={() => Promise.resolve({})}
        pauseService
      >
        <MockRealtimeGame />
      </PlayCabinet>
    );
    await launchCabinet();

    expect(screen.getByTestId("snapshot-notice").textContent).toBe(
      DISCARDED_RUN_NOTICE
    );
    expect(
      window.localStorage.getItem(runSnapshotKey("garmin-watch"))
    ).toBeNull();
  });

  it("requests wake lock during active real-time play and releases it on pause", async () => {
    render(
      <PlayCabinet
        gameId="patty-drive-thru"
        title="Patty's Drive-Thru"
        instructions="Run the booth."
        controls={[{ key: "P", action: "Pause" }]}
        importComponent={() => Promise.resolve({})}
        pauseService
      >
        <MockRealtimeGame />
      </PlayCabinet>
    );
    await launchCabinet();

    await vi.waitFor(() => {
      expect(requestWakeLock).toHaveBeenCalledWith("screen");
    });

    fireEvent.keyDown(screen.getByTestId("mock-realtime-game"), { key: "p" });

    await vi.waitFor(() => {
      expect(releaseWakeLock).toHaveBeenCalled();
    });
  });

  it("does not activate wake lock (running) for turn-based sessions", () => {
    const quasiController = createPauseController({
      gameId: "quasi-puzzler",
      view: "desktop",
    });
    const quasiWrapper = ({ children }: { children: React.ReactNode }) => (
      <CabinetPauseProvider controller={quasiController}>
        {children}
      </CabinetPauseProvider>
    );
    const quasiHook = renderHook(
      () => {
        const fx = useArcadeFx();
        return useQuasiSession({ fx, practice: false });
      },
      {
        wrapper: quasiWrapper,
      }
    );
    expect(quasiController.getState().running).toBe(false);
    act(() => quasiController.pause("setup"));
    expect(quasiHook.result.current.cabinetPaused).toBe(true);
    quasiHook.unmount();

    const sdController = createPauseController({
      gameId: "study-director",
      view: "desktop",
    });
    const sdWrapper = ({ children }: { children: React.ReactNode }) => (
      <CabinetPauseProvider controller={sdController}>
        {children}
      </CabinetPauseProvider>
    );
    const sdHook = renderHook(
      () => useStudyDirectorWorldSession({ onExit: () => {}, touch: false }),
      { wrapper: sdWrapper }
    );
    expect(sdController.getState().running).toBe(false);
    sdHook.unmount();
  });
});
