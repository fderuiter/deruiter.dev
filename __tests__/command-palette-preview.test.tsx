/* eslint-disable @typescript-eslint/no-explicit-any */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandPalette } from "@/components/CommandPalette";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Mock audio provider functions
const mockPlayHover = vi.fn();
const mockPlaySubmit = vi.fn();
vi.mock("@/components/providers/AudioProvider", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/components/providers/AudioProvider")
    >();
  return {
    ...actual,
    useAudio: () => ({
      playHover: mockPlayHover,
      playSubmit: mockPlaySubmit,
      playSuccess: vi.fn(),
      playNote: vi.fn(),
      volume: 0.3,
      muted: false,
    }),
  };
});

// Mock Next.js router
const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

// Mock search provider state
let mockIsOpen = false;
const mockCloseSearch = vi.fn();
const mockSetIsOpen = vi.fn((val: boolean) => {
  mockIsOpen = val;
});

vi.mock("@/components/providers/SearchProvider", () => ({
  useSearch: () => ({
    isOpen: mockIsOpen,
    setIsOpen: mockSetIsOpen,
    closeSearch: mockCloseSearch,
  }),
}));

describe("Command Palette Preview Tooltips & Master-Detail Navigation Suite", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockIsOpen = false;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    // Mock fetch for case studies
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: "study-1",
          slug: "distributed-consensus",
          title: "Distributed Consensus Engine",
          primary_language: "Rust",
          tags: "Raft, Paxos, WebSockets",
        },
      ],
    } as Response);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    document.body.innerHTML = "";
  });

  it("renders closed by default", async () => {
    await act(async () => {
      root.render(<CommandPalette />);
    });

    expect(document.querySelector("#palette-results-list")).toBeNull();
    expect(document.querySelector("#palette-preview-pane")).toBeNull();
  });

  it("opens modal and displays master-detail 2-column layout with preview pane on desktop", async () => {
    mockIsOpen = true;

    await act(async () => {
      root.render(<CommandPalette />);
    });

    // Check combobox and listbox
    const combobox = document.querySelector('input[role="combobox"]');
    expect(combobox).not.toBeNull();

    const listbox = document.querySelector(
      '#palette-results-list[role="listbox"]'
    );
    expect(listbox).not.toBeNull();

    // Check master-detail preview pane
    const previewPane = document.querySelector("#palette-preview-pane");
    expect(previewPane).not.toBeNull();
    expect(previewPane?.classList.contains("md:flex")).toBe(true);
    expect(previewPane?.classList.contains("hidden")).toBe(true); // Hidden on mobile, md:flex on desktop

    // First item is active by default (Work Showcase Feed)
    const options = document.querySelectorAll('div[role="option"]');
    expect(options.length).toBeGreaterThan(0);
    expect(options[0].getAttribute("aria-selected")).toBe("true");

    // Preview pane shows active item's details
    expect(previewPane?.textContent).toContain("Work");
    expect(previewPane?.textContent).toContain("Next.js 16");
    expect(previewPane?.textContent).toContain("React 19");
    expect(previewPane?.textContent).toContain("Project Collection");
  });

  it("updates preview pane and triggers audio hover when navigating with arrow keys", async () => {
    mockIsOpen = true;

    await act(async () => {
      root.render(<CommandPalette />);
    });

    const combobox = document.querySelector(
      'input[role="combobox"]'
    ) as HTMLInputElement;
    expect(combobox).not.toBeNull();

    const previewPane = document.querySelector("#palette-preview-pane");
    expect(previewPane?.textContent).toContain("Work");

    // Press ArrowDown to navigate to second item (Blog)
    await act(async () => {
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });

    expect(mockPlayHover).toHaveBeenCalledTimes(1);
    expect(previewPane?.textContent).toContain("Blog");
    expect(previewPane?.textContent).toContain("Dispatches");
    expect(previewPane?.textContent).toContain("Engineering Writing");

    // Press ArrowDown again to navigate to third item (About System Architect)
    await act(async () => {
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });

    expect(mockPlayHover).toHaveBeenCalledTimes(2);
    expect(previewPane?.textContent).toContain(
      "About Frederick (Bio & Timeline)"
    );
    expect(previewPane?.textContent).toContain("Origin Story");
    expect(previewPane?.textContent).toContain("Mayo Clinic Operations");

    // Press ArrowDown again to navigate to fourth item (Say Hi & Connect)
    await act(async () => {
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });

    expect(mockPlayHover).toHaveBeenCalledTimes(3);
    expect(previewPane?.textContent).toContain("Contact");
    expect(previewPane?.textContent).toContain("Contact Form");

    // Press ArrowUp to move back
    await act(async () => {
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })
      );
    });

    expect(mockPlayHover).toHaveBeenCalledTimes(4);
    expect(previewPane?.textContent).toContain(
      "About Frederick (Bio & Timeline)"
    );
  });

  it("updates active preview when navigating or hovering over a list item", async () => {
    mockIsOpen = true;

    await act(async () => {
      root.render(<CommandPalette />);
    });

    const options = document.querySelectorAll('div[role="option"]');
    expect(options.length).toBeGreaterThan(4);

    // Hover or focus 5th option (Arcade Games Hub)
    await act(async () => {
      options[4].dispatchEvent(
        new MouseEvent("mouseover", {
          bubbles: true,
          relatedTarget: document.body,
        })
      );
    });

    const previewPane = document.querySelector("#palette-preview-pane");
    expect(previewPane?.textContent).toContain("Arcade");
    expect(previewPane?.textContent).toContain("Interactive 60 FPS");
    expect(previewPane?.textContent).toContain("Canvas 2D");
  });

  it("triggers playClick and navigates on Enter key or item click", async () => {
    mockIsOpen = true;

    await act(async () => {
      root.render(<CommandPalette />);
    });

    const combobox = document.querySelector(
      'input[role="combobox"]'
    ) as HTMLInputElement;

    // Navigate to Arcade Hub
    await act(async () => {
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      ); // index 1 (Blog)
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      ); // index 2 (About)
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      ); // index 3 (Contact)
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      ); // index 4 (Arcade)
    });

    // Press Enter
    await act(async () => {
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    expect(mockPlaySubmit).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/arcade");
  });

  it("enforces WAI-ARIA Combobox 1.2 accessibility standards", async () => {
    mockIsOpen = true;

    await act(async () => {
      root.render(<CommandPalette />);
    });

    const combobox = document.querySelector('input[role="combobox"]');
    expect(combobox?.getAttribute("aria-expanded")).toBe("true");
    expect(combobox?.getAttribute("aria-autocomplete")).toBe("list");
    expect(combobox?.getAttribute("aria-controls")).toBe(
      "palette-results-list"
    );
    expect(combobox?.getAttribute("aria-activedescendant")).toBe(
      "palette-option-nav-work"
    );

    const activeOption = document.querySelector(
      '#palette-option-nav-work[role="option"]'
    );
    expect(activeOption?.getAttribute("aria-selected")).toBe("true");
    expect(activeOption?.getAttribute("aria-describedby")).toBe(
      "palette-preview-pane"
    );
  });

  it("filters search results dynamically and renders empty state message when no items match", async () => {
    mockIsOpen = true;

    await act(async () => {
      root.render(<CommandPalette />);
    });

    const combobox = document.querySelector(
      'input[role="combobox"]'
    ) as HTMLInputElement;

    // Type query with no matches
    await act(async () => {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )?.set;
      nativeSetter?.call(combobox, "xyznonexistentquery12345");
      combobox.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const emptyMsg = document.body.textContent;
    expect(emptyMsg).toContain("No outcomes match search query.");
  });

  it("scrolls the active option into view on ArrowDown/ArrowUp without scrolling on hover", async () => {
    mockIsOpen = true;

    const scrollSpy = vi.fn();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollSpy;

    try {
      await act(async () => {
        root.render(<CommandPalette />);
      });

      const combobox = document.querySelector(
        'input[role="combobox"]'
      ) as HTMLInputElement;
      const listbox = document.querySelector("#palette-results-list");
      expect(listbox?.classList.contains("scroll-py-2.5")).toBe(true);
      const options = document.querySelectorAll('div[role="option"]');
      expect(options.length).toBeGreaterThan(2);

      // Hovering should not trigger scrollIntoView
      await act(async () => {
        options[2].dispatchEvent(
          new MouseEvent("mouseover", {
            bubbles: true,
            relatedTarget: document.body,
          })
        );
      });
      expect(scrollSpy).not.toHaveBeenCalled();

      // ArrowDown should trigger scrollIntoView({ block: "nearest" })
      await act(async () => {
        combobox.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
        );
      });
      expect(scrollSpy).toHaveBeenCalledWith({ block: "nearest" });
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      // ArrowUp should also trigger scrollIntoView({ block: "nearest" })
      await act(async () => {
        combobox.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })
        );
      });
      expect(scrollSpy).toHaveBeenCalledTimes(2);
      expect(scrollSpy).toHaveBeenLastCalledWith({ block: "nearest" });
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("highlights matched query ranges with mark spans and clears marks on empty query", async () => {
    mockIsOpen = true;

    await act(async () => {
      root.render(<CommandPalette />);
    });

    // Empty query should render no <mark> elements
    expect(
      document.querySelectorAll("#palette-results-list mark")
    ).toHaveLength(0);

    const combobox = document.querySelector(
      'input[role="combobox"]'
    ) as HTMLInputElement;
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    )?.set;

    // Fuzzy subsequence / prefix query
    await act(async () => {
      nativeSetter?.call(combobox, "arc");
      combobox.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const marks = document.querySelectorAll("#palette-results-list mark");
    expect(marks.length).toBeGreaterThan(0);
    expect(
      Array.from(marks).some((m) => m.textContent?.toLowerCase() === "arc")
    ).toBe(true);

    // Clearing the query removes all <mark> highlights
    await act(async () => {
      nativeSetter?.call(combobox, "");
      combobox.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(
      document.querySelectorAll("#palette-results-list mark")
    ).toHaveLength(0);
  });

  it("persists recent items in localStorage, surfaces them first on empty query, and prunes stale IDs", async () => {
    // Seed with a stale ID and a valid ID
    window.localStorage.setItem(
      "command-palette:recent-ids:v1",
      JSON.stringify(["stale-removed-id", "nav-blog"])
    );

    mockIsOpen = true;
    await act(async () => {
      root.render(<CommandPalette />);
    });

    // Stale ID is pruned; nav-blog is surfaced first with a Recent badge
    let options = document.querySelectorAll('div[role="option"]');
    expect(options[0].id).toBe("palette-option-nav-blog");
    expect(
      options[0].querySelector('[data-testid="palette-recent-badge"]')
    ).not.toBeNull();

    // Select Arcade option to push it to top of recents
    const arcadeOption = document.querySelector(
      "#palette-option-nav-arcade"
    ) as HTMLDivElement;
    expect(arcadeOption).not.toBeNull();

    await act(async () => {
      arcadeOption.click();
    });

    const stored = JSON.parse(
      window.localStorage.getItem("command-palette:recent-ids:v1") || "[]"
    );
    expect(stored[0]).toBe("nav-arcade");
    expect(stored).toContain("nav-blog");

    // Remount palette to verify persistence on next open
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    mockIsOpen = true;

    await act(async () => {
      root.render(<CommandPalette />);
    });

    options = document.querySelectorAll('div[role="option"]');
    expect(options[0].id).toBe("palette-option-nav-arcade");
    expect(options[1].id).toBe("palette-option-nav-blog");
  });

  it("offers a clear-query button and up to 3 closest-match recovery buttons on empty results", async () => {
    mockIsOpen = true;

    await act(async () => {
      root.render(<CommandPalette />);
    });

    const combobox = document.querySelector(
      'input[role="combobox"]'
    ) as HTMLInputElement;
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    )?.set;

    await act(async () => {
      nativeSetter?.call(combobox, "arcdezz");
      combobox.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(document.body.textContent).toContain(
      "No outcomes match search query."
    );

    const fallbackButtons = document.querySelectorAll(
      '[data-testid="palette-fallback-item"]'
    );
    expect(fallbackButtons.length).toBeGreaterThan(0);
    expect(fallbackButtons.length).toBeLessThanOrEqual(3);

    // Clicking Clear search restores the full list
    const clearButton = Array.from(document.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "Clear search"
    );
    expect(clearButton).toBeDefined();

    await act(async () => {
      clearButton?.click();
    });

    expect(combobox.value).toBe("");
    expect(
      document.querySelectorAll('div[role="option"]').length
    ).toBeGreaterThan(0);

    // Re-enter unmatched query and click a fallback suggestion to execute selection
    await act(async () => {
      nativeSetter?.call(combobox, "arcdezz");
      combobox.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const firstFallback = document.querySelector(
      '[data-testid="palette-fallback-item"]'
    ) as HTMLButtonElement;
    expect(firstFallback).not.toBeNull();

    await act(async () => {
      firstFallback.click();
    });

    expect(mockPlaySubmit).toHaveBeenCalled();
    expect(mockCloseSearch).toHaveBeenCalled();
  });

  it("does not persist ephemeral Easter egg items in recent localStorage history", async () => {
    mockIsOpen = true;

    await act(async () => {
      root.render(<CommandPalette />);
    });

    const combobox = document.querySelector(
      'input[role="combobox"]'
    ) as HTMLInputElement;
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    )?.set;

    await act(async () => {
      nativeSetter?.call(combobox, "418");
      combobox.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const teapotOption = document.querySelector(
      "#palette-option-easter-egg-418"
    ) as HTMLDivElement;
    expect(teapotOption).not.toBeNull();

    await act(async () => {
      teapotOption.click();
    });

    expect(
      window.localStorage.getItem("command-palette:recent-ids:v1")
    ).toBeNull();
  });
});
