// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import * as feedbackRoute from "@/app/api/case-studies/feedback/route";
import {
  SendFeedbackNotificationHandler,
  createFailure,
  createSuccess,
} from "@/lib/services";
import { logger } from "@/lib/logger";
import {
  POST as reactionPOST,
  GET as reactionGET,
} from "@/app/api/case-studies/reactions/route";
import { resetSubmissionAttemptRateLimit } from "@/lib/moderation";
import * as rateLimitModule from "@/lib/rate-limit";
import * as privacyModule from "@/lib/privacy";
import * as moderationModule from "@/lib/moderation";
import { FeedbackSubmissionSchema } from "@/lib/schemas";
import {
  createMemoryOfflineQueueStore,
  createOfflineDispatcher,
} from "@/lib/offline-queue";

interface MockFeedbackRow {
  id: string;
  caseStudySlug: string;
  takeaways: string;
  comments: string;
  connectionHash: string;
  operationKey?: string;
  createdAt: Date;
}

interface MockReactionRow {
  id: string;
  caseStudySlug: string;
  reactionType: string;
  connectionHash: string;
  createdAt: Date;
}

const storedFeedback: MockFeedbackRow[] = [];
const storedReactions: MockReactionRow[] = [];
const pendingAfterCallbacks: Promise<unknown>[] = [];

const { mockAfter } = vi.hoisted(() => ({
  mockAfter: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: mockAfter,
  };
});

async function flushAfterCallbacks(): Promise<void> {
  await Promise.all(pendingAfterCallbacks.splice(0));
}

vi.mock("@/lib/db", () => ({
  prisma: {
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
    caseStudy: {
      findUnique: vi.fn(),
    },
    caseStudyFeedback: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    caseStudyReaction: {
      createMany: vi.fn(),
      groupBy: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

describe("Case Study Feedback & Reaction API Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    resetSubmissionAttemptRateLimit();
    rateLimitModule.resetDistributedRateLimiters();
    storedFeedback.length = 0;
    storedReactions.length = 0;
    pendingAfterCallbacks.length = 0;

    mockAfter.mockReset();
    mockAfter.mockImplementation((task: (() => unknown) | Promise<unknown>) => {
      const result = typeof task === "function" ? task() : task;
      pendingAfterCallbacks.push(Promise.resolve(result));
    });

    vi.mocked(prisma.$executeRaw).mockResolvedValue(1);
    vi.mocked(prisma.$transaction).mockImplementation((async (
      fn: (tx: typeof prisma) => Promise<unknown>
    ) => fn(prisma)) as never);

    vi.mocked(prisma.caseStudy.findUnique).mockImplementation((async (args: {
      where: { slug: string };
    }) => {
      const slug = args.where.slug;
      if (
        slug === "imednet-python-sdk" ||
        slug.startsWith("test-study-") ||
        slug.startsWith("replay-study-")
      ) {
        return {
          id: `cs-${slug}`,
          slug,
          title: `Case Study ${slug}`,
          subtitle: "Subtitle",
          category: "Architecture",
          summary: "Summary",
          tags: "[]",
          heroImage: null,
          repoUrl: null,
          liveUrl: null,
          published: true,
          featured: false,
          readTime: "5 min",
          sections: "{}",
          commands: "{}",
          playback: "{}",
          createdAt: new Date("2026-01-01T00:00:00Z"),
          updatedAt: new Date("2026-01-01T00:00:00Z"),
        };
      }
      return null;
    }) as never);

    vi.mocked(prisma.caseStudyFeedback.findFirst).mockImplementation(
      (async (args: {
        where: {
          connectionHash?: string;
          operationKey?: string;
          caseStudySlug?: string;
          createdAt?: { gte: Date };
        };
      }) => {
        if (args.where.operationKey) {
          return (
            storedFeedback.find(
              (row) =>
                row.connectionHash === args.where.connectionHash &&
                row.operationKey === args.where.operationKey
            ) ?? null
          );
        }
        return (
          storedFeedback.find(
            (row) =>
              row.caseStudySlug === args.where.caseStudySlug &&
              row.connectionHash === args.where.connectionHash &&
              (!args.where.createdAt ||
                row.createdAt >= args.where.createdAt.gte)
          ) ?? null
        );
      }) as never
    );

    vi.mocked(prisma.caseStudyFeedback.create).mockImplementation(
      (async (args: {
        data: {
          caseStudySlug: string;
          takeaways: string;
          comments: string;
          connectionHash: string;
          operationKey?: string;
        };
      }) => {
        const created: MockFeedbackRow = {
          id: `fb-${storedFeedback.length + 1}`,
          caseStudySlug: args.data.caseStudySlug,
          takeaways: args.data.takeaways,
          comments: args.data.comments,
          connectionHash: args.data.connectionHash,
          operationKey: args.data.operationKey,
          createdAt: new Date(),
        };
        storedFeedback.push(created);
        return created;
      }) as never
    );

    vi.mocked(prisma.caseStudyReaction.createMany).mockImplementation(
      (async (args: {
        data: Array<{
          caseStudySlug: string;
          reactionType: string;
          connectionHash: string;
        }>;
      }) => {
        let count = 0;
        for (const item of args.data) {
          const dup = storedReactions.some(
            (r) =>
              r.caseStudySlug === item.caseStudySlug &&
              r.reactionType === item.reactionType &&
              r.connectionHash === item.connectionHash
          );
          if (!dup) {
            storedReactions.push({
              id: `rx-${storedReactions.length + 1}`,
              ...item,
              createdAt: new Date(),
            });
            count++;
          }
        }
        return { count };
      }) as never
    );

    vi.mocked(prisma.caseStudyReaction.groupBy).mockImplementation(
      (async (args: { where?: { caseStudySlug?: string } }) => {
        const slug = args?.where?.caseStudySlug;
        const counts = new Map<string, number>();
        for (const r of storedReactions) {
          if (r.caseStudySlug === slug) {
            counts.set(r.reactionType, (counts.get(r.reactionType) ?? 0) + 1);
          }
        }
        return [...counts.entries()].map(([reactionType, id]) => ({
          reactionType,
          _count: { id },
        }));
      }) as never
    );

    vi.mocked(prisma.caseStudyReaction.findMany).mockImplementation(
      (async (args: {
        where?: { caseStudySlug?: string; connectionHash?: string };
      }) =>
        storedReactions
          .filter(
            (r) =>
              r.caseStudySlug === args?.where?.caseStudySlug &&
              r.connectionHash === args?.where?.connectionHash
          )
          .map((r) => ({ reactionType: r.reactionType }))) as never
    );

    vi.spyOn(
      SendFeedbackNotificationHandler.prototype,
      "execute"
    ).mockResolvedValue(createSuccess({ id: "sim_1", simulated: true }));
  });

  describe("Feedback API (/api/case-studies/feedback)", () => {
    it("serves no GET, so a case study view never reads feedback (#3199)", () => {
      expect("GET" in feedbackRoute).toBe(false);
    });

    it("should reject feedback submission with missing or empty fields with 400", async () => {
      const req = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          body: JSON.stringify({
            caseStudySlug: "",
            takeaways: [],
            comments: "hi",
          }),
        }
      );

      const res = await feedbackRoute.POST(req);
      expect(res.status).toBe(400);

      const json = await res.json();
      expect(json.error).toBe("Validation failed");
      expect(json.details.length).toBeGreaterThan(0);
    });

    it("should reject feedback submission with comments exceeding max length with 400", async () => {
      const longComment = "a".repeat(2001);
      const req = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          body: JSON.stringify({
            caseStudySlug: "imednet-python-sdk",
            takeaways: ["Architecture & System Design"],
            comments: longComment,
          }),
        }
      );

      const res = await feedbackRoute.POST(req);
      expect(res.status).toBe(400);

      const json = await res.json();
      expect(json.error).toBe("Validation failed");
    });

    it("should reject feedback submission containing profanity or toxic rant patterns with 400", async () => {
      const req = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          body: JSON.stringify({
            caseStudySlug: "imednet-python-sdk",
            takeaways: ["Architecture & System Design"],
            comments:
              "This whole case study is complete garbage and total trash.",
          }),
        }
      );

      const res = await feedbackRoute.POST(req);
      expect(res.status).toBe(400);

      const json = await res.json();
      expect(json.error).toContain(
        "Submission rejected: Content violates community tone standards."
      );
      expect(json.details.length).toBeGreaterThan(0);
    });

    it("should accept valid feedback submission with 201", async () => {
      const req = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: {
            "x-forwarded-for": "192.168.1.100",
            "user-agent": "test-agent",
          },
          body: JSON.stringify({
            caseStudySlug: "imednet-python-sdk",
            takeaways: [
              "Architecture & System Design",
              "Error Handling & Resilience",
            ],
            comments:
              "Great breakdown of the clinical trial architecture and error handling patterns.",
          }),
        }
      );

      const res = await feedbackRoute.POST(req);
      expect(res.status).toBe(201);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.feedback.caseStudySlug).toBe("imednet-python-sdk");
      expect(json.feedback.comments).toContain("Great breakdown");
    });

    it("returns 404 for unknown or unpublished caseStudySlug without writing to Postgres or dispatching email", async () => {
      const emailSpy = vi
        .spyOn(SendFeedbackNotificationHandler.prototype, "execute")
        .mockResolvedValue(createSuccess({ id: "sim_1", simulated: true }));

      const req = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: {
            "x-forwarded-for": "192.168.1.101",
            "user-agent": "unknown-slug-agent",
          },
          body: JSON.stringify({
            caseStudySlug: "non-existent-case-study-slug",
            takeaways: ["Architecture & System Design"],
            comments:
              "Attempt to submit feedback against an unknown case study slug.",
          }),
        }
      );

      const res = await feedbackRoute.POST(req);
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error).toContain("not found");
      expect(prisma.caseStudyFeedback.findFirst).not.toHaveBeenCalled();
      expect(prisma.caseStudyFeedback.create).not.toHaveBeenCalled();
      expect(emailSpy).not.toHaveBeenCalled();
    });

    it("should prevent duplicate submissions from same connection hash with 429", async () => {
      const uniqueIp = `10.0.0.${Math.floor(Math.random() * 200) + 10}`;
      const uniqueSlug = `test-study-${Date.now()}`;

      const req1 = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: { "x-forwarded-for": uniqueIp, "user-agent": "dup-agent" },
          body: JSON.stringify({
            caseStudySlug: uniqueSlug,
            takeaways: ["Testing Protocols & QA"],
            comments: "Initial thorough review of QA procedures.",
          }),
        }
      );

      const res1 = await feedbackRoute.POST(req1);
      expect(res1.status).toBe(201);

      const req2 = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: { "x-forwarded-for": uniqueIp, "user-agent": "dup-agent" },
          body: JSON.stringify({
            caseStudySlug: uniqueSlug,
            takeaways: ["Performance Optimization"],
            comments: "Second submission attempt within short window.",
          }),
        }
      );

      const res2 = await feedbackRoute.POST(req2);
      expect(res2.status).toBe(429);
      const json = await res2.json();
      expect(json.error).toContain("already submitted");
    });

    it("returns 503 on database failure and preserves queued offline feedback instead of falsely returning 201", async () => {
      vi.mocked(prisma.caseStudyFeedback.findFirst).mockRejectedValueOnce(
        new Error("Neon compute unavailable")
      );

      const req = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: {
            "x-forwarded-for": "10.9.9.9",
            "user-agent": "offline-feedback-agent",
          },
          body: JSON.stringify({
            caseStudySlug: "imednet-python-sdk",
            takeaways: ["Architecture & System Design"],
            comments: "Thoughtful feedback submitted during a database outage.",
          }),
        }
      );

      const res = await feedbackRoute.POST(req);
      expect(res.status).toBe(503);

      const store = createMemoryOfflineQueueStore();
      await store.enqueue(
        {
          id: "fb_offline_1",
          type: "feedback",
          endpoint: "/api/case-studies/feedback",
          body: {
            caseStudySlug: "imednet-python-sdk",
            takeaways: ["Architecture & System Design"],
            comments: "Thoughtful feedback submitted during a database outage.",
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

      const flushResult = await dispatcher.flush();
      expect(flushResult.processed).toBe(0);
      const remaining = await store.list();
      expect(remaining).toHaveLength(1);
      expect(remaining[0]?.retries).toBe(1);
    });

    it("returns 429 with rate-limit headers from checkDistributedRateLimit before parsing JSON or running moderation", async () => {
      const rateLimitSpy = vi
        .spyOn(rateLimitModule, "checkDistributedRateLimit")
        .mockResolvedValueOnce({
          status: "rate_limited",
          limit: 10,
          remaining: 0,
          resetMs: Date.now() + 30_000,
          retryAfterSeconds: 30,
          headers: {
            "X-RateLimit-Limit": "10",
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": "1700000030",
            "Retry-After": "30",
          },
          source: "redis",
        });
      const moderationSpy = vi.spyOn(
        moderationModule,
        "validateConstructiveContent"
      );

      const req = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: {
            "x-forwarded-for": "10.55.0.1",
            "user-agent": "rate-limited-agent",
          },
          body: "{not valid json",
        }
      );
      const jsonSpy = vi.spyOn(req, "json");

      const res = await feedbackRoute.POST(req);
      expect(res.status).toBe(429);
      expect(res.headers.get("X-RateLimit-Limit")).toBe("10");
      expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
      expect(res.headers.get("Retry-After")).toBe("30");
      expect(rateLimitSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          namespace: "ratelimit:case-study-feedback",
          maxAttempts: 10,
          windowMs: 60_000,
        })
      );
      expect(jsonSpy).not.toHaveBeenCalled();
      expect(moderationSpy).not.toHaveBeenCalled();
    });

    it("fails closed with 503 and Retry-After header when distributed rate limiter is unavailable", async () => {
      vi.spyOn(
        rateLimitModule,
        "checkDistributedRateLimit"
      ).mockResolvedValueOnce({
        status: "unavailable",
        limit: 10,
        remaining: 0,
        resetMs: Date.now() + 60_000,
        retryAfterSeconds: 60,
        headers: {
          "Retry-After": "60",
        },
        source: "redis_error",
      });
      const moderationSpy = vi.spyOn(
        moderationModule,
        "validateConstructiveContent"
      );

      const req = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: {
            "x-forwarded-for": "10.55.0.2",
            "user-agent": "outage-agent",
          },
          body: JSON.stringify({
            caseStudySlug: "imednet-python-sdk",
            takeaways: ["Architecture & System Design"],
            comments: "This whole case study is complete garbage.",
          }),
        }
      );
      const jsonSpy = vi.spyOn(req, "json");

      const res = await feedbackRoute.POST(req);
      expect(res.status).toBe(503);
      expect(res.headers.get("Retry-After")).toBe("60");
      const json = await res.json();
      expect(json.error).toContain(
        "Rate limiting service is temporarily unavailable"
      );
      expect(jsonSpy).not.toHaveBeenCalled();
      expect(moderationSpy).not.toHaveBeenCalled();
    });

    it("rejects invalid JSON body with 400 after rate limit passes", async () => {
      const req = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: {
            "x-forwarded-for": "10.55.0.3",
            "user-agent": "bad-json-agent",
          },
          body: "{not-valid-json",
        }
      );

      const res = await feedbackRoute.POST(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toBe("Invalid JSON body payload");
      expect(json.details).toEqual([
        { path: "body", message: "Request body must be valid JSON" },
      ]);
    });

    it("rejects oversized caseStudySlug and oversized takeaways arrays or items with 400", async () => {
      const oversizedSlugReq = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: {
            "x-forwarded-for": "10.55.0.4",
            "user-agent": "bounds-agent",
          },
          body: JSON.stringify({
            caseStudySlug: "a".repeat(121),
            takeaways: ["Architecture & System Design"],
            comments: "Valid comment text.",
          }),
        }
      );
      const slugRes = await feedbackRoute.POST(oversizedSlugReq);
      expect(slugRes.status).toBe(400);

      const tooManyTakeawaysReq = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: {
            "x-forwarded-for": "10.55.0.5",
            "user-agent": "bounds-agent",
          },
          body: JSON.stringify({
            caseStudySlug: "imednet-python-sdk",
            takeaways: Array.from(
              { length: 11 },
              (_, i) => `Takeaway ${i + 1}`
            ),
            comments: "Valid comment text.",
          }),
        }
      );
      const countRes = await feedbackRoute.POST(tooManyTakeawaysReq);
      expect(countRes.status).toBe(400);

      const oversizedTakeawayItemReq = new NextRequest(
        "http://localhost/api/case-studies/feedback",
        {
          method: "POST",
          headers: {
            "x-forwarded-for": "10.55.0.6",
            "user-agent": "bounds-agent",
          },
          body: JSON.stringify({
            caseStudySlug: "imednet-python-sdk",
            takeaways: ["t".repeat(121)],
            comments: "Valid comment text.",
          }),
        }
      );
      const itemRes = await feedbackRoute.POST(oversizedTakeawayItemReq);
      expect(itemRes.status).toBe(400);
    });
  });

  describe("Feedback replays with an Idempotency-Key (#3807)", () => {
    const post = (ip: string, slug: string, key?: string, comments?: string) =>
      feedbackRoute.POST(
        new NextRequest("http://localhost/api/case-studies/feedback", {
          method: "POST",
          headers: {
            "x-forwarded-for": ip,
            "user-agent": "replay-agent",
            ...(key ? { "Idempotency-Key": key } : {}),
          },
          body: JSON.stringify({
            caseStudySlug: slug,
            takeaways: ["Testing Protocols & QA"],
            comments: comments ?? "A careful look at the replay path.",
          }),
        })
      );

    it("returns the first row for a replay instead of a duplicate or a 429", async () => {
      const email = vi
        .spyOn(SendFeedbackNotificationHandler.prototype, "execute")
        .mockResolvedValue(createSuccess({ id: "sim_1", simulated: true }));
      const ip = `10.1.0.${Math.floor(Math.random() * 200) + 10}`;
      const slug = `replay-study-${Date.now()}`;

      const first = await post(ip, slug, "feedback_1:0");
      const replay = await post(ip, slug, "feedback_1:0");
      const other = await post(
        ip,
        slug,
        "feedback_2:0",
        "A second, separate submission."
      );

      expect(first.status).toBe(201);
      expect(replay.status).toBe(201);
      const firstJson = await first.json();
      const replayJson = await replay.json();
      expect(replayJson.success).toBe(true);
      expect(replayJson.feedback.comments).toBe(firstJson.feedback.comments);
      // A new key is a new submission, so the hourly limit still applies.
      expect(other.status).toBe(429);
      // One stored row, one notification.
      expect(email).toHaveBeenCalledTimes(1);
    });

    it("schedules notification dispatch via after() with submittedAt captured before HTTP 201", async () => {
      let capturedCallback: (() => Promise<void> | void) | undefined;
      mockAfter.mockImplementationOnce((cb: () => Promise<void> | void) => {
        capturedCallback = cb;
      });
      const emailSpy = vi
        .spyOn(SendFeedbackNotificationHandler.prototype, "execute")
        .mockResolvedValue(
          createSuccess({ id: "sim_after_1", simulated: true })
        );

      const submissionTime = new Date("2026-06-15T12:00:00.000Z");
      const laterTime = new Date("2026-06-15T12:05:00.000Z");

      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(submissionTime);

        const res = await post(
          "10.2.0.50",
          "imednet-python-sdk",
          "after-schedule-key:0",
          "Detailed feedback verifying post-response scheduling."
        );

        expect(res.status).toBe(201);
        expect(mockAfter).toHaveBeenCalledTimes(1);
        expect(capturedCallback).toBeTypeOf("function");
        expect(emailSpy).not.toHaveBeenCalled();

        vi.setSystemTime(laterTime);
        await capturedCallback?.();

        expect(emailSpy).toHaveBeenCalledTimes(1);
        expect(emailSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            caseStudySlug: "imednet-python-sdk",
            takeaways: ["Testing Protocols & QA"],
            comments: "Detailed feedback verifying post-response scheduling.",
            submittedAt: submissionTime,
          })
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not call after() on idempotent replays", async () => {
      const ip = "10.2.0.51";
      const slug = "replay-study-after-skip";

      const first = await post(ip, slug, "after-replay-key:0");
      expect(first.status).toBe(201);
      expect(mockAfter).toHaveBeenCalledTimes(1);

      mockAfter.mockClear();

      const replay = await post(ip, slug, "after-replay-key:0");
      expect(replay.status).toBe(201);
      expect(mockAfter).not.toHaveBeenCalled();
    });

    it("logs returned service failure results inside after() without failing HTTP 201", async () => {
      const failure = createFailure(
        "STORAGE_UNAVAILABLE",
        "Failed to send feedback notification email",
        { recoverable: true }
      );
      vi.spyOn(
        SendFeedbackNotificationHandler.prototype,
        "execute"
      ).mockResolvedValueOnce(failure);
      const loggerErrorSpy = vi
        .spyOn(logger, "error")
        .mockImplementation(() => ({
          level: "error",
          message: "",
          timestamp: "",
        }));

      const res = await post(
        "10.2.0.52",
        "imednet-python-sdk",
        "after-failure-result:0"
      );
      expect(res.status).toBe(201);
      expect(mockAfter).toHaveBeenCalledTimes(1);

      await flushAfterCallbacks();

      expect(loggerErrorSpy).toHaveBeenCalledWith(
        "Feedback notification email dispatch failed:",
        failure.error
      );
    });

    it("logs thrown exceptions inside after() without failing HTTP 201", async () => {
      const boom = new Error("Unexpected Resend transport error");
      vi.spyOn(
        SendFeedbackNotificationHandler.prototype,
        "execute"
      ).mockRejectedValueOnce(boom);
      const loggerErrorSpy = vi
        .spyOn(logger, "error")
        .mockImplementation(() => ({
          level: "error",
          message: "",
          timestamp: "",
        }));

      const res = await post(
        "10.2.0.53",
        "imednet-python-sdk",
        "after-thrown-error:0"
      );
      expect(res.status).toBe(201);
      expect(mockAfter).toHaveBeenCalledTimes(1);

      await flushAfterCallbacks();

      expect(loggerErrorSpy).toHaveBeenCalledWith(
        "Non-blocking feedback email dispatch error:",
        boom
      );
    });

    it("rejects a malformed Idempotency-Key with 400", async () => {
      const res = await post("10.2.0.1", "any-study", "has spaces in it");
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Invalid Idempotency-Key header");
    });

    it("exposes FeedbackSubmissionSchema on POST.inputSchema and hashes client IP only once", async () => {
      expect(feedbackRoute.POST.inputSchema).toBe(FeedbackSubmissionSchema);
      expect(feedbackRoute.POST.inputType).toBe("body");

      const hashSpy = vi.spyOn(privacyModule, "getConnectionHashFromRequest");
      const res = await post(
        "10.2.0.99",
        "imednet-python-sdk",
        "single-hash-key:0"
      );
      expect(res.status).toBe(201);
      expect(hashSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("Reactions API (/api/case-studies/reactions)", () => {
    it("should reject GET requests missing slug with 400", async () => {
      const req = new NextRequest(
        "http://localhost/api/case-studies/reactions"
      );
      const res = await reactionGET(req);
      expect(res.status).toBe(400);
    });

    it("should return default reaction counts on GET for valid slug", async () => {
      const req = new NextRequest(
        "http://localhost/api/case-studies/reactions?slug=imednet-python-sdk"
      );
      const res = await reactionGET(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.counts).toHaveProperty("insightful");
      expect(json.counts).toHaveProperty("mind_blowing");
      expect(json.counts).toHaveProperty("actionable");
      expect(json.counts).toHaveProperty("thorough");
    });

    it("should reject invalid reaction type with 400", async () => {
      const req = new NextRequest(
        "http://localhost/api/case-studies/reactions",
        {
          method: "POST",
          body: JSON.stringify({
            caseStudySlug: "imednet-python-sdk",
            reactionType: "invalid_type",
          }),
        }
      );

      const res = await reactionPOST(req);
      expect(res.status).toBe(400);

      const json = await res.json();
      expect(json.error).toBe("Validation failed");
    });

    it("should increment reaction count upon POST with 200", async () => {
      const req = new NextRequest(
        "http://localhost/api/case-studies/reactions",
        {
          method: "POST",
          headers: { "x-forwarded-for": "10.0.1.1", "user-agent": "rx-agent" },
          body: JSON.stringify({
            caseStudySlug: "imednet-python-sdk",
            reactionType: "insightful",
          }),
        }
      );

      const res = await reactionPOST(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.counts.insightful).toBeGreaterThanOrEqual(1);
    });

    it("returns 503 on database failure and preserves queued offline reactions instead of falsely returning 200", async () => {
      vi.mocked(prisma.caseStudyReaction.createMany).mockRejectedValueOnce(
        new Error("Neon compute unavailable")
      );

      const req = new NextRequest(
        "http://localhost/api/case-studies/reactions",
        {
          method: "POST",
          headers: {
            "x-forwarded-for": "10.8.8.8",
            "user-agent": "offline-rx-agent",
          },
          body: JSON.stringify({
            caseStudySlug: "imednet-python-sdk",
            reactionType: "insightful",
          }),
        }
      );

      const res = await reactionPOST(req);
      expect(res.status).toBe(503);

      const store = createMemoryOfflineQueueStore();
      await store.enqueue(
        {
          id: "cs_rx_offline_1",
          type: "reaction",
          endpoint: "/api/case-studies/reactions",
          body: {
            caseStudySlug: "imednet-python-sdk",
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

      const flushResult = await dispatcher.flush();
      expect(flushResult.processed).toBe(0);
      const remaining = await store.list();
      expect(remaining).toHaveLength(1);
      expect(remaining[0]?.retries).toBe(1);
    });
  });
});
