// @vitest-environment node
import { fromPartial } from "@total-typescript/shoehorn";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import {
  checkDistributedRateLimit,
  resetDistributedRateLimiters,
} from "@/lib/rate-limit";
import { resetSubmissionAttemptRateLimit } from "@/lib/moderation";
import {
  EMAIL_PRIORITY_HEADER,
  EMAIL_QUOTA_CRITICAL_HARD_CAP,
  EMAIL_QUOTA_DEFERRED_REASON,
  EMAIL_QUOTA_STANDARD_SOFT_CAP,
  EMAIL_QUOTA_TTL_SECONDS,
  EMAIL_QUOTA_UNAVAILABLE_REASON,
  EnqueueEmailHandler,
  ProcessRetryQueueHandler,
  SendContactInquiryHandler,
  SendFeedbackNotificationHandler,
  SendRawEmailHandler,
  SubscribeNewsletterHandler,
  SubmitCaseStudyFeedbackHandler,
  createFailure,
  createSuccess,
  getNextUtcMidnight,
  getUtcEmailQuotaKey,
  resetResendClient,
  type EmailQuotaRedisPort,
  type LeasedQueueRow,
  type ProcessRetryQueuePrismaPort,
} from "@/lib/services";
import { POST as contactPOST } from "@/app/api/contact/route";
import { POST as newsletterPOST } from "@/app/api/newsletter/route";
import { POST as feedbackPOST } from "@/app/api/case-studies/feedback/route";
import { prisma } from "@/lib/db";

const { mockRatelimitLimit, mockSlidingWindow, mockRatelimitCtor } = vi.hoisted(
  () => ({
    mockRatelimitLimit: vi.fn(),
    mockSlidingWindow: vi.fn(() => "sliding-window-config"),
    mockRatelimitCtor: vi.fn(),
  })
);

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class MockRatelimit {
    static slidingWindow = mockSlidingWindow;
    limit = mockRatelimitLimit;
    constructor(config: unknown) {
      mockRatelimitCtor(config);
    }
  },
}));

function createInMemoryQuotaRedis(initialCount = 0): {
  redis: EmailQuotaRedisPort;
  counts: Map<string, number>;
  ttls: Map<string, number>;
  incrSpy: ReturnType<typeof vi.fn>;
  expireSpy: ReturnType<typeof vi.fn>;
  decrSpy: ReturnType<typeof vi.fn>;
} {
  const counts = new Map<string, number>();
  const ttls = new Map<string, number>();
  const incrSpy = vi.fn();
  const expireSpy = vi.fn();
  const decrSpy = vi.fn(async (key: string) => {
    const next = Math.max(0, (counts.get(key) ?? initialCount) - 1);
    counts.set(key, next);
    return next;
  });

  const redis: EmailQuotaRedisPort = {
    pipeline() {
      const ops: Array<() => number> = [];
      return {
        incr(key: string) {
          incrSpy(key);
          ops.push(() => {
            const current = counts.has(key) ? counts.get(key)! : initialCount;
            const next = current + 1;
            counts.set(key, next);
            return next;
          });
          return this;
        },
        expire(key: string, seconds: number) {
          expireSpy(key, seconds);
          ops.push(() => {
            ttls.set(key, seconds);
            return 1;
          });
          return this;
        },
        async exec() {
          return ops.map((op) => op());
        },
      };
    },
    decr: decrSpy,
  };

  return { redis, counts, ttls, incrSpy, expireSpy, decrSpy };
}

describe("Distributed Rate Limits, Slug Validation, and Daily Email Quota Guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    resetDistributedRateLimiters();
    resetSubmissionAttemptRateLimit();
    resetResendClient();
    vi.spyOn(prisma.suppressionList, "findMany").mockResolvedValue([] as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    resetDistributedRateLimiters();
    resetSubmissionAttemptRateLimit();
    resetResendClient();
  });

  describe("1. Shared Upstash Sliding-Window Rate Limiter", () => {
    it("uses @upstash/ratelimit with ephemeralCache and scoped prefix when Redis is configured", async () => {
      vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.upstash.io");
      vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "live_token");
      vi.stubEnv("VERCEL_ENV", "preview");

      const resetAt = Date.now() + 300_000;
      mockRatelimitLimit.mockResolvedValueOnce({
        success: true,
        limit: 5,
        remaining: 4,
        reset: resetAt,
      });

      const result = await checkDistributedRateLimit({
        namespace: "ratelimit:contact",
        identifier: "hash_abc",
        maxAttempts: 5,
        windowMs: 600_000,
      });

      expect(result.status).toBe("allowed");
      expect(result.source).toBe("redis");
      expect(result.headers["X-RateLimit-Limit"]).toBe("5");
      expect(result.headers["X-RateLimit-Remaining"]).toBe("4");
      expect(mockSlidingWindow).toHaveBeenCalledWith(5, "600 s");
      expect(mockRatelimitCtor).toHaveBeenCalledWith(
        expect.objectContaining({
          prefix: "preview:ratelimit:contact",
          ephemeralCache: expect.any(Map),
        })
      );
    });

    it("returns HTTP 429 with standard headers across contact and newsletter routes when Redis limit is exceeded", async () => {
      vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.upstash.io");
      vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "live_token");

      const resetAt = Date.now() + 120_000;
      mockRatelimitLimit.mockResolvedValue({
        success: false,
        limit: 5,
        remaining: 0,
        reset: resetAt,
      });

      const contactRes = await contactPOST(
        new NextRequest("http://localhost:3000/api/contact", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.10",
          },
          body: JSON.stringify({
            name: "Ada Lovelace",
            email: "ada@example.com",
            intent: "consulting",
            subject: "Architecture Review",
            message: "Checking distributed rate limit enforcement on contact.",
          }),
        })
      );
      expect(contactRes.status).toBe(429);
      expect(contactRes.headers.get("Retry-After")).toBeTruthy();
      expect(contactRes.headers.get("X-RateLimit-Limit")).toBe("5");
      expect(contactRes.headers.get("X-RateLimit-Remaining")).toBe("0");
      expect(contactRes.headers.get("X-RateLimit-Reset")).toBeTruthy();

      const newsletterRes = await newsletterPOST(
        new NextRequest("http://localhost:3000/api/newsletter", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.11",
          },
          body: JSON.stringify({ email: "reader@example.com" }),
        })
      );
      expect(newsletterRes.status).toBe(429);
      expect(newsletterRes.headers.get("Retry-After")).toBeTruthy();
      expect(newsletterRes.headers.get("X-RateLimit-Limit")).toBe("5");
      expect(newsletterRes.headers.get("X-RateLimit-Remaining")).toBe("0");
    });

    it("keeps /api/case-studies/feedback on in-memory rate limiting without calling Upstash (ADR 0036)", async () => {
      vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.upstash.io");
      vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "live_token");
      vi.stubEnv("VERCEL_ENV", "production");
      mockRatelimitLimit.mockRejectedValue(
        new Error("Upstash should not be called by feedback route")
      );
      vi.spyOn(prisma.caseStudy, "findUnique").mockResolvedValueOnce(
        null as never
      );

      const feedbackRes = await feedbackPOST(
        new NextRequest("http://localhost:3000/api/case-studies/feedback", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.12",
          },
          body: JSON.stringify({
            caseStudySlug: "unknown-slug",
            takeaways: ["Architecture & System Design"],
            comments: "Verifying feedback route uses in-memory limiter.",
          }),
        })
      );
      expect(feedbackRes.status).toBe(404);
      expect(mockRatelimitLimit).not.toHaveBeenCalled();
    });

    it("fails closed with HTTP 503 on production Redis errors across contact and newsletter routes", async () => {
      vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.upstash.io");
      vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "live_token");
      vi.stubEnv("VERCEL_ENV", "production");

      mockRatelimitLimit.mockRejectedValue(
        new Error("Upstash connection lost")
      );

      const contactRes = await contactPOST(
        new NextRequest("http://localhost:3000/api/contact", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.20",
          },
          body: JSON.stringify({
            name: "Ada Lovelace",
            email: "ada@example.com",
            intent: "consulting",
            subject: "Architecture Review",
            message:
              "Checking fail-closed behavior during production Redis outage.",
          }),
        })
      );
      expect(contactRes.status).toBe(503);
      expect(contactRes.headers.get("Retry-After")).toBe("60");

      const newsletterRes = await newsletterPOST(
        new NextRequest("http://localhost:3000/api/newsletter", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.21",
          },
          body: JSON.stringify({ email: "reader@example.com" }),
        })
      );
      expect(newsletterRes.status).toBe(503);
      expect(newsletterRes.headers.get("Retry-After")).toBe("60");
    });

    it("falls back to in-memory limiter on Vercel preview deployments even when NODE_ENV is production", async () => {
      vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.upstash.io");
      vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "live_token");
      vi.stubEnv("VERCEL_ENV", "preview");
      vi.stubEnv("NODE_ENV", "production");

      mockRatelimitLimit.mockRejectedValueOnce(
        new Error("Preview Redis transient outage")
      );

      const result = await checkDistributedRateLimit({
        namespace: "ratelimit:contact",
        identifier: "hash_preview_fallback",
        maxAttempts: 5,
        windowMs: 600_000,
      });

      expect(result.status).toBe("allowed");
      expect(result.source).toBe("memory");
    });

    it("falls back to in-memory checkSubmissionAttemptRateLimit when Redis is not configured", async () => {
      vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
      vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");

      for (let i = 0; i < 2; i++) {
        const allowed = await checkDistributedRateLimit({
          namespace: "ratelimit:test-fallback",
          identifier: "hash_mem",
          maxAttempts: 2,
          windowMs: 60_000,
        });
        expect(allowed.status).toBe("allowed");
        expect(allowed.source).toBe("memory");
      }

      const blocked = await checkDistributedRateLimit({
        namespace: "ratelimit:test-fallback",
        identifier: "hash_mem",
        maxAttempts: 2,
        windowMs: 60_000,
      });
      expect(blocked.status).toBe("rate_limited");
      expect(blocked.source).toBe("memory");
      expect(blocked.headers["Retry-After"]).toBe("60");
      expect(mockRatelimitLimit).not.toHaveBeenCalled();
    });
  });

  describe("2. Published Case Study Slug Validation", () => {
    it("returns CASE_STUDY_NOT_FOUND before any feedback DB queries or writes", async () => {
      const findFirst = vi.fn();
      const create = vi.fn();
      const getCaseStudyBySlug = {
        execute: vi.fn().mockResolvedValue(createSuccess(null)),
      };

      const handler = new SubmitCaseStudyFeedbackHandler({
        feedback: { findFirst, create },
        getCaseStudyBySlug,
      });

      const result = await handler.execute({
        caseStudySlug: "fabricated-slug-123",
        takeaways: ["Testing"],
        comments: "Fake slug probe attempting to bypass cooldown.",
        connectionHash: "hash_probe",
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.code).toBe("CASE_STUDY_NOT_FOUND");
      }
      expect(getCaseStudyBySlug.execute).toHaveBeenCalledWith({
        slug: "fabricated-slug-123",
      });
      expect(findFirst).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    });
  });

  describe("3. Priority-Aware Global Daily Email Quota Guard", () => {
    const fixedNow = new Date("2026-12-11T12:00:00.000Z");

    it("tracks live sends in UTC Redis key email:quota:YYYY-MM-DD with 26h TTL via pipeline", async () => {
      const mockTransportSend = vi.fn().mockResolvedValue({
        data: { id: "resend_live_1" },
        error: null,
      });
      const quotaStore = createInMemoryQuotaRedis(0);

      const handler = new SendRawEmailHandler({
        eligibilityHandler: {
          execute: vi
            .fn()
            .mockResolvedValue(createSuccess({ status: "eligible" })),
        },
        getApiKey: () => "re_test_live_key",
        getClient: () => ({ emails: { send: mockTransportSend } }),
        redisClient: quotaStore.redis,
        isRedisConfigured: () => true,
        now: () => fixedNow,
      });

      const result = await handler.execute({
        to: "visitor@example.com",
        subject: "Quota Accounting Test",
        html: "<p>Hello</p>",
        priority: "standard",
      });

      const expectedKey = getUtcEmailQuotaKey(fixedNow);
      expect(expectedKey).toBe("email:quota:2026-12-11");
      expect(result.success).toBe(true);
      expect(quotaStore.incrSpy).toHaveBeenCalledWith(expectedKey);
      expect(quotaStore.expireSpy).toHaveBeenCalledWith(
        expectedKey,
        EMAIL_QUOTA_TTL_SECONDS
      );
      expect(quotaStore.counts.get(expectedKey)).toBe(1);
      expect(mockTransportSend).toHaveBeenCalledTimes(1);
    });

    it("defers standard sends via EnqueueEmailHandler once soft cap (80) is reached while allowing critical sends up to hard cap (95)", async () => {
      const mockTransportSend = vi.fn().mockResolvedValue({
        data: { id: "resend_critical_ok" },
        error: null,
      });
      const enqueueExecute = vi
        .fn()
        .mockResolvedValue(createSuccess({ queueId: "queue_quota_1" }));
      const quotaStore = createInMemoryQuotaRedis(
        EMAIL_QUOTA_STANDARD_SOFT_CAP
      );

      const handler = new SendRawEmailHandler({
        eligibilityHandler: {
          execute: vi
            .fn()
            .mockResolvedValue(createSuccess({ status: "eligible" })),
        },
        enqueueHandler: { execute: enqueueExecute },
        getApiKey: () => "re_test_live_key",
        getClient: () => ({ emails: { send: mockTransportSend } }),
        redisClient: quotaStore.redis,
        isRedisConfigured: () => true,
        now: () => fixedNow,
      });

      // Standard email at count=80 exceeds soft cap -> rolled back and deferred to queue
      const standardRes = await handler.execute({
        to: "visitor@example.com",
        subject: "Confirmation",
        html: "<p>Standard email</p>",
        priority: "standard",
      });

      expect(standardRes.success).toBe(true);
      if (standardRes.success) {
        expect(standardRes.data.queued).toBe(true);
        expect(standardRes.data.deferred).toBe(true);
        expect(standardRes.data.queueId).toBe("queue_quota_1");
      }
      expect(quotaStore.decrSpy).toHaveBeenCalledTimes(1);
      expect(mockTransportSend).not.toHaveBeenCalled();
      expect(enqueueExecute).toHaveBeenCalledTimes(1);

      // Critical email still succeeds using reserved headroom (count 80 -> 81 <= 95)
      const criticalRes = await handler.execute({
        to: "admin@example.com",
        subject: "Contact Lead",
        html: "<p>Critical admin inquiry</p>",
        priority: "critical",
      });

      expect(criticalRes.success).toBe(true);
      if (criticalRes.success) {
        expect(criticalRes.data.id).toBe("resend_critical_ok");
        expect(criticalRes.data.deferred).toBeUndefined();
      }
      expect(mockTransportSend).toHaveBeenCalledTimes(1);
    });

    it("returns EMAIL_QUOTA_EXCEEDED with retryAfterSeconds when skipQueue is true and cap is exceeded", async () => {
      const mockTransportSend = vi.fn();
      const enqueueExecute = vi.fn();
      const quotaStore = createInMemoryQuotaRedis(
        EMAIL_QUOTA_CRITICAL_HARD_CAP
      );

      const handler = new SendRawEmailHandler({
        eligibilityHandler: {
          execute: vi
            .fn()
            .mockResolvedValue(createSuccess({ status: "eligible" })),
        },
        enqueueHandler: { execute: enqueueExecute },
        getApiKey: () => "re_test_live_key",
        getClient: () => ({ emails: { send: mockTransportSend } }),
        redisClient: quotaStore.redis,
        isRedisConfigured: () => true,
        now: () => fixedNow,
      });

      const result = await handler.execute({
        to: "admin@example.com",
        subject: "Over Hard Cap",
        html: "<p>Over cap</p>",
        priority: "critical",
        skipQueue: true,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.code).toBe("EMAIL_QUOTA_EXCEEDED");
        expect(result.error.details).toEqual(
          expect.objectContaining({
            priority: "critical",
            cap: EMAIL_QUOTA_CRITICAL_HARD_CAP,
            retryAfterSeconds: 43200,
          })
        );
      }
      expect(mockTransportSend).not.toHaveBeenCalled();
      expect(enqueueExecute).not.toHaveBeenCalled();
    });

    it("skips Redis quota checks when simulated delivery is active or Redis is not configured", async () => {
      const quotaStore = createInMemoryQuotaRedis(
        EMAIL_QUOTA_CRITICAL_HARD_CAP
      );

      // Simulated delivery mode (blank API key in test env)
      const simHandler = new SendRawEmailHandler({
        eligibilityHandler: {
          execute: vi
            .fn()
            .mockResolvedValue(createSuccess({ status: "eligible" })),
        },
        getApiKey: () => "",
        redisClient: quotaStore.redis,
        isRedisConfigured: () => true,
        now: () => fixedNow,
      });

      const simResult = await simHandler.execute({
        to: "preview@example.com",
        subject: "Simulated",
        html: "<p>Simulated</p>",
      });
      expect(simResult.success).toBe(true);
      if (simResult.success) {
        expect(simResult.data.simulated).toBe(true);
      }
      expect(quotaStore.incrSpy).not.toHaveBeenCalled();

      // Redis not configured
      const mockTransportSend = vi.fn().mockResolvedValue({
        data: { id: "resend_no_redis" },
        error: null,
      });
      const noRedisHandler = new SendRawEmailHandler({
        eligibilityHandler: {
          execute: vi
            .fn()
            .mockResolvedValue(createSuccess({ status: "eligible" })),
        },
        getApiKey: () => "re_test_live_key",
        getClient: () => ({ emails: { send: mockTransportSend } }),
        redisClient: quotaStore.redis,
        isRedisConfigured: () => false,
        now: () => fixedNow,
      });

      const noRedisResult = await noRedisHandler.execute({
        to: "offline@example.com",
        subject: "Offline Test",
        html: "<p>Offline</p>",
      });
      expect(noRedisResult.success).toBe(true);
      expect(quotaStore.incrSpy).not.toHaveBeenCalled();
      expect(mockTransportSend).toHaveBeenCalledTimes(1);
    });

    it("defers or fails closed when Redis errors during quota check", async () => {
      const failingRedis: EmailQuotaRedisPort = {
        pipeline() {
          return {
            incr() {
              return this;
            },
            expire() {
              return this;
            },
            exec: vi.fn().mockRejectedValue(new Error("Upstash timeout")),
          };
        },
        decr: vi.fn(),
      };
      const mockTransportSend = vi.fn();

      const handler = new SendRawEmailHandler({
        eligibilityHandler: {
          execute: vi
            .fn()
            .mockResolvedValue(createSuccess({ status: "eligible" })),
        },
        getApiKey: () => "re_test_live_key",
        getClient: () => ({ emails: { send: mockTransportSend } }),
        redisClient: failingRedis,
        isRedisConfigured: () => true,
      });

      const result = await handler.execute({
        to: "visitor@example.com",
        subject: "Redis Outage",
        html: "<p>Outage</p>",
        skipQueue: true,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.code).toBe("EMAIL_QUOTA_EXCEEDED");
      }
      expect(mockTransportSend).not.toHaveBeenCalled();
    });

    it("enforces quota and persisted priority when draining deferred rows via ProcessRetryQueueHandler", async () => {
      const storedRows: LeasedQueueRow[] = [];
      const scheduleRetrySpy = vi.fn().mockResolvedValue(true);
      const mockTransportSend = vi.fn().mockResolvedValue({
        data: { id: "resend_retry_ok" },
        error: null,
      });

      const enqueueHandler = new EnqueueEmailHandler({
        prisma: {
          outboundEmailQueue: {
            create: vi.fn(async ({ data }) => {
              const id = `q_${storedRows.length + 1}`;
              storedRows.push({
                id,
                to: data.to,
                from: data.from,
                replyTo: data.replyTo ?? null,
                subject: data.subject,
                html: data.html,
                text: data.text ?? null,
                tags: data.tags ?? null,
                headers: data.headers ?? null,
                attempts: data.attempts,
                status: data.status,
                nextRetryAt: data.nextRetryAt,
                lastError: data.lastError ?? null,
                dueAt: data.nextRetryAt,
              });
              return { id };
            }),
          },
        },
        scheduleRetry: scheduleRetrySpy,
      });

      // Day 1 is already at standard soft cap (80), below critical hard cap (95).
      const quotaStore = createInMemoryQuotaRedis(0);
      quotaStore.counts.set(
        getUtcEmailQuotaKey(fixedNow),
        EMAIL_QUOTA_STANDARD_SOFT_CAP
      );

      const sendRawHandler = new SendRawEmailHandler({
        eligibilityHandler: {
          execute: vi
            .fn()
            .mockResolvedValue(createSuccess({ status: "eligible" })),
        },
        enqueueHandler,
        getApiKey: () => "re_test_live_key",
        getClient: () => ({ emails: { send: mockTransportSend } }),
        redisClient: quotaStore.redis,
        isRedisConfigured: () => true,
        now: () => fixedNow,
      });

      // 1. Standard email is deferred with nextRetryAt = next UTC midnight, no immediate QStash schedule
      const deferredStandard = await sendRawHandler.execute({
        to: "reader@example.com",
        subject: "Deferred Standard",
        html: "<p>Wait until tomorrow</p>",
        headers: { "List-Unsubscribe": "<https://deruiter.dev/unsub>" },
        priority: "standard",
      });
      expect(deferredStandard.success).toBe(true);
      expect(storedRows).toHaveLength(1);
      expect(storedRows[0].nextRetryAt).toEqual(getNextUtcMidnight(fixedNow));
      expect(storedRows[0].headers).toEqual({
        "List-Unsubscribe": "<https://deruiter.dev/unsub>",
        [EMAIL_PRIORITY_HEADER]: "standard",
      });
      expect(scheduleRetrySpy).not.toHaveBeenCalled();

      // 2. Also enqueue a critical email (e.g. after a transient provider error) to verify priority persistence
      await enqueueHandler.execute({
        options: {
          to: "admin@example.com",
          subject: "Queued Critical Lead",
          html: "<p>Important</p>",
          headers: { "X-Custom": "keep-me" },
          priority: "critical",
        },
        mode: "retry",
        errorReason: "503 transient",
      });
      expect(storedRows).toHaveLength(2);
      expect(storedRows[1].headers).toEqual({
        "X-Custom": "keep-me",
        [EMAIL_PRIORITY_HEADER]: "critical",
      });

      const updateSpy = vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<LeasedQueueRow>;
        }) => {
          const row = storedRows.find((r) => r.id === where.id);
          if (row) {
            Object.assign(row, data);
          }
          return row;
        }
      );

      const retryHandler = new ProcessRetryQueueHandler({
        prisma: fromPartial<ProcessRetryQueuePrismaPort>({
          $queryRaw: vi.fn(async () => [...storedRows]),
          outboundEmailQueue: {
            update: updateSpy,
            findUnique: vi.fn(),
          },
          suppressionList: {
            findMany: vi.fn().mockResolvedValue([]),
          },
        }),
        eligibilityHandler: {
          execute: vi
            .fn()
            .mockResolvedValue(createSuccess({ status: "eligible" })),
        },
        getApiKey: () => "re_test_live_key",
        getClient: () => ({ emails: { send: mockTransportSend } }),
        redisClient: quotaStore.redis,
        isRedisConfigured: () => true,
      });

      // 3. Draining on day 1: standard row MUST remain deferred until next UTC midnight;
      //    critical row MUST succeed using reserved headroom and strip X-Email-Priority header.
      const day1Drain = await retryHandler.execute({ now: fixedNow });
      expect(day1Drain.success).toBe(true);
      if (day1Drain.success) {
        expect(day1Drain.data.deferred).toBe(1);
        expect(day1Drain.data.succeeded).toBe(1);
        expect(day1Drain.data.failed).toBe(0);
      }
      expect(storedRows[0].status).toBe("RETRYING");
      expect(storedRows[0].attempts).toBe(1);
      expect(storedRows[0].nextRetryAt).toEqual(getNextUtcMidnight(fixedNow));
      expect(storedRows[0].lastError).toBe(EMAIL_QUOTA_DEFERRED_REASON);

      expect(storedRows[1].status).toBe("DELIVERED");
      expect(mockTransportSend).toHaveBeenCalledTimes(1);
      expect(mockTransportSend).toHaveBeenCalledWith(
        expect.objectContaining({
          to: "admin@example.com",
          headers: { "X-Custom": "keep-me" },
        }),
        { idempotencyKey: "portfolio-email-q_2" }
      );

      // 4. Draining on next UTC day delivers the previously deferred standard email cleanly
      const nextUtcDay = new Date("2026-12-12T00:00:01.000Z");
      const day2RetryHandler = new ProcessRetryQueueHandler({
        prisma: fromPartial<ProcessRetryQueuePrismaPort>({
          $queryRaw: vi.fn(async () => [storedRows[0]]),
          outboundEmailQueue: {
            update: updateSpy,
            findUnique: vi.fn(),
          },
          suppressionList: {
            findMany: vi.fn().mockResolvedValue([]),
          },
        }),
        eligibilityHandler: {
          execute: vi
            .fn()
            .mockResolvedValue(createSuccess({ status: "eligible" })),
        },
        getApiKey: () => "re_test_live_key",
        getClient: () => ({ emails: { send: mockTransportSend } }),
        redisClient: quotaStore.redis,
        isRedisConfigured: () => true,
      });

      const day2Drain = await day2RetryHandler.execute({ now: nextUtcDay });
      expect(day2Drain.success).toBe(true);
      if (day2Drain.success) {
        expect(day2Drain.data.succeeded).toBe(1);
        expect(day2Drain.data.deferred).toBe(0);
      }
      expect(storedRows[0].status).toBe("DELIVERED");
      expect(mockTransportSend).toHaveBeenCalledTimes(2);
      expect(mockTransportSend).toHaveBeenLastCalledWith(
        expect.objectContaining({
          to: "reader@example.com",
          headers: { "List-Unsubscribe": "<https://deruiter.dev/unsub>" },
        }),
        { idempotencyKey: "portfolio-email-q_1" }
      );
    });

    it("fails closed in ProcessRetryQueueHandler when Redis is configured but unavailable", async () => {
      const failingRedis: EmailQuotaRedisPort = {
        pipeline() {
          return {
            incr() {
              return this;
            },
            expire() {
              return this;
            },
            exec: vi.fn().mockRejectedValue(new Error("Upstash unreachable")),
          };
        },
        decr: vi.fn(),
      };
      const mockTransportSend = vi.fn();
      const updateSpy = vi.fn().mockResolvedValue({});

      const row: LeasedQueueRow = {
        id: "q_unavailable",
        to: "visitor@example.com",
        from: "noreply@deruiter.dev",
        replyTo: null,
        subject: "Outage Retry",
        html: "<p>Hold</p>",
        text: null,
        tags: null,
        headers: { [EMAIL_PRIORITY_HEADER]: "standard" },
        attempts: 2,
        status: "RETRYING",
        nextRetryAt: fixedNow,
        lastError: null,
        dueAt: fixedNow,
      };

      const retryHandler = new ProcessRetryQueueHandler({
        prisma: {
          $queryRaw: vi.fn().mockResolvedValue([row]),
          outboundEmailQueue: {
            update: updateSpy,
            findUnique: vi.fn(),
          },
          suppressionList: {
            findMany: vi.fn().mockResolvedValue([]),
          },
        },
        eligibilityHandler: {
          execute: vi
            .fn()
            .mockResolvedValue(createSuccess({ status: "eligible" })),
        },
        getApiKey: () => "re_test_live_key",
        getClient: () => ({ emails: { send: mockTransportSend } }),
        redisClient: failingRedis,
        isRedisConfigured: () => true,
      });

      const result = await retryHandler.execute({
        now: fixedNow,
        queueId: "q_unavailable",
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.deferred).toBe(1);
        expect(result.data.succeeded).toBe(0);
        expect(result.data.entryState).toEqual({
          status: "RETRYING",
          attempts: 2,
        });
      }
      expect(mockTransportSend).not.toHaveBeenCalled();
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "q_unavailable" },
          data: expect.objectContaining({
            status: "RETRYING",
            lastError: EMAIL_QUOTA_UNAVAILABLE_REASON,
          }),
        })
      );
    });
  });

  describe("4. Contact Degradation & Route 503 Quota Mapping", () => {
    it("SendContactInquiryHandler returns success when critical admin email succeeds and standard confirmation is shed", async () => {
      const sendRawExecute = vi
        .fn()
        .mockResolvedValueOnce(createSuccess({ id: "msg_admin_ok" }))
        .mockResolvedValueOnce(
          createFailure("EMAIL_QUOTA_EXCEEDED", "Soft cap reached", {
            recoverable: true,
          })
        );

      const handler = new SendContactInquiryHandler({
        sendRawEmailHandler: { execute: sendRawExecute },
      });

      const result = await handler.execute({
        submission: {
          name: "Grace Hopper",
          email: "grace@example.com",
          intent: "consulting",
          subject: "Lead Preservation",
          message: "Important consulting inquiry during high traffic.",
        },
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.adminDelivery.id).toBe("msg_admin_ok");
        expect(result.data.confirmationResult.success).toBe(false);
      }
      expect(sendRawExecute).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ priority: "critical" })
      );
      expect(sendRawExecute).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ priority: "standard" })
      );
    });

    it("SendFeedbackNotificationHandler and SubscribeNewsletterHandler tag emails with standard priority", async () => {
      const feedbackSendSpy = vi
        .fn()
        .mockResolvedValue(createSuccess({ id: "msg_fb_1" }));
      await new SendFeedbackNotificationHandler({
        sendRawEmailHandler: { execute: feedbackSendSpy },
      }).execute({
        caseStudySlug: "imednet-python-sdk",
        takeaways: ["Architecture"],
        comments: "Great work.",
      });
      expect(feedbackSendSpy).toHaveBeenCalledWith(
        expect.objectContaining({ priority: "standard" })
      );

      const newsletterSendSpy = vi.fn().mockResolvedValue(
        createFailure("EMAIL_QUOTA_EXCEEDED", "Soft cap reached", {
          recoverable: true,
          details: { retryAfterSeconds: 3600 },
        })
      );
      const newsletterResult = await new SubscribeNewsletterHandler({
        subscribers: {
          findUnique: vi.fn().mockResolvedValue(null),
          update: vi.fn(),
          create: vi.fn().mockResolvedValue({ id: "sub_1" }),
        },
        sendRawEmail: newsletterSendSpy,
      }).execute({ email: "subscriber@example.com" });

      expect(newsletterSendSpy).toHaveBeenCalledWith(
        expect.objectContaining({ priority: "standard" })
      );
      expect(newsletterResult.success).toBe(false);
      if (!newsletterResult.success) {
        expect(newsletterResult.error.code).toBe("EMAIL_QUOTA_EXCEEDED");
      }
    });

    it("maps EMAIL_QUOTA_EXCEEDED to HTTP 503 with Retry-After on /api/contact and /api/newsletter", async () => {
      vi.spyOn(
        SendContactInquiryHandler.prototype,
        "execute"
      ).mockResolvedValueOnce(
        createFailure("EMAIL_QUOTA_EXCEEDED", "Hard cap reached", {
          recoverable: true,
          details: { retryAfterSeconds: 7200 },
        })
      );

      const contactRes = await contactPOST(
        new NextRequest("http://localhost:3000/api/contact", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.30",
          },
          body: JSON.stringify({
            name: "Ada Lovelace",
            email: "ada@example.com",
            intent: "consulting",
            subject: "Quota Exceeded Check",
            message: "Testing 503 mapping when daily email quota is exhausted.",
          }),
        })
      );
      expect(contactRes.status).toBe(503);
      expect(contactRes.headers.get("Retry-After")).toBe("7200");

      vi.spyOn(
        SubscribeNewsletterHandler.prototype,
        "execute"
      ).mockResolvedValueOnce(
        createFailure("EMAIL_QUOTA_EXCEEDED", "Soft cap reached", {
          recoverable: true,
          details: { retryAfterSeconds: 3600 },
        })
      );

      const newsletterRes = await newsletterPOST(
        new NextRequest("http://localhost:3000/api/newsletter", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.31",
          },
          body: JSON.stringify({ email: "quota@example.com" }),
        })
      );
      expect(newsletterRes.status).toBe(503);
      expect(newsletterRes.headers.get("Retry-After")).toBe("3600");
    });
  });
});
