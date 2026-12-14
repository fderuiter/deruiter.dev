// @vitest-environment jsdom
import React from "react";
import { render, cleanup } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { FALLBACK_CASE_STUDIES } from "@/lib/case-studies-data";
import { toCaseStudyListItem } from "@/lib/services";
import {
  CaseStudyShowcase,
  type CaseStudyShowcaseItem,
} from "@/components/CaseStudyShowcase";
import type { ProjectTeaserItem } from "@/components/ProjectTeaserGrid";

vi.mock("framer-motion", () => ({
  motion: {
    div: ({
      children,
      layout: _layout,
      layoutId: _layoutId,
      initial: _initial,
      animate: _animate,
      exit: _exit,
      transition: _transition,
      ...props
    }: React.HTMLAttributes<HTMLDivElement> & Record<string, unknown>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/components/ui/CaseStudyBentoCard", () => ({
  CaseStudyBentoCard: ({ study }: { study: { slug: string } }) => (
    <div data-testid="bento-card-slug" data-slug={study.slug}>
      {study.slug}
    </div>
  ),
  getRealityContent: (_slug: string, content: string) => content,
}));

vi.mock("@/hooks/useMasonryLayout", () => ({
  useMasonryLayout: <T extends { id: string }>(
    _allItems: T[],
    filteredItems: T[]
  ) => ({
    containerRef: { current: null },
    layoutState: {
      colCount: 1,
      columns: [
        filteredItems.map((item) => ({
          ...item,
          height: 300,
          preCalculatedRealityHeight: 300,
          paragraphsLines: [],
          paragraphsItems: [],
        })),
      ],
      isReady: true,
    },
  }),
}));

vi.mock("@/components/providers/BentoLayoutContext", () => ({
  BentoLayoutProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/components/providers/PersonaProvider", () => ({
  usePersona: () => ({
    persona: "behind-the-scenes" as const,
    setPersona: vi.fn(),
  }),
}));

const FEATURED_TEASER_SLUGS = [
  "clinical-data-mapper",
  "cadence-clinical",
  "imednet-python-sdk",
] as const;

describe("Case study list payload size and sort parity regressions", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "#role=behind-the-scenes");
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "#");
  });

  it("produces identical Behind the Scenes slug ordering for full FALLBACK_CASE_STUDIES and projected CaseStudyListItem[]", () => {
    const fullStudies = FALLBACK_CASE_STUDIES.map((study) => ({
      ...study,
      githubStats: null,
    }));

    const projectedStudies: CaseStudyShowcaseItem[] = FALLBACK_CASE_STUDIES.map(
      (study) => {
        const listItem = toCaseStudyListItem(study);
        return {
          id: listItem.id,
          slug: listItem.slug,
          title: listItem.title,
          primary_language: listItem.primary_language,
          editorial_content: listItem.editorial_content,
          simulated_telemetry: listItem.simulated_telemetry,
          tags: listItem.tags,
          hero_image_url: listItem.hero_image_url,
          narrative_length: listItem.narrative_length,
          githubStats: null,
        };
      }
    );

    const { container: fullContainer, unmount: unmountFull } = render(
      <CaseStudyShowcase caseStudies={fullStudies} />
    );
    const fullOrder = Array.from(
      fullContainer.querySelectorAll("[data-testid='bento-card-slug']")
    ).map((el) => el.getAttribute("data-slug"));
    unmountFull();

    const { container: projectedContainer } = render(
      <CaseStudyShowcase caseStudies={projectedStudies} />
    );
    const projectedOrder = Array.from(
      projectedContainer.querySelectorAll("[data-testid='bento-card-slug']")
    ).map((el) => el.getAttribute("data-slug"));

    expect(projectedOrder).toHaveLength(FALLBACK_CASE_STUDIES.length);
    expect(projectedOrder).toEqual(fullOrder);
  });

  it("keeps serialized client props under 2,048 bytes on / and under 12,288 bytes on /case-studies", () => {
    const projectedListItems = FALLBACK_CASE_STUDIES.map(toCaseStudyListItem);

    // Home page slim teaser props (3 featured items + totalCount), matching app/page.tsx
    const stripUnusedTeaserMetadata = (editorialContent: string): string =>
      editorialContent.replace(
        /<(span|abbr)\b([^>]*)>/gi,
        (_full, tag: string, attrs: string) => {
          const termMatch = /\bdata-term=(?:"[^"]*"|'[^']*')/i.exec(attrs);
          return termMatch ? `<${tag} ${termMatch[0]}>` : `<${tag}${attrs}>`;
        }
      );

    const featuredTeasers: ProjectTeaserItem[] = FEATURED_TEASER_SLUGS.map(
      (slug) => projectedListItems.find((item) => item.slug === slug)!
    ).map((item) => ({
      id: item.id,
      slug: item.slug,
      title: item.title,
      primary_language: item.primary_language,
      editorial_content: stripUnusedTeaserMetadata(item.editorial_content),
      published: item.published,
      tags: item.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(", "),
    }));

    const homePropsJson = JSON.stringify({
      caseStudies: featuredTeasers,
      totalCount: projectedListItems.length,
    });
    const homePayloadBytes = Buffer.byteLength(homePropsJson, "utf8");

    expect(homePayloadBytes).toBeLessThanOrEqual(2048);
    expect(homePropsJson).not.toContain("architectural_narrative");
    expect(homePropsJson).not.toContain("commands_json");
    expect(homePropsJson).not.toContain("playback_json");

    // Case studies index slim showcase props (all 15 projected items)
    const showcaseItems: CaseStudyShowcaseItem[] = projectedListItems.map(
      (item) => ({
        id: item.id,
        slug: item.slug,
        title: item.title,
        primary_language: item.primary_language,
        editorial_content: item.editorial_content,
        simulated_telemetry: item.simulated_telemetry,
        tags: item.tags,
        hero_image_url: item.hero_image_url,
        narrative_length: item.narrative_length,
        githubStats: null,
      })
    );

    const showcasePropsJson = JSON.stringify({ caseStudies: showcaseItems });
    const showcasePayloadBytes = Buffer.byteLength(showcasePropsJson, "utf8");

    expect(showcasePayloadBytes).toBeLessThanOrEqual(12288);
    expect(showcasePropsJson).not.toContain("architectural_narrative");
    expect(showcasePropsJson).not.toContain("commands_json");
    expect(showcasePropsJson).not.toContain("playback_json");
    expect(showcasePropsJson).not.toContain("sections");
    expect(showcasePropsJson).not.toContain("benchmarks");
  });
});
