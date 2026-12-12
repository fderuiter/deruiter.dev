import { describe, it, expect, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import {
  actionKeyCodes,
  findActionConflicts,
  touchActionInput,
} from "@/lib/arcade";
import {
  LASER_LOON_ACTIONS,
  LASER_LOON_CONTROLS,
  nextLaserType,
} from "@/components/laser-loon/actions";
import { useLaserLoonSession } from "@/components/laser-loon/useLaserLoonSession";

afterEach(cleanup);

const DESKTOP = {
  touch: false,
  touchHint: false,
  prefersReducedMotion: false,
  initialScreenShake: true,
};

describe("LASER_LOON_ACTIONS (#3445)", () => {
  it("has zero key or cabinet conflicts and leaves KeyF unbound", () => {
    expect(findActionConflicts(LASER_LOON_ACTIONS)).toEqual([]);

    const allCodes = LASER_LOON_ACTIONS.names.flatMap((name) =>
      actionKeyCodes(LASER_LOON_ACTIONS.actions[name])
    );
    expect(allCodes).not.toContain("KeyF");
    expect(LASER_LOON_ACTIONS.actions["escape-pause"].yieldsToCabinet).toBe(
      true
    );
    expect(LASER_LOON_ACTIONS.actions.fire.onControls).toBeUndefined();
    expect(actionKeyCodes(LASER_LOON_ACTIONS.actions.tremolo)).toEqual([
      "KeyU",
    ]);
    expect(actionKeyCodes(LASER_LOON_ACTIONS.actions.tremolo)).not.toContain(
      "Space"
    );
  });

  it("generates PlayCabinet control rows from the action map", () => {
    expect(LASER_LOON_CONTROLS).toEqual([
      { key: "WASD / Arrows", action: "Glide Loon" },
      { key: "Click / Space", action: "Aim & Shoot" },
      { key: "1 - 4 / Q", action: "Optic Arsenal" },
      { key: "U", action: "Loon Tremolo" },
      { key: "P / Esc", action: "Pause Game" },
      { key: "M", action: "Flag Museum" },
    ]);
  });

  it("cycles through all four optics in order with nextLaserType", () => {
    expect(nextLaserType("ruby-laser")).toBe("cyan-pulse");
    expect(nextLaserType("cyan-pulse")).toBe("aurora-wave");
    expect(nextLaserType("aurora-wave")).toBe("ice-cannon");
    expect(nextLaserType("ice-cannon")).toBe("ruby-laser");
  });

  it("cycles all four optics on KeyQ via useActionInput inside containerRef", () => {
    const container = document.createElement("div");
    container.tabIndex = 0;
    document.body.appendChild(container);

    try {
      const { result } = renderHook(() => useLaserLoonSession(DESKTOP));
      result.current.containerRef.current = container;
      container.focus();

      expect(result.current.laserType).toBe("ruby-laser");

      const pressQ = () => {
        act(() => {
          window.dispatchEvent(
            new KeyboardEvent("keydown", {
              code: "KeyQ",
              key: "q",
              bubbles: true,
              cancelable: true,
            })
          );
        });
      };

      pressQ();
      expect(result.current.laserType).toBe("cyan-pulse");

      pressQ();
      expect(result.current.laserType).toBe("aurora-wave");

      pressQ();
      expect(result.current.laserType).toBe("ice-cannon");

      pressQ();
      expect(result.current.laserType).toBe("ruby-laser");
    } finally {
      container.remove();
    }
  });

  it("handles keyboard and touch fire inputs while preserving the touch guard and button focus safety", () => {
    const container = document.createElement("div");
    container.tabIndex = 0;
    const button = document.createElement("button");
    container.appendChild(button);
    document.body.appendChild(container);

    try {
      const { result } = renderHook(() => useLaserLoonSession(DESKTOP));
      result.current.containerRef.current = container;

      // Touch fire is ignored while idle in campaign mode.
      act(() => {
        result.current.handleAction(touchActionInput("fire", "down"));
      });
      expect(result.current.gameState).toBe("idle");
      expect(result.current.isFiringRef.current).toBe(false);

      // Space on a focused button inside the container does not start or fire.
      button.focus();
      act(() => {
        button.dispatchEvent(
          new KeyboardEvent("keydown", {
            code: "Space",
            key: " ",
            bubbles: true,
            cancelable: true,
          })
        );
      });
      expect(result.current.gameState).toBe("idle");
      expect(result.current.isFiringRef.current).toBe(false);

      // Start an act and test keyboard fire down/up.
      act(() => result.current.startAct(1));
      expect(result.current.gameState).toBe("playing");

      container.focus();
      act(() => {
        container.dispatchEvent(
          new KeyboardEvent("keydown", {
            code: "Space",
            key: " ",
            bubbles: true,
            cancelable: true,
          })
        );
      });
      expect(result.current.isFiringRef.current).toBe(true);

      act(() => {
        container.dispatchEvent(
          new KeyboardEvent("keyup", {
            code: "Space",
            key: " ",
            bubbles: true,
          })
        );
      });
      expect(result.current.isFiringRef.current).toBe(false);

      // Touch fire works while playing and releases cleanly on up.
      act(() => {
        result.current.handleAction(touchActionInput("fire", "down"));
      });
      expect(result.current.isFiringRef.current).toBe(true);

      act(() => {
        result.current.handleAction(touchActionInput("fire", "up"));
      });
      expect(result.current.isFiringRef.current).toBe(false);
    } finally {
      container.remove();
    }
  });
});
