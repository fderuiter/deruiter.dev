// @vitest-environment jsdom
import React from "react";
import {
  cleanup,
  render,
  renderHook,
  screen,
  fireEvent,
} from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { HitStopClock } from "@/lib/arcade/polish";
import { QuasiPerfectPuzzler } from "@/components/QuasiPerfectPuzzler/QuasiPerfectPuzzler";
import { ExpressionTree } from "@/components/QuasiPerfectPuzzler/ExpressionTree";
import { useCalmMotion } from "@/components/QuasiPerfectPuzzler/useCalmMotion";
import { QuasiPuzzlerClient } from "@/components/arcade/QuasiPuzzlerClient";
import type { ASTNode } from "@/lib/quasi-perfect/types";

// Mocks
vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: vi.fn(),
    playHover: vi.fn(),
    playSubmit: vi.fn(),
    playSuccess: vi.fn(),
  }),
}));

vi.mock("@/hooks/useAnnouncer", () => ({
  useAnnouncer: () => ({
    announce: vi.fn(),
  }),
}));

describe("Quasi-Perfect Puzzler Polish & Access Invariants", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders updated pre-launch controls documentation in QuasiPuzzlerClient", () => {
    render(<QuasiPuzzlerClient />);

    expect(screen.getAllByText(/Quasi-Perfect/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Apply Tactic/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Undo \/ Redo/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Reset Level/i).length).toBeGreaterThan(0);
  });

  // #1555: the panel said "Z / Y", but only Ctrl/Cmd+Z and Ctrl/Cmd+Y undo
  // and redo, and the M mode switch was undocumented.
  it("labels undo/redo with the modifier and documents the M mode switch (#1555)", () => {
    render(<QuasiPuzzlerClient />);

    expect(screen.getAllByText("Ctrl/⌘ + Z / Y").length).toBeGreaterThan(0);
    expect(screen.queryByText("Z / Y")).toBeNull();
    expect(screen.getAllByText("R / M").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Switch Mode/).length).toBeGreaterThan(0);
  });

  it("switches modes between Story Mode and Hacker Mode smoothly", () => {
    render(<QuasiPerfectPuzzler />);

    const hackerBtn = screen.getByRole("button", { name: /Hacker Mode/i });
    fireEvent.click(hackerBtn);

    const hackerBtns = screen.getAllByRole("button", { name: /Hacker Mode/i });
    expect(hackerBtns.length).toBeGreaterThan(0);

    const storyBtn = screen.getByRole("button", { name: /Story Mode/i });
    fireEvent.click(storyBtn);

    const storyBtns = screen.getAllByRole("button", { name: /Story Mode/i });
    expect(storyBtns.length).toBeGreaterThan(0);
  });

  it("provides min 44px touch targets on chapter and level selector buttons", () => {
    render(<QuasiPerfectPuzzler />);

    const l1Btns = screen.getAllByRole("button", { name: /^L1/i });
    expect(l1Btns[0].className).toContain("min-h-[44px]");
    expect(l1Btns[0].className).toContain("min-w-[44px]");
  });

  it("gates useCalmMotion and ExpressionTree Q.E.D. burst and hit-stop via resolveReducedEffectsPolicy", () => {
    const goalAST: ASTNode = {
      id: "root",
      type: "Variable",
      value: "P",
      children: [],
    };
    const setMatchMedia = (reduced: boolean) => {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: (query: string) => ({
          matches: query.includes("reduce") ? reduced : false,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }),
      });
    };

    // Normal motion: calm=false, hit-stop fires and 10 Q.E.D. particles render.
    setMatchMedia(false);
    const normalHook = renderHook(() => useCalmMotion());
    expect(normalHook.result.current).toBe(false);

    const onHitStop = vi.fn();
    const { rerender, unmount } = render(
      <ExpressionTree
        goalAST={goalAST}
        hypotheses={[]}
        selectedTargetId={null}
        hoveredTargetId={null}
        onSelectTarget={vi.fn()}
        onHoverTarget={vi.fn()}
        isProofComplete={false}
        onHitStop={onHitStop}
      />
    );
    rerender(
      <ExpressionTree
        goalAST={goalAST}
        hypotheses={[]}
        selectedTargetId={null}
        hoveredTargetId={null}
        onSelectTarget={vi.fn()}
        onHoverTarget={vi.fn()}
        isProofComplete={true}
        onHitStop={onHitStop}
      />
    );
    expect(onHitStop).toHaveBeenCalledWith(45);
    const particles = screen.getByTestId("qed-stamp-particles");
    expect(particles.children).toHaveLength(10);
    unmount();

    // Reduced motion: calm=true, hit-stop suppressed and particles hidden.
    setMatchMedia(true);
    const reducedHook = renderHook(() => useCalmMotion());
    expect(reducedHook.result.current).toBe(true);

    const onHitStopReduced = vi.fn();
    const reducedView = render(
      <ExpressionTree
        goalAST={goalAST}
        hypotheses={[]}
        selectedTargetId={null}
        hoveredTargetId={null}
        onSelectTarget={vi.fn()}
        onHoverTarget={vi.fn()}
        isProofComplete={false}
        onHitStop={onHitStopReduced}
      />
    );
    reducedView.rerender(
      <ExpressionTree
        goalAST={goalAST}
        hypotheses={[]}
        selectedTargetId={null}
        hoveredTargetId={null}
        onSelectTarget={vi.fn()}
        onHoverTarget={vi.fn()}
        isProofComplete={true}
        onHitStop={onHitStopReduced}
      />
    );
    expect(onHitStopReduced).not.toHaveBeenCalled();
    expect(screen.queryByTestId("qed-stamp-particles")).toBeNull();
    reducedView.unmount();
  });

  it("resets its HitStopClock on level switch, mode switch, proof reset, and unmount", () => {
    const resetSpy = vi.spyOn(HitStopClock.prototype, "reset");
    const { unmount } = render(<QuasiPerfectPuzzler />);
    const afterMount = resetSpy.mock.calls.length;
    expect(afterMount).toBeGreaterThanOrEqual(1);

    // Switch mode
    fireEvent.click(screen.getByRole("button", { name: /Hacker Mode/i }));
    const afterMode = resetSpy.mock.calls.length;
    expect(afterMode).toBeGreaterThan(afterMount);

    // Reset level
    const resetButtons = screen.getAllByRole("button", { name: /Reset/i });
    fireEvent.click(resetButtons[0]);
    const afterReset = resetSpy.mock.calls.length;
    expect(afterReset).toBeGreaterThan(afterMode);

    unmount();
    expect(resetSpy.mock.calls.length).toBeGreaterThan(afterReset);
    resetSpy.mockRestore();
  });
});
