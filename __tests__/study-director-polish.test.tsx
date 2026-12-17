// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getSoundEngine } from "@/lib/audio";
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
  });
});
