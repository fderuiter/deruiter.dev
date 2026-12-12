// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { resetMockStorage } from "./helpers/storage-mock";
import { fromAny } from "@total-typescript/shoehorn";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

// Mock ResizeObserver and IntersectionObserver
global.ResizeObserver = fromAny(
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

global.IntersectionObserver = fromAny(
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

// Mock Canvas 2D context
const mockCtx = {
  save: vi.fn(),
  restore: vi.fn(),
  translate: vi.fn(),
  rotate: vi.fn(),
  scale: vi.fn(),
  fillRect: vi.fn(),
  strokeRect: vi.fn(),
  clearRect: vi.fn(),
  beginPath: vi.fn(),
  closePath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  bezierCurveTo: vi.fn(),
  quadraticCurveTo: vi.fn(),
  arcTo: vi.fn(),
  arc: vi.fn(),
  ellipse: vi.fn(),
  roundRect: vi.fn(),
  rect: vi.fn(),
  fill: vi.fn(),
  stroke: vi.fn(),
  fillText: vi.fn(),
  measureText: vi.fn(() => ({ width: 40 })),
  createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  setLineDash: vi.fn(),
  // LaserLoon paints its act backdrop with drawImage once the art loads; a
  // frame that lands mid-test otherwise throws an unhandled TypeError.
  drawImage: vi.fn(),
  getLineDash: vi.fn(() => []),
  clip: vi.fn(),
  strokeText: vi.fn(),
  setTransform: vi.fn(),
  resetTransform: vi.fn(),
  createPattern: vi.fn(() => null),
  createImageData: vi.fn((w: number, h: number) => ({
    width: w,
    height: h,
    data: new Uint8ClampedArray(w * h * 4),
  })),
  getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
    width: w,
    height: h,
    data: new Uint8ClampedArray(w * h * 4),
  })),
  putImageData: vi.fn(),
};

HTMLCanvasElement.prototype.getContext = vi.fn(() => fromAny(mockCtx));
HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(() => ({
  left: 0,
  top: 0,
  width: 768,
  height: 420,
  right: 768,
  bottom: 420,
  x: 0,
  y: 0,
  toJSON: () => {},
}));

const mockSetPointerCapture = vi.fn();
const mockReleasePointerCapture = vi.fn();
const mockHasPointerCapture = vi.fn().mockReturnValue(true);

HTMLCanvasElement.prototype.setPointerCapture = mockSetPointerCapture;
HTMLCanvasElement.prototype.releasePointerCapture = mockReleasePointerCapture;
HTMLCanvasElement.prototype.hasPointerCapture = mockHasPointerCapture;

// Mock AudioProvider
vi.mock("@/components/providers/AudioProvider", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/components/providers/AudioProvider")
    >();
  return {
    ...actual,
    useAudio: () => ({
      playNote: vi.fn(),
      playSuccess: vi.fn(),
      playHover: vi.fn(),
      playClick: vi.fn(),
      volume: 0.8,
      muted: false,
      profile: "8-bit",
      setVolume: vi.fn(),
      setMuted: vi.fn(),
      setProfile: vi.fn(),
    }),
    AudioProvider: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
  };
});

// Mock Telemetry
vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({
    recordEvent: vi.fn().mockResolvedValue(true),
  }),
}));

import { LaserLoon } from "@/components/LaserLoon";
import { WorkingWithDuck } from "@/components/WorkingWithDuck";
import {
  BACK_DOOR_BOUNDS,
  BATHTUB_BOUNDS,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DESK_BOUNDS,
  createInitialDuckGameState,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck-engine";
import { ClinicalTrialChaos } from "@/components/ClinicalTrialChaos";

describe("Canvas Pointer Events Migration & Cancellation Suite", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    resetMockStorage();

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    mockHasPointerCapture.mockReturnValue(true);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  describe("LaserLoon Pointer Event Lifecycle", () => {
    it("captures pointer on pointerdown, tracks pointermove, releases on pointerup", async () => {
      await act(async () => {
        root.render(<LaserLoon />);
      });

      const canvas = container.querySelector("canvas");
      expect(canvas).not.toBeNull();
      if (!canvas) return;

      expect(canvas.style.touchAction).toBe("none");
      expect(canvas.className).toContain("touch-none");

      // Pointer Down
      const downEvent = new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId: 42,
        clientX: 200,
        clientY: 150,
      });

      await act(async () => {
        canvas.dispatchEvent(downEvent);
      });

      expect(mockSetPointerCapture).toHaveBeenCalledWith(42);

      // Pointer Move
      const moveEvent = new PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        pointerId: 42,
        clientX: 250,
        clientY: 180,
      });

      await act(async () => {
        canvas.dispatchEvent(moveEvent);
      });

      // Pointer Up
      const upEvent = new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        pointerId: 42,
        clientX: 250,
        clientY: 180,
      });

      await act(async () => {
        canvas.dispatchEvent(upEvent);
      });

      expect(mockReleasePointerCapture).toHaveBeenCalledWith(42);
    });

    it("resets active firing and dragging states immediately on pointercancel", async () => {
      await act(async () => {
        root.render(<LaserLoon />);
      });

      const canvas = container.querySelector("canvas");
      expect(canvas).not.toBeNull();
      if (!canvas) return;

      // Start firing
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            cancelable: true,
            pointerId: 10,
            clientX: 300,
            clientY: 200,
          })
        );
      });

      expect(mockSetPointerCapture).toHaveBeenCalledWith(10);

      // System interruption trigger
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointercancel", {
            bubbles: true,
            cancelable: true,
            pointerId: 10,
          })
        );
      });

      expect(mockReleasePointerCapture).toHaveBeenCalledWith(10);
    });
  });

  describe("WorkingWithDuck Pointer Event Lifecycle", () => {
    it("captures pointer, handles puppy/ball drag, releases drag states on pointercancel", async () => {
      await act(async () => {
        root.render(<WorkingWithDuck />);
      });

      const canvas = container.querySelector("canvas");
      expect(canvas).not.toBeNull();
      if (!canvas) return;

      expect(canvas.style.touchAction).toBe("none");
      expect(canvas.className).toContain("touch-none");

      // Pointer Down
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            cancelable: true,
            pointerId: 5,
            clientX: 150,
            clientY: 150,
          })
        );
      });

      expect(mockSetPointerCapture).toHaveBeenCalledWith(5);

      // Pointer Move
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            cancelable: true,
            pointerId: 5,
            clientX: 200,
            clientY: 180,
          })
        );
      });

      // Interruption: Pointer Cancel
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointercancel", {
            bubbles: true,
            cancelable: true,
            pointerId: 5,
          })
        );
      });

      expect(mockReleasePointerCapture).toHaveBeenCalledWith(5);
    });

    it("resets active drag and aim states when global window pointercancel is fired", async () => {
      await act(async () => {
        root.render(<WorkingWithDuck />);
      });

      await act(async () => {
        window.dispatchEvent(
          new PointerEvent("pointercancel", {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
          })
        );
      });
    });

    it("deduplicates pointerdown followed by compatibility mousedown into one discrete action (#3904)", async () => {
      const running: WorkingWithDuckState = {
        ...createInitialDuckGameState(1, "campaign"),
        status: "running",
        workProgress: 0,
        targetWorkProgress: 100,
        duck: {
          ...createInitialDuckGameState(1, "campaign").duck,
          state: "NO_TAKE_THROW",
        },
        totalScore: 0,
      };
      await act(async () => {
        root.render(<WorkingWithDuck initialState={running} />);
      });

      const canvas = container.querySelector("canvas");
      expect(canvas).not.toBeNull();
      if (!canvas) return;

      const toClient = (gx: number, gy: number) => ({
        clientX: (gx / CANVAS_WIDTH) * 768,
        clientY: (gy / CANVAS_HEIGHT) * 420,
      });
      const desk = toClient(
        DESK_BOUNDS.x + DESK_BOUNDS.width / 2,
        DESK_BOUNDS.y + DESK_BOUNDS.height / 2
      );
      const duckSpot = toClient(running.duck.x, running.duck.y);

      const readScore = () =>
        Number(
          container.querySelector('[data-testid="duck-hud-score-value"]')
            ?.textContent
        );
      const scoreBefore = readScore();

      // Single physical click on NO_TAKE_THROW Duck emits pointerdown -> compatibility mousedown -> pointerup -> mouseup
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            pointerType: "mouse",
            button: 0,
            ...duckSpot,
          })
        );
        canvas.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            button: 0,
            ...duckSpot,
          })
        );
        canvas.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            pointerType: "mouse",
            button: 0,
            ...duckSpot,
          })
        );
        canvas.dispatchEvent(
          new MouseEvent("mouseup", {
            bubbles: true,
            cancelable: true,
            button: 0,
            ...duckSpot,
          })
        );
      });

      // Exactly one treat trade (+35), never double-fired (+70)
      const scoreAfterTreat = readScore();
      expect(scoreAfterTreat - scoreBefore).toBeGreaterThanOrEqual(35);
      expect(scoreAfterTreat - scoreBefore).toBeLessThan(60);

      // Desk click also advances work progress once
      const readWork = () =>
        Number(
          container
            .querySelector('[aria-label="Work Progress"]')
            ?.getAttribute("aria-valuenow")
        );
      const workBefore = readWork();
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            cancelable: true,
            pointerId: 2,
            pointerType: "mouse",
            button: 0,
            ...desk,
          })
        );
        canvas.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            button: 0,
            ...desk,
          })
        );
        canvas.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            cancelable: true,
            pointerId: 2,
            pointerType: "mouse",
            button: 0,
            ...desk,
          })
        );
      });
      expect(readWork()).toBeGreaterThan(workBefore);
    });

    it("ignores secondary canvas contacts while a primary pointer drags Duck (#3904)", async () => {
      const running: WorkingWithDuckState = {
        ...createInitialDuckGameState(1, "campaign"),
        status: "running",
        bladder: 85,
        totalScore: 0,
      };
      await act(async () => {
        root.render(<WorkingWithDuck initialState={running} />);
      });

      const canvas = container.querySelector("canvas");
      expect(canvas).not.toBeNull();
      if (!canvas) return;

      const toClient = (gx: number, gy: number) => ({
        clientX: (gx / CANVAS_WIDTH) * 768,
        clientY: (gy / CANVAS_HEIGHT) * 420,
      });
      const duckStart = toClient(running.duck.x, running.duck.y);
      const backDoor = toClient(
        BACK_DOOR_BOUNDS.x + BACK_DOOR_BOUNDS.width / 2,
        BACK_DOOR_BOUNDS.y + BACK_DOOR_BOUNDS.height / 2
      );
      const tub = toClient(
        BATHTUB_BOUNDS.x + BATHTUB_BOUNDS.width / 2,
        BATHTUB_BOUNDS.y + BATHTUB_BOUNDS.height / 2
      );

      // Pointer 1 grabs Duck and moves to the Back Door
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            pointerId: 1,
            pointerType: "touch",
            ...duckStart,
          })
        );
        canvas.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            pointerId: 1,
            pointerType: "touch",
            ...backDoor,
          })
        );
      });

      // Secondary contact (pointer 2) tries to tap tub, drag elsewhere, and lift
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            pointerId: 2,
            pointerType: "touch",
            ...tub,
          })
        );
        canvas.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            pointerId: 2,
            pointerType: "touch",
            ...tub,
          })
        );
        canvas.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            pointerId: 2,
            pointerType: "touch",
            ...tub,
          })
        );
      });

      // Secondary contact must NOT have entered bathtub or committed the drop
      const scoreBeforeRelease = Number(
        container.querySelector('[data-testid="duck-hud-score-value"]')
          ?.textContent
      );
      expect(scoreBeforeRelease).toBeLessThan(75);
      expect(
        Number(
          container
            .querySelector('[aria-label="Duck Bladder Clock Meter"]')
            ?.getAttribute("aria-valuenow")
        )
      ).toBeGreaterThanOrEqual(85);

      // Owning pointer 1 lifts at the Back Door -> commits potty score (+75) and clears bladder
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            pointerId: 1,
            pointerType: "touch",
            ...backDoor,
          })
        );
      });

      const scoreAfterRelease = Number(
        container.querySelector('[data-testid="duck-hud-score-value"]')
          ?.textContent
      );
      expect(scoreAfterRelease - scoreBeforeRelease).toBeGreaterThanOrEqual(75);
      expect(
        Number(
          container
            .querySelector('[aria-label="Duck Bladder Clock Meter"]')
            ?.getAttribute("aria-valuenow")
        )
      ).toBe(0);
    });

    it("cancels a drag over the Back Door on pointercancel and lostpointercapture without scoring (#3904)", async () => {
      for (const cancelEventType of [
        "pointercancel",
        "lostpointercapture",
      ] as const) {
        const running: WorkingWithDuckState = {
          ...createInitialDuckGameState(1, "campaign"),
          status: "running",
          bladder: 90,
          totalScore: 0,
        };
        await act(async () => {
          root.render(<WorkingWithDuck initialState={running} />);
        });

        const canvas = container.querySelector("canvas");
        expect(canvas).not.toBeNull();
        if (!canvas) return;

        const toClient = (gx: number, gy: number) => ({
          clientX: (gx / CANVAS_WIDTH) * 768,
          clientY: (gy / CANVAS_HEIGHT) * 420,
        });
        const duckStart = toClient(running.duck.x, running.duck.y);
        const backDoor = toClient(
          BACK_DOOR_BOUNDS.x + BACK_DOOR_BOUNDS.width / 2,
          BACK_DOOR_BOUNDS.y + BACK_DOOR_BOUNDS.height / 2
        );

        await act(async () => {
          canvas.dispatchEvent(
            new PointerEvent("pointerdown", {
              bubbles: true,
              pointerId: 7,
              pointerType: "touch",
              ...duckStart,
            })
          );
          canvas.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              pointerId: 7,
              pointerType: "touch",
              ...backDoor,
            })
          );
          canvas.dispatchEvent(
            new PointerEvent(cancelEventType, {
              bubbles: true,
              pointerId: 7,
              pointerType: "touch",
            })
          );
        });

        // Score did not receive +75 potty reward and bladder remains >= 90
        expect(
          Number(
            container.querySelector('[data-testid="duck-hud-score-value"]')
              ?.textContent
          )
        ).toBeLessThan(75);
        expect(
          Number(
            container
              .querySelector('[aria-label="Duck Bladder Clock Meter"]')
              ?.getAttribute("aria-valuenow")
          )
        ).toBeGreaterThanOrEqual(90);
        expect(mockReleasePointerCapture).toHaveBeenCalledWith(7);

        await act(async () => {
          root.unmount();
        });
        root = createRoot(container);
        mockReleasePointerCapture.mockClear();
      }
    });
  });

  describe("ClinicalTrialChaos Pointer Event Lifecycle", () => {
    it("handles subject selection transitions and cancellation cleanly", async () => {
      await act(async () => {
        root.render(<ClinicalTrialChaos />);
      });

      const canvas = container.querySelector("canvas");
      expect(canvas).not.toBeNull();
      if (!canvas) return;

      expect(canvas.style.touchAction).toBe("none");
      expect(canvas.className).toContain("touch-none");

      // Pointer Down on subject slot
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            cancelable: true,
            pointerId: 99,
            clientX: 100,
            clientY: 88,
          })
        );
      });

      expect(mockSetPointerCapture).toHaveBeenCalledWith(99);

      // Pointer Move
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            cancelable: true,
            pointerId: 99,
            clientX: 120,
            clientY: 88,
          })
        );
      });

      // Pointer Cancel
      await act(async () => {
        canvas.dispatchEvent(
          new PointerEvent("pointercancel", {
            bubbles: true,
            cancelable: true,
            pointerId: 99,
          })
        );
      });

      expect(mockReleasePointerCapture).toHaveBeenCalledWith(99);
    });
  });
});
