// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React from "react";
import { render, cleanup } from "@testing-library/react";

const cabinetProps = vi.hoisted(() => ({
  current: null as Record<string, unknown> | null,
}));

vi.mock("@/components/arcade/PlayCabinet", () => ({
  PlayCabinet: (props: Record<string, unknown>) => {
    cabinetProps.current = props;
    return null;
  },
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));

import { ForBetterOrBulkClient } from "@/components/arcade/ForBetterOrBulkClient";

describe("ForBetterOrBulkClient cabinet wiring (#2123)", () => {
  beforeEach(() => {
    cabinetProps.current = null;
  });
  afterEach(() => cleanup());

  it("fits the touch cabinet and uses the cabinet pause service", () => {
    render(<ForBetterOrBulkClient />);
    expect(cabinetProps.current?.mobileLayout).toBe("fit");
    expect(cabinetProps.current?.pauseService).toBe(true);
    expect(cabinetProps.current?.onAutoPause).toBeUndefined();
  });

  it("keeps F for the game's work key, so fullscreen stays on the button", () => {
    render(<ForBetterOrBulkClient />);
    expect(cabinetProps.current?.fullscreenKey).toBe(false);
  });
});
