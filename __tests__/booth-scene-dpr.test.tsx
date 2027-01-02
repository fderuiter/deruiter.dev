// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import { MAX_CANVAS_DPR } from "@/lib/arcade";
import type { BoothStore } from "@/components/patty-drive-thru/store";

const capturedDpr: Array<number | [number, number]> = [];
let capturedOnCreated:
  ((state: { gl: { domElement: HTMLCanvasElement } }) => void) | undefined;
let mockTouchCabinet = false;

vi.mock("@react-three/fiber", () => ({
  Canvas: ({
    dpr,
    onCreated,
  }: {
    dpr?: number | [number, number];
    onCreated?: (state: { gl: { domElement: HTMLCanvasElement } }) => void;
    children?: React.ReactNode;
  }) => {
    if (dpr !== undefined) {
      capturedDpr.push(dpr);
    }
    capturedOnCreated = onCreated;
    return <div data-testid="mock-r3f-canvas" />;
  },
}));

vi.mock("@/components/arcade/mobile", () => ({
  useCabinetTouch: () => mockTouchCabinet,
}));

vi.mock("@/components/patty-drive-thru/BoothWorld", () => ({
  BOOTH_CAMERA: { position: [0, 1, 2], fov: 50 },
  BoothWorld: () => null,
}));

import BoothScene from "@/components/patty-drive-thru/BoothScene";

describe("BoothScene R3F DPR compliance (#2366)", () => {
  afterEach(() => {
    cleanup();
    capturedDpr.length = 0;
    capturedOnCreated = undefined;
    mockTouchCabinet = false;
  });

  it("keeps desktop and touch R3F DPR bounds within [1, MAX_CANVAS_DPR]", () => {
    const store = fromPartial<BoothStore>({});

    mockTouchCabinet = false;
    render(
      <BoothScene
        store={store}
        onOpenRegister={() => {}}
        onContextLost={() => {}}
      />
    );
    expect(capturedDpr).toHaveLength(1);
    const desktopDpr = capturedDpr[0];
    expect(Array.isArray(desktopDpr)).toBe(true);
    if (Array.isArray(desktopDpr)) {
      expect(desktopDpr[0]).toBeGreaterThanOrEqual(1);
      expect(desktopDpr[1]).toBeLessThanOrEqual(MAX_CANVAS_DPR);
    }

    cleanup();
    capturedDpr.length = 0;

    mockTouchCabinet = true;
    render(
      <BoothScene
        store={store}
        onOpenRegister={() => {}}
        onContextLost={() => {}}
      />
    );
    expect(capturedDpr).toHaveLength(1);
    const touchDpr = capturedDpr[0];
    expect(Array.isArray(touchDpr)).toBe(true);
    if (Array.isArray(touchDpr)) {
      expect(touchDpr[0]).toBeGreaterThanOrEqual(1);
      expect(touchDpr[1]).toBeLessThanOrEqual(MAX_CANVAS_DPR);
    }
  });

  it("removes the webglcontextlost listener from gl.domElement on unmount and before re-attaching", () => {
    const store = fromPartial<BoothStore>({});
    const onContextLost = vi.fn();
    const domElement = document.createElement("canvas");
    const addSpy = vi.spyOn(domElement, "addEventListener");
    const removeSpy = vi.spyOn(domElement, "removeEventListener");

    const { unmount } = render(
      <BoothScene
        store={store}
        onOpenRegister={() => {}}
        onContextLost={onContextLost}
      />
    );

    expect(capturedOnCreated).toBeTypeOf("function");
    capturedOnCreated?.({ gl: { domElement } });
    expect(addSpy).toHaveBeenCalledWith(
      "webglcontextlost",
      expect.any(Function)
    );
    const firstHandler = addSpy.mock.calls[0]?.[1];

    const whileMounted = new Event("webglcontextlost", { cancelable: true });
    domElement.dispatchEvent(whileMounted);
    expect(whileMounted.defaultPrevented).toBe(true);
    expect(onContextLost).toHaveBeenCalledTimes(1);

    // Re-running onCreated removes the prior listener before attaching a new one.
    capturedOnCreated?.({ gl: { domElement } });
    expect(removeSpy).toHaveBeenCalledWith("webglcontextlost", firstHandler);
    const secondHandler = addSpy.mock.calls[1]?.[1];

    const afterReattach = new Event("webglcontextlost", { cancelable: true });
    domElement.dispatchEvent(afterReattach);
    expect(afterReattach.defaultPrevented).toBe(true);
    expect(onContextLost).toHaveBeenCalledTimes(2);

    unmount();
    expect(removeSpy).toHaveBeenCalledWith("webglcontextlost", secondHandler);

    const afterUnmount = new Event("webglcontextlost", { cancelable: true });
    domElement.dispatchEvent(afterUnmount);
    expect(afterUnmount.defaultPrevented).toBe(false);
    expect(onContextLost).toHaveBeenCalledTimes(2);
  });
});
