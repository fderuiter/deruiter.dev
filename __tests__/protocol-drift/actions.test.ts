// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { actionKeyCodes, findActionConflicts } from "@/lib/arcade";
import {
  PROTOCOL_DRIFT_ACTIONS,
  PROTOCOL_DRIFT_RESERVED_KEYS,
  resolveProtocolDriftAction,
} from "@/components/protocol-drift/actions";

function keyEvent(
  key: string,
  target: HTMLElement | null = document.body,
  overrides: Partial<{
    code: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
  }> = {}
) {
  return {
    key,
    code: overrides.code ?? "",
    ctrlKey: overrides.ctrlKey ?? false,
    metaKey: overrides.metaKey ?? false,
    altKey: overrides.altKey ?? false,
    target: target as EventTarget,
  };
}

describe("Protocol Drift semantic action map (#3171)", () => {
  it("defines Space, N, S, I, and Escape with zero binding conflicts", () => {
    expect(findActionConflicts(PROTOCOL_DRIFT_ACTIONS)).toEqual([]);
    expect(PROTOCOL_DRIFT_ACTIONS.names).toEqual([
      "toggle-pause",
      "step",
      "skip",
      "inspect",
      "cancel",
    ]);
  });

  it("declares reserved keys without binding any of them", () => {
    const boundCodes = new Set(
      PROTOCOL_DRIFT_ACTIONS.names.flatMap((name) =>
        actionKeyCodes(PROTOCOL_DRIFT_ACTIONS.actions[name])
      )
    );
    expect(PROTOCOL_DRIFT_RESERVED_KEYS).toEqual([
      "Enter",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "KeyW",
      "Tab",
      "Delete",
      "KeyF",
      "Digit1",
      "Digit2",
      "Digit5",
    ]);
    for (const reserved of PROTOCOL_DRIFT_RESERVED_KEYS) {
      expect(boundCodes.has(reserved)).toBe(false);
    }
  });

  it("resolves active shortcuts and ignores modifiers or BRIEF state", () => {
    expect(resolveProtocolDriftAction(keyEvent(" "), "PAUSED")).toBe(
      "toggle-pause"
    );
    expect(resolveProtocolDriftAction(keyEvent("n"), "PAUSED")).toBe("step");
    expect(resolveProtocolDriftAction(keyEvent("S"), "PAUSED")).toBe("skip");
    expect(resolveProtocolDriftAction(keyEvent("i"), "PAUSED")).toBe("inspect");
    expect(resolveProtocolDriftAction(keyEvent("Escape"), "BRIEF")).toBe(
      "cancel"
    );

    expect(resolveProtocolDriftAction(keyEvent(" "), "BRIEF")).toBeNull();
    expect(
      resolveProtocolDriftAction(
        keyEvent("n", document.body, { ctrlKey: true }),
        "PAUSED"
      )
    ).toBeNull();
  });

  it("preserves text-field, dialog, interactive control, and clock-group exclusions", () => {
    const input = document.createElement("input");
    expect(
      resolveProtocolDriftAction(keyEvent("n", input), "PAUSED")
    ).toBeNull();
    expect(
      resolveProtocolDriftAction(keyEvent(" ", input), "PAUSED")
    ).toBeNull();

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const dialogBtn = document.createElement("button");
    dialog.appendChild(dialogBtn);
    expect(
      resolveProtocolDriftAction(keyEvent("Escape", dialogBtn), "PAUSED")
    ).toBeNull();
    expect(
      resolveProtocolDriftAction(keyEvent("n", dialogBtn), "PAUSED")
    ).toBeNull();

    const regularBtn = document.createElement("button");
    expect(
      resolveProtocolDriftAction(keyEvent(" ", regularBtn), "PAUSED")
    ).toBeNull();
    expect(
      resolveProtocolDriftAction(keyEvent("n", regularBtn), "PAUSED")
    ).toBe("step");

    const clockGroup = document.createElement("div");
    clockGroup.setAttribute("role", "group");
    clockGroup.setAttribute("aria-label", "Clock");
    const speedBtn = document.createElement("button");
    clockGroup.appendChild(speedBtn);
    expect(resolveProtocolDriftAction(keyEvent(" ", speedBtn), "PAUSED")).toBe(
      "toggle-pause"
    );
  });
});
