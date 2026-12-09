// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React from "react";
import { render, cleanup } from "@testing-library/react";

const cabinetProps = vi.hoisted(() => ({
  current: null as Record<string, unknown> | null,
}));
const touchDevice = vi.hoisted(() => ({ value: false }));

vi.mock("@/components/arcade/PlayCabinet", () => ({
  PlayCabinet: (props: Record<string, unknown>) => {
    cabinetProps.current = props;
    return null;
  },
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/hooks/useMediaQuery", async (original) => ({
  ...(await original<typeof import("@/hooks/useMediaQuery")>()),
  useMediaQuery: () => touchDevice.value,
}));

import { StudyDirectorClient } from "@/components/arcade/StudyDirectorClient";

describe("StudyDirectorClient cabinet wiring (#2076)", () => {
  beforeEach(() => {
    cabinetProps.current = null;
    touchDevice.value = false;
  });
  afterEach(() => cleanup());

  it("fits the touch cabinet and uses the cabinet pause service", () => {
    render(<StudyDirectorClient />);
    expect(cabinetProps.current?.mobileLayout).toBe("fit");
    expect(cabinetProps.current?.pauseService).toBe(true);
    expect(cabinetProps.current?.onAutoPause).toBeUndefined();
  });

  it("leaves F to the game on desktop and on a touch device", () => {
    render(<StudyDirectorClient />);
    expect(cabinetProps.current?.fullscreenKey).toBe(false);
    cleanup();
    touchDevice.value = true;
    render(<StudyDirectorClient />);
    expect(cabinetProps.current?.fullscreenKey).toBe(false);
  });
});
