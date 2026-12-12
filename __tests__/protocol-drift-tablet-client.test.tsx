// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { act, render, cleanup, screen } from "@testing-library/react";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { useCabinetPause, type PauseReason } from "@/components/arcade/pause";

const touchState = vi.hoisted(() => ({ current: false }));
const pauseEvents = vi.hoisted(() => ({
  reasons: [] as PauseReason[],
  suspends: 0,
}));

vi.mock("@/components/arcade/mobile", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/arcade/mobile")>();
  return {
    ...actual,
    useTouchDevice: () => touchState.current,
  };
});

vi.mock("next/dynamic", () => ({
  default: () =>
    function MockProtocolDriftGame() {
      const isTouch = useCabinetTouch();
      const { paused, onPause, onSuspend } = useCabinetPause();
      React.useEffect(
        () => onPause((reason) => pauseEvents.reasons.push(reason)),
        [onPause]
      );
      React.useEffect(
        () =>
          onSuspend(() => {
            pauseEvents.suspends += 1;
          }),
        [onSuspend]
      );
      return (
        <div
          data-testid="protocol-drift-workbench"
          data-touch={String(isTouch)}
          data-paused={String(paused)}
        />
      );
    },
}));

import { ProtocolDriftClient } from "@/components/arcade/ProtocolDriftClient";

describe("ProtocolDriftClient direct workbench wiring (#3168)", () => {
  beforeEach(() => {
    touchState.current = false;
    pauseEvents.reasons = [];
    pauseEvents.suspends = 0;
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the workbench directly without a Launch Cabinet gate and preserves the phone gate", () => {
    render(<ProtocolDriftClient />);
    expect(screen.getByTestId("protocol-drift-workbench")).toBeTruthy();
    expect(screen.getByTestId("desktop-only-notice")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /launch cabinet/i })
    ).toBeNull();
  });

  it("provides touch context to the workbench so .pd-touch layout activates on tablets", () => {
    touchState.current = true;
    render(<ProtocolDriftClient />);
    expect(
      screen.getByTestId("protocol-drift-workbench").getAttribute("data-touch")
    ).toBe("true");
  });

  it("auto-pauses via CabinetPauseProvider when the page hides or a touch window blurs", () => {
    touchState.current = true;
    render(<ProtocolDriftClient />);

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
      window.dispatchEvent(new Event("blur"));
    });

    expect(pauseEvents.reasons).toEqual(["hidden", "blur"]);
    expect(pauseEvents.suspends).toBe(1);
    expect(
      screen.getByTestId("protocol-drift-workbench").getAttribute("data-paused")
    ).toBe("true");
  });

  it("ignores window blur on desktop while still pausing on pagehide", () => {
    touchState.current = false;
    render(<ProtocolDriftClient />);

    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(pauseEvents.reasons).toEqual([]);

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(pauseEvents.reasons).toEqual(["hidden"]);
    expect(pauseEvents.suspends).toBe(1);
  });
});

describe("Protocol Drift touch CSS (#2045)", () => {
  const css = fs.readFileSync(
    path.join(
      process.cwd(),
      "components/protocol-drift/protocol-drift-touch.css"
    ),
    "utf8"
  );

  it("sizes every control to 44px and every label to 12px on the touch cabinet", () => {
    expect(css).toMatch(
      /\.pd-touch button,\s*\.pd-touch summary \{\s*min-height: 44px;/
    );
    expect(css).toMatch(
      /\.pd-touch \.text-\\\[9px\\\],\s*\.pd-touch \.text-\\\[10px\\\],\s*\.pd-touch \.text-\\\[11px\\\] \{\s*font-size: 0\.75rem;/
    );
  });

  it("gives chip ports a 44px hit area and keeps canvas gestures inside the canvas", () => {
    expect(css).toMatch(
      /\.pd-touch \.react-flow__handle::after \{[^}]*inset: -17px;/
    );
    expect(css).toMatch(/\.pd-touch \.react-flow \{\s*touch-action: none;/);
  });

  it("turns the toolbox and rail into strips in a narrow cabinet", () => {
    expect(css).toContain("@media (max-width: 899px)");
    expect(css).toMatch(/\.pd-touch-toolbox,\s*\.pd-touch-rail \{/);
  });
});
