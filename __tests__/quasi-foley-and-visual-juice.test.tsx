// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  renderHook,
  act,
  cleanup,
  fireEvent,
  screen,
} from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import { getSoundEngine } from "@/lib/audio";
import { HitStopClock } from "@/lib/arcade/polish";
import {
  playQuasiCardSnapFoley,
  playQuasiHistoryStepFoley,
  playQuasiQedStampFoley,
  playQuasiRamPressureFoley,
  playQuasiSorryAdmitFoley,
  playQuasiTacticErrorFoley,
  playQuasiTacticRewriteFoley,
  playQuasiTargetLockFoley,
  type ASTNode,
} from "@/lib/quasi-perfect";
import { QuasiPerfectPuzzler } from "@/components/QuasiPerfectPuzzler/QuasiPerfectPuzzler";
import { useQuasiSession } from "@/components/QuasiPerfectPuzzler/useQuasiSession";
import { ExpressionTree } from "@/components/QuasiPerfectPuzzler/ExpressionTree";
import { RAMGauge } from "@/components/QuasiPerfectPuzzler/RAMGauge";
import type { ArcadeFx } from "@/hooks/useArcadeFx";
import { safeClear } from "@/lib/safe-storage";

function mockCalmQuery(calm: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? calm : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

const SAMPLE_AST: ASTNode = {
  id: "root",
  type: "Operator",
  value: "=",
  children: [
    { id: "lhs", type: "Variable", value: "a" },
    { id: "rhs", type: "Variable", value: "a" },
  ],
};

beforeEach(() => {
  safeClear();
  mockCalmQuery(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Quasi-Perfect Puzzler procedural foley", () => {
  it("synthesizes card-snap, rewrite, Q.E.D. stamp, and RAM pressure cues via SoundEngine", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const seqSpy = vi
      .spyOn(engine, "playSequence")
      .mockReturnValue({ cancel: () => {} });
    const noiseSpy = vi.spyOn(engine, "playNoise").mockImplementation(() => {});

    playQuasiCardSnapFoley();
    playQuasiTargetLockFoley();
    playQuasiTacticRewriteFoley();
    playQuasiSorryAdmitFoley();
    playQuasiTacticErrorFoley();
    playQuasiQedStampFoley();
    playQuasiRamPressureFoley(false);
    playQuasiRamPressureFoley(true);
    playQuasiHistoryStepFoley("undo");
    playQuasiHistoryStepFoley("redo");
    playQuasiHistoryStepFoley("reset");

    expect(seqSpy.mock.calls.length).toBe(11);
    expect(noiseSpy.mock.calls.length).toBeGreaterThanOrEqual(7);
  });

  it("suppresses all cues when SoundEngine is muted", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(false);
    const seqSpy = vi
      .spyOn(engine, "playSequence")
      .mockReturnValue({ cancel: () => {} });
    const noiseSpy = vi.spyOn(engine, "playNoise").mockImplementation(() => {});

    playQuasiCardSnapFoley();
    playQuasiTacticRewriteFoley();
    playQuasiQedStampFoley();
    playQuasiRamPressureFoley(true);

    expect(seqSpy).not.toHaveBeenCalled();
    expect(noiseSpy).not.toHaveBeenCalled();
  });
});

describe("useQuasiSession foley integration", () => {
  it("plays card-snap, rewrite, and Q.E.D. stamp foley without raw playNote timers", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const seqSpy = vi
      .spyOn(engine, "playSequence")
      .mockReturnValue({ cancel: () => {} });
    const noiseSpy = vi.spyOn(engine, "playNoise").mockImplementation(() => {});

    const fx = fromPartial<ArcadeFx>({
      shake: vi.fn(),
      flash: vi.fn(),
      hitStop: vi.fn(),
      haptic: vi.fn(),
    });
    const { result } = renderHook(() => useQuasiSession({ fx }));

    act(() => result.current.arm(0));
    expect(seqSpy).toHaveBeenCalledTimes(1);
    expect(noiseSpy).toHaveBeenCalledTimes(1);

    seqSpy.mockClear();
    noiseSpy.mockClear();

    // Closing Level 1 with rfl plays rewrite + Q.E.D. stamp foley.
    act(() => result.current.applyTactic(0, result.current.goalAST.id));
    expect(result.current.levelSolved).toBe(true);
    expect(seqSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(noiseSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

describe("ExpressionTree rewrite edge pulses and Q.E.D. stamp particles", () => {
  it("marks edges with data-rewrite-pulse when rewriteCount > 0 and motion is enabled", () => {
    const { container } = render(
      <ExpressionTree
        goalAST={SAMPLE_AST}
        hypotheses={[]}
        selectedTargetId={null}
        hoveredTargetId={null}
        onSelectTarget={vi.fn()}
        onHoverTarget={vi.fn()}
        rewriteCount={1}
      />
    );
    const edges = container.querySelectorAll("path.qp-edge");
    expect(edges.length).toBeGreaterThan(0);
    edges.forEach((edge) => {
      expect(edge.getAttribute("data-rewrite-pulse")).toBe("true");
    });
  });

  it("renders Q.E.D. stamp burst particles and invokes onHitStop on proof completion", () => {
    const onHitStop = vi.fn();
    const { rerender, queryByTestId } = render(
      <ExpressionTree
        goalAST={SAMPLE_AST}
        hypotheses={[]}
        selectedTargetId={null}
        hoveredTargetId={null}
        onSelectTarget={vi.fn()}
        onHoverTarget={vi.fn()}
        isProofComplete={false}
        onHitStop={onHitStop}
      />
    );
    expect(queryByTestId("qed-stamp-particles")).toBeNull();

    rerender(
      <ExpressionTree
        goalAST={SAMPLE_AST}
        hypotheses={[]}
        selectedTargetId={null}
        hoveredTargetId={null}
        onSelectTarget={vi.fn()}
        onHoverTarget={vi.fn()}
        isProofComplete={true}
        onHitStop={onHitStop}
      />
    );

    const burst = queryByTestId("qed-stamp-particles");
    expect(burst).not.toBeNull();
    expect(burst?.querySelectorAll(".qp-stamp-particle").length).toBe(10);
    expect(onHitStop).toHaveBeenCalledWith(45);
  });

  it("suppresses rewrite edge pulses, Q.E.D. particles, and onHitStop under reduced motion", () => {
    mockCalmQuery(true);
    const onHitStop = vi.fn();
    const { container, rerender, queryByTestId } = render(
      <ExpressionTree
        goalAST={SAMPLE_AST}
        hypotheses={[]}
        selectedTargetId={null}
        hoveredTargetId={null}
        onSelectTarget={vi.fn()}
        onHoverTarget={vi.fn()}
        rewriteCount={2}
        isProofComplete={false}
        onHitStop={onHitStop}
      />
    );

    const edges = container.querySelectorAll("path.qp-edge");
    edges.forEach((edge) => {
      expect(edge.getAttribute("data-rewrite-pulse")).toBeNull();
    });

    rerender(
      <ExpressionTree
        goalAST={SAMPLE_AST}
        hypotheses={[]}
        selectedTargetId={null}
        hoveredTargetId={null}
        onSelectTarget={vi.fn()}
        onHoverTarget={vi.fn()}
        rewriteCount={2}
        isProofComplete={true}
        onHitStop={onHitStop}
      />
    );

    expect(queryByTestId("qed-stamp-particles")).toBeNull();
    expect(onHitStop).not.toHaveBeenCalled();
  });
});

describe("RAMGauge high-RAM warning and critical pulse styling", () => {
  it("sets nominal, warning, and critical pulse attributes according to RAM thresholds", () => {
    const { container, rerender } = render(
      <RAMGauge currentRam={8} initialRam={10} />
    );
    const meter = container.querySelector('[role="meter"]');
    expect(meter?.getAttribute("data-pressure")).toBe("nominal");
    expect(meter?.getAttribute("data-pulse")).toBeNull();

    rerender(<RAMGauge currentRam={2.5} initialRam={10} />);
    expect(meter?.getAttribute("data-pressure")).toBe("warning");
    expect(meter?.getAttribute("data-pulse")).toBe("true");

    rerender(<RAMGauge currentRam={1.0} initialRam={10} />);
    expect(meter?.getAttribute("data-pressure")).toBe("critical");
    expect(meter?.getAttribute("data-pulse")).toBe("true");
  });

  it("suppresses pulse attributes under reduced motion", () => {
    mockCalmQuery(true);
    const { container } = render(<RAMGauge currentRam={1.0} initialRam={10} />);
    const meter = container.querySelector('[role="meter"]');
    expect(meter?.getAttribute("data-pressure")).toBe("critical");
    expect(meter?.getAttribute("data-pulse")).toBeNull();
  });
});

describe("QuasiPerfectPuzzler stage hit-stop freeze wiring", () => {
  function solveLevelOne() {
    fireEvent.click(
      screen.getByRole("button", { name: /Apply Tactic: .*rfl.* to the goal/i })
    );
  }

  it("sets data-hit-stopped on the proof stage when a proof closes and clears it over RAF", () => {
    const pendingFrames = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      pendingFrames.set(id, cb);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      pendingFrames.delete(id);
    });
    const stepSpy = vi.spyOn(HitStopClock.prototype, "step");

    const flushFrames = (ts: number) => {
      const entries = [...pendingFrames.entries()];
      pendingFrames.clear();
      for (const [, cb] of entries) {
        cb(ts);
      }
    };

    const { container } = render(<QuasiPerfectPuzzler />);
    const stage = container.querySelector('[data-tutorial-target="goal"]');
    expect(stage).not.toBeNull();
    expect(stage?.getAttribute("data-hit-stopped")).toBeNull();

    // Clear any initial mount RAFs unrelated to hit-stop.
    pendingFrames.clear();

    solveLevelOne();

    expect(stage?.getAttribute("data-hit-stopped")).toBe("true");
    expect(pendingFrames.size).toBeGreaterThanOrEqual(1);

    // Frame 1 establishes timestamp baseline.
    flushFrames(100);
    expect(stage?.getAttribute("data-hit-stopped")).toBe("true");
    expect(stepSpy).toHaveBeenCalledTimes(0);

    // Frame 2 advances 20ms (still frozen for 45ms hit-stop; single RAF loop steps once).
    flushFrames(120);
    expect(stepSpy).toHaveBeenCalledTimes(1);
    expect(stage?.getAttribute("data-hit-stopped")).toBe("true");

    // Frame 3 advances 40ms (60ms total > 45ms -> clears data-hit-stopped).
    flushFrames(160);
    expect(stepSpy).toHaveBeenCalledTimes(2);
    expect(stage?.getAttribute("data-hit-stopped")).toBeNull();

    // Frame 4 confirms the hit-stop RAF loop stopped and does not step again.
    flushFrames(200);
    expect(stepSpy).toHaveBeenCalledTimes(2);
    expect(stage?.getAttribute("data-hit-stopped")).toBeNull();
  });

  it("cancels pending hit-stop RAF and clears data-hit-stopped on reset and unmount", () => {
    const pendingFrames = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      pendingFrames.set(id, cb);
      return id;
    });
    const cancelSpy = vi
      .spyOn(window, "cancelAnimationFrame")
      .mockImplementation((id) => {
        pendingFrames.delete(id);
      });

    const { container, unmount } = render(<QuasiPerfectPuzzler />);
    const stage = container.querySelector('[data-tutorial-target="goal"]');
    pendingFrames.clear();

    solveLevelOne();

    expect(stage?.getAttribute("data-hit-stopped")).toBe("true");
    expect(pendingFrames.size).toBeGreaterThanOrEqual(1);

    // Reset clears hit-stop immediately and cancels pending hit-stop RAF.
    const resetButtons = screen.getAllByRole("button", { name: /Reset/i });
    fireEvent.click(resetButtons[0]);
    expect(cancelSpy).toHaveBeenCalled();
    expect(stage?.getAttribute("data-hit-stopped")).toBeNull();

    // Re-solve and verify unmount cancels pending hit-stop RAF cleanly.
    pendingFrames.clear();
    solveLevelOne();
    expect(stage?.getAttribute("data-hit-stopped")).toBe("true");
    expect(pendingFrames.size).toBeGreaterThanOrEqual(1);
    cancelSpy.mockClear();

    unmount();

    expect(cancelSpy).toHaveBeenCalled();
    expect(stage?.getAttribute("data-hit-stopped")).toBeNull();
  });

  it("never sets data-hit-stopped under reduced motion", () => {
    mockCalmQuery(true);
    const triggerSpy = vi.spyOn(HitStopClock.prototype, "trigger");

    const { container } = render(<QuasiPerfectPuzzler />);
    const stage = container.querySelector('[data-tutorial-target="goal"]');

    solveLevelOne();

    expect(stage?.getAttribute("data-hit-stopped")).toBeNull();
    expect(triggerSpy).not.toHaveBeenCalled();
  });

  it("does not recurse infinitely when requestAnimationFrame invokes callbacks synchronously", () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 0;
    });

    const { container } = render(<QuasiPerfectPuzzler />);
    const stage = container.querySelector('[data-tutorial-target="goal"]');

    expect(() => solveLevelOne()).not.toThrow();
    expect(stage?.getAttribute("data-hit-stopped")).toBeNull();
  });

  it("pauses .qp-edge, .qp-stamp, and .qp-stamp-particle animations under [data-hit-stopped='true'] in arcade.css", () => {
    const cssPath = path.join(process.cwd(), "app/arcade/arcade.css");
    const css = fs.readFileSync(cssPath, "utf8");

    expect(css).toMatch(
      /\[data-hit-stopped="true"\]\s+\.qp-edge,\s*\[data-hit-stopped="true"\]\s+\.qp-stamp,\s*\[data-hit-stopped="true"\]\s+\.qp-stamp-particle\s*\{\s*animation-play-state:\s*paused;\s*\}/
    );
  });
});
