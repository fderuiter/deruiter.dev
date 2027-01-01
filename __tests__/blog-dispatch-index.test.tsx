// @vitest-environment jsdom
import React from "react";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  within,
  act,
} from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  CONTENT_PILLAR_CATALOG,
  getContentPillarLabel,
} from "@/lib/blog/presets";
import { CONTENT_PILLARS } from "@/lib/blog/types";
import {
  BlogDispatchIndex,
  type SerializedBlogPostSummary,
} from "@/components/blog/BlogDispatchIndex";

vi.mock("@/lib/blog", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/blog")>("@/lib/blog");
  return {
    ...actual,
    getAllPublishedBlogPosts: vi.fn(),
    getBlogPostBySlug: vi.fn(),
  };
});

vi.mock("@/lib/services/case-study", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/services/case-study")
  >("@/lib/services/case-study");
  return {
    ...actual,
    ListPublishedCaseStudiesHandler: vi.fn(function (
      this: Record<string, unknown>
    ) {
      this.execute = vi.fn().mockResolvedValue({ success: true, data: [] });
    }),
    ListCaseStudyListItemsHandler: vi.fn(function (
      this: Record<string, unknown>
    ) {
      this.execute = vi.fn().mockResolvedValue({ success: true, data: [] });
    }),
    GetCaseStudyBySlugHandler: vi.fn(function (this: Record<string, unknown>) {
      this.execute = vi.fn().mockResolvedValue({ success: true, data: null });
    }),
  };
});

import { getAllPublishedBlogPosts, getBlogPostBySlug } from "@/lib/blog";
import {
  GetCaseStudyBySlugHandler,
  ListCaseStudyListItemsHandler,
  ListPublishedCaseStudiesHandler,
} from "@/lib/services/case-study";
import BlogIndexPage, { revalidate as blogRevalidate } from "@/app/blog/page";
import BlogPostPage from "@/app/blog/[slug]/page";
import CaseStudyPage from "@/app/case-studies/[slug]/page";

const SAMPLE_POSTS: SerializedBlogPostSummary[] = [
  {
    slug: "clinical-trial-pipelines",
    title: "Clinical Trial Data Pipelines",
    dek: "Deterministic CDISC validation from protocol to submission.",
    pillar: "clinical-data-engineering",
    tags: ["cdisc", "odm", "python", "extra-fourth-tag"],
    publishedAt: "2026-11-16T17:00:00.000Z",
    updatedAt: "2026-11-16T17:00:00.000Z",
    readingTimeMinutes: 14,
    heroImageUrl: null,
  },
  {
    slug: "verified-rust-solvers",
    title: "Verified Rust Solvers",
    dek: "Keeping equations and implementations locked together in CI.",
    pillar: "formal-verification",
    tags: ["rust", "ast", "proof"],
    publishedAt: "2026-11-22T17:00:00.000Z",
    updatedAt: "2026-11-22T17:00:00.000Z",
    readingTimeMinutes: 9,
    heroImageUrl: null,
  },
  {
    slug: "short-field-note",
    title: "Short Field Note",
    dek: "Quick lessons from shipping browser tools.",
    pillar: "field-notes",
    tags: ["reliability"],
    publishedAt: "2026-10-05T00:00:00.000Z",
    updatedAt: "2026-10-05T00:00:00.000Z",
    readingTimeMinutes: 0,
    heroImageUrl: null,
  },
];

describe("getContentPillarLabel", () => {
  it("resolves every ContentPillar through CONTENT_PILLAR_CATALOG", () => {
    for (const pillar of CONTENT_PILLARS) {
      expect(getContentPillarLabel(pillar)).toBe(
        CONTENT_PILLAR_CATALOG[pillar].label
      );
      expect(getContentPillarLabel(pillar)).not.toBe(pillar);
    }
  });

  it("falls back safely for unknown or empty pillar slugs", () => {
    expect(getContentPillarLabel("custom-research-pillar")).toBe(
      "Custom Research Pillar"
    );
    expect(getContentPillarLabel("")).toBe("");
  });
});

describe("BlogDispatchIndex client filtering and metadata", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/blog");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "/blog");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });

  it("renders resolved pillar labels with counts, UTC <time> dates, positive reading times, and at most 3 tags", () => {
    const { container } = render(<BlogDispatchIndex posts={SAMPLE_POSTS} />);

    // Human-readable pillar labels appear with per-pillar counts on buttons and labels on cards
    const pillarGroup = screen.getByRole("group", {
      name: "Filter dispatches by topic pillar",
    });
    expect(
      within(pillarGroup).getByRole("button", { name: "All (3)" })
    ).toBeDefined();
    expect(
      within(pillarGroup).getByRole("button", {
        name: "Clinical Data Engineering & CDISC Standards (1)",
      })
    ).toBeDefined();
    expect(
      within(pillarGroup).getByRole("button", {
        name: "Formal Verification & AST/Compiler Theory (1)",
      })
    ).toBeDefined();
    expect(
      within(pillarGroup).getByRole("button", {
        name: "Field Notes: Make Things Better (1)",
      })
    ).toBeDefined();
    expect(
      screen.getByText("Clinical Data Engineering & CDISC Standards")
    ).toBeDefined();
    expect(
      screen.getByText("Formal Verification & AST/Compiler Theory")
    ).toBeDefined();
    expect(container.textContent).not.toContain("clinical-data-engineering");
    expect(container.textContent).not.toContain("formal-verification");
    expect(container.textContent).not.toContain("field-notes");

    // Pagination bar is omitted when 12 or fewer dispatches match
    expect(screen.queryByRole("navigation", { name: "Pagination" })).toBeNull();

    // Semantic <time> elements formatted in UTC
    const times = Array.from(container.querySelectorAll("time"));
    expect(times).toHaveLength(3);
    expect(times[0].getAttribute("datetime")).toBe("2026-11-16T17:00:00.000Z");
    expect(times[0].textContent).toBe("Nov 16, 2026");

    // Positive reading times render; 0 / null reading time omitted
    expect(screen.getByText("14 min read")).toBeDefined();
    expect(screen.getByText("9 min read")).toBeDefined();
    expect(screen.queryByText("0 min read")).toBeNull();

    // Up to 3 tags per card
    expect(screen.getByText("#cdisc")).toBeDefined();
    expect(screen.getByText("#odm")).toBeDefined();
    expect(screen.getByText("#python")).toBeDefined();
    expect(screen.queryByText("#extra-fourth-tag")).toBeNull();
  });

  it("filters by pillar, updates #pillar in URL hash, and persists across remount", () => {
    const { unmount } = render(<BlogDispatchIndex posts={SAMPLE_POSTS} />);

    const pillarGroup = screen.getByRole("group", {
      name: "Filter dispatches by topic pillar",
    });
    const formalButton = within(pillarGroup).getByRole("button", {
      name: "Formal Verification & AST/Compiler Theory (1)",
    });

    expect(formalButton.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(formalButton);

    expect(window.location.hash).toBe("#pillar=formal-verification");
    expect(formalButton.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Verified Rust Solvers")).toBeDefined();
    expect(screen.queryByText("Clinical Trial Data Pipelines")).toBeNull();

    // Simulate navigating away and returning via browser Back (fresh mount with hash)
    unmount();
    render(<BlogDispatchIndex posts={SAMPLE_POSTS} />);

    const restoredGroup = screen.getByRole("group", {
      name: "Filter dispatches by topic pillar",
    });
    const restoredFormalButton = within(restoredGroup).getByRole("button", {
      name: "Formal Verification & AST/Compiler Theory (1)",
    });
    expect(restoredFormalButton.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Verified Rust Solvers")).toBeDefined();
    expect(screen.queryByText("Clinical Trial Data Pipelines")).toBeNull();
  });

  it("filters by tag chip, clears active tag, and shows resettable empty state for zero-match combinations", () => {
    render(<BlogDispatchIndex posts={SAMPLE_POSTS} />);

    // Click tag chip on card
    const cdiscChip = screen.getByRole("button", { name: "#cdisc" });
    fireEvent.click(cdiscChip);

    expect(window.location.hash).toBe("#tag=cdisc");
    expect(screen.getByText("Clinical Trial Data Pipelines")).toBeDefined();
    expect(screen.queryByText("Verified Rust Solvers")).toBeNull();

    const clearTagBtn = screen.getByRole("button", {
      name: "Clear tag filter cdisc",
    });
    expect(clearTagBtn.className).toContain("items-center");
    expect(clearTagBtn.className).toContain("min-h-6");
    expect(clearTagBtn.className).toContain("min-w-6");
    expect(clearTagBtn.className).toContain("pointer-coarse:min-h-11");
    expect(clearTagBtn.className).toContain("pointer-coarse:min-w-11");

    // Combine with non-matching pillar -> zero-match empty state
    const pillarGroup = screen.getByRole("group", {
      name: "Filter dispatches by topic pillar",
    });
    const formalButton = within(pillarGroup).getByRole("button", {
      name: "Formal Verification & AST/Compiler Theory (1)",
    });
    fireEvent.click(formalButton);

    expect(window.location.hash).toContain("pillar=formal-verification");
    expect(window.location.hash).toContain("tag=cdisc");
    expect(
      screen.getByText("No dispatches match the active filters.")
    ).toBeDefined();

    // Reset filters restores all cards and clears hash
    const resetButton = screen.getByRole("button", { name: "Reset filters" });
    fireEvent.click(resetButton);

    expect(window.location.hash).toBe("");
    expect(screen.getByText("Clinical Trial Data Pipelines")).toBeDefined();
    expect(screen.getByText("Verified Rust Solvers")).toBeDefined();
    expect(screen.getByText("Short Field Note")).toBeDefined();
  });

  it("filters by #q= keyword across title, dek, and tags and clears #q= on Reset filters", () => {
    render(<BlogDispatchIndex posts={SAMPLE_POSTS} />);

    const searchInput = screen.getByRole("searchbox", {
      name: "Search dispatches by keyword",
    });

    // Match by dek keyword
    fireEvent.change(searchInput, { target: { value: "equations" } });
    expect(window.location.hash).toBe("#q=equations");
    expect(screen.getByText("Verified Rust Solvers")).toBeDefined();
    expect(screen.queryByText("Clinical Trial Data Pipelines")).toBeNull();

    // Match by tag keyword (even fourth tag beyond visible chip limit)
    fireEvent.change(searchInput, { target: { value: "extra-fourth-tag" } });
    expect(window.location.hash).toBe("#q=extra-fourth-tag");
    expect(screen.getByText("Clinical Trial Data Pipelines")).toBeDefined();
    expect(screen.queryByText("Verified Rust Solvers")).toBeNull();

    // Combine with non-matching pillar -> empty state -> Reset filters clears #q=
    const pillarGroup = screen.getByRole("group", {
      name: "Filter dispatches by topic pillar",
    });
    const formalButton = within(pillarGroup).getByRole("button", {
      name: "Formal Verification & AST/Compiler Theory (1)",
    });
    fireEvent.click(formalButton);
    expect(
      screen.getByText("No dispatches match the active filters.")
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(window.location.hash).toBe("");
    expect((searchInput as HTMLInputElement).value).toBe("");
    expect(screen.getByText("Clinical Trial Data Pipelines")).toBeDefined();
    expect(screen.getByText("Verified Rust Solvers")).toBeDefined();
    expect(screen.getByText("Short Field Note")).toBeDefined();
  });

  it("shows Clear all filters for any single or combined active filter and resets pillar, tag, q, and page", () => {
    const manyPosts = buildPaginatedPosts(25);
    render(<BlogDispatchIndex posts={manyPosts} />);

    // Hidden when no filters are active
    expect(
      screen.queryByRole("button", { name: "Clear all filters" })
    ).toBeNull();

    // Active pillar only
    const pillarGroup = screen.getByRole("group", {
      name: "Filter dispatches by topic pillar",
    });
    fireEvent.click(
      within(pillarGroup).getByRole("button", {
        name: /Clinical Data Engineering & CDISC Standards/,
      })
    );
    expect(
      screen.getByRole("button", { name: "Clear all filters" })
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Clear all filters" }));
    expect(window.location.hash).toBe("");
    expect(
      screen.queryByRole("button", { name: "Clear all filters" })
    ).toBeNull();

    // Active search query only
    const searchInput = screen.getByRole("searchbox", {
      name: "Search dispatches by keyword",
    });
    fireEvent.change(searchInput, { target: { value: "Dispatch 01" } });
    expect(
      screen.getByRole("button", { name: "Clear all filters" })
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Clear all filters" }));
    expect(window.location.hash).toBe("");
    expect((searchInput as HTMLInputElement).value).toBe("");

    // Active tag only + navigate to page 2 -> Clear all filters resets everything
    fireEvent.click(screen.getAllByRole("button", { name: "#shared-tag" })[0]);
    expect(
      screen.getByRole("button", { name: "Clear all filters" })
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Page 2" }));
    expect(window.location.hash).toContain("tag=shared-tag");
    expect(window.location.hash).toContain("page=2");

    fireEvent.click(screen.getByRole("button", { name: "Clear all filters" }));
    expect(window.location.hash).toBe("");
    expect(
      screen.queryByRole("button", { name: "Clear all filters" })
    ).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "Page 1" })
        .getAttribute("aria-current")
    ).toBe("page");
  });

  it("paginates 84 dispatches into 7 pages of 12 (48 grid tab stops), syncs #page, and omits page on page 1", () => {
    const posts84 = buildPaginatedPosts(84);
    const { container, unmount } = render(
      <BlogDispatchIndex posts={posts84} />
    );

    // 12 articles per page, each with 1 link + 3 tag buttons = 48 interactive controls
    const articles = container.querySelectorAll("article");
    expect(articles).toHaveLength(12);
    const gridControls = Array.from(articles).reduce(
      (sum, article) => sum + article.querySelectorAll("a, button").length,
      0
    );
    expect(gridControls).toBe(48);

    // All 6 pillars display accurate per-pillar counts alongside All (84)
    const pillarGroup = screen.getByRole("group", {
      name: "Filter dispatches by topic pillar",
    });
    expect(
      within(pillarGroup).getByRole("button", { name: "All (84)" })
    ).toBeDefined();
    for (const pillar of CONTENT_PILLARS) {
      expect(
        within(pillarGroup).getByRole("button", {
          name: `${getContentPillarLabel(pillar)} (14)`,
        })
      ).toBeDefined();
    }

    // aria-live status announces visible range and total
    const liveStatus = container.querySelector('p[aria-live="polite"]');
    expect(liveStatus?.textContent).toBe("Showing 1-12 of 84 dispatches");

    // Semantic Pagination nav with pages 1..7 and aria-current="page"
    const paginationNav = screen.getByRole("navigation", {
      name: "Pagination",
    });
    const prevBtn = within(paginationNav).getByRole("button", {
      name: "Previous page",
    }) as HTMLButtonElement;
    const nextBtn = within(paginationNav).getByRole("button", {
      name: "Next page",
    }) as HTMLButtonElement;
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);

    for (let page = 1; page <= 7; page += 1) {
      const pageBtn = within(paginationNav).getByRole("button", {
        name: `Page ${page}`,
      });
      expect(pageBtn.getAttribute("aria-current")).toBe(
        page === 1 ? "page" : null
      );
      expect(pageBtn.className).toContain("min-h-11");
      expect(pageBtn.className).toContain("min-w-11");
    }

    // Navigate to page 2 -> hash updates, cards 13..24 render, status updates
    fireEvent.click(
      within(paginationNav).getByRole("button", { name: "Page 2" })
    );
    expect(window.location.hash).toBe("#page=2");
    expect(screen.getByText("Dispatch 13")).toBeDefined();
    expect(screen.getByText("Dispatch 24")).toBeDefined();
    expect(screen.queryByText("Dispatch 01")).toBeNull();
    expect(liveStatus?.textContent).toBe("Showing 13-24 of 84 dispatches");

    // Remount (simulating navigating to a post and pressing Browser Back) restores page 2
    unmount();
    const { container: remountContainer } = render(
      <BlogDispatchIndex posts={posts84} />
    );
    expect(screen.getByText("Dispatch 13")).toBeDefined();
    expect(
      screen
        .getByRole("button", { name: "Page 2" })
        .getAttribute("aria-current")
    ).toBe("page");
    expect(
      remountContainer.querySelector('p[aria-live="polite"]')?.textContent
    ).toBe("Showing 13-24 of 84 dispatches");

    // Navigating back to page 1 omits page from the URL hash
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(window.location.hash).toBe("");
    expect(screen.getByText("Dispatch 01")).toBeDefined();
    expect(
      screen
        .getByRole("button", { name: "Page 1" })
        .getAttribute("aria-current")
    ).toBe("page");

    // Navigating to page 7 disables Next
    fireEvent.click(screen.getByRole("button", { name: "Page 7" }));
    expect(window.location.hash).toBe("#page=7");
    expect(
      (screen.getByRole("button", { name: "Next page" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(screen.getByText("Dispatch 84")).toBeDefined();
  });

  it("resets page to 1 on pillar, tag, or search changes and clamps out-of-range or invalid #page values", () => {
    const posts25 = buildPaginatedPosts(25);

    // Out-of-range page=99 clamps to last valid page (page 3, single item 25 of 25)
    window.history.replaceState(null, "", "/blog#page=99");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    const { container } = render(<BlogDispatchIndex posts={posts25} />);

    expect(
      screen
        .getByRole("button", { name: "Page 3" })
        .getAttribute("aria-current")
    ).toBe("page");
    expect(screen.getByText("Dispatch 25")).toBeDefined();
    expect(container.querySelector('p[aria-live="polite"]')?.textContent).toBe(
      "Showing 25 of 25 dispatches"
    );

    // Invalid non-numeric page=abc falls back to page 1
    act(() => {
      window.history.replaceState(null, "", "/blog#page=abc");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(
      screen
        .getByRole("button", { name: "Page 1" })
        .getAttribute("aria-current")
    ).toBe("page");
    expect(screen.getByText("Dispatch 01")).toBeDefined();

    // Zero / negative page clamps to page 1
    act(() => {
      window.history.replaceState(null, "", "/blog#page=0");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(
      screen
        .getByRole("button", { name: "Page 1" })
        .getAttribute("aria-current")
    ).toBe("page");

    // Moving to page 2 then selecting a pillar resets page and omits #page
    fireEvent.click(screen.getByRole("button", { name: "Page 2" }));
    expect(window.location.hash).toBe("#page=2");

    const pillarGroup = screen.getByRole("group", {
      name: "Filter dispatches by topic pillar",
    });
    fireEvent.click(
      within(pillarGroup).getByRole("button", {
        name: /Clinical Data Engineering & CDISC Standards/,
      })
    );
    expect(window.location.hash).toBe("#pillar=clinical-data-engineering");
    expect(container.querySelector('p[aria-live="polite"]')?.textContent).toBe(
      "Showing 1-5 of 5 dispatches (25 total)"
    );

    // Clear filters, go to page 2, then type a search query -> resets page
    fireEvent.click(screen.getByRole("button", { name: "Clear all filters" }));
    fireEvent.click(screen.getByRole("button", { name: "Page 2" }));
    expect(window.location.hash).toBe("#page=2");

    const searchInput = screen.getByRole("searchbox", {
      name: "Search dispatches by keyword",
    });
    fireEvent.change(searchInput, { target: { value: "Dispatch" } });
    expect(window.location.hash).toBe("#q=Dispatch");
    expect(
      screen
        .getByRole("button", { name: "Page 1" })
        .getAttribute("aria-current")
    ).toBe("page");

    // Go to page 2 while search is active, then click a tag -> resets page
    fireEvent.click(screen.getByRole("button", { name: "Page 2" }));
    expect(window.location.hash).toContain("page=2");
    fireEvent.click(screen.getAllByRole("button", { name: "#shared-tag" })[0]);
    expect(window.location.hash).not.toContain("page=");
    expect(window.location.hash).toContain("tag=shared-tag");
  });
});

function buildPaginatedPosts(count: number): SerializedBlogPostSummary[] {
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    const pillar = CONTENT_PILLARS[index % CONTENT_PILLARS.length];
    return {
      slug: `dispatch-${number}`,
      title: `Dispatch ${number}`,
      dek: `Technical summary for dispatch ${number}.`,
      pillar,
      tags: ["shared-tag", `topic-${index % 4}`, `tag-${number}`, "extra-tag"],
      publishedAt: `2026-11-${String((index % 28) + 1).padStart(2, "0")}T12:00:00.000Z`,
      updatedAt: `2026-11-${String((index % 28) + 1).padStart(2, "0")}T12:00:00.000Z`,
      readingTimeMinutes: 8,
      heroImageUrl: null,
    };
  });
}

describe("Editorial label leaks and RSS visibility", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "IntersectionObserver",
      vi.fn(function (this: Record<string, unknown>) {
        this.observe = vi.fn();
        this.unobserve = vi.fn();
        this.disconnect = vi.fn();
      })
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("BlogIndexPage keeps revalidate = 86400 and renders visible RSS Feed link to /blog/rss.xml", async () => {
    expect(blogRevalidate).toBe(86400);

    vi.mocked(getAllPublishedBlogPosts).mockResolvedValue([
      {
        slug: "clinical-trial-pipelines",
        title: "Clinical Trial Data Pipelines",
        dek: "Deterministic CDISC validation.",
        pillar: "clinical-data-engineering",
        tags: ["cdisc", "odm"],
        publishedAt: new Date("2026-11-16T17:00:00.000Z"),
        updatedAt: new Date("2026-11-16T17:00:00.000Z"),
        readingTimeMinutes: 14,
        heroImageUrl: null,
      },
    ]);

    const pageElement = await BlogIndexPage();
    render(pageElement);

    const rssLink = screen.getByRole("link", { name: /RSS Feed/i });
    expect(rssLink.getAttribute("href")).toBe("/blog/rss.xml");
    expect(screen.getByText("Clinical Trial Data Pipelines")).toBeDefined();
  });

  it("BlogPostPage renders resolved pillar labels in NextPrevNav with no raw slugs", async () => {
    const posts = [
      {
        slug: "post-one",
        title: "Post One",
        dek: "First post",
        pillar: "clinical-data-engineering" as const,
        tags: ["cdisc"],
        publishedAt: new Date("2026-03-01T00:00:00.000Z"),
        updatedAt: new Date("2026-03-01T00:00:00.000Z"),
        readingTimeMinutes: 5,
        heroImageUrl: null,
      },
      {
        slug: "post-two",
        title: "Post Two",
        dek: "Second post",
        pillar: "formal-verification" as const,
        tags: ["rust"],
        publishedAt: new Date("2026-03-02T00:00:00.000Z"),
        updatedAt: new Date("2026-03-02T00:00:00.000Z"),
        readingTimeMinutes: 6,
        heroImageUrl: null,
      },
      {
        slug: "post-three",
        title: "Post Three",
        dek: "Third post",
        pillar: "browser-graphics-engineering" as const,
        tags: ["canvas"],
        publishedAt: new Date("2026-03-03T00:00:00.000Z"),
        updatedAt: new Date("2026-03-03T00:00:00.000Z"),
        readingTimeMinutes: 7,
        heroImageUrl: null,
      },
    ];

    vi.mocked(getAllPublishedBlogPosts).mockResolvedValue(posts);
    vi.mocked(getBlogPostBySlug).mockResolvedValue({
      ...posts[1],
      body: "<p>Body content</p>",
    });

    const pageElement = await BlogPostPage({
      params: Promise.resolve({ slug: "post-two" }),
    });
    const { container } = render(pageElement);

    expect(
      screen.getByText("Clinical Data Engineering & CDISC Standards")
    ).toBeDefined();
    expect(
      screen.getByText("Browser Graphics, Canvas & Game Engineering")
    ).toBeDefined();
    expect(container.textContent).not.toContain("clinical-data-engineering");
    expect(container.textContent).not.toContain("browser-graphics-engineering");
  });

  it("CaseStudyPage renders no Node ID text anywhere in the visible DOM", async () => {
    const mockStudy = {
      id: "cm000internaldbid123",
      slug: "oxidizemath",
      title: "OxidizeMath",
      primary_language: "Rust",
      editorial_content: "A verifiable Rust simulation workspace.",
      architectural_narrative: "<p>Architecture details.</p>",
      tags: "Rust, WebAssembly",
      published: true,
      simulated_telemetry: true,
      github_url: null,
      external_platform_url: null,
      external_platform_type: null,
      interactive_url: null,
      interactive_label: null,
      hero_image_url: null,
      commands_json: null,
      playback_json: null,
      sections: null,
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
    };

    vi.mocked(ListPublishedCaseStudiesHandler).mockImplementation(function (
      this: Record<string, unknown>
    ) {
      this.execute = vi
        .fn()
        .mockResolvedValue({ success: true, data: [mockStudy] });
    } as never);

    vi.mocked(ListCaseStudyListItemsHandler).mockImplementation(function (
      this: Record<string, unknown>
    ) {
      this.execute = vi
        .fn()
        .mockResolvedValue({ success: true, data: [mockStudy] });
    } as never);

    vi.mocked(GetCaseStudyBySlugHandler).mockImplementation(function (
      this: Record<string, unknown>
    ) {
      this.execute = vi
        .fn()
        .mockResolvedValue({ success: true, data: mockStudy });
    } as never);

    const pageElement = await CaseStudyPage({
      params: Promise.resolve({ slug: "oxidizemath" }),
    });
    const { container } = render(pageElement);

    expect(screen.getAllByText("Rust").length).toBeGreaterThanOrEqual(1);
    expect(container.textContent).not.toContain("Node ID");
    expect(container.textContent).not.toContain("cm000internaldbid123");
  });

  it("BlogPostPage renders clickable footer topic tag links to /blog#tag=...", async () => {
    const post = {
      slug: "tag-link-post",
      title: "Clickable Tag Links",
      dek: "Footer tags route directly to the filtered blog index.",
      pillar: "clinical-data-engineering" as const,
      tags: ["cdisc odm", "sdtm"],
      publishedAt: new Date("2026-03-01T00:00:00.000Z"),
      updatedAt: new Date("2026-03-01T00:00:00.000Z"),
      readingTimeMinutes: 5,
      heroImageUrl: null,
    };

    vi.mocked(getAllPublishedBlogPosts).mockResolvedValue([post]);
    vi.mocked(getBlogPostBySlug).mockResolvedValue({
      ...post,
      body: "<p>Body content</p>",
    });

    const pageElement = await BlogPostPage({
      params: Promise.resolve({ slug: "tag-link-post" }),
    });
    render(pageElement);

    const footer = screen.getByLabelText("Article topics");
    const cdiscLink = within(footer).getByRole("link", { name: "#cdisc odm" });
    const sdtmLink = within(footer).getByRole("link", { name: "#sdtm" });

    expect(cdiscLink.getAttribute("href")).toBe("/blog#tag=cdisc%20odm");
    expect(sdtmLink.getAttribute("href")).toBe("/blog#tag=sdtm");
  });

  it("CaseStudyPage renders ReadingProgressBar, sticky TOC rail with section headings, and RelatedReading", async () => {
    const mockStudy = {
      id: "cs-mapper",
      slug: "clinical-data-mapper",
      title: "Clinical Data Mapper: From ODM to SDTM",
      primary_language: "TypeScript",
      editorial_content: "Maps CDISC ODM into SDTM domains.",
      architectural_narrative:
        "<h2>Streaming Parser</h2><p>Details on streaming XML.</p>",
      tags: "TypeScript, CDISC, ODM, SDTM",
      published: true,
      simulated_telemetry: true,
      github_url: null,
      external_platform_url: null,
      external_platform_type: null,
      interactive_url: null,
      interactive_label: null,
      hero_image_url: null,
      commands_json: JSON.stringify([{ command: "help", output: "Usage" }]),
      playback_json: null,
      sections: {
        "business-context": { body: "Context body." },
        stakeholders: { body: "Stakeholders body." },
        "architecture-views": { body: "Architecture body." },
        standards: { body: "Standards body." },
        compliance: { body: "Compliance body." },
        "quality-metrics": { body: "Metrics body." },
        outcome: { body: "Outcome body." },
      },
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
    };

    const relatedPost = {
      slug: "cdisc-validation-notes",
      title: "CDISC Validation Notes",
      dek: "Keeping ODM to SDTM mappings deterministic.",
      pillar: "clinical-data-engineering" as const,
      tags: ["cdisc", "odm", "sdtm"],
      publishedAt: new Date("2026-03-01T00:00:00.000Z"),
      updatedAt: new Date("2026-03-01T00:00:00.000Z"),
      readingTimeMinutes: 8,
      heroImageUrl: null,
    };

    vi.mocked(getAllPublishedBlogPosts).mockResolvedValue([relatedPost]);

    vi.mocked(ListCaseStudyListItemsHandler).mockImplementation(function (
      this: Record<string, unknown>
    ) {
      this.execute = vi
        .fn()
        .mockResolvedValue({ success: true, data: [mockStudy] });
    } as never);

    vi.mocked(GetCaseStudyBySlugHandler).mockImplementation(function (
      this: Record<string, unknown>
    ) {
      this.execute = vi
        .fn()
        .mockResolvedValue({ success: true, data: mockStudy });
    } as never);

    const pageElement = await CaseStudyPage({
      params: Promise.resolve({ slug: "clinical-data-mapper" }),
    });
    const { container } = render(pageElement);

    // Outer layout uses overflow-x-clip instead of overflow-hidden
    const layoutRoot = container.firstElementChild;
    expect(layoutRoot?.className).toContain("overflow-x-clip");
    expect(layoutRoot?.className).not.toContain("overflow-hidden");

    // ReadingProgressBar present
    const progressBar = container.querySelector(
      'div[aria-hidden="true"] > .bg-amber-500.origin-left'
    );
    expect(progressBar).not.toBeNull();

    // Sticky TOC rail with sample commands, template sections, How It Works, and narrative headings
    const tocRail = container.querySelector(".blog-reader-toc-rail");
    expect(tocRail).not.toBeNull();
    const tocNav = screen.getByRole("navigation", {
      name: /table of contents/i,
    });
    expect(
      within(tocNav).getByRole("link", { name: "Try the Sample Commands" })
    ).toBeDefined();
    expect(
      within(tocNav).getByRole("link", { name: "Business Context" })
    ).toBeDefined();
    expect(
      within(tocNav).getByRole("link", { name: "How It Works" })
    ).toBeDefined();
    expect(
      within(tocNav).getByRole("link", { name: "Streaming Parser" })
    ).toBeDefined();

    // Anchor on How It Works heading
    expect(container.querySelector("#how-it-works")).not.toBeNull();

    // RelatedReading renders related dispatch and excludes self
    expect(screen.getByText("Related Dispatches & Case Studies")).toBeDefined();
    expect(screen.getByText("CDISC Validation Notes")).toBeDefined();
  });
});
