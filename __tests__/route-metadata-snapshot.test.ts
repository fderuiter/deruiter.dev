// @vitest-environment node
import { describe, it, expect, vi } from "vitest";

const FIXED_DATE = new Date("2026-08-14T00:00:00.000Z");

vi.mock("@/lib/fs-stat-mapping", () => ({
  getRouteLastModified: async () => FIXED_DATE,
}));

vi.mock("@/lib/services/case-study", () => ({
  ListPublishedCaseStudiesHandler: class {
    async execute() {
      return {
        success: true,
        data: [
          {
            slug: "oxidizemath",
            updated_at: FIXED_DATE,
          },
        ],
      };
    }
  },
  ListCaseStudyListItemsHandler: class {
    async execute() {
      return {
        success: true,
        data: [
          {
            slug: "oxidizemath",
            updated_at: FIXED_DATE,
          },
        ],
      };
    }
  },
}));

vi.mock("@/lib/blog", () => ({
  getAllPublishedBlogPosts: async () => [
    {
      slug: "sample-post",
      updatedAt: FIXED_DATE,
    },
  ],
}));

import sitemap from "@/app/sitemap";
import { ROUTE_METADATA_CONFIGS, buildRouteMetadata } from "@/lib/seo-metadata";
import { resolveBaseUrl } from "@/lib/domain";

describe("route metadata and sitemap baseline snapshots (#3493)", () => {
  it("keeps app/sitemap.ts output byte-for-byte identical and rooted at resolveBaseUrl()", async () => {
    const entries = await sitemap();
    const baseUrl = resolveBaseUrl();
    for (const entry of entries) {
      expect(entry.url.startsWith(baseUrl)).toBe(true);
    }
    expect(entries).toMatchSnapshot();
  });

  it("keeps metadata output for case study, /blog, and /arcade byte-for-byte identical", () => {
    expect({
      caseStudy: buildRouteMetadata(ROUTE_METADATA_CONFIGS.oxidizeMath),
      blog: buildRouteMetadata(ROUTE_METADATA_CONFIGS.blog),
      arcade: buildRouteMetadata(ROUTE_METADATA_CONFIGS.arcade),
    }).toMatchSnapshot();
  });

  it("keeps every ROUTE_METADATA_CONFIGS entry byte-for-byte identical", () => {
    expect(ROUTE_METADATA_CONFIGS).toMatchSnapshot();
  });
});
