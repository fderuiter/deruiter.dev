// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
} from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import { Navbar } from "@/components/Navbar";
import { AudioProvider } from "@/components/providers/AudioProvider";
import { PersonaProvider } from "@/components/providers/PersonaProvider";
import { A11yProvider } from "@/components/providers/A11yProvider";
import { SearchProvider } from "@/components/providers/SearchProvider";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

describe("Navbar overlay containment and layered Escape", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    global.ResizeObserver = class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    } as unknown as typeof ResizeObserver;
    window.matchMedia = vi.fn().mockImplementation((query: string) =>
      fromPartial<MediaQueryList>({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })
    );
  });

  afterEach(() => {
    cleanup();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function renderLayoutWithNavbar() {
    return render(
      <A11yProvider>
        <PersonaProvider>
          <SearchProvider>
            <AudioProvider>
              <Navbar />
              <main id="main-content" tabIndex={-1}>
                <button type="button">Main action</button>
              </main>
              <footer data-testid="site-footer">Footer</footer>
            </AudioProvider>
          </SearchProvider>
        </PersonaProvider>
      </A11yProvider>
    );
  }

  it("marks header, main, and footer inert when mobile drawer opens and restores them + focus via close button", () => {
    renderLayoutWithNavbar();

    const header = document.querySelector("header") as HTMLElement;
    const main = document.getElementById("main-content") as HTMLElement;
    const footer = screen.getByTestId("site-footer");
    const openBtn = screen.getByRole("button", {
      name: "Open navigation menu",
    });

    openBtn.focus();
    fireEvent.click(openBtn);

    const drawer = document.getElementById("mobile-navigation");
    expect(drawer).not.toBeNull();
    expect(header.inert).toBe(true);
    expect(header.getAttribute("aria-hidden")).toBe("true");
    expect(main.inert).toBe(true);
    expect(main.getAttribute("aria-hidden")).toBe("true");
    expect(footer.inert).toBe(true);
    expect(footer.getAttribute("aria-hidden")).toBe("true");

    const closeBtn = screen.getByRole("button", {
      name: "Close navigation menu",
    });
    expect(drawer?.contains(closeBtn)).toBe(true);

    fireEvent.click(closeBtn);
    act(() => {
      vi.advanceTimersByTime(50);
    });

    expect(document.getElementById("mobile-navigation")).toBeNull();
    expect(header.inert).toBe(false);
    expect(header.getAttribute("aria-hidden")).toBeNull();
    expect(main.inert).toBe(false);
    expect(main.getAttribute("aria-hidden")).toBeNull();
    expect(footer.inert).toBe(false);
    expect(footer.getAttribute("aria-hidden")).toBeNull();
    expect(document.activeElement).toBe(openBtn);
  });

  it("dismisses a focused tooltip inside PreferencesMenu before closing the menu on Escape", () => {
    renderLayoutWithNavbar();

    const prefsTrigger = screen.getByRole("button", {
      name: /Open navigation preferences/i,
    });
    prefsTrigger.focus();
    fireEvent.click(prefsTrigger);

    const storyBtn = screen.getByRole("button", { name: "STORY" });
    storyBtn.focus();
    fireEvent.focus(storyBtn);
    expect(screen.getByRole("tooltip")).toBeTruthy();

    // First Escape closes only the tooltip.
    fireEvent.keyDown(storyBtn, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(document.getElementById("navigation-preferences")).not.toBeNull();
    expect(document.activeElement).toBe(storyBtn);

    // Second Escape closes PreferencesMenu and returns focus to prefsTrigger.
    fireEvent.keyDown(storyBtn, { key: "Escape" });
    expect(document.getElementById("navigation-preferences")).toBeNull();
    expect(document.activeElement).toBe(prefsTrigger);
  });
});
