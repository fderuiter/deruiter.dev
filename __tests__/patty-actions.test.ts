import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  actionKeyCodes,
  controlsFromActions,
  findActionConflicts,
} from "@/lib/arcade";
import {
  PATTY_ACTIONS,
  getPattyTurnDirection,
  resolvePattyKeyAction,
} from "@/components/patty-drive-thru/actions";

const BASE_EVENT = {
  code: "",
  key: "",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
};

describe("Patty's Drive-Thru action map (#3448)", () => {
  it("declares turn keys, the pointer look action, and leaves KeyF unbound", () => {
    expect(actionKeyCodes(PATTY_ACTIONS.actions["turn-left"])).toEqual([
      "KeyA",
      "ArrowLeft",
    ]);
    expect(actionKeyCodes(PATTY_ACTIONS.actions["turn-right"])).toEqual([
      "KeyD",
      "ArrowRight",
    ]);
    expect(PATTY_ACTIONS.actions.look).toMatchObject({
      kind: "pointer",
      label: "Look around",
      group: "turn",
    });
    expect(PATTY_ACTIONS.actions["step-back"].yieldsToCabinet).toBe(true);

    const allCodes = PATTY_ACTIONS.names.flatMap((name) =>
      actionKeyCodes(PATTY_ACTIONS.actions[name])
    );
    expect(allCodes).not.toContain("KeyF");
  });

  it("generates all 10 PlayCabinet controls from PATTY_ACTIONS with zero conflicts", () => {
    expect(findActionConflicts(PATTY_ACTIONS)).toEqual([]);
    expect(controlsFromActions(PATTY_ACTIONS)).toEqual([
      { key: "A D or ← →", action: "Turn" },
      { key: "Enter or Tab", action: "Use the register" },
      { key: "W", action: "Wipe the counter" },
      { key: "1 - 6", action: "Pick an order" },
      { key: "B", action: "Bump the order" },
      { key: "R", action: "Re-enter a dropped drink" },
      { key: "C", action: "Flag a coworker for coffee" },
      { key: "Q / E", action: "Answer a dilemma" },
      { key: "P", action: "Pause" },
      { key: "Esc", action: "Step back from the register" },
    ]);
  });

  it("wires PattyDriveThruClient to controlsFromActions(PATTY_ACTIONS)", () => {
    const clientSource = fs.readFileSync(
      path.join(process.cwd(), "components/arcade/PattyDriveThruClient.tsx"),
      "utf8"
    );
    expect(clientSource).toContain(
      "controls={controlsFromActions(PATTY_ACTIONS)}"
    );
  });

  it("resolves keyboard bindings and ignores modifier shortcuts and shifted symbols", () => {
    expect(
      resolvePattyKeyAction({ ...BASE_EVENT, key: "a", code: "KeyA" })
    ).toEqual({ action: "turn-left", code: "KeyA" });
    expect(resolvePattyKeyAction({ ...BASE_EVENT, key: "ArrowRight" })).toEqual(
      { action: "turn-right", code: "ArrowRight" }
    );
    expect(resolvePattyKeyAction({ ...BASE_EVENT, key: "Enter" })).toEqual({
      action: "open-register",
      code: "Enter",
    });
    expect(resolvePattyKeyAction({ ...BASE_EVENT, key: "Tab" })).toEqual({
      action: "open-register",
      code: "Tab",
    });
    expect(resolvePattyKeyAction({ ...BASE_EVENT, key: "3" })).toEqual({
      action: "pick-order",
      code: "Digit3",
    });
    expect(resolvePattyKeyAction({ ...BASE_EVENT, key: "q" })).toEqual({
      action: "dilemma-first",
      code: "KeyQ",
    });
    expect(resolvePattyKeyAction({ ...BASE_EVENT, key: "E" })).toEqual({
      action: "dilemma-second",
      code: "KeyE",
    });
    expect(resolvePattyKeyAction({ ...BASE_EVENT, key: "Escape" })).toEqual({
      action: "step-back",
      code: "Escape",
    });
    expect(resolvePattyKeyAction({ ...BASE_EVENT, key: "Backspace" })).toEqual({
      action: "register-back",
      code: "Backspace",
    });
    expect(resolvePattyKeyAction({ ...BASE_EVENT, key: "Home" })).toEqual({
      action: "register-home",
      code: "Home",
    });

    // Modifiers and shifted digit symbols are ignored.
    expect(
      resolvePattyKeyAction({ ...BASE_EVENT, key: "r", ctrlKey: true })
    ).toBeNull();
    expect(
      resolvePattyKeyAction({ ...BASE_EVENT, key: "w", metaKey: true })
    ).toBeNull();
    expect(
      resolvePattyKeyAction({ ...BASE_EVENT, key: "ArrowLeft", altKey: true })
    ).toBeNull();
    expect(
      resolvePattyKeyAction({
        ...BASE_EVENT,
        code: "Digit1",
        key: "!",
        shiftKey: true,
      })
    ).toBeNull();
    expect(
      resolvePattyKeyAction({ ...BASE_EVENT, key: "f", code: "KeyF" })
    ).toBeNull();
  });

  it("computes horizontal turn direction from held key codes and touch tokens", () => {
    const touch = { left: "touch:left", right: "touch:right" };
    expect(getPattyTurnDirection(new Set(), touch)).toBe(0);
    expect(getPattyTurnDirection(new Set(["KeyA"]), touch)).toBe(1);
    expect(getPattyTurnDirection(new Set(["ArrowLeft"]), touch)).toBe(1);
    expect(getPattyTurnDirection(new Set(["KeyD"]), touch)).toBe(-1);
    expect(getPattyTurnDirection(new Set(["ArrowRight"]), touch)).toBe(-1);
    expect(getPattyTurnDirection(new Set([touch.left]), touch)).toBe(1);
    expect(getPattyTurnDirection(new Set([touch.right]), touch)).toBe(-1);
    expect(getPattyTurnDirection(new Set(["KeyA", "KeyD"]), touch)).toBe(0);
    expect(
      getPattyTurnDirection(new Set([touch.left, "ArrowRight"]), touch)
    ).toBe(0);
  });
});
