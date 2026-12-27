// @vitest-environment jsdom
import React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ProtocolDriftGame } from "@/components/protocol-drift/ProtocolDriftGame";
import { useProtocolDriftStore } from "@/components/protocol-drift/store";
import { useProtocolDriftSession } from "@/components/protocol-drift/useProtocolDriftSession";
import {
  CabinetPauseProvider,
  createPauseController,
  type PauseReason,
} from "@/components/arcade/pause";
import { installFlowMocks } from "./ui-helpers";

vi.mock("@/lib/audio", () => ({
  getSoundEngine: () => ({ isSoundAllowed: () => false, playTone: vi.fn() }),
}));

const ALL_PAUSE_REASONS: readonly PauseReason[] = [
  "user",
  "hidden",
  "blur",
  "rotate",
  "sheet",
  "view-swap",
  "setup",
  "gamepad",
];

describe("Protocol Drift pause-driven clock (#3171)", () => {
  beforeAll(() => installFlowMocks());

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    useProtocolDriftStore.getState().dispose();
  });

  it.each(ALL_PAUSE_REASONS)(
    "stops the simulation interval when paused for reason %s and resumes when cleared",
    async (reason) => {
      const controller = createPauseController({
        gameId: "protocol-drift",
        view: "desktop",
      });
      const tickSpy = vi.fn(async () => {});
      const togglePauseSpy = vi.fn(async () => {});

      render(
        <CabinetPauseProvider controller={controller}>
          <ProtocolDriftGame />
        </CabinetPauseProvider>
      );

      await vi.waitFor(() =>
        expect(useProtocolDriftStore.getState().ready).toBe(true)
      );

      vi.useFakeTimers();

      const originalTick = useProtocolDriftSession.getState().tick;
      const originalTogglePause =
        useProtocolDriftSession.getState().togglePause;
      const baseSnap = useProtocolDriftStore.getState().snapshot!;

      try {
        await act(async () => {
          useProtocolDriftSession.setState({
            tick: tickSpy,
            togglePause: togglePauseSpy,
            snapshot: { ...baseSnap, fsmState: "RUNNING" },
          });
        });

        await act(async () => {
          vi.advanceTimersByTime(600);
        });
        expect(tickSpy.mock.calls.length).toBeGreaterThanOrEqual(2);

        // Pausing for this reason calls onPause (which pauses a running engine)
        // and stops the interval even if fsmState remains RUNNING.
        tickSpy.mockClear();
        togglePauseSpy.mockClear();
        await act(async () => {
          controller.pause(reason);
        });
        expect(togglePauseSpy).toHaveBeenCalledTimes(1);

        await act(async () => {
          vi.advanceTimersByTime(1000);
        });
        expect(tickSpy).not.toHaveBeenCalled();

        // Clearing the pause reason restarts the interval while RUNNING.
        await act(async () => {
          controller.resume(reason);
        });
        await act(async () => {
          vi.advanceTimersByTime(600);
        });
        expect(tickSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      } finally {
        useProtocolDriftSession.setState({
          tick: originalTick,
          togglePause: originalTogglePause,
        });
      }
    }
  );
});
