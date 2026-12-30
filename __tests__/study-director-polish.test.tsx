// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getSoundEngine } from "@/lib/audio";
import { HitStopClock } from "@/lib/arcade/polish";
import { CabinetSetupContext } from "@/components/arcade/CabinetSetupContext";
import { StudyDirectorGame } from "@/components/study-director/StudyDirectorGame";
import { StudyDirectorWorld } from "@/components/study-director-world/StudyDirectorWorld";

function SetupProvider({
  children,
  screenShake = "high",
}: {
  children: React.ReactNode;
  screenShake?: "none" | "subtle" | "high";
}) {
  return (
    <CabinetSetupContext.Provider
      value={{
        config: {
          difficulty: "normal",
          loadout: "",
          screenShake,
          crtFilter: "off",
          bezelStyle: "classic",
        },
        runRevision: 0,
        isSetupOpen: false,
        skipTitleScreen: true,
      }}
    >
      {children}
    </CabinetSetupContext.Provider>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = "";
  Object.defineProperty(window, "innerWidth", {
    value: 1280,
    configurable: true,
  });
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
  );
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  if (typeof Element.prototype.scrollIntoView !== "function") {
    Element.prototype.scrollIntoView = vi.fn();
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Study Director polish wiring (foley + useArcadeFx + CSS)", () => {
  it("plays shared foley and triggers useArcadeFx in Classic Desk mode when unmuted", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(true);
    const playTone = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const playNoise = vi
      .spyOn(engine, "playNoise")
      .mockImplementation(() => {});

    const animateSpy = vi.fn();
    Element.prototype.animate = animateSpy;

    render(
      <SetupProvider>
        <StudyDirectorGame />
      </SetupProvider>
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Start the study \(classic desk\)/i })
    );

    // Baseline on start does not spam audio.
    playTone.mockClear();
    playNoise.mockClear();
    animateSpy.mockClear();

    // Advance a day via "End day" -> dayRollover foley + flash/shake FX.
    fireEvent.click(screen.getByRole("button", { name: /^End day$/i }));
    expect(playTone).toHaveBeenCalled();
    expect(playNoise).toHaveBeenCalled();
    expect(animateSpy).toHaveBeenCalled();

    // Perform a site audit if available -> audit foley + FX.
    const auditButtons = screen.queryAllByRole("button", { name: /Audit/i });
    if (auditButtons.length > 0) {
      playTone.mockClear();
      animateSpy.mockClear();
      fireEvent.click(auditButtons[0]);
      expect(playTone).toHaveBeenCalled();
      expect(animateSpy).toHaveBeenCalled();
    }
  });

  it("keeps Classic Desk silent when sound is muted", () => {
    const engine = getSoundEngine();
    vi.spyOn(engine, "isSoundAllowed").mockReturnValue(false);
    const playTone = vi.spyOn(engine, "playTone").mockImplementation(() => {});
    const playNoise = vi
      .spyOn(engine, "playNoise")
      .mockImplementation(() => {});

    render(
      <SetupProvider>
        <StudyDirectorGame />
      </SetupProvider>
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Start the study \(classic desk\)/i })
    );
    fireEvent.click(screen.getByRole("button", { name: /^End day$/i }));

    expect(playTone).not.toHaveBeenCalled();
    expect(playNoise).not.toHaveBeenCalled();
  });

  it("mounts Walkable Office with data-sd-world and useArcadeFx flash overlay", () => {
    const { container } = render(
      <SetupProvider>
        <StudyDirectorWorld onExit={vi.fn()} />
      </SetupProvider>
    );

    const worldRoot = container.querySelector("[data-sd-world]");
    expect(worldRoot).not.toBeNull();
    const flashOverlay = worldRoot?.querySelector(
      "[aria-hidden='true'].pointer-events-none.absolute.inset-0"
    );
    expect(flashOverlay).not.toBeNull();
  });

  it("scopes .sd-enter, .sd-chip, and .sd-stamp to both [data-sd-desk] and [data-sd-world] with reduced-motion disables", () => {
    const cssPath = path.join(process.cwd(), "app/arcade/arcade.css");
    const css = fs.readFileSync(cssPath, "utf8");

    expect(css).toContain(
      "[data-sd-desk] .sd-enter,\n[data-sd-world] .sd-enter"
    );
    expect(css).toContain("[data-sd-desk] .sd-chip,\n[data-sd-world] .sd-chip");
    expect(css).toContain(
      "[data-sd-desk] .sd-stamp,\n[data-sd-world] .sd-stamp"
    );

    // Verify reduced-motion blocks disable animations for [data-sd-world] as well.
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\[data-sd-world\]\s+\.sd-enter[\s\S]*?animation:\s*none;/
    );
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\[data-sd-world\]\s+\.sd-chip[\s\S]*?animation:\s*none;/
    );
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\[data-sd-world\]\s+\.sd-stamp[\s\S]*?animation:\s*none;/
    );

    // Verify hit-stop pauses Classic Desk animations under no-preference motion.
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{[\s\S]*?\[data-sd-desk\]\[data-hit-stopped="true"\]\s+\.sd-enter[\s\S]*?\[data-sd-desk\]\[data-hit-stopped="true"\]\s+\.sd-chip[\s\S]*?\[data-sd-desk\]\[data-hit-stopped="true"\]\s+\.sd-stamp[\s\S]*?animation-play-state:\s*paused;/
    );
  });

  it("sets data-hit-stopped on Classic Desk stage, steps HitStopClock over RAF without duplicate loops, and clears on drain", () => {
    const pendingFrames = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      pendingFrames.set(id, cb);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      pendingFrames.delete(id);
    });
    const stepSpy = vi.spyOn(HitStopClock.prototype, "step");

    const { container } = render(
      <SetupProvider>
        <StudyDirectorGame />
      </SetupProvider>
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Start the study \(classic desk\)/i })
    );

    const desk = container.querySelector("[data-sd-desk]");
    expect(desk).not.toBeNull();
    expect(desk?.getAttribute("data-hit-stopped")).toBeNull();

    // Advance days until a crisis, deviation, or closeout triggers hit-stop.
    for (let i = 0; i < 20; i += 1) {
      if (desk?.getAttribute("data-hit-stopped") === "true") break;
      const endDayBtn = screen.queryByRole("button", { name: /^End day$/i });
      if (!endDayBtn) break;
      fireEvent.click(endDayBtn);
    }

    expect(desk?.getAttribute("data-hit-stopped")).toBe("true");
    expect(pendingFrames.size).toBe(1);

    // Back-to-back day transitions while frozen must not spawn duplicate RAF loops.
    const nextEndDayBtn = screen.queryByRole("button", { name: /^End day$/i });
    if (nextEndDayBtn) {
      fireEvent.click(nextEndDayBtn);
      expect(pendingFrames.size).toBe(1);
    }

    // Frame 1 establishes baseline timestamp.
    const [[firstId, firstCb]] = [...pendingFrames.entries()];
    pendingFrames.delete(firstId);
    firstCb(100);
    expect(desk?.getAttribute("data-hit-stopped")).toBe("true");
    expect(pendingFrames.size).toBe(1);

    // Frame 2 steps 20ms (still frozen for 60-90ms hit-stop).
    const [[secondId, secondCb]] = [...pendingFrames.entries()];
    pendingFrames.delete(secondId);
    secondCb(120);
    expect(stepSpy).toHaveBeenCalled();
    expect(desk?.getAttribute("data-hit-stopped")).toBe("true");
    expect(pendingFrames.size).toBe(1);

    // Frame 3 steps 150ms (drains remaining freeze and clears data-hit-stopped).
    const [[thirdId, thirdCb]] = [...pendingFrames.entries()];
    pendingFrames.delete(thirdId);
    thirdCb(270);
    expect(desk?.getAttribute("data-hit-stopped")).toBeNull();
    expect(pendingFrames.size).toBe(0);
  });

  it("cancels pending hit-stop RAF and clears data-hit-stopped on reset and unmount", () => {
    const pendingFrames = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      pendingFrames.set(id, cb);
      return id;
    });
    const cancelSpy = vi
      .spyOn(window, "cancelAnimationFrame")
      .mockImplementation((id) => {
        pendingFrames.delete(id);
      });

    const { container, unmount } = render(
      <SetupProvider>
        <StudyDirectorGame />
      </SetupProvider>
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Start the study \(classic desk\)/i })
    );

    const desk = container.querySelector("[data-sd-desk]");
    for (let i = 0; i < 20; i += 1) {
      if (desk?.getAttribute("data-hit-stopped") === "true") break;
      const endDayBtn = screen.queryByRole("button", { name: /^End day$/i });
      if (!endDayBtn) break;
      fireEvent.click(endDayBtn);
    }

    expect(desk?.getAttribute("data-hit-stopped")).toBe("true");
    expect(pendingFrames.size).toBe(1);

    unmount();

    expect(cancelSpy).toHaveBeenCalled();
    expect(pendingFrames.size).toBe(0);
    expect(desk?.getAttribute("data-hit-stopped")).toBeNull();
  });

  it("keeps data-hit-stopped off under prefers-reduced-motion", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
    );

    const triggerSpy = vi.spyOn(HitStopClock.prototype, "trigger");
    const { container } = render(
      <SetupProvider>
        <StudyDirectorGame />
      </SetupProvider>
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Start the study \(classic desk\)/i })
    );

    const desk = container.querySelector("[data-sd-desk]");
    for (let i = 0; i < 15; i += 1) {
      const endDayBtn = screen.queryByRole("button", { name: /^End day$/i });
      if (!endDayBtn) break;
      fireEvent.click(endDayBtn);
      expect(desk?.getAttribute("data-hit-stopped")).toBeNull();
    }

    expect(triggerSpy).not.toHaveBeenCalled();
  });

  it("does not recurse infinitely when requestAnimationFrame invokes callbacks synchronously", () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 0;
    });

    const { container } = render(
      <SetupProvider>
        <StudyDirectorGame />
      </SetupProvider>
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Start the study \(classic desk\)/i })
    );

    const desk = container.querySelector("[data-sd-desk]");
    expect(() => {
      for (let i = 0; i < 20; i += 1) {
        const endDayBtn = screen.queryByRole("button", { name: /^End day$/i });
        if (!endDayBtn) break;
        fireEvent.click(endDayBtn);
      }
    }).not.toThrow();
    expect(desk?.getAttribute("data-hit-stopped")).toBeNull();
  });
});
