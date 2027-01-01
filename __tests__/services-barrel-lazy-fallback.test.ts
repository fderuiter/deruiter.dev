// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as termCompiler from "@/lib/term-compiler";
import { isRedisConfigured, redis } from "@/lib/redis";
import { FALLBACK_BLOG_POST_SUMMARIES } from "@/lib/fallback-blog-posts/summaries";
import {
  clearFallbackBlogPostCache,
  getAllCompiledFallbackBlogPosts,
  getCompiledFallbackBlogPostBySlug,
} from "@/lib/fallback-blog-posts/loader";
import {
  GetPublishedBlogPostHandler,
  ListPublishedBlogPostSummariesHandler,
  ListPublishedBlogPostsHandler,
} from "@/lib/services/blog";

vi.mock("@/lib/redis", () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
  },
  getScopedRedisKey: vi.fn((key: string) => `test:${key}`),
  isRedisConfigured: vi.fn(() => false),
}));

describe("Services barrel split and lazy fallback blog catalog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isRedisConfigured).mockReturnValue(false);
    clearFallbackBlogPostCache();
  });

  it("serves fallback summaries in ListPublishedBlogPostSummariesHandler without calling compileTerms or loading post bodies", async () => {
    const compileSpy = vi.spyOn(termCompiler, "compileTerms");

    const dbMissHandler = new ListPublishedBlogPostSummariesHandler({
      blogPosts: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    });
    const missResult = await dbMissHandler.execute();
    expect(missResult.success).toBe(true);
    if (missResult.success) {
      expect(missResult.data.length).toBeGreaterThan(0);
      for (const summary of missResult.data) {
        expect("body" in summary).toBe(false);
      }
    }

    const dbErrorHandler = new ListPublishedBlogPostSummariesHandler({
      blogPosts: {
        findMany: vi.fn().mockRejectedValue(new Error("DB unreachable")),
      },
    });
    const errResult = await dbErrorHandler.execute();
    expect(errResult.success).toBe(true);
    if (errResult.success) {
      expect(errResult.data.length).toBeGreaterThan(0);
      for (const summary of errResult.data) {
        expect("body" in summary).toBe(false);
      }
    }

    expect(compileSpy).not.toHaveBeenCalled();
    compileSpy.mockRestore();
  });

  it("compiles at most one fallback post on a single-slug miss in GetPublishedBlogPostHandler and memoizes repeat lookups", async () => {
    const compileSpy = vi.spyOn(termCompiler, "compileTerms");
    const targetSlug = FALLBACK_BLOG_POST_SUMMARIES[0].slug;

    const handler = new GetPublishedBlogPostHandler({
      blogPosts: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    const missingResult = await handler.execute({
      slug: "non-existent-fallback-slug-xyz",
    });
    expect(missingResult).toEqual({ success: true, data: null });
    expect(compileSpy).not.toHaveBeenCalled();

    const firstResult = await handler.execute({ slug: targetSlug });
    expect(firstResult.success).toBe(true);
    if (firstResult.success) {
      expect(firstResult.data?.slug).toBe(targetSlug);
      expect(typeof firstResult.data?.body).toBe("string");
      expect(firstResult.data?.body.length).toBeGreaterThan(0);
    }
    expect(compileSpy).toHaveBeenCalledTimes(1);

    const secondResult = await handler.execute({ slug: targetSlug });
    expect(secondResult.success).toBe(true);
    if (secondResult.success) {
      expect(secondResult.data?.slug).toBe(targetSlug);
    }
    expect(compileSpy).toHaveBeenCalledTimes(1);

    compileSpy.mockRestore();
  });

  it("avoids compiling fallback posts on Redis hit in ListPublishedBlogPostsHandler and lazily memoizes on fallback", async () => {
    const compileSpy = vi.spyOn(termCompiler, "compileTerms");

    vi.mocked(isRedisConfigured).mockReturnValue(true);
    vi.mocked(redis.get).mockResolvedValueOnce([] as never);

    const cachedHandler = new ListPublishedBlogPostsHandler({
      blogPosts: {
        findMany: vi.fn(),
      },
    });
    const cachedResult = await cachedHandler.execute();
    expect(cachedResult).toEqual({ success: true, data: [] });
    expect(compileSpy).not.toHaveBeenCalled();

    vi.mocked(isRedisConfigured).mockReturnValue(false);
    const fallbackHandler = new ListPublishedBlogPostsHandler({
      blogPosts: {
        findMany: vi.fn().mockRejectedValue(new Error("DB offline")),
      },
    });
    const firstFallback = await fallbackHandler.execute();
    expect(firstFallback.success).toBe(true);
    const callsAfterFirst = compileSpy.mock.calls.length;
    expect(callsAfterFirst).toBe(FALLBACK_BLOG_POST_SUMMARIES.length);

    const secondFallback = await fallbackHandler.execute();
    expect(secondFallback.success).toBe(true);
    expect(compileSpy.mock.calls.length).toBe(callsAfterFirst);

    compileSpy.mockRestore();
  });

  it("keeps FALLBACK_BLOG_POST_SUMMARIES and lazy compiled loader in exact parity with FALLBACK_BLOG_POSTS", async () => {
    const [{ FALLBACK_BLOG_POSTS }, lazyPosts] = await Promise.all([
      import("@/lib/fallback-blog-posts"),
      getAllCompiledFallbackBlogPosts(),
    ]);

    expect(FALLBACK_BLOG_POST_SUMMARIES.length).toBe(
      FALLBACK_BLOG_POSTS.length
    );
    expect(lazyPosts.length).toBe(FALLBACK_BLOG_POSTS.length);

    for (let i = 0; i < FALLBACK_BLOG_POSTS.length; i++) {
      const { body: expectedBody, ...expectedSummary } = FALLBACK_BLOG_POSTS[i];
      expect(FALLBACK_BLOG_POST_SUMMARIES[i]).toEqual(expectedSummary);
      expect("body" in FALLBACK_BLOG_POST_SUMMARIES[i]).toBe(false);
      expect(lazyPosts[i].slug).toBe(expectedSummary.slug);
      expect(lazyPosts[i].body).toBe(expectedBody);
    }

    const single = await getCompiledFallbackBlogPostBySlug(
      FALLBACK_BLOG_POST_SUMMARIES[0].slug
    );
    expect(single).toEqual(FALLBACK_BLOG_POSTS[0]);
  });

  it("imports non-blog domain entry point lib/services/telemetry without invoking compileTerms", async () => {
    const compileSpy = vi.spyOn(termCompiler, "compileTerms");
    const telemetryMod = await import("@/lib/services/telemetry");
    expect(typeof telemetryMod.RecordTelemetryEventHandler).toBe("function");
    expect(compileSpy).not.toHaveBeenCalled();
    compileSpy.mockRestore();
  });
});
