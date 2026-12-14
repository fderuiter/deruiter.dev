// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React, { useRef, useState } from "react";
import {
  act,
  render,
  screen,
  fireEvent,
  cleanup,
} from "@testing-library/react";
import {
  notifyNativePopoverDismissed,
  useDismissibleLayer,
} from "@/hooks/useDismissibleLayer";

afterEach(() => {
  cleanup();
});

function LayeredHarness({
  onOuterDismiss,
  onInnerDismiss,
}: {
  onOuterDismiss?: () => void;
  onInnerDismiss?: () => void;
}) {
  const [outerOpen, setOuterOpen] = useState(true);
  const [innerOpen, setInnerOpen] = useState(true);

  useDismissibleLayer({
    active: outerOpen,
    onDismiss: () => {
      setOuterOpen(false);
      onOuterDismiss?.();
    },
  });

  useDismissibleLayer({
    active: innerOpen,
    onDismiss: () => {
      setInnerOpen(false);
      onInnerDismiss?.();
    },
  });

  return (
    <div>
      {outerOpen && <div data-testid="outer">Outer</div>}
      {innerOpen && <div data-testid="inner">Inner</div>}
    </div>
  );
}

describe("useDismissibleLayer", () => {
  it("dismisses layers in LIFO order and stops immediate propagation on Escape", () => {
    const onOuter = vi.fn();
    const onInner = vi.fn();
    const siblingListener = vi.fn();

    render(
      <LayeredHarness onOuterDismiss={onOuter} onInnerDismiss={onInner} />
    );
    document.addEventListener("keydown", siblingListener);

    try {
      expect(screen.getByTestId("outer")).toBeTruthy();
      expect(screen.getByTestId("inner")).toBeTruthy();

      const firstEvent = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        document.dispatchEvent(firstEvent);
      });

      expect(firstEvent.defaultPrevented).toBe(true);
      expect(onInner).toHaveBeenCalledTimes(1);
      expect(onOuter).not.toHaveBeenCalled();
      expect(siblingListener).not.toHaveBeenCalled();

      const secondEvent = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        document.dispatchEvent(secondEvent);
      });

      expect(secondEvent.defaultPrevented).toBe(true);
      expect(onOuter).toHaveBeenCalledTimes(1);
      expect(siblingListener).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", siblingListener);
    }
  });

  it("ignores non-Escape keys and already default-prevented Escape events", () => {
    const onDismiss = vi.fn();
    function SingleLayer() {
      useDismissibleLayer({ active: true, onDismiss });
      return <div>Layer</div>;
    }

    render(<SingleLayer />);

    fireEvent.keyDown(document, { key: "Enter" });
    expect(onDismiss).not.toHaveBeenCalled();

    const prevented = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    prevented.preventDefault();
    document.dispatchEvent(prevented);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("skips layers whose container sits inside an inert subtree", () => {
    const onInertLayerDismiss = vi.fn();
    const onActiveLayerDismiss = vi.fn();

    function InertHarness() {
      const inertRef = useRef<HTMLDivElement | null>(null);
      const activeRef = useRef<HTMLDivElement | null>(null);

      useDismissibleLayer({
        active: true,
        onDismiss: onActiveLayerDismiss,
        elementRef: activeRef,
      });
      useDismissibleLayer({
        active: true,
        onDismiss: onInertLayerDismiss,
        elementRef: inertRef,
      });

      return (
        <>
          <div ref={activeRef}>Active Layer</div>
          <div inert>
            <div ref={inertRef}>Inert Layer</div>
          </div>
        </>
      );
    }

    render(<InertHarness />);
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onInertLayerDismiss).not.toHaveBeenCalled();
    expect(onActiveLayerDismiss).toHaveBeenCalledTimes(1);
  });

  it("suppresses Escape for the current turn after a native popover light-dismiss", async () => {
    const onMenuDismiss = vi.fn();
    function MenuLayer() {
      useDismissibleLayer({ active: true, onDismiss: onMenuDismiss });
      return <div>Menu</div>;
    }

    render(<MenuLayer />);

    notifyNativePopoverDismissed();
    const sameTurnEvent = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(sameTurnEvent);

    expect(sameTurnEvent.defaultPrevented).toBe(true);
    expect(onMenuDismiss).not.toHaveBeenCalled();

    // Wait one microtask; subsequent Escape closes the menu normally.
    await Promise.resolve();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onMenuDismiss).toHaveBeenCalledTimes(1);
  });
});
