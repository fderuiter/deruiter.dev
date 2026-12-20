// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Configure React 19 act environment
(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  SearchProvider,
  useSearch,
} from "@/components/providers/SearchProvider";
import { AudioProvider } from "@/components/providers/AudioProvider";
const MockRetroLabyrinth = () => <div>SYSTEM_LABYRINTH.EXE</div>;

vi.mock("next/dynamic", () => ({
  default: () => {
    return function MockDynamic(props: Record<string, unknown>) {
      return React.createElement(MockRetroLabyrinth, props);
    };
  },
}));

import { UnifiedErrorLayout } from "@/components/UnifiedErrorLayout";

describe("SearchProvider & useSearch Context", () => {
  it("should throw an error when useSearch is used outside of a SearchProvider", () => {
    expect(() => {
      useSearch();
    }).toThrow();
  });

  it("should export UnifiedErrorLayout and make it available", () => {
    expect(UnifiedErrorLayout).toBeDefined();
    expect(typeof UnifiedErrorLayout).toBe("function");
  });
});

describe("UnifiedErrorLayout JSDOM state and interactivity", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);

    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: vi.fn((key: string) => storage.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => storage.set(key, value)),
      removeItem: vi.fn((key: string) => storage.delete(key)),
      clear: vi.fn(() => storage.clear()),
      key: vi.fn((index: number) => Array.from(storage.keys())[index] ?? null),
      get length() {
        return storage.size;
      },
    });

    // Mock global fetch to return clean responses and prevent error logs
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        if (url.includes("/api/case-studies")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve([
                {
                  id: "1",
                  slug: "clinical-mapper",
                  title: "Clinical Mapper",
                  primary_language: "Python",
                  tags: "Clinical",
                },
              ]),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({}),
        });
      })
    );
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    document.body.removeChild(container);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders with badge, title and description", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(
        <AudioProvider>
          <SearchProvider>
            <UnifiedErrorLayout
              badge="TEST_BADGE"
              title="Test Title"
              description="Test description text"
              showRetroLabyrinth={false}
            />
          </SearchProvider>
        </AudioProvider>
      );
    });

    expect(container.textContent).toContain("TEST_BADGE");
    expect(container.textContent).toContain("Test Title");
    expect(container.textContent).toContain("Test description text");
    expect(container.textContent).not.toContain("SYSTEM_LABYRINTH.EXE");
  });

  it("keeps Insert Coin preview mounted on focus and activates RetroLabyrinth on explicit click or keyboard Enter/Space", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(
        <AudioProvider>
          <SearchProvider>
            <UnifiedErrorLayout
              badge="TEST_BADGE"
              title="Test Title"
              description="Test description text"
              showRetroLabyrinth={true}
            />
          </SearchProvider>
        </AudioProvider>
      );
    });

    // Check preview graphic prompt and plain arcade labels are rendered initially
    expect(container.textContent).toContain("INSERT COIN");
    expect(container.textContent).toContain("RETRO LABYRINTH");
    expect(container.textContent).toContain("READY");
    expect(container.textContent).not.toContain("SYSTEM_LABYRINTH.EXE");
    expect(container.textContent).not.toContain("IDLE_STANDBY");
    expect(container.textContent).toContain(
      "CLICK OR PRESS ENTER TO LAUNCH MINI-GAME"
    );

    // Decorative coordinate readout must be hidden from assistive tech
    const coords = container.querySelector('[aria-hidden="true"]');
    expect(coords?.textContent).toContain("LOC_X:");

    const preview = container.querySelector(
      '[data-testid="insert-coin-preview"]'
    ) as HTMLDivElement;
    expect(preview).not.toBeNull();

    // Focusing the preview via keyboard Tab must NOT unmount or activate the game (WCAG 2.2 SC 3.2.1)
    await act(async () => {
      preview.focus();
      preview.dispatchEvent(new FocusEvent("focus", { bubbles: true }));
    });
    expect(
      container.querySelector('[data-testid="insert-coin-preview"]')
    ).not.toBeNull();
    expect(container.textContent).not.toContain("SYSTEM_LABYRINTH.EXE");

    // Pressing Enter activates the game
    await act(async () => {
      preview.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    // Verify game component is mounted after explicit activation
    expect(container.textContent).toContain("SYSTEM_LABYRINTH.EXE");
  });

  it("activates RetroLabyrinth on Space keydown as well as click", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(
        <AudioProvider>
          <SearchProvider>
            <UnifiedErrorLayout
              badge="TEST_BADGE"
              title="Test Title"
              description="Test description text"
              showRetroLabyrinth={true}
            />
          </SearchProvider>
        </AudioProvider>
      );
    });

    const preview = container.querySelector(
      '[data-testid="insert-coin-preview"]'
    ) as HTMLDivElement;
    expect(preview).not.toBeNull();

    await act(async () => {
      preview.dispatchEvent(
        new KeyboardEvent("keydown", { key: " ", bubbles: true })
      );
    });

    expect(container.textContent).toContain("SYSTEM_LABYRINTH.EXE");
  });

  it("focuses on the search button when clicked", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(
        <AudioProvider>
          <SearchProvider>
            <UnifiedErrorLayout
              badge="TEST_BADGE"
              title="Test Title"
              description="Test description text"
              showRetroLabyrinth={false}
            />
          </SearchProvider>
        </AudioProvider>
      );
    });

    const searchButton = container.querySelector("button") as HTMLButtonElement;
    expect(searchButton).toBeDefined();
    expect(searchButton.textContent).toBe("Search Site");

    await act(async () => {
      searchButton.click();
    });

    // Check if the search button becomes the focused element
    expect(document.activeElement).toBe(searchButton);
  });

  it("derives client canonical URL and displays requested invalid path once mounted", async () => {
    const originalLocation = window.location;
    vi.stubGlobal("location", {
      ...originalLocation,
      href: "https://example.com/missing-test-path",
      pathname: "/missing-test-path",
      origin: "https://example.com",
    });

    await act(async () => {
      root = createRoot(container);
      root.render(
        <AudioProvider>
          <SearchProvider>
            <UnifiedErrorLayout
              badge="TEST_BADGE"
              title="Test Title"
              description="Test description text"
            />
          </SearchProvider>
        </AudioProvider>
      );
    });

    // Check invalid requested path is rendered on mount
    expect(container.textContent).toContain("Requested Address");
    expect(container.textContent).toContain("/missing-test-path");

    // Check canonical link matches client window location href
    const canonicalLink = document.head.querySelector('link[rel="canonical"]');
    expect(canonicalLink?.getAttribute("href")).toBe(
      "https://example.com/missing-test-path"
    );
  });
});
