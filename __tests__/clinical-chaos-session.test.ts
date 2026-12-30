import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { HitStopClock } from "@/lib/arcade/polish";
import * as conveyorCanvas from "@/components/clinical-trial-chaos/conveyor-canvas";
import { useClinicalChaosSession } from "@/components/clinical-trial-chaos/useClinicalChaosSession";

/**
 * The Clinical Trial Chaos session hook on its own (#3438): the shift clock
 * stops under pause, and the queue fills on the shift clock, without
 * rendering the game. The test steps the animation frames and the wall
 * clock itself.
 */

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({ playSuccess: vi.fn(), muted: true }),
}));
vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({ recordEvent: () => Promise.resolve(true) }),
}));
vi.mock("@/hooks/useAnnouncer", () => ({
  useAnnouncer: () => ({ announce: vi.fn() }),
}));

/** A desktop cabinet: no touch, full motion. */
const DESKTOP = {
  touch: false,
  readReducedMotion: () => false,
  readCalmMotion: () => false,
};

let frames: FrameRequestCallback[] = [];
let wallClock = 0;

/** Runs `seconds` of play as 50 ms frames, advancing the wall clock with them. */
function play(seconds: number) {
  for (let elapsed = 0; elapsed < seconds * 1000; elapsed += 50) {
    wallClock += 50;
    vi.setSystemTime(wallClock);
    const pending = frames;
    frames = [];
    act(() => {
      for (const frame of pending) frame(wallClock);
    });
  }
}

/** A campaign shift with calibration skipped, so the clocks run. */
function startShift() {
  const hook = renderHook(() => useClinicalChaosSession(DESKTOP));
  act(() => hook.result.current.startGame("campaign", 1));
  if (hook.result.current.calibrationActive) {
    act(() => hook.result.current.skipCalibration());
  }
  return hook;
}

beforeEach(() => {
  window.localStorage.clear();
  frames = [];
  wallClock = Date.parse("2026-10-30T12:00:00Z");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(wallClock);
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    })
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useClinicalChaosSession", () => {
  it("starts a shift playing and unpaused, with the opening subjects queued", () => {
    const { result } = startShift();
    expect(result.current.playState).toBe("playing");
    expect(result.current.isPaused).toBe(false);
    expect(result.current.calibrationActive).toBe(false);
    expect(result.current.conveyorSubjects.length).toBeGreaterThan(0);
  });

  it("queues another subject on the conveyor once the shift clock has run", () => {
    const { result } = startShift();
    const opening = result.current.conveyorSubjects.map((s) => s.id);
    play(30);
    const queued = result.current.conveyorSubjects.filter(
      (s) => !opening.includes(s.id)
    );
    expect(queued.length).toBeGreaterThan(0);
  });

  it("holds the shift clock under pause, so nothing queues until it resumes", () => {
    const { result } = startShift();
    const opening = result.current.conveyorSubjects;
    act(() => result.current.togglePause());
    expect(result.current.isPaused).toBe(true);

    play(30);
    expect(result.current.conveyorSubjects).toEqual(opening);
    expect(result.current.isPaused).toBe(true);

    act(() => result.current.togglePause());
    expect(result.current.isPaused).toBe(false);
    play(30);
    const ids = opening.map((s) => s.id);
    expect(
      result.current.conveyorSubjects.some((s) => !ids.includes(s.id))
    ).toBe(true);
  });

  it("leaves a queued subject's deadline where it was while paused", () => {
    const { result } = startShift();
    play(30);
    const [first] = result.current.conveyorSubjects;
    expect(first).toBeDefined();

    act(() => result.current.togglePause());
    const before = result.current.conveyorSubjects.find(
      (s) => s.id === first.id
    );
    play(10);
    const after = result.current.conveyorSubjects.find(
      (s) => s.id === first.id
    );
    expect(after).toEqual(before);
  });

  it("preserves ruleViolations and liveBimoReport findings across campaign phase 2 and 3 transitions", () => {
    const { result } = startShift();
    const subject = result.current.conveyorSubjects.find((s) =>
      s.observations.some(
        (o) =>
          !o.isResolved &&
          Array.isArray(o.options) &&
          o.options.some((opt) => opt !== o.correctedValue)
      )
    );
    expect(subject).toBeDefined();
    const obs = subject!.observations.find(
      (o) =>
        !o.isResolved &&
        Array.isArray(o.options) &&
        o.options.some((opt) => opt !== o.correctedValue)
    );
    expect(obs).toBeDefined();
    const wrongChoice = obs!.options!.find(
      (opt) => opt !== obs!.correctedValue
    );
    expect(wrongChoice).toBeDefined();

    act(() => {
      result.current.setSelectedSubjectId(subject!.id);
      result.current.setValidatingObs({ subjectId: subject!.id, obs: obs! });
    });
    act(() => {
      result.current.handleSelectChoice(wrongChoice!);
    });

    expect(result.current.ruleViolations).toHaveLength(1);
    const [phaseOneViolation] = result.current.ruleViolations;
    expect(phaseOneViolation.selectedChoice).toBe(wrongChoice);
    expect(result.current.rejectedChoices).not.toEqual({});
    expect(
      result.current.liveBimoReport.findings.some((f) =>
        f.description.includes(wrongChoice!)
      )
    ).toBe(true);
    expect(result.current.liveBimoReport.verdict).not.toMatch(/^NAI/);

    act(() => result.current.startGame("campaign", 2));
    expect(result.current.phase).toBe(2);
    expect(result.current.ruleViolations).toEqual([phaseOneViolation]);
    expect(result.current.rejectedChoices).toEqual({});
    expect(
      result.current.liveBimoReport.findings.some((f) =>
        f.description.includes(wrongChoice!)
      )
    ).toBe(true);
    expect(result.current.liveBimoReport.verdict).not.toMatch(/^NAI/);

    act(() => result.current.startGame("campaign", 3));
    expect(result.current.phase).toBe(3);
    expect(result.current.ruleViolations).toEqual([phaseOneViolation]);
    expect(result.current.rejectedChoices).toEqual({});
    expect(
      result.current.liveBimoReport.findings.some((f) =>
        f.description.includes(wrongChoice!)
      )
    ).toBe(true);
    expect(result.current.liveBimoReport.verdict).not.toMatch(/^NAI/);
  });

  it("clears ruleViolations on fresh campaign phase 1 and endless starts", () => {
    const { result } = startShift();

    const triggerWrongFix = () => {
      const subject = result.current.conveyorSubjects.find((s) =>
        s.observations.some(
          (o) =>
            !o.isResolved &&
            Array.isArray(o.options) &&
            o.options.some((opt) => opt !== o.correctedValue)
        )
      );
      expect(subject).toBeDefined();
      const obs = subject!.observations.find(
        (o) =>
          !o.isResolved &&
          Array.isArray(o.options) &&
          o.options.some((opt) => opt !== o.correctedValue)
      );
      expect(obs).toBeDefined();
      const wrongChoice = obs!.options!.find(
        (opt) => opt !== obs!.correctedValue
      );
      expect(wrongChoice).toBeDefined();

      act(() => {
        result.current.setSelectedSubjectId(subject!.id);
        result.current.setValidatingObs({ subjectId: subject!.id, obs: obs! });
      });
      act(() => {
        result.current.handleSelectChoice(wrongChoice!);
      });
      return wrongChoice!;
    };

    const firstWrong = triggerWrongFix();
    expect(result.current.ruleViolations).toHaveLength(1);
    expect(
      result.current.liveBimoReport.findings.some((f) =>
        f.description.includes(firstWrong)
      )
    ).toBe(true);

    act(() => result.current.startGame("campaign", 1));
    expect(result.current.ruleViolations).toEqual([]);
    expect(
      result.current.liveBimoReport.findings.some((f) =>
        f.description.includes(firstWrong)
      )
    ).toBe(false);

    if (result.current.calibrationActive) {
      act(() => result.current.skipCalibration());
    }
    const secondWrong = triggerWrongFix();
    expect(result.current.ruleViolations).toHaveLength(1);
    expect(
      result.current.liveBimoReport.findings.some((f) =>
        f.description.includes(secondWrong)
      )
    ).toBe(true);

    act(() => result.current.startGame("endless", 1));
    expect(result.current.gameMode).toBe("endless");
    expect(result.current.ruleViolations).toEqual([]);
    expect(
      result.current.liveBimoReport.findings.some((f) =>
        f.description.includes(secondWrong)
      )
    ).toBe(false);
  });

  it("lazy-initializes floorAnimRef so re-rendering useClinicalChaosSession calls createFloorAnimState only once", () => {
    const createSpy = vi.spyOn(conveyorCanvas, "createFloorAnimState");
    try {
      const hook = renderHook(
        (opts: typeof DESKTOP) => useClinicalChaosSession(opts),
        { initialProps: DESKTOP }
      );
      expect(createSpy).toHaveBeenCalledTimes(0);

      act(() => hook.result.current.startGame("campaign", 1));
      expect(createSpy).toHaveBeenCalledTimes(1);

      // Re-render multiple times via prop updates and state changes.
      hook.rerender({ ...DESKTOP });
      act(() => hook.result.current.togglePause());
      act(() => hook.result.current.togglePause());
      hook.rerender({ ...DESKTOP });

      expect(createSpy).toHaveBeenCalledTimes(1);
    } finally {
      createSpy.mockRestore();
    }
  });

  it("triggers HitStopClock on wrong-chute rejections when calm motion is off, skips when calm motion is on, and clears on startGame, tutorial exit, and endShift", () => {
    const triggerSpy = vi.spyOn(HitStopClock.prototype, "trigger");
    const resetSpy = vi.spyOn(HitStopClock.prototype, "reset");

    const triggerWrongChute = (result: {
      current: ReturnType<typeof useClinicalChaosSession>;
    }) => {
      const subject = result.current.conveyorSubjects[0];
      expect(subject).toBeDefined();
      act(() => result.current.setSelectedSubjectId(subject.id));

      // Resolve any unresolved observations so routing goes through submitDossier.
      for (const obs of subject.observations) {
        if (obs.isResolved) continue;
        const answer = obs.correctedValue ?? obs.currentValue;
        act(() => {
          result.current.setValidatingObs({ subjectId: subject.id, obs });
        });
        act(() => {
          result.current.handleSelectChoice(answer);
        });
      }

      const targetDestinations = new Set(
        subject.observations.map((o) => o.destination)
      );
      const wrongStation = result.current.stations.find(
        (st) => !targetDestinations.has(st.id)
      );
      expect(wrongStation).toBeDefined();

      // Advance past QUICK_DISPATCH_GUARD_MS before routing.
      wallClock += 500;
      vi.setSystemTime(wallClock);
      act(() => {
        result.current.handleInitiateSubmission(wrongStation!.id);
      });
      if (result.current.signatureModal.isOpen) {
        act(() => {
          result.current.handleConfirmSignature();
        });
      }
    };

    try {
      // 1. Calm motion OFF: wrong-chute triggers HitStopClock and holds simulation.
      const hook = startShift();
      triggerSpy.mockClear();
      triggerWrongChute(hook.result);
      expect(triggerSpy).toHaveBeenCalledTimes(1);
      expect(triggerSpy.mock.calls[0]?.[0]).toBeGreaterThanOrEqual(40);
      expect(triggerSpy.mock.calls[0]?.[0]).toBeLessThanOrEqual(70);
      expect(hook.result.current.isHitStopped()).toBe(true);

      // Stepping one short frame while frozen keeps simulation deadlines frozen.
      const deadlineBefore =
        hook.result.current.conveyorSubjects[0]?.timeRemaining;
      wallClock += 16;
      vi.setSystemTime(wallClock);
      const pending = frames;
      frames = [];
      act(() => {
        for (const frame of pending) frame(wallClock);
      });
      expect(hook.result.current.conveyorSubjects[0]?.timeRemaining).toBe(
        deadlineBefore
      );

      // startGame resets active hit-stop immediately.
      resetSpy.mockClear();
      act(() => hook.result.current.startGame("campaign", 1));
      expect(resetSpy).toHaveBeenCalled();
      expect(hook.result.current.isHitStopped()).toBe(false);
      hook.unmount();

      // 2. Calm motion ON: wrong-chute skips HitStopClock.
      triggerSpy.mockClear();
      const calmHook = renderHook(() =>
        useClinicalChaosSession({
          ...DESKTOP,
          readCalmMotion: () => true,
        })
      );
      act(() => calmHook.result.current.startGame("campaign", 1));
      if (calmHook.result.current.calibrationActive) {
        act(() => calmHook.result.current.skipCalibration());
      }
      triggerWrongChute(calmHook.result);
      expect(triggerSpy).not.toHaveBeenCalled();
      expect(calmHook.result.current.isHitStopped()).toBe(false);
      calmHook.unmount();

      // 3. Tutorial exit clears active hit-stop.
      const signal = vi.fn();
      const tutorialHook = renderHook(
        ({ active }: { active: boolean }) =>
          useClinicalChaosSession({
            ...DESKTOP,
            tutorial: { active, stepId: active ? "step-1" : null, signal },
          }),
        { initialProps: { active: true } }
      );
      triggerWrongChute(tutorialHook.result);
      expect(tutorialHook.result.current.isHitStopped()).toBe(true);
      tutorialHook.rerender({ active: false });
      expect(tutorialHook.result.current.isHitStopped()).toBe(false);
      expect(tutorialHook.result.current.playState).toBe("idle");
      tutorialHook.unmount();

      // 4. endShift clears active hit-stop when suspicion maxes out.
      const endHook = startShift();
      // Drive suspicion to 100 via repeated wrong-chute rejections.
      for (
        let i = 0;
        i < 10 && endHook.result.current.auditor.suspicion < 100;
        i++
      ) {
        triggerWrongChute(endHook.result);
      }
      expect(endHook.result.current.auditor.suspicion).toBeGreaterThanOrEqual(
        100
      );
      resetSpy.mockClear();
      // Advance frames so hit-stop expires and endShift runs on suspicionMaxed.
      play(0.2);
      expect(endHook.result.current.playState).toBe("game_over");
      expect(resetSpy).toHaveBeenCalled();
      expect(endHook.result.current.isHitStopped()).toBe(false);
      endHook.unmount();
    } finally {
      triggerSpy.mockRestore();
      resetSpy.mockRestore();
    }
  });
});
