// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONTENT_PILLARS } from "@/lib/blog/types";
import { FALLBACK_BLOG_POSTS } from "@/lib/fallback-blog-posts";
import { isRedisConfigured, redis } from "@/lib/redis";
import {
  BLOG_POST_SUMMARY_SELECT,
  ListPublishedBlogPostSummariesHandler,
  isValidBlogPostSummary,
  toValidBlogPostSummaries,
  type BlogPostSummaryRecord,
} from "@/lib/services";

vi.mock("@/lib/redis", () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
  },
  getScopedRedisKey: vi.fn((key: string) => `test:${key}`),
  isRedisConfigured: vi.fn(() => false),
}));

describe("ListPublishedBlogPostSummariesHandler (Logic & Projection Regression)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isRedisConfigured).mockReturnValue(false);
  });

  it("queries Prisma with an explicit summary select that omits body and caches summaries without body", async () => {
    vi.mocked(isRedisConfigured).mockReturnValue(true);
    vi.mocked(redis.get).mockResolvedValueOnce(null as never);
    vi.mocked(redis.set).mockResolvedValueOnce("OK" as never);

    const latestFallbackTimestamp = Math.max(
      ...FALLBACK_BLOG_POSTS.map((post) => post.created_at.getTime())
    );
    const newestSummaryDate = new Date(latestFallbackTimestamp + 86_400_000);

    const dbSummary: BlogPostSummaryRecord = {
      id: "db-summary-1",
      slug: "db-projected-summary",
      title: "DB Projected Summary",
      dek: "Projected without HTML body.",
      pillar: CONTENT_PILLARS[0],
      tags: "prisma, projection",
      published: true,
      reading_time_minutes: 4,
      hero_image_url: null,
      created_at: newestSummaryDate,
      updated_at: newestSummaryDate,
    };

    const findMany = vi.fn().mockResolvedValue([dbSummary]);
    const handler = new ListPublishedBlogPostSummariesHandler({
      blogPosts: { findMany },
    });

    const result = await handler.execute();
    expect(result.success).toBe(true);
    expect(findMany).toHaveBeenCalledTimes(1);

    const callArg = findMany.mock.calls[0][0] as {
      where: { published: true };
      select: Record<string, boolean>;
      orderBy: { created_at: "desc" };
    };
    expect(callArg).toEqual({
      where: { published: true },
      select: BLOG_POST_SUMMARY_SELECT,
      orderBy: { created_at: "desc" },
    });
    expect(callArg.select).not.toHaveProperty("body");

    expect(redis.get).toHaveBeenCalledWith("test:blog:all_published_summaries");
    expect(redis.set).toHaveBeenCalledWith(
      "test:blog:all_published_summaries",
      expect.any(Array),
      { ex: 3600 }
    );

    const cachedPayload = vi.mocked(redis.set).mock.calls[0][1] as Array<
      Record<string, unknown>
    >;
    expect(cachedPayload.length).toBeGreaterThan(1);
    for (const item of cachedPayload) {
      expect("body" in item).toBe(false);
    }

    if (result.success) {
      expect(result.data[0].slug).toBe("db-projected-summary");
      for (const item of result.data) {
        expect("body" in item).toBe(false);
      }
    }
  });

  it("returns validated cached summaries without querying DB, including empty cache hits", async () => {
    vi.mocked(isRedisConfigured).mockReturnValue(true);
    const findMany = vi.fn();
    const handler = new ListPublishedBlogPostSummariesHandler({
      blogPosts: { findMany },
    });

    vi.mocked(redis.get).mockResolvedValueOnce([] as never);
    const emptyRes = await handler.execute();
    expect(emptyRes).toEqual({ success: true, data: [] });
    expect(findMany).not.toHaveBeenCalled();

    vi.mocked(redis.get).mockResolvedValueOnce([
      {
        id: "sum-b",
        slug: "beta-tie",
        title: "Beta Tie",
        dek: "Same timestamp, second alphabetically.",
        pillar: CONTENT_PILLARS[1],
        tags: "tie",
        published: true,
        reading_time_minutes: 3,
        hero_image_url: null,
        created_at: "2026-06-01T00:00:00.000Z",
        updated_at: "2026-06-01T00:00:00.000Z",
      },
      {
        id: "sum-a",
        slug: "alpha-tie",
        title: "Alpha Tie",
        dek: "Same timestamp, first alphabetically.",
        pillar: CONTENT_PILLARS[1],
        tags: "tie",
        published: true,
        reading_time_minutes: 2,
        hero_image_url: null,
        created_at: "2026-06-01T00:00:00.000Z",
        updated_at: "2026-06-01T00:00:00.000Z",
      },
      {
        id: "sum-draft",
        slug: "unpublished-draft",
        title: "Draft",
        dek: "Must be filtered out.",
        pillar: CONTENT_PILLARS[0],
        tags: "draft",
        published: false,
        reading_time_minutes: 1,
        hero_image_url: null,
        created_at: "2026-07-01T00:00:00.000Z",
        updated_at: "2026-07-01T00:00:00.000Z",
      },
    ] as never);

    const cachedRes = await handler.execute();
    expect(findMany).not.toHaveBeenCalled();
    expect(cachedRes.success).toBe(true);
    if (cachedRes.success) {
      expect(cachedRes.data.map((p) => p.slug)).toEqual([
        "alpha-tie",
        "beta-tie",
      ]);
      expect(cachedRes.data[0].created_at).toBeInstanceOf(Date);
      expect("body" in cachedRes.data[0]).toBe(false);
    }
  });

  it("preserves draft shadowing of matching fallback slugs and degrades gracefully on DB errors", async () => {
    const shadowedSlug = FALLBACK_BLOG_POSTS[0].slug;
    const draftShadowRecord: BlogPostSummaryRecord = {
      id: "draft-shadow",
      slug: shadowedSlug,
      title: "Unpublished Draft Shadow",
      dek: "Shadows fallback post with same slug.",
      pillar: CONTENT_PILLARS[0],
      tags: "draft",
      published: false,
      reading_time_minutes: 1,
      hero_image_url: null,
      created_at: new Date("2026-12-18T00:00:00.000Z"),
      updated_at: new Date("2026-12-18T00:00:00.000Z"),
    };

    const shadowHandler = new ListPublishedBlogPostSummariesHandler({
      blogPosts: { findMany: vi.fn().mockResolvedValue([draftShadowRecord]) },
    });
    const shadowRes = await shadowHandler.execute();
    expect(shadowRes.success).toBe(true);
    if (shadowRes.success) {
      expect(shadowRes.data.some((p) => p.slug === shadowedSlug)).toBe(false);
    }

    const fallbackHandler = new ListPublishedBlogPostSummariesHandler({
      blogPosts: {
        findMany: vi.fn().mockRejectedValue(new Error("DB offline")),
      },
    });
    const fallbackRes = await fallbackHandler.execute();
    expect(fallbackRes.success).toBe(true);
    if (fallbackRes.success) {
      expect(fallbackRes.data.length).toBeGreaterThan(0);
      for (const item of fallbackRes.data) {
        expect("body" in item).toBe(false);
      }
    }
  });

  it("validates summary contracts without requiring body and dramatically reduces serialized payload size", () => {
    const summaryOnly = {
      id: "summary-1",
      slug: "summary-only-post",
      title: "Summary Only",
      dek: "No body required.",
      pillar: CONTENT_PILLARS[0],
      tags: "summary",
      published: true,
      reading_time_minutes: 5,
      hero_image_url: null,
      created_at: "2026-05-01T00:00:00.000Z",
      updated_at: "2026-05-02T00:00:00.000Z",
    };
    expect(isValidBlogPostSummary(summaryOnly)).toBe(true);
    expect(
      isValidBlogPostSummary({ ...summaryOnly, pillar: "invalid-pillar" })
    ).toBe(false);

    const publishedFallbacks = FALLBACK_BLOG_POSTS.filter((p) => p.published);
    const fullBytes = Buffer.byteLength(
      JSON.stringify(publishedFallbacks),
      "utf8"
    );
    const summaryRecords = toValidBlogPostSummaries(publishedFallbacks);
    const summaryBytes = Buffer.byteLength(
      JSON.stringify(summaryRecords),
      "utf8"
    );

    expect(summaryRecords.length).toBe(publishedFallbacks.length);
    for (const item of summaryRecords) {
      expect("body" in item).toBe(false);
    }
    expect(summaryBytes).toBeLessThan(fullBytes * 0.15);
  });
});
