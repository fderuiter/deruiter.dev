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
import { ClinicalTrialChaos } from "@/components/ClinicalTrialChaos";
import { CabinetSetupContext } from "@/components/arcade/CabinetSetupContext";
import { getSavedSetupConfig } from "@/components/arcade/PreGameSetupWizard";
import {
  createInitialDuckGameState,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck-engine";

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

    it("deduplicates paired pointerdown and mousedown on Sprint 1 start in cabinet mode", async () => {
      const now = 10_000;
      const dateSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
      try {
        await act(async () => {
          root.render(
            <CabinetSetupContext.Provider
              value={{
                config: getSavedSetupConfig("working-with-duck"),
                runRevision: 0,
                isSetupOpen: false,
                skipTitleScreen: true,
              }}
            >
              <WorkingWithDuck />
            </CabinetSetupContext.Provider>
          );
        });

        const canvas = container.querySelector("canvas");
        expect(canvas).not.toBeNull();
        if (!canvas) return;

        const launchButton = () =>
          Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.startsWith("Launch Sprint")
          );
        const scoreText = () =>
          container.querySelector('[data-testid="duck-hud-score-value"]')
            ?.textContent;

        expect(launchButton()?.disabled).toBe(false);
        expect(scoreText()).toBe("0");

        // Click over DESK_BOUNDS (x=80..250, y=150..310).
        // With 768x420 rect -> 800x500 canvas, client (160, 190) maps to ~(167, 226).
        await act(async () => {
          canvas.dispatchEvent(
            new PointerEvent("pointerdown", {
              bubbles: true,
              cancelable: true,
              pointerId: 7,
              pointerType: "mouse",
              clientX: 160,
              clientY: 190,
            })
          );
          canvas.dispatchEvent(
            new MouseEvent("mousedown", {
              bubbles: true,
              cancelable: true,
              clientX: 160,
              clientY: 190,
            })
          );
        });

        // Sprint 1 started, and the paired mousedown did not trigger an immediate desk code burst.
        expect(launchButton()?.disabled).toBe(true);
        expect(scoreText()).toBe("0");
      } finally {
        dateSpy.mockRestore();
      }
    });

    it("refreshes pointer timestamp on pointermove past 100ms so paired mousemove is ignored", async () => {
      let now = 10_000;
      const dateSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
      const rafSpy = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation(() => 1);
      try {
        const base = createInitialDuckGameState(1);
        const puddleState: WorkingWithDuckState = {
          ...base,
          status: "running",
          totalScore: 0,
          indoorPuddles: [
            {
              id: 1,
              x: 400,
              y: 250,
              radius: 30,
              mopProgress: 50,
            },
          ],
        };

        await act(async () => {
          root.render(<WorkingWithDuck initialState={puddleState} />);
        });

        const canvas = container.querySelector("canvas");
        expect(canvas).not.toBeNull();
        if (!canvas) return;

        const scoreValue = () =>
          Number(
            container.querySelector('[data-testid="duck-hud-score-value"]')
              ?.textContent ?? "0"
          );

        // Start a pointer interaction away from the puddle.
        await act(async () => {
          canvas.dispatchEvent(
            new PointerEvent("pointerdown", {
              bubbles: true,
              cancelable: true,
              pointerId: 8,
              pointerType: "mouse",
              clientX: 10,
              clientY: 10,
            })
          );
        });

        const scoreBeforeMove = scoreValue();

        // Advance past the 100ms window from pointerdown, then fire paired pointermove + mousemove over the puddle.
        // Client (384, 210) maps to game (400, 250).
        // Each mop adds 35 progress (50 -> 85 on first call, 85 -> 120/+50 pts on second call).
        now += 150;
        await act(async () => {
          canvas.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              cancelable: true,
              pointerId: 8,
              pointerType: "mouse",
              clientX: 384,
              clientY: 210,
            })
          );
          canvas.dispatchEvent(
            new MouseEvent("mousemove", {
              bubbles: true,
              cancelable: true,
              clientX: 384,
              clientY: 210,
            })
          );
        });

        // Only pointermove mopped (50 -> 85); paired mousemove was suppressed so score did not gain +50.
        expect(scoreValue()).toBe(scoreBeforeMove);

        // Past 100ms with no pointer event, an isolated mousemove fallback completes the mop (+50 pts).
        now += 150;
        await act(async () => {
          canvas.dispatchEvent(
            new MouseEvent("mousemove", {
              bubbles: true,
              cancelable: true,
              clientX: 384,
              clientY: 210,
            })
          );
        });

        expect(scoreValue()).toBe(scoreBeforeMove + 50);
      } finally {
        rafSpy.mockRestore();
        dateSpy.mockRestore();
      }
    });

    it("refreshes pointer timestamp on pointerup past 100ms so paired mouseup and trailing mouse events are ignored", async () => {
      let now = 10_000;
      const dateSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
      const rafSpy = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation(() => 1);
      try {
        const base = createInitialDuckGameState(1);
        const runningState: WorkingWithDuckState = {
          ...base,
          status: "running",
          totalScore: 0,
        };

        await act(async () => {
          root.render(<WorkingWithDuck initialState={runningState} />);
        });

        const canvas = container.querySelector("canvas");
        expect(canvas).not.toBeNull();
        if (!canvas) return;

        const scoreValue = () =>
          Number(
            container.querySelector('[data-testid="duck-hud-score-value"]')
              ?.textContent ?? "0"
          );

        // Start a drag on Duck (at initial position ~400, 260 -> client ~(384, 218)).
        await act(async () => {
          canvas.dispatchEvent(
            new PointerEvent("pointerdown", {
              bubbles: true,
              cancelable: true,
              pointerId: 9,
              pointerType: "mouse",
              clientX: 384,
              clientY: 218,
            })
          );
        });

        // Hold longer than 100ms, then release with paired pointerup + mouseup.
        now += 200;
        await act(async () => {
          canvas.dispatchEvent(
            new PointerEvent("pointerup", {
              bubbles: true,
              cancelable: true,
              pointerId: 9,
              pointerType: "mouse",
              clientX: 384,
              clientY: 218,
            })
          );
          canvas.dispatchEvent(
            new MouseEvent("mouseup", {
              bubbles: true,
              cancelable: true,
              clientX: 384,
              clientY: 218,
            })
          );
        });

        expect(mockReleasePointerCapture).toHaveBeenCalledWith(9);
        const scoreAfterRelease = scoreValue();

        // A mouse event 50ms after pointerup (250ms after pointerdown) is still suppressed
        // because pointerup refreshed lastPointerTimeRef.
        now += 50;
        await act(async () => {
          canvas.dispatchEvent(
            new MouseEvent("mousedown", {
              bubbles: true,
              cancelable: true,
              clientX: 160,
              clientY: 190,
            })
          );
        });

        expect(scoreValue()).toBe(scoreAfterRelease);
      } finally {
        rafSpy.mockRestore();
        dateSpy.mockRestore();
      }
    });

    it("suppresses touch compatibility mouse events for 800ms and allows isolated MouseEvent fallback", async () => {
      let now = 10_000;
      const dateSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
      const rafSpy = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation(() => 1);
      try {
        const base = createInitialDuckGameState(1);
        const runningState: WorkingWithDuckState = {
          ...base,
          status: "running",
          totalScore: 0,
        };

        await act(async () => {
          root.render(<WorkingWithDuck initialState={runningState} />);
        });

        const canvas = container.querySelector("canvas");
        expect(canvas).not.toBeNull();
        if (!canvas) return;

        const scoreValue = () =>
          Number(
            container.querySelector('[data-testid="duck-hud-score-value"]')
              ?.textContent ?? "0"
          );

        // Touch tap away from the desk.
        await act(async () => {
          canvas.dispatchEvent(
            new PointerEvent("pointerdown", {
              bubbles: true,
              cancelable: true,
              pointerId: 12,
              pointerType: "touch",
              clientX: 10,
              clientY: 10,
            })
          );
          canvas.dispatchEvent(
            new PointerEvent("pointerup", {
              bubbles: true,
              cancelable: true,
              pointerId: 12,
              pointerType: "touch",
              clientX: 10,
              clientY: 10,
            })
          );
        });

        const scoreAfterTap = scoreValue();

        // 300ms later (past 100ms, within 800ms touch compat window): mousedown on desk is ignored.
        now += 300;
        await act(async () => {
          canvas.dispatchEvent(
            new MouseEvent("mousedown", {
              bubbles: true,
              cancelable: true,
              clientX: 160,
              clientY: 190,
            })
          );
        });
        expect(scoreValue()).toBe(scoreAfterTap);

        // Past 800ms: isolated MouseEvent fallback works normally.
        now += 600;
        await act(async () => {
          canvas.dispatchEvent(
            new MouseEvent("mousedown", {
              bubbles: true,
              cancelable: true,
              clientX: 160,
              clientY: 190,
            })
          );
        });
        expect(scoreValue()).toBeGreaterThan(scoreAfterTap);
      } finally {
        rafSpy.mockRestore();
        dateSpy.mockRestore();
      }
    });

    it("supports isolated MouseEvent fallback when no PointerEvents have fired", async () => {
      const base = createInitialDuckGameState(1);
      const runningState: WorkingWithDuckState = {
        ...base,
        status: "running",
        totalScore: 0,
      };

      await act(async () => {
        root.render(<WorkingWithDuck initialState={runningState} />);
      });

      const canvas = container.querySelector("canvas");
      expect(canvas).not.toBeNull();
      if (!canvas) return;

      const scoreText = () =>
        container.querySelector('[data-testid="duck-hud-score-value"]')
          ?.textContent;

      expect(scoreText()).toBe("0");

      await act(async () => {
        canvas.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            clientX: 160,
            clientY: 190,
          })
        );
      });

      expect(Number(scoreText())).toBeGreaterThan(0);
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
