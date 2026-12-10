import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
} from "@testing-library/react";
import { DirectionalControlPad } from "@/components/ui/DirectionalControlPad";
import { KeyboardRegion } from "@/components/ui/KeyboardRegion";
import { MoveTransferMenu } from "@/components/ui/MoveTransferMenu";
import { useDirectionalKeyboard } from "@/hooks/useDirectionalKeyboard";
import {
  A11yProvider,
  LiveAnnouncer,
} from "@/components/providers/A11yProvider";

afterEach(() => {
  cleanup();
});

function KeyboardHarness({
  onStep,
  onReset,
  onPrimaryAction,
  step = 10,
  shiftMultiplier = 3,
}: {
  onStep: (dx: number, dy: number) => string | void;
  onReset?: () => string | void;
  onPrimaryAction?: () => string | void;
  step?: number;
  shiftMultiplier?: number;
}) {
  const { onKeyDown } = useDirectionalKeyboard({
    step,
    shiftMultiplier,
    onStep,
    onReset,
    onPrimaryAction,
  });

  return (
    <KeyboardRegion
      data-testid="keyboard-surface"
      role="region"
      aria-label="Test surface"
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <input aria-label="Formula input" type="text" />
      <button type="button">Child Action</button>
    </KeyboardRegion>
  );
}

describe("DirectionalControlPad", () => {
  it("renders four native buttons and optional center action with coarse targets and focus rings", () => {
    const onUp = vi.fn();
    const onDown = vi.fn();
    const onLeft = vi.fn();
    const onRight = vi.fn();
    const onReset = vi.fn();
    const parentClick = vi.fn();

    render(
      <div onClick={parentClick} role="presentation">
        <DirectionalControlPad
          label="Canvas pan pad"
          upLabel="Pan up"
          downLabel="Pan down"
          leftLabel="Pan left"
          rightLabel="Pan right"
          onUp={onUp}
          onDown={onDown}
          onLeft={onLeft}
          onRight={onRight}
          centerAction={{
            label: "Reset view",
            onClick: onReset,
          }}
        />
      </div>
    );

    const group = screen.getByRole("group", { name: "Canvas pan pad" });
    expect(group).toBeDefined();

    const up = screen.getByRole("button", { name: "Pan up" });
    const down = screen.getByRole("button", { name: "Pan down" });
    const left = screen.getByRole("button", { name: "Pan left" });
    const right = screen.getByRole("button", { name: "Pan right" });
    const center = screen.getByRole("button", { name: "Reset view" });

    for (const btn of [up, down, left, right, center]) {
      expect(btn.getAttribute("type")).toBe("button");
      expect(btn.className).toContain("pointer-coarse:min-h-11");
      expect(btn.className).toContain("pointer-coarse:min-w-11");
      expect(btn.className).toContain("focus-visible:ring-2");
    }

    fireEvent.click(up);
    fireEvent.click(down);
    fireEvent.click(left);
    fireEvent.click(right);
    fireEvent.click(center);

    expect(onUp).toHaveBeenCalledTimes(1);
    expect(onDown).toHaveBeenCalledTimes(1);
    expect(onLeft).toHaveBeenCalledTimes(1);
    expect(onRight).toHaveBeenCalledTimes(1);
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(parentClick).not.toHaveBeenCalled();
  });
});

describe("useDirectionalKeyboard", () => {
  it("handles arrows, Shift multiplier, Home/0 reset, Enter/Space primary, and announces politely", () => {
    const announcer = new LiveAnnouncer();
    const announceSpy = vi.spyOn(announcer, "announce");
    const onStep = vi.fn((dx: number, dy: number) => `Stepped ${dx}, ${dy}`);
    const onReset = vi.fn(() => "Reset complete");
    const onPrimaryAction = vi.fn(() => "Primary triggered");

    render(
      <A11yProvider announcer={announcer}>
        <KeyboardHarness
          onStep={onStep}
          onReset={onReset}
          onPrimaryAction={onPrimaryAction}
        />
      </A11yProvider>
    );

    const surface = screen.getByTestId("keyboard-surface");
    fireEvent.keyDown(surface, { key: "ArrowRight" });
    expect(onStep).toHaveBeenLastCalledWith(10, 0, expect.anything());
    expect(announceSpy).toHaveBeenLastCalledWith("Stepped 10, 0", "polite");

    fireEvent.keyDown(surface, { key: "ArrowUp", shiftKey: true });
    expect(onStep).toHaveBeenLastCalledWith(0, -30, expect.anything());

    fireEvent.keyDown(surface, { key: "Home" });
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(announceSpy).toHaveBeenLastCalledWith("Reset complete", "polite");

    fireEvent.keyDown(surface, { key: "0" });
    expect(onReset).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(surface, { key: "Enter" });
    expect(onPrimaryAction).toHaveBeenCalledTimes(1);
    expect(announceSpy).toHaveBeenLastCalledWith("Primary triggered", "polite");

    // Ignores events inside text inputs
    onStep.mockClear();
    const input = screen.getByLabelText("Formula input");
    fireEvent.keyDown(input, { key: "ArrowLeft" });
    expect(onStep).not.toHaveBeenCalled();

    // Ignores Enter/Space on descendant native button
    onPrimaryAction.mockClear();
    const childButton = screen.getByRole("button", { name: "Child Action" });
    fireEvent.keyDown(childButton, { key: "Enter" });
    expect(onPrimaryAction).not.toHaveBeenCalled();
  });

  it("consumes repeated Enter and Space keydowns without re-invoking onPrimaryAction while preserving arrow key repeat", () => {
    const announcer = new LiveAnnouncer();
    const onStep = vi.fn();
    const onPrimaryAction = vi.fn(() => "Primary triggered");

    render(
      <A11yProvider announcer={announcer}>
        <KeyboardHarness onStep={onStep} onPrimaryAction={onPrimaryAction} />
      </A11yProvider>
    );

    const surface = screen.getByTestId("keyboard-surface");

    // Initial Enter triggers once; repeated Enter events are consumed without re-invoking
    const initialEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      repeat: false,
    });
    surface.dispatchEvent(initialEnter);
    expect(initialEnter.defaultPrevented).toBe(true);
    expect(onPrimaryAction).toHaveBeenCalledTimes(1);

    const repeatedEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      repeat: true,
    });
    surface.dispatchEvent(repeatedEnter);
    expect(repeatedEnter.defaultPrevented).toBe(true);
    expect(onPrimaryAction).toHaveBeenCalledTimes(1);

    // Second deliberate Enter triggers again
    const secondEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      repeat: false,
    });
    surface.dispatchEvent(secondEnter);
    expect(onPrimaryAction).toHaveBeenCalledTimes(2);

    // Initial Space triggers once; repeated Space events are consumed without re-invoking
    const initialSpace = new KeyboardEvent("keydown", {
      key: " ",
      bubbles: true,
      cancelable: true,
      repeat: false,
    });
    surface.dispatchEvent(initialSpace);
    expect(initialSpace.defaultPrevented).toBe(true);
    expect(onPrimaryAction).toHaveBeenCalledTimes(3);

    const repeatedSpace = new KeyboardEvent("keydown", {
      key: " ",
      bubbles: true,
      cancelable: true,
      repeat: true,
    });
    surface.dispatchEvent(repeatedSpace);
    expect(repeatedSpace.defaultPrevented).toBe(true);
    expect(onPrimaryAction).toHaveBeenCalledTimes(3);

    // Directional movement preserves key repeat
    fireEvent.keyDown(surface, { key: "ArrowRight", repeat: false });
    fireEvent.keyDown(surface, { key: "ArrowRight", repeat: true });
    expect(onStep).toHaveBeenCalledTimes(2);
  });
});

describe("MoveTransferMenu", () => {
  it("supports single-click selection, arrow navigation, Escape close, and focus restoration", () => {
    vi.useFakeTimers();
    try {
      const onSelect = vi.fn();
      render(
        <MoveTransferMenu
          triggerLabel="Move to Section"
          menuLabel="Target sections"
          items={[
            { id: "sec-a", label: "Demographics", group: "Sections" },
            { id: "sec-b", label: "Vital Signs", group: "Sections" },
          ]}
          onSelect={onSelect}
        />
      );

      const trigger = screen.getByRole("button", { name: "Move to Section" });
      expect(trigger.getAttribute("aria-expanded")).toBe("false");

      // Open via ArrowDown on trigger
      fireEvent.keyDown(trigger, { key: "ArrowDown" });
      act(() => {
        vi.runAllTimers();
      });

      const menu = screen.getByRole("menu", { name: "Target sections" });
      expect(menu).toBeDefined();
      const firstItem = screen.getByRole("menuitem", { name: "Demographics" });
      const secondItem = screen.getByRole("menuitem", { name: "Vital Signs" });
      expect(document.activeElement).toBe(firstItem);

      // Navigate with ArrowDown
      fireEvent.keyDown(menu, { key: "ArrowDown" });
      expect(document.activeElement).toBe(secondItem);

      // Close on Escape and restore focus to trigger
      fireEvent.keyDown(menu, { key: "Escape" });
      act(() => {
        vi.runAllTimers();
      });
      expect(screen.queryByRole("menu")).toBeNull();
      expect(document.activeElement).toBe(trigger);

      // Open via click and select an item
      fireEvent.click(trigger);
      fireEvent.click(screen.getByRole("menuitem", { name: "Vital Signs" }));
      expect(onSelect).toHaveBeenCalledWith("sec-b");
      expect(screen.queryByRole("menu")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
