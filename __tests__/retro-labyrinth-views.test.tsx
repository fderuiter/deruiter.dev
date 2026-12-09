import React from "react";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The Labyrinth's views choose the cabinet for the layout they share
// (ADR 0062, #2859); the layout itself reads no device.
const layoutProps = vi.hoisted(() => ({
  current: [] as Array<Record<string, unknown>>,
}));
const device = vi.hoisted(() => ({ touch: false, phone: false }));

vi.mock("@/components/retro-labyrinth/parts/LabyrinthLayout", () => ({
  LabyrinthLayout: (props: Record<string, unknown>) => {
    layoutProps.current.push(props);
    return null;
  },
}));

vi.mock("@/components/arcade/mobile", () => ({
  useCabinetTouch: () => device.touch,
  usePhone: () => device.phone,
}));

import { DesktopView } from "@/components/retro-labyrinth/views/DesktopView";
import { TabletView } from "@/components/retro-labyrinth/views/TabletView";
import { PhoneView } from "@/components/retro-labyrinth/views/PhoneView";

describe("Retro Labyrinth views (#2859)", () => {
  beforeEach(() => {
    layoutProps.current = [];
    device.touch = false;
    device.phone = false;
  });

  it("lays the tablet view out as a tablet's touch cabinet on its own stage (#2967)", () => {
    render(<TabletView isMounted={false} />);
    expect(layoutProps.current.at(-1)).toEqual({
      isMounted: false,
      touchStage: {
        mazeClassName: expect.stringContaining("portrait:aspect-[5/3]"),
        orientationHint: true,
        Stage: expect.any(Function),
      },
    });
  });

  it("lays the phone view out on its own stage without reading the device (#2917)", () => {
    render(<PhoneView isMounted={false} />);
    expect(layoutProps.current.at(-1)).toEqual({
      isMounted: false,
      touchStage: {
        mazeClassName: "",
        maxDpr: 2,
        orientationHint: false,
        MazeOverlay: expect.any(Function),
        Stage: expect.any(Function),
      },
    });

    device.touch = false;
    render(<PhoneView />);
    expect(layoutProps.current.at(-1)).toEqual({
      isMounted: true,
      touchStage: {
        mazeClassName: "",
        maxDpr: 2,
        orientationHint: false,
        MazeOverlay: expect.any(Function),
        Stage: expect.any(Function),
      },
    });
  });

  it("lays the desktop view out as the desktop cabinet, whatever the device (#2966)", () => {
    render(<DesktopView />);
    expect(layoutProps.current.at(-1)).toEqual({ isMounted: true });

    // A touch player who picks the Desktop layout gets the desktop layout.
    device.touch = true;
    device.phone = true;
    render(<DesktopView isMounted={false} />);
    expect(layoutProps.current.at(-1)).toEqual({ isMounted: false });
  });
});
