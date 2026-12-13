// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  ActionInputController,
  actionKeyCodes,
  findActionConflicts,
  type ActionInput,
  type ActionName,
} from "@/lib/arcade";
import {
  MONKEY_C_ACTIONS,
  MONKEY_C_CONTROLS,
  type MonkeyCInputContext,
} from "@/components/garmin-watch/actions";

type MonkeyCActionName = ActionName<typeof MONKEY_C_ACTIONS>;

function dispatchKeyDown(
  controller: ActionInputController<MonkeyCActionName>,
  target: EventTarget,
  init: KeyboardEventInit
) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  Object.defineProperty(event, "target", { value: target });
  controller.handleKeyDown(event);
  return event;
}

function dispatchKeyUp(
  controller: ActionInputController<MonkeyCActionName>,
  target: EventTarget,
  init: KeyboardEventInit
) {
  const event = new KeyboardEvent("keyup", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  Object.defineProperty(event, "target", { value: target });
  controller.handleKeyUp(event);
  return event;
}

describe("MONKEY_C_ACTIONS (#3444)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("has zero key or cabinet conflicts and leaves KeyF unbound", () => {
    expect(findActionConflicts(MONKEY_C_ACTIONS)).toEqual([]);

    const allCodes = MONKEY_C_ACTIONS.names.flatMap((name) =>
      actionKeyCodes(MONKEY_C_ACTIONS.actions[name])
    );
    expect(allCodes).not.toContain("KeyF");
    expect(MONKEY_C_ACTIONS.actions.escape.yieldsToCabinet).toBe(true);
    expect(MONKEY_C_ACTIONS.actions["plan-back"].yieldsToCabinet).toBe(true);
  });

  it("generates PlayCabinet controls from the action map", () => {
    expect(MONKEY_C_CONTROLS).toEqual([
      { key: "Enter / P / Esc", action: "Start / Pause" },
      { key: "↑ / Space", action: "Jump (hold = higher)" },
      { key: "→ / ←", action: "Sprint / Jog" },
      { key: "X", action: "Heat Bolt / Cape Spin" },
      { key: "↓", action: "Enter a Water Station / Slam" },
      { key: "Backspace / G", action: "Force GC / Restart Race" },
      { key: "L", action: "Backlight" },
      { key: "W", action: "Wipe Fog (Dev Mode)" },
    ]);
  });

  it("isolates run and plan contexts in ActionInputController", () => {
    let context: MonkeyCInputContext = "run";
    const received: ActionInput<MonkeyCActionName>[] = [];
    const watch = document.createElement("div");
    watch.tabIndex = 0;
    document.body.appendChild(watch);

    const controller = new ActionInputController(
      MONKEY_C_ACTIONS,
      (input) => received.push(input),
      {
        getContext: () => context,
        accepts: (event) =>
          event.target instanceof Node && watch.contains(event.target),
      }
    );

    // Run context: ArrowUp holds jump, KeyX fires action, KeyL toggles backlight.
    dispatchKeyDown(controller, watch, { code: "ArrowUp", key: "ArrowUp" });
    dispatchKeyUp(controller, watch, { code: "ArrowUp", key: "ArrowUp" });
    dispatchKeyDown(controller, watch, { code: "KeyX", key: "x" });
    dispatchKeyDown(controller, watch, { code: "KeyL", key: "l" });

    expect(received.map((item) => [item.action, item.phase])).toEqual([
      ["jump", "down"],
      ["jump", "up"],
      ["action", "down"],
      ["backlight", "down"],
    ]);

    // Switch to plan context: same keys route to plan-* actions; run-only keys stay silent.
    received.length = 0;
    context = "plan";

    dispatchKeyDown(controller, watch, { code: "ArrowUp", key: "ArrowUp" });
    dispatchKeyDown(controller, watch, { code: "ArrowDown", key: "ArrowDown" });
    dispatchKeyDown(controller, watch, { code: "KeyX", key: "x" });
    dispatchKeyDown(controller, watch, { code: "Space", key: " " });
    dispatchKeyDown(controller, watch, { code: "Escape", key: "Escape" });
    dispatchKeyDown(controller, watch, { code: "KeyL", key: "l" });
    dispatchKeyDown(controller, watch, { code: "KeyW", key: "w" });

    expect(received.map((item) => [item.action, item.phase])).toEqual([
      ["plan-up", "down"],
      ["plan-down", "down"],
      ["plan-bag", "down"],
      ["plan-select", "down"],
      ["plan-back", "down"],
    ]);
  });

  it("emits down and up phases for sprint and jog holds in run context", () => {
    const received: ActionInput<MonkeyCActionName>[] = [];
    const watch = document.createElement("div");
    watch.tabIndex = 0;
    document.body.appendChild(watch);

    const controller = new ActionInputController(
      MONKEY_C_ACTIONS,
      (input) => received.push(input),
      {
        getContext: (): MonkeyCInputContext => "run",
        accepts: (event) =>
          event.target instanceof Node && watch.contains(event.target),
      }
    );

    dispatchKeyDown(controller, watch, {
      code: "ArrowRight",
      key: "ArrowRight",
    });
    dispatchKeyUp(controller, watch, { code: "ArrowRight", key: "ArrowRight" });
    dispatchKeyDown(controller, watch, { code: "ArrowLeft", key: "ArrowLeft" });
    dispatchKeyUp(controller, watch, { code: "ArrowLeft", key: "ArrowLeft" });

    expect(received.map((item) => [item.action, item.phase])).toEqual([
      ["sprint", "down"],
      ["sprint", "up"],
      ["jog", "down"],
      ["jog", "up"],
    ]);
  });
});
