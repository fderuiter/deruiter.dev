/* eslint-disable @typescript-eslint/no-explicit-any */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const { mockTriggerHaptic } = vi.hoisted(() => ({
  mockTriggerHaptic: vi.fn(),
}));

vi.mock("@/lib/haptics", () => ({
  triggerHaptic: mockTriggerHaptic,
}));

import {
  VirtualGamepad,
  VirtualDPad,
} from "@/components/arcade/VirtualGamepad";

describe("VirtualGamepad & VirtualDPad Component Suite", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    // Ensure clean non-touch environment by default
    delete (window as any).ontouchstart;

    Object.defineProperty(navigator, "maxTouchPoints", {
      value: 0,
      writable: true,
      configurable: true,
    });

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockTriggerHaptic.mockClear();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    if (container.parentNode) {
      container.parentNode.removeChild(container);
    }
    vi.restoreAllMocks();
  });

  it("1. renders VirtualGamepad with forceVisible=true and matches direction triggers", async () => {
    const onDirectionPress = vi.fn();
    const onDirectionRelease = vi.fn();
    const onActionAPress = vi.fn();
    const onActionARelease = vi.fn();
    const onActionBPress = vi.fn();
    const onActionBRelease = vi.fn();

    await act(async () => {
      root.render(
        <VirtualGamepad
          forceVisible={true}
          onDirectionPress={onDirectionPress}
          onDirectionRelease={onDirectionRelease}
          onActionAPress={onActionAPress}
          onActionARelease={onActionARelease}
          onActionBPress={onActionBPress}
          onActionBRelease={onActionBRelease}
        />
      );
    });

    // Find Up D-Pad button
    const upBtn = container.querySelector('button[aria-label="Move Up"]');
    expect(upBtn).not.toBeNull();

    // Trigger pointer down and pointer up
    await act(async () => {
      upBtn?.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, cancelable: true })
      );
    });
    expect(onDirectionPress).toHaveBeenCalledWith("up");

    await act(async () => {
      upBtn?.dispatchEvent(
        new PointerEvent("pointerup", { bubbles: true, cancelable: true })
      );
    });
    expect(onDirectionRelease).toHaveBeenCalledWith("up");

    // Trigger Action A (Attack)
    const actionABtn = container.querySelector('button[aria-label="Attack"]');
    expect(actionABtn).not.toBeNull();

    await act(async () => {
      actionABtn?.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, cancelable: true })
      );
    });
    expect(onActionAPress).toHaveBeenCalled();

    await act(async () => {
      actionABtn?.dispatchEvent(
        new PointerEvent("pointerup", { bubbles: true, cancelable: true })
      );
    });
    expect(onActionARelease).toHaveBeenCalled();
  });

  it("2. releases direction on pointerleave or pointercancel", async () => {
    const onDirectionPress = vi.fn();
    const onDirectionRelease = vi.fn();

    await act(async () => {
      root.render(
        <VirtualDPad
          onDirectionPress={onDirectionPress}
          onDirectionRelease={onDirectionRelease}
        />
      );
    });

    const downBtn = container.querySelector('button[aria-label="Move Down"]');
    expect(downBtn).not.toBeNull();

    await act(async () => {
      downBtn?.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, cancelable: true })
      );
    });
    expect(onDirectionPress).toHaveBeenCalledWith("down");

    // Simulate pointer cancellation (e.g. system gesture interrupt or finger moving off screen)
    await act(async () => {
      downBtn?.dispatchEvent(
        new PointerEvent("pointercancel", { bubbles: true, cancelable: true })
      );
    });
    expect(onDirectionRelease).toHaveBeenCalledWith("down");
  });

  it("3. handles weapon switcher clicks and calls onWeaponSelect", async () => {
    const onWeaponSelect = vi.fn();
    const weaponLabels = ["Blaster", "Plasma", "EMP"];

    await act(async () => {
      root.render(
        <VirtualGamepad
          forceVisible={true}
          selectedWeapon={0}
          weaponLabels={weaponLabels}
          onWeaponSelect={onWeaponSelect}
        />
      );
    });

    const plasmaBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.includes("2: Plasma")
    );
    expect(plasmaBtn).toBeDefined();

    await act(async () => {
      plasmaBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onWeaponSelect).toHaveBeenCalledWith(1);
  });

  it("4. hides VirtualGamepad on non-touch desktop devices when forceVisible is false", async () => {
    await act(async () => {
      root.render(<VirtualGamepad forceVisible={false} />);
    });

    // On standard JSDOM desktop without touch, component returns null
    expect(container.children.length).toBe(0);
  });

  it("5. fires press and 15ms haptic once per interaction even when touchstart, mousedown, and pointerdown all dispatch", async () => {
    const onDirectionPress = vi.fn();
    const onDirectionRelease = vi.fn();
    const onActionAPress = vi.fn();
    const onActionARelease = vi.fn();
    const onActionBPress = vi.fn();
    const onActionBRelease = vi.fn();

    await act(async () => {
      root.render(
        <VirtualGamepad
          forceVisible={true}
          onDirectionPress={onDirectionPress}
          onDirectionRelease={onDirectionRelease}
          onActionAPress={onActionAPress}
          onActionARelease={onActionARelease}
          onActionBPress={onActionBPress}
          onActionBRelease={onActionBRelease}
        />
      );
    });

    const leftBtn = container.querySelector('button[aria-label="Move Left"]');
    const attackBtn = container.querySelector('button[aria-label="Attack"]');
    const potionBtn = container.querySelector('button[aria-label="Potion"]');
    expect(leftBtn).not.toBeNull();
    expect(attackBtn).not.toBeNull();
    expect(potionBtn).not.toBeNull();

    // Simulate browser sequence: pointerdown + touchstart + mousedown
    await act(async () => {
      leftBtn?.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: "touch",
        })
      );
      leftBtn?.dispatchEvent(
        new Event("touchstart", { bubbles: true, cancelable: true })
      );
      leftBtn?.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true })
      );
    });
    expect(onDirectionPress).toHaveBeenCalledTimes(1);
    expect(onDirectionPress).toHaveBeenCalledWith("left");
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(1);
    expect(mockTriggerHaptic).toHaveBeenLastCalledWith(15);

    await act(async () => {
      attackBtn?.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 2,
          pointerType: "touch",
        })
      );
      attackBtn?.dispatchEvent(
        new Event("touchstart", { bubbles: true, cancelable: true })
      );
      attackBtn?.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true })
      );
    });
    expect(onActionAPress).toHaveBeenCalledTimes(1);
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(2);
    expect(mockTriggerHaptic).toHaveBeenLastCalledWith(15);

    await act(async () => {
      potionBtn?.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 3,
          pointerType: "touch",
        })
      );
      potionBtn?.dispatchEvent(
        new Event("touchstart", { bubbles: true, cancelable: true })
      );
      potionBtn?.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true })
      );
    });
    expect(onActionBPress).toHaveBeenCalledTimes(1);
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(3);
    expect(mockTriggerHaptic).toHaveBeenLastCalledWith(15);
  });

  it("6. captures pointers and releases on pointercancel, lostpointercapture, blur, and unmount for D-pad and Action A/B without ghost haptics", async () => {
    const onDirectionPress = vi.fn();
    const onDirectionRelease = vi.fn();
    const onActionAPress = vi.fn();
    const onActionARelease = vi.fn();
    const onActionBPress = vi.fn();
    const onActionBRelease = vi.fn();

    await act(async () => {
      root.render(
        <VirtualGamepad
          forceVisible={true}
          onDirectionPress={onDirectionPress}
          onDirectionRelease={onDirectionRelease}
          onActionAPress={onActionAPress}
          onActionARelease={onActionARelease}
          onActionBPress={onActionBPress}
          onActionBRelease={onActionBRelease}
        />
      );
    });

    const rightBtn = container.querySelector(
      'button[aria-label="Move Right"]'
    ) as HTMLButtonElement;
    const attackBtn = container.querySelector(
      'button[aria-label="Attack"]'
    ) as HTMLButtonElement;
    const potionBtn = container.querySelector(
      'button[aria-label="Potion"]'
    ) as HTMLButtonElement;

    for (const btn of [rightBtn, attackBtn, potionBtn]) {
      btn.setPointerCapture = vi.fn();
      btn.releasePointerCapture = vi.fn();
      btn.hasPointerCapture = vi.fn().mockReturnValue(true);
    }

    // Action A: pointercancel
    await act(async () => {
      attackBtn.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 10,
          pointerType: "touch",
        })
      );
    });
    expect(attackBtn.setPointerCapture).toHaveBeenCalledWith(10);
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(1);

    await act(async () => {
      attackBtn.dispatchEvent(
        new PointerEvent("pointercancel", {
          bubbles: true,
          cancelable: true,
          pointerId: 10,
          pointerType: "touch",
        })
      );
    });
    expect(attackBtn.releasePointerCapture).toHaveBeenCalledWith(10);
    expect(onActionARelease).toHaveBeenCalledTimes(1);
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(1);

    // Action B: lostpointercapture
    await act(async () => {
      potionBtn.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 11,
          pointerType: "touch",
        })
      );
    });
    expect(potionBtn.setPointerCapture).toHaveBeenCalledWith(11);
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(2);

    await act(async () => {
      potionBtn.dispatchEvent(
        new PointerEvent("lostpointercapture", {
          bubbles: true,
          pointerId: 11,
        })
      );
    });
    expect(onActionBRelease).toHaveBeenCalledTimes(1);
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(2);

    // D-Pad: blur release
    await act(async () => {
      rightBtn.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 12,
          pointerType: "touch",
        })
      );
    });
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(3);

    await act(async () => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(onDirectionRelease).toHaveBeenCalledWith("right");
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(3);

    // Action A & B: unmount while held
    await act(async () => {
      attackBtn.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 13,
          pointerType: "touch",
        })
      );
      potionBtn.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 14,
          pointerType: "touch",
        })
      );
    });
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(5);

    act(() => {
      root.unmount();
    });
    expect(attackBtn.releasePointerCapture).toHaveBeenCalledWith(13);
    expect(potionBtn.releasePointerCapture).toHaveBeenCalledWith(14);
    expect(onActionARelease).toHaveBeenCalledTimes(2);
    expect(onActionBRelease).toHaveBeenCalledTimes(2);
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(5);

    // Recreate root so afterEach unmount is a clean no-op
    root = createRoot(container);
  });
});
