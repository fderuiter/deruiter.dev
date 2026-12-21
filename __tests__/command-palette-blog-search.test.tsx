// @vitest-environment jsdom
import React from "react";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CommandPalette } from "@/components/CommandPalette";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

vi.mock("@/components/providers/AudioProvider", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/components/providers/AudioProvider")
    >();
  return {
    ...actual,
    useAudio: () => ({
      playHover: vi.fn(),
      playSubmit: vi.fn(),
      playSuccess: vi.fn(),
      playNote: vi.fn(),
      volume: 0.3,
      muted: false,
    }),
  };
});

const mockCloseSearch = vi.fn();
const mockSetIsOpen = vi.fn();
let mockIsOpen = true;

vi.mock("@/components/providers/SearchProvider", () => ({
  useSearch: () => ({
    isOpen: mockIsOpen,
    setIsOpen: mockSetIsOpen,
    closeSearch: mockCloseSearch,
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

describe("CommandPalette blog search and graceful degradation", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockIsOpen = true;
  });

  afterEach(() => {
    cleanup();
    global.fetch = originalFetch;
  });

  it("fetches /api/blog alongside /api/case-studies, renders Dispatch badge, and navigates to /blog/[slug]", async () => {
    global.fetch = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/blog")) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                slug: "streaming-odm-validation",
                title: "Streaming ODM Validation in TypeScript",
                dek: "Keeping clinical XML parsing bounded in memory.",
                pillar: "clinical-data-engineering",
                pillarLabel: "Clinical Data Engineering & CDISC Standards",
                tags: ["cdisc", "odm", "streaming"],
                publishedAt: "2026-11-16T17:00:00.000Z",
                updatedAt: "2026-11-16T17:00:00.000Z",
                readingTimeMinutes: 11,
                heroImageUrl: null,
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );
      }

      return Promise.resolve(
        new Response(
          JSON.stringify([
            {
              id: "study-1",
              slug: "clinical-data-mapper",
              title: "Clinical Data Mapper: From ODM to SDTM",
              primary_language: "TypeScript",
              tags: "CDISC, ODM, SDTM",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    });

    render(<CommandPalette />);

    const input = await screen.findByRole("combobox");
    fireEvent.change(input, { target: { value: "Streaming ODM" } });

    const optionRow = await waitFor(() => {
      const el = document.querySelector(
        '#palette-option-blog-streaming-odm-validation[role="option"]'
      );
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(optionRow.textContent).toContain("Dispatch");
    expect(optionRow.textContent).toContain(
      "Streaming ODM Validation in TypeScript"
    );

    fireEvent.click(optionRow);

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/blog/streaming-odm-validation");
    });
  });

  it("preserves case study search results when /api/blog fails", async () => {
    global.fetch = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/blog")) {
        return Promise.reject(new Error("blog api unavailable"));
      }

      return Promise.resolve(
        new Response(
          JSON.stringify([
            {
              id: "study-1",
              slug: "clinical-data-mapper",
              title: "Clinical Data Mapper: From ODM to SDTM",
              primary_language: "TypeScript",
              tags: "CDISC, ODM, SDTM",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    });

    render(<CommandPalette />);

    const input = await screen.findByRole("combobox");
    fireEvent.change(input, { target: { value: "Clinical Data Mapper" } });

    const studyOption = await waitFor(() => {
      const el = document.querySelector(
        '#palette-option-study-1[role="option"]'
      );
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(studyOption.textContent).toContain(
      "Clinical Data Mapper: From ODM to SDTM"
    );
  });
});
