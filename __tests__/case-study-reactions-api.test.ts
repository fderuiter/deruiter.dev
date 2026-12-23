// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { POST as reactionPOST } from "@/app/api/case-studies/reactions/route";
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

vi.mock("@/lib/db", () => ({
  prisma: {
    caseStudy: {
      findUnique: vi.fn(),
    },
    caseStudyReaction: {
      createMany: vi.fn(),
      groupBy: vi.fn(),
      findMany: vi.fn(),
    },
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

function buildRequest(
  body: Record<string, unknown>,
  headers: Record<string, string> = {}
) {
  return new NextRequest("http://localhost/api/case-studies/reactions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("Case Study Reactions API hardening (POST /api/case-studies/reactions)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    resetDistributedRateLimiters();
    resetSubmissionAttemptRateLimit();
    mockRedisConfigured.value = false;

    vi.mocked(prisma.caseStudy.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.caseStudyReaction.createMany).mockResolvedValue({
      count: 1,
    });
    vi.mocked(prisma.caseStudyReaction.groupBy).mockResolvedValue([
      { reactionType: "insightful", _count: { id: 1 } },
    ] as never);
    vi.mocked(prisma.caseStudyReaction.findMany).mockResolvedValue([
      { reactionType: "insightful" },
    ] as never);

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

  it("returns 404 for nonexistent slugs without writing to Redis or PostgreSQL", async () => {
    mockRedisConfigured.value = true;
    mockRatelimitLimit.mockResolvedValueOnce({
      success: true,
      limit: 10,
      remaining: 9,
      reset: Date.now() + 60_000,
    });

    const res = await reactionPOST(
      buildRequest(
        {
          caseStudySlug: "nonexistent-slug-canary-1",
          reactionType: "insightful",
        },
        { "x-forwarded-for": "203.0.113.10", "user-agent": "canary-agent" }
      )
    );

    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.error).toContain("Case study not found");
    expect(prisma.caseStudyReaction.createMany).not.toHaveBeenCalled();
    expect(mockPipeline.exec).not.toHaveBeenCalled();
    expect(mockRedisSet).not.toHaveBeenCalled();
  });

  it("returns 400 for oversized (>120 chars) and malformed slugs without touching storage", async () => {
    const oversizedRes = await reactionPOST(
      buildRequest(
        {
          caseStudySlug: `nonexistent-long-slug-${"a".repeat(200)}`,
          reactionType: "insightful",
        },
        { "x-forwarded-for": "203.0.113.11" }
      )
    );
    expect(oversizedRes.status).toBe(400);
    expect((await oversizedRes.json()).error).toBe("Validation failed");

    const malformedRes = await reactionPOST(
      buildRequest(
        {
          caseStudySlug: "Not_Valid/Slug!",
          reactionType: "insightful",
        },
        { "x-forwarded-for": "203.0.113.12" }
      )
    );
    expect(malformedRes.status).toBe(400);
    expect((await malformedRes.json()).error).toBe("Validation failed");

    expect(prisma.caseStudy.findUnique).not.toHaveBeenCalled();
    expect(prisma.caseStudyReaction.createMany).not.toHaveBeenCalled();
    expect(mockPipeline.exec).not.toHaveBeenCalled();
  });

  it("returns 429 after 10 rapid attempts using the in-memory fallback when Redis is unconfigured", async () => {
    mockRedisConfigured.value = false;
    const headers = {
      "x-forwarded-for": "203.0.113.20",
      "user-agent": "burst-memory-agent",
    };

    for (let i = 0; i < 10; i++) {
      const res = await reactionPOST(
        buildRequest(
          {
            caseStudySlug: "clinical-data-mapper",
            reactionType: "insightful",
          },
          headers
        )
      );
      expect(res.status).toBe(200);
    }

    const throttled = await reactionPOST(
      buildRequest(
        {
          caseStudySlug: "clinical-data-mapper",
          reactionType: "actionable",
        },
        headers
      )
    );
    expect(throttled.status).toBe(429);
    expect((await throttled.json()).error).toContain(
      "Too many submission attempts"
    );
  });

  it("returns 429 after 10 attempts via the distributed Redis sliding window", async () => {
    mockRedisConfigured.value = true;
    const headers = {
      "x-forwarded-for": "203.0.113.30",
      "user-agent": "burst-redis-agent",
    };

    mockRatelimitLimit.mockResolvedValueOnce({
      success: true,
      limit: 10,
      remaining: 9,
      reset: Date.now() + 60_000,
    });
    const first = await reactionPOST(
      buildRequest(
        {
          caseStudySlug: "clinical-data-mapper",
          reactionType: "insightful",
        },
        headers
      )
    );
    expect(first.status).toBe(200);
    expect(mockSlidingWindow).toHaveBeenCalledWith(10, "60 s");
    expect(mockRatelimitCtor).toHaveBeenCalledWith(
      expect.objectContaining({
        prefix: expect.stringContaining("ratelimit:case-study-reactions"),
      })
    );

    mockRatelimitLimit.mockResolvedValueOnce({
      success: false,
      limit: 10,
      remaining: 0,
      reset: Date.now() + 45_000,
    });
    const throttled = await reactionPOST(
      buildRequest(
        {
          caseStudySlug: "clinical-data-mapper",
          reactionType: "insightful",
        },
        headers
      )
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("X-RateLimit-Limit")).toBe("10");
    expect(throttled.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(throttled.headers.get("Retry-After")).toBeTruthy();
    expect((await throttled.json()).error).toContain(
      "Too many submission attempts"
    );
  });

  it("returns fail-closed 503 with Retry-After when Redis rate limiting errors in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    mockRedisConfigured.value = true;
    mockRatelimitLimit.mockRejectedValueOnce(new Error("Redis outage"));

    const res = await reactionPOST(
      buildRequest(
        {
          caseStudySlug: "clinical-data-mapper",
          reactionType: "insightful",
        },
        {
          "x-forwarded-for": "203.0.113.41",
          "user-agent": "prod-redis-outage-agent",
        }
      )
    );

    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect((await res.json()).error).toContain("Rate limiting service");
    expect(prisma.caseStudy.findUnique).not.toHaveBeenCalled();
    expect(mockPipeline.exec).not.toHaveBeenCalled();
  });

  it("falls back to in-memory rate limiting when Redis errors outside production so rate limiting never fails open", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    mockRedisConfigured.value = true;
    mockRatelimitLimit.mockRejectedValue(new Error("Redis timeout"));
    const headers = {
      "x-forwarded-for": "203.0.113.40",
      "user-agent": "burst-redis-failover-agent",
    };

    for (let i = 0; i < 10; i++) {
      const res = await reactionPOST(
        buildRequest(
          {
            caseStudySlug: "clinical-data-mapper",
            reactionType: "insightful",
          },
          headers
        )
      );
      expect(res.status).toBe(200);
    }

    const throttled = await reactionPOST(
      buildRequest(
        {
          caseStudySlug: "clinical-data-mapper",
          reactionType: "insightful",
        },
        headers
      )
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("Retry-After")).toBe("60");
    expect((await throttled.json()).error).toContain(
      "Too many submission attempts"
    );
  });

  it("returns 200 for valid published DB case studies and fallback case studies even when DB is unreachable", async () => {
    vi.mocked(prisma.caseStudy.findUnique).mockResolvedValueOnce({
      id: "db-cs-1",
      slug: "custom-published-study",
      title: "Custom Published Study",
      primary_language: "Rust",
      github_url: "https://github.com/fderuiter/custom",
      published: true,
      simulated_telemetry: false,
      tags: "rust",
      editorial_content: "<p>Editorial</p>",
      architectural_narrative: "<p>Narrative</p>",
      commands_json: null,
      playback_json: null,
      hero_image_url: null,
      created_at: new Date(),
      updated_at: new Date(),
    } as never);

    const dbRes = await reactionPOST(
      buildRequest(
        {
          caseStudySlug: "  custom-published-study  ",
          reactionType: "insightful",
        },
        { "x-forwarded-for": "203.0.113.50" }
      )
    );
    expect(dbRes.status).toBe(200);
    const dbJson = await dbRes.json();
    expect(dbJson.success).toBe(true);
    expect(dbJson.counts.insightful).toBe(1);

    vi.mocked(prisma.caseStudy.findUnique).mockRejectedValueOnce(
      new Error("Neon unreachable")
    );
    const fallbackRes = await reactionPOST(
      buildRequest(
        {
          caseStudySlug: "clinical-data-mapper",
          reactionType: "insightful",
        },
        { "x-forwarded-for": "203.0.113.51" }
      )
    );
    expect(fallbackRes.status).toBe(200);
    expect((await fallbackRes.json()).success).toBe(true);
  });

  it("returns 429 before req.json() when a rate-limited caller sends malformed JSON", async () => {
    mockRedisConfigured.value = true;
    mockRatelimitLimit.mockResolvedValueOnce({
      success: false,
      limit: 10,
      remaining: 0,
      reset: Date.now() + 60_000,
    });

    const req = new NextRequest("http://localhost/api/case-studies/reactions", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.91" },
      body: "{not-valid-json",
    });
    const jsonSpy = vi.spyOn(req, "json");

    const res = await reactionPOST(req);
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

    const req = new NextRequest("http://localhost/api/case-studies/reactions", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.92" },
      body: "{not-valid-json",
    });
    const jsonSpy = vi.spyOn(req, "json");

    const res = await reactionPOST(req);
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(jsonSpy).not.toHaveBeenCalled();
  });
});
