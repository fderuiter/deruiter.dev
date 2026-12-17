// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  CABINET_KEYS,
  controlsFromActions,
  findActionConflicts,
} from "@/lib/arcade";
import {
  QUASI_PUZZLER_ACTIONS,
  QUASI_PUZZLER_CONTROLS,
  resolveQuasiKeyAction,
} from "@/components/QuasiPerfectPuzzler/actions";
import { QuasiPerfectPuzzler } from "@/components/QuasiPerfectPuzzler/QuasiPerfectPuzzler";
import { CabinetTutorialContext } from "@/components/arcade/tutorial";
import { QUASI_TUTORIAL_SIGNALS } from "@/lib/quasi-perfect";
import { safeClear } from "@/lib/safe-storage";

const cabinetProps = vi.hoisted(() => ({
  current: null as Record<string, unknown> | null,
}));

vi.mock("@/components/arcade/PlayCabinet", () => ({
  PlayCabinet: (props: Record<string, unknown>) => {
    cabinetProps.current = props;
    return null;
  },
}));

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

import { QuasiPuzzlerClient } from "@/components/arcade/QuasiPuzzlerClient";

describe("QUASI_PUZZLER_ACTIONS (#3442)", () => {
  beforeEach(() => {
    safeClear();
    cabinetProps.current = null;
  });

  afterEach(() => {
    cleanup();
  });

  it("reports zero action or cabinet conflicts", () => {
    expect(findActionConflicts(QUASI_PUZZLER_ACTIONS)).toEqual([]);
    expect(
      findActionConflicts(QUASI_PUZZLER_ACTIONS, { reserved: CABINET_KEYS })
    ).toEqual([]);
  });

  it("generates PlayCabinet controls from the action map preserving expected labels", () => {
    expect(controlsFromActions(QUASI_PUZZLER_ACTIONS)).toEqual(
      QUASI_PUZZLER_CONTROLS
    );
    expect(QUASI_PUZZLER_CONTROLS).toEqual([
      { key: "Click / Drag", action: "Apply Tactic" },
      { key: "Ctrl/⌘ + Z / Y", action: "Undo / Redo" },
      { key: "R / M", action: "Reset Level / Switch Mode" },
      { key: "H / C / B / L", action: "Hints / IDE / Brief / Level Map" },
      { key: "1–8", action: "Arm Tactic" },
      { key: "sorry", action: "Admit Goal" },
    ]);
  });

  it("resolves every board, tactic-digit, and modifier binding including synthetic events", () => {
    expect(resolveQuasiKeyAction({ code: "KeyL", key: "l" })).toBe(
      "toggle-level-map"
    );
    expect(resolveQuasiKeyAction({ code: "", key: "L" })).toBe(
      "toggle-level-map"
    );

    for (let i = 1; i <= 8; i += 1) {
      expect(resolveQuasiKeyAction({ code: `Digit${i}`, key: String(i) })).toBe(
        `arm-tactic-${i}`
      );
      expect(resolveQuasiKeyAction({ code: "", key: String(i) })).toBe(
        `arm-tactic-${i}`
      );
    }

    // Shifted symbol on number row (e.g. Shift+1 -> "!") must not arm tactic 1
    expect(
      resolveQuasiKeyAction({ code: "Digit1", key: "!", shiftKey: true })
    ).toBeNull();

    // Undo / Redo with Ctrl and Cmd (Meta), including Ctrl/Cmd+Shift+Z
    expect(
      resolveQuasiKeyAction({ code: "KeyZ", key: "z", ctrlKey: true })
    ).toBe("undo");
    expect(
      resolveQuasiKeyAction({ code: "KeyZ", key: "z", metaKey: true })
    ).toBe("undo");
    expect(resolveQuasiKeyAction({ code: "", key: "z", ctrlKey: true })).toBe(
      "undo"
    );

    expect(
      resolveQuasiKeyAction({ code: "KeyY", key: "y", ctrlKey: true })
    ).toBe("redo");
    expect(
      resolveQuasiKeyAction({ code: "KeyY", key: "y", metaKey: true })
    ).toBe("redo");
    expect(resolveQuasiKeyAction({ code: "", key: "y", metaKey: true })).toBe(
      "redo"
    );

    expect(
      resolveQuasiKeyAction({
        code: "KeyZ",
        key: "Z",
        ctrlKey: true,
        shiftKey: true,
      })
    ).toBe("redo-shift");
    expect(
      resolveQuasiKeyAction({
        code: "KeyZ",
        key: "Z",
        metaKey: true,
        shiftKey: true,
      })
    ).toBe("redo-shift");
    expect(
      resolveQuasiKeyAction({
        code: "",
        key: "Z",
        ctrlKey: true,
        shiftKey: true,
      })
    ).toBe("redo-shift");

    // Existing board shortcuts (physical code and synthetic key-only)
    const boardCases = [
      { code: "KeyR", key: "r", expected: "reset" },
      { code: "", key: "R", expected: "reset" },
      { code: "KeyH", key: "h", expected: "toggle-hints" },
      { code: "", key: "H", expected: "toggle-hints" },
      { code: "KeyC", key: "c", expected: "toggle-ide" },
      { code: "", key: "C", expected: "toggle-ide" },
      { code: "KeyB", key: "b", expected: "toggle-briefing" },
      { code: "", key: "B", expected: "toggle-briefing" },
      { code: "KeyM", key: "m", expected: "toggle-mode" },
      { code: "", key: "M", expected: "toggle-mode" },
    ] as const;

    for (const { code, key, expected } of boardCases) {
      expect(resolveQuasiKeyAction({ code, key })).toBe(expected);
    }

    // Unbound keys and blocked modifier combinations
    expect(resolveQuasiKeyAction({ code: "KeyX", key: "x" })).toBeNull();
    expect(resolveQuasiKeyAction({ code: "Digit9", key: "9" })).toBeNull();
    expect(
      resolveQuasiKeyAction({ code: "KeyR", key: "r", ctrlKey: true })
    ).toBeNull();
    expect(
      resolveQuasiKeyAction({ code: "KeyR", key: "r", altKey: true })
    ).toBeNull();
    expect(
      resolveQuasiKeyAction({ code: "KeyL", key: "l", isComposing: true })
    ).toBeNull();
  });

  it("ignores events targeting text inputs, selects, contenteditable elements, and dialogs", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const dialogButton = document.createElement("button");
    dialog.appendChild(dialogButton);

    for (const target of [
      input,
      textarea,
      select,
      editable,
      dialog,
      dialogButton,
    ]) {
      expect(
        resolveQuasiKeyAction({ code: "KeyL", key: "l", target })
      ).toBeNull();
      expect(
        resolveQuasiKeyAction({ code: "Digit1", key: "1", target })
      ).toBeNull();
      expect(
        resolveQuasiKeyAction({
          code: "KeyZ",
          key: "z",
          ctrlKey: true,
          target,
        })
      ).toBeNull();
    }
  });

  it("dispatches KeyL, Digit1–Digit8, and Ctrl/Cmd+Shift+Z through QuasiPerfectPuzzler", () => {
    const { container } = render(React.createElement(QuasiPerfectPuzzler));
    const section = container.querySelector("section");
    expect(section).toBeTruthy();

    // KeyL toggles the level map drawer in campaign mode
    const drawer = screen.getByTestId("quasi-level-index");
    expect(drawer.className).toContain("hidden");
    fireEvent.keyDown(section!, { code: "KeyL", key: "l" });
    expect(drawer.className).toContain("block");
    fireEvent.keyDown(section!, { code: "KeyL", key: "l" });
    expect(drawer.className).toContain("hidden");

    // Digit1 arms and disarms the first tactic card; out-of-range Digit8 is a safe no-op
    expect(screen.queryByText(/Card Active/i)).toBeNull();
    fireEvent.keyDown(section!, { code: "Digit1", key: "1" });
    expect(screen.getByText(/Card Active/i)).toBeTruthy();
    fireEvent.keyDown(section!, { code: "Digit1", key: "1" });
    expect(screen.queryByText(/Card Active/i)).toBeNull();
    fireEvent.keyDown(section!, { code: "Digit8", key: "8" });
    expect(screen.queryByText(/Card Active/i)).toBeNull();

    // KeyB opens the briefing modal and stopPropagation keeps it open
    fireEvent.keyDown(section!, { code: "KeyB", key: "b" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /Close theory briefing/i })
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    // Switch to Level 2 (symm does not immediately solve it), apply symm,
    // then verify Ctrl+Z undoes and Ctrl+Shift+Z / Cmd+Y redoes.
    fireEvent.keyDown(section!, { code: "KeyL", key: "l" });
    fireEvent.click(screen.getByRole("button", { name: /^L2\b/i }));
    fireEvent.click(
      screen.getByRole("button", {
        name: /Apply Tactic: symm to the goal/i,
      })
    );
    expect(screen.getByText(/Steps Applied:\s*1/i)).toBeTruthy();

    fireEvent.keyDown(section!, { code: "KeyZ", key: "z", ctrlKey: true });
    expect(screen.getByText(/Steps Applied:\s*0/i)).toBeTruthy();

    fireEvent.keyDown(section!, {
      code: "KeyZ",
      key: "Z",
      ctrlKey: true,
      shiftKey: true,
    });
    expect(screen.getByText(/Steps Applied:\s*1/i)).toBeTruthy();

    fireEvent.keyDown(section!, { code: "KeyZ", key: "z", metaKey: true });
    expect(screen.getByText(/Steps Applied:\s*0/i)).toBeTruthy();

    fireEvent.keyDown(section!, { code: "KeyY", key: "y", metaKey: true });
    expect(screen.getByText(/Steps Applied:\s*1/i)).toBeTruthy();

    // In Sandbox tab, KeyL and Digit1 are safe no-ops
    fireEvent.click(screen.getByRole("button", { name: /Sandbox/i }));
    fireEvent.keyDown(section!, { code: "KeyL", key: "l" });
    expect(screen.queryByTestId("quasi-level-index")).toBeNull();
    fireEvent.keyDown(section!, { code: "Digit1", key: "1" });
    expect(screen.queryByText(/Card Active/i)).toBeNull();
  });

  it("wires QuasiPuzzlerClient PlayCabinet controls directly to QUASI_PUZZLER_CONTROLS", () => {
    render(React.createElement(QuasiPuzzlerClient));
    const props = cabinetProps.current;
    expect(props).not.toBeNull();
    expect(props?.controls).toEqual([...QUASI_PUZZLER_CONTROLS]);

    const clientSource = fs.readFileSync(
      path.join(process.cwd(), "components/arcade/QuasiPuzzlerClient.tsx"),
      "utf8"
    );
    expect(clientSource).toContain("QUASI_PUZZLER_CONTROLS");
  });

  it("gates keyboard and screen-reader undo/redo on solved levels in normal runs", () => {
    const { container } = render(React.createElement(QuasiPerfectPuzzler));
    const section = container.querySelector("section");
    expect(section).toBeTruthy();

    // Solve Level 1 via the screen-reader rfl button
    fireEvent.click(
      screen.getByRole("button", {
        name: /Apply Tactic: rfl to the goal/i,
      })
    );
    expect(screen.getByText(/AST GOAL DISCHARGED · SIMULATED/i)).toBeTruthy();
    expect(screen.getByText(/Steps Applied:\s*1/i)).toBeTruthy();

    const srUndo = screen.getByRole("button", {
      name: /Undo Tactic Step/i,
    }) as HTMLButtonElement;
    const srRedo = screen.getByRole("button", {
      name: /Redo Tactic Step/i,
    }) as HTMLButtonElement;
    expect(srUndo.disabled).toBe(true);
    expect(srRedo.disabled).toBe(true);

    // Ctrl+Z and Cmd+Z must not undo a solved level outside tutorial mode
    fireEvent.keyDown(section!, { code: "KeyZ", key: "z", ctrlKey: true });
    fireEvent.keyDown(section!, { code: "KeyZ", key: "z", metaKey: true });
    expect(screen.getByText(/Steps Applied:\s*1/i)).toBeTruthy();
    expect(screen.getByText(/AST GOAL DISCHARGED · SIMULATED/i)).toBeTruthy();
  });

  it("allows keyboard undo and redo of a solved level during the guided tutorial", () => {
    const signal = vi.fn();
    const { container } = render(
      React.createElement(
        CabinetTutorialContext.Provider,
        {
          value: {
            active: true,
            stepId: "undo",
            signal,
            available: true,
          },
        },
        React.createElement(QuasiPerfectPuzzler)
      )
    );
    const section = container.querySelector("section");
    expect(section).toBeTruthy();

    // Solve Level 1 inside the tutorial
    fireEvent.click(
      screen.getByRole("button", {
        name: /Apply Tactic: rfl to the goal/i,
      })
    );
    expect(screen.getByText(/Steps Applied:\s*1/i)).toBeTruthy();

    const srUndo = screen.getByRole("button", {
      name: /Undo Tactic Step/i,
    }) as HTMLButtonElement;
    const srRedo = screen.getByRole("button", {
      name: /Redo Tactic Step/i,
    }) as HTMLButtonElement;
    expect(srUndo.disabled).toBe(false);
    expect(srRedo.disabled).toBe(true);

    // Ctrl+Z is allowed in tutorial mode and signals the tutorial
    fireEvent.keyDown(section!, { code: "KeyZ", key: "z", ctrlKey: true });
    expect(screen.getByText(/Steps Applied:\s*0/i)).toBeTruthy();
    expect(signal).toHaveBeenCalledWith(QUASI_TUTORIAL_SIGNALS.undo);
    expect(srRedo.disabled).toBe(false);

    // Ctrl+Shift+Z redoes back into the solved state and disables redo again
    fireEvent.keyDown(section!, {
      code: "KeyZ",
      key: "Z",
      ctrlKey: true,
      shiftKey: true,
    });
    expect(screen.getByText(/Steps Applied:\s*1/i)).toBeTruthy();
    expect(srUndo.disabled).toBe(false);
    expect(srRedo.disabled).toBe(true);
  });
});
