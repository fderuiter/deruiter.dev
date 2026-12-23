// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import {
  POST as blogReactionPOST,
  GET as blogReactionGET,
} from "@/app/api/blog/reactions/route";
import { resetSubmissionAttemptRateLimit } from "@/lib/moderation";
import { resetDistributedRateLimiters } from "@/lib/rate-limit";
import { prisma } from "@/lib/db";

const {
  mockRedisConfigured,
  mockRatelimitLimit,
  mockSlidingWindow,
  mockRatelimitCtor,
  mockRedisGet,
  mockRedisSet,
  mockRedisSismember,
  mockRedisSmembers,
  mockRedisHgetall,
  mockPipeline,
} = vi.hoisted(() => {
  const pipeline = {
    sadd: vi.fn(),
    expire: vi.fn(),
    hincrby: vi.fn(),
    rpush: vi.fn(),
    exec: vi.fn(),
  };
  return {
    mockRedisConfigured: { value: false },
    mockRatelimitLimit: vi.fn(),
    mockSlidingWindow: vi.fn(() => "sliding-window-config"),
    mockRatelimitCtor: vi.fn(),
    mockRedisGet: vi.fn(),
    mockRedisSet: vi.fn(),
    mockRedisSismember: vi.fn(),
    mockRedisSmembers: vi.fn(),
    mockRedisHgetall: vi.fn(),
    mockPipeline: pipeline,
  };
});

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class MockRatelimit {
    static slidingWindow = mockSlidingWindow;
    limit = mockRatelimitLimit;
    constructor(config: unknown) {
      mockRatelimitCtor(config);
    }
  },
}));

vi.mock("@/lib/redis", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/redis")>();
  return {
    ...actual,
    isRedisConfigured: () => mockRedisConfigured.value,
    redis: {
      get: mockRedisGet,
      set: mockRedisSet,
      sismember: mockRedisSismember,
      smembers: mockRedisSmembers,
      hgetall: mockRedisHgetall,
      pipeline: vi.fn(() => mockPipeline),
    },
  };
});

const mockPublishedPost = {
  id: "blog-1",
  slug: "cdisc-crf-compiler-architecture",
  title: "CDISC CRF Compiler Architecture",
  dek: "Deep dive into CDISC ODM and CRF standards.",
  body: "<p>Content body</p>",
  pillar: "formal-verification",
  tags: "cdisc, compiler",
  published: true,
  reading_time_minutes: 5,
  hero_image_url: null,
  created_at: new Date("2026-01-01T00:00:00Z"),
  updated_at: new Date("2026-01-01T00:00:00Z"),
};

vi.mock("@/lib/db", () => ({
  prisma: {
    blogPost: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    blogPostReaction: {
      groupBy: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      createMany: vi.fn(),
    },
  },
}));

describe("Blog Post Reactions API (/api/blog/reactions)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    resetDistributedRateLimiters();
    resetSubmissionAttemptRateLimit();
    mockRedisConfigured.value = false;

    vi.mocked(prisma.blogPost.findUnique).mockResolvedValue(
      mockPublishedPost as any
    );
    vi.mocked(prisma.blogPostReaction.groupBy).mockResolvedValue([] as never);
    vi.mocked(prisma.blogPostReaction.findMany).mockResolvedValue([] as never);
    mockRedisGet.mockResolvedValue(null);
    mockRedisSet.mockResolvedValue("OK");
    mockRedisSismember.mockResolvedValue(0);
    mockRedisSmembers.mockResolvedValue(["insightful"]);
    mockRedisHgetall.mockResolvedValue({ insightful: 1 });
    mockPipeline.exec.mockResolvedValue(["OK", 1, 1, 1, 1]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetDistributedRateLimiters();
    resetSubmissionAttemptRateLimit();
  });

  it("should reject GET requests missing slug parameter with 400", async () => {
    const req = new NextRequest("http://localhost/api/blog/reactions");
    const res = await blogReactionGET(req);
    expect(res.status).toBe(400);

    const json = await res.json();
    expect(json.error).toContain("Missing required query parameter");
  });

  it("should return reaction counts on GET for valid post slug", async () => {
    const req = new NextRequest(
      "http://localhost/api/blog/reactions?slug=cdisc-crf-compiler-architecture"
    );
    const res = await blogReactionGET(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.blogPostSlug).toBe("cdisc-crf-compiler-architecture");
    expect(json.counts).toHaveProperty("insightful");
    expect(json.counts).toHaveProperty("mind_blowing");
    expect(json.counts).toHaveProperty("actionable");
    expect(json.counts).toHaveProperty("thorough");
  });

  it("should reject invalid reaction type with 400", async () => {
    const req = new NextRequest("http://localhost/api/blog/reactions", {
      method: "POST",
      body: JSON.stringify({
        blogPostSlug: "cdisc-crf-compiler-architecture",
        reactionType: "invalid_reaction",
      }),
    });

    const res = await blogReactionPOST(req);
    expect(res.status).toBe(400);

    const json = await res.json();
    expect(json.error).toBe("Validation failed");
  });

  it("should reject oversized (>120 chars) and malformed blog slugs with 400 without touching storage", async () => {
    const oversizedReq = new NextRequest(
      "http://localhost/api/blog/reactions",
      {
        method: "POST",
        headers: { "x-forwarded-for": "10.0.0.11" },
        body: JSON.stringify({
          blogPostSlug: `oversized-blog-slug-${"a".repeat(120)}`,
          reactionType: "insightful",
        }),
      }
    );
    const oversizedRes = await blogReactionPOST(oversizedReq);
    expect(oversizedRes.status).toBe(400);
    expect((await oversizedRes.json()).error).toBe("Validation failed");

    const malformedReq = new NextRequest(
      "http://localhost/api/blog/reactions",
      {
        method: "POST",
        headers: { "x-forwarded-for": "10.0.0.12" },
        body: JSON.stringify({
          blogPostSlug: "Not_Valid/Blog-Slug!",
          reactionType: "insightful",
        }),
      }
    );
    const malformedRes = await blogReactionPOST(malformedReq);
    expect(malformedRes.status).toBe(400);
    expect((await malformedRes.json()).error).toBe("Validation failed");

    expect(prisma.blogPost.findUnique).not.toHaveBeenCalled();
    expect(prisma.blogPostReaction.create).not.toHaveBeenCalled();
  });

  it("returns fail-closed 503 with Retry-After when Redis rate limiting errors in production", async () => {
    mockRedisConfigured.value = true;
    vi.stubEnv("VERCEL_ENV", "production");
    mockRatelimitLimit.mockRejectedValueOnce(new Error("Upstash outage"));

    const req = new NextRequest("http://localhost/api/blog/reactions", {
      method: "POST",
      headers: {
        "x-forwarded-for": "10.0.0.70",
        "user-agent": "prod-redis-error-agent",
      },
      body: JSON.stringify({
        blogPostSlug: "cdisc-crf-compiler-architecture",
        reactionType: "insightful",
      }),
    });

    const res = await blogReactionPOST(req);
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect((await res.json()).error).toContain("Rate limiting service");
    expect(mockRatelimitCtor).toHaveBeenCalledWith(
      expect.objectContaining({
        prefix: "ratelimit:blog-reactions",
      })
    );
    expect(prisma.blogPost.findUnique).not.toHaveBeenCalled();
  });

  it("falls back to in-memory 429 rate limiting when Redis errors outside production", async () => {
    mockRedisConfigured.value = true;
    vi.stubEnv("VERCEL_ENV", "preview");
    mockRatelimitLimit.mockRejectedValue(new Error("Upstash timeout"));

    const headers = {
      "x-forwarded-for": "10.0.0.71",
      "user-agent": "preview-redis-fallback-agent",
    };

    for (let i = 0; i < 10; i++) {
      const req = new NextRequest("http://localhost/api/blog/reactions", {
        method: "POST",
        headers,
        body: JSON.stringify({
          blogPostSlug: "cdisc-crf-compiler-architecture",
          reactionType: "insightful",
        }),
      });
      const res = await blogReactionPOST(req);
      expect(res.status).toBe(200);
    }

    const throttledReq = new NextRequest(
      "http://localhost/api/blog/reactions",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          blogPostSlug: "cdisc-crf-compiler-architecture",
          reactionType: "actionable",
        }),
      }
    );
    const throttledRes = await blogReactionPOST(throttledReq);
    expect(throttledRes.status).toBe(429);
    expect(throttledRes.headers.get("Retry-After")).toBe("60");
    expect((await throttledRes.json()).error).toContain(
      "Too many submission attempts"
    );
  });

  it("should return 404 for non-existent or unpublished blog post", async () => {
    vi.mocked(prisma.blogPost.findUnique).mockResolvedValueOnce(null as any);

    const req = new NextRequest("http://localhost/api/blog/reactions", {
      method: "POST",
      body: JSON.stringify({
        blogPostSlug: "non-existent-blog-post-slug-12345",
        reactionType: "insightful",
      }),
    });

    const res = await blogReactionPOST(req);
    expect(res.status).toBe(404);

    const json = await res.json();
    expect(json.error).toContain("Blog post not found or not published");
  });

  it("should accept valid reaction submission for a published post with 200", async () => {
    vi.mocked(prisma.blogPostReaction.groupBy).mockResolvedValueOnce([
      { reactionType: "insightful", _count: { id: 1 } },
    ] as never);
    vi.mocked(prisma.blogPostReaction.findMany).mockResolvedValueOnce([
      { reactionType: "insightful" },
    ] as never);

    const req = new NextRequest("http://localhost/api/blog/reactions", {
      method: "POST",
      headers: {
        "x-forwarded-for": "10.0.0.1",
        "user-agent": "blog-rx-agent-1",
      },
      body: JSON.stringify({
        blogPostSlug: "cdisc-crf-compiler-architecture",
        reactionType: "insightful",
      }),
    });

    const res = await blogReactionPOST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.reactionType).toBe("insightful");
    expect(json.counts.insightful).toBeGreaterThanOrEqual(1);
    expect(json.userReactions).toContain("insightful");
  });

  it("should return 429 when connection hash exceeds rate limit threshold", async () => {
    const headers = {
      "x-forwarded-for": "10.0.0.99",
      "user-agent": "rate-limit-tester",
    };

    for (let i = 0; i < 10; i++) {
      const req = new NextRequest("http://localhost/api/blog/reactions", {
        method: "POST",
        headers,
        body: JSON.stringify({
          blogPostSlug: "cdisc-crf-compiler-architecture",
          reactionType: "insightful",
        }),
      });
      await blogReactionPOST(req);
    }

    const reqExceeded = new NextRequest("http://localhost/api/blog/reactions", {
      method: "POST",
      headers,
      body: JSON.stringify({
        blogPostSlug: "cdisc-crf-compiler-architecture",
        reactionType: "actionable",
      }),
    });

    const res = await blogReactionPOST(reqExceeded);
    expect(res.status).toBe(429);

    const json = await res.json();
    expect(json.error).toContain("Too many submission attempts");
  });

  it("should return 429 when user attempts a duplicate reaction within the sliding window", async () => {
    vi.mocked(prisma.blogPostReaction.findFirst).mockResolvedValueOnce({
      id: "rx-1",
      blogPostSlug: "cdisc-crf-compiler-architecture",
      reactionType: "insightful",
      connectionHash: "test-hash",
      createdAt: new Date(),
    } as any);

    const req = new NextRequest("http://localhost/api/blog/reactions", {
      method: "POST",
      headers: {
        "x-forwarded-for": "10.0.0.1",
        "user-agent": "duplicate-agent",
      },
      body: JSON.stringify({
        blogPostSlug: "cdisc-crf-compiler-architecture",
        reactionType: "insightful",
      }),
    });

    const res = await blogReactionPOST(req);
    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.error).toContain("Duplicate reaction");
  });

  it("returns 503 on database failure and preserves queued offline items instead of claiming 200", async () => {
    const { createOfflineDispatcher, createMemoryOfflineQueueStore } =
      await import("@/lib/offline-queue");
    vi.mocked(prisma.blogPostReaction.findFirst).mockRejectedValueOnce(
      new Error("Neon database unreachable")
    );

    const req = new NextRequest("http://localhost/api/blog/reactions", {
      method: "POST",
      headers: {
        "x-forwarded-for": "10.0.0.42",
        "user-agent": "outage-agent",
      },
      body: JSON.stringify({
        blogPostSlug: "cdisc-crf-compiler-architecture",
        reactionType: "insightful",
      }),
    });

    const res = await blogReactionPOST(req);
    expect(res.status).toBe(503);

    const store = createMemoryOfflineQueueStore();
    await store.enqueue(
      {
        id: "rx_offline_1",
        type: "reaction",
        endpoint: "/api/blog/reactions",
        body: {
          blogPostSlug: "cdisc-crf-compiler-architecture",
          reactionType: "insightful",
        },
      },
      1000
    );
    const dispatcher = createOfflineDispatcher({
      store,
      now: () => 2000,
      setTimer: () => 0,
      send: async () =>
        res.ok
          ? { kind: "ok" }
          : { kind: "transient", status: res.status, reason: "HTTP 503" },
    });
    const outcome = await dispatcher.flush();
    expect(outcome.processed).toBe(0);
    const remaining = await store.list();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.retries).toBe(1);
  });

  it("returns HTTP 503 with an error envelope when SubmitBlogReactionHandler reports success: false", async () => {
    const services = await import("@/lib/services");
    const spy = vi
      .spyOn(services.SubmitBlogReactionHandler.prototype, "execute")
      .mockResolvedValueOnce(
        services.createFailure(
          "STORAGE_UNAVAILABLE",
          "Reaction service temporarily unavailable. Please try again.",
          { recoverable: true }
        )
      );

    try {
      const req = new NextRequest("http://localhost/api/blog/reactions", {
        method: "POST",
        headers: {
          "x-forwarded-for": "10.0.0.55",
          "user-agent": "redis-buffer-fail-agent",
        },
        body: JSON.stringify({
          blogPostSlug: "cdisc-crf-compiler-architecture",
          reactionType: "thorough",
        }),
      });

      const res = await blogReactionPOST(req);
      expect(res.status).toBe(503);
      const json = await res.json();
      expect(json.error).toContain("temporarily unavailable");
      expect(json.success).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it("omits counts and userReactions on 429 RATE_LIMITED when duplicateDetails are absent", async () => {
    const services = await import("@/lib/services");
    const spy = vi
      .spyOn(services.SubmitBlogReactionHandler.prototype, "execute")
      .mockResolvedValueOnce(
        services.createFailure("RATE_LIMITED", "Sliding window exceeded", {
          recoverable: true,
        })
      );

    try {
      const req = new NextRequest("http://localhost/api/blog/reactions", {
        method: "POST",
        headers: {
          "x-forwarded-for": "10.0.0.56",
          "user-agent": "rate-limit-no-details-agent",
        },
        body: JSON.stringify({
          blogPostSlug: "cdisc-crf-compiler-architecture",
          reactionType: "thorough",
        }),
      });

      const res = await blogReactionPOST(req);
      expect(res.status).toBe(429);
      const json = await res.json();
      expect(json.error).toBeDefined();
      expect(json.counts).toBeUndefined();
      expect(json.userReactions).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it("returns 429 before req.json() when a rate-limited caller sends malformed JSON", async () => {
    mockRedisConfigured.value = true;
    mockRatelimitLimit.mockResolvedValueOnce({
      success: false,
      limit: 10,
      remaining: 0,
      reset: Date.now() + 60_000,
    });

    const req = new NextRequest("http://localhost/api/blog/reactions", {
      method: "POST",
      headers: { "x-forwarded-for": "10.0.0.91" },
      body: "{not-valid-json",
    });
    const jsonSpy = vi.spyOn(req, "json");

    const res = await blogReactionPOST(req);
    expect(res.status).toBe(429);
    expect(res.headers.get("X-RateLimit-Limit")).toBe("10");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(res.headers.get("Retry-After")).not.toBeNull();
    expect(jsonSpy).not.toHaveBeenCalled();
  });

  it("returns fail-closed 503 before req.json() on production Redis outage with malformed JSON", async () => {
    mockRedisConfigured.value = true;
    vi.stubEnv("VERCEL_ENV", "production");
    mockRatelimitLimit.mockRejectedValueOnce(new Error("Upstash outage"));

    const req = new NextRequest("http://localhost/api/blog/reactions", {
      method: "POST",
      headers: { "x-forwarded-for": "10.0.0.92" },
      body: "{not-valid-json",
    });
    const jsonSpy = vi.spyOn(req, "json");

    const res = await blogReactionPOST(req);
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(jsonSpy).not.toHaveBeenCalled();
  });
});
