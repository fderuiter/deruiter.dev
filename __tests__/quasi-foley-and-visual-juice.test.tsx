// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, renderHook, act, cleanup } from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import { getSoundEngine } from "@/lib/audio";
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
