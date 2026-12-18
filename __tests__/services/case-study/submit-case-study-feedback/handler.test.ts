// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { SubmitCaseStudyFeedbackHandler, createSuccess } from "@/lib/services";

describe("SubmitCaseStudyFeedbackHandler (Logic Test)", () => {
  it("persists feedback entry and returns STORAGE_UNAVAILABLE instead of fake success on DB outage", async () => {
    const publishedStudyLookup = {
      execute: vi
        .fn()
        .mockResolvedValue(createSuccess({ slug: "crf-studio" } as never)),
    };

    const okHandler = new SubmitCaseStudyFeedbackHandler({
      getCaseStudyBySlug: publishedStudyLookup,
      feedback: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({
          id: "fb-1",
          caseStudySlug: "crf-studio",
          comments: "Nice",
          createdAt: new Date("2026-03-01T00:00:00Z"),
        }),
      },
    });
    const ok = await okHandler.execute({
      caseStudySlug: "crf-studio",
      takeaways: ["Testing"],
      comments: "Nice",
      connectionHash: "conn-1",
    });
    expect(ok.success).toBe(true);

    const outageHandler = new SubmitCaseStudyFeedbackHandler({
      getCaseStudyBySlug: publishedStudyLookup,
      feedback: {
        findFirst: vi.fn().mockRejectedValue(new Error("Postgres unreachable")),
        create: vi.fn(),
      },
    });
    const outage = await outageHandler.execute({
      caseStudySlug: "crf-studio",
      takeaways: ["Testing"],
      comments: "Nice",
      connectionHash: "conn-1",
    });
    expect(outage.success).toBe(false);
    if (!outage.success) {
      expect(outage.error.code).toBe("STORAGE_UNAVAILABLE");
      expect(outage.error.recoverable).toBe(true);
    }
  });

  it("acquires a keyed advisory lock before reading or writing and serializes concurrent cooldown checks", async () => {
    const publishedStudyLookup = {
      execute: vi
        .fn()
        .mockResolvedValue(createSuccess({ slug: "crf-studio" } as never)),
    };

    const storedRows: Array<{
      id: string;
      caseStudySlug: string;
      comments: string;
      connectionHash: string;
      operationKey?: string;
      createdAt: Date;
    }> = [];
    const acquiredLocks: string[] = [];
    const callOrder: string[] = [];

    // Per-key mutex simulating PostgreSQL pg_advisory_xact_lock serialization
    const keyChains = new Map<string, Promise<void>>();
    const createFeedbackPort = () => ({
      findFirst: vi.fn(
        async (args: {
          where:
            | { connectionHash: string; operationKey: string }
            | {
                caseStudySlug: string;
                connectionHash: string;
                createdAt: { gte: Date };
              };
        }) => {
          callOrder.push("findFirst");
          // Introduce an async yield to expose TOCTOU races if lock serialization is missing
          await new Promise((resolve) => setTimeout(resolve, 10));
          if ("operationKey" in args.where) {
            return (
              storedRows.find(
                (r) =>
                  r.connectionHash === args.where.connectionHash &&
                  r.operationKey ===
                    (
                      args.where as {
                        connectionHash: string;
                        operationKey: string;
                      }
                    ).operationKey
              ) ?? null
            );
          }
          const { caseStudySlug, connectionHash, createdAt } = args.where;
          return (
            storedRows.find(
              (r) =>
                r.caseStudySlug === caseStudySlug &&
                r.connectionHash === connectionHash &&
                r.createdAt >= createdAt.gte
            ) ?? null
          );
        }
      ),
      create: vi.fn(
        async (args: {
          data: {
            caseStudySlug: string;
            takeaways: string;
            comments: string;
            connectionHash: string;
            operationKey?: string;
          };
        }) => {
          callOrder.push("create");
          const row = {
            id: `fb-${storedRows.length + 1}`,
            caseStudySlug: args.data.caseStudySlug,
            comments: args.data.comments,
            connectionHash: args.data.connectionHash,
            operationKey: args.data.operationKey,
            createdAt: new Date(),
          };
          storedRows.push(row);
          return row;
        }
      ),
    });

    const feedbackPort = createFeedbackPort();

    const handler = new SubmitCaseStudyFeedbackHandler({
      getCaseStudyBySlug: publishedStudyLookup,
      runInTransaction: async (fn) => {
        let releaseLock: (() => void) | undefined;
        try {
          return await fn({
            feedback: feedbackPort,
            acquireLock: async (lockKey: string) => {
              acquiredLocks.push(lockKey);
              const previous = keyChains.get(lockKey) ?? Promise.resolve();
              let release!: () => void;
              const next = new Promise<void>((resolve) => {
                release = resolve;
              });
              keyChains.set(
                lockKey,
                previous.then(() => next)
              );
              await previous;
              releaseLock = release;
              callOrder.push(`lock:${lockKey}`);
            },
          });
        } finally {
          releaseLock?.();
        }
      },
    });

    const [first, second] = await Promise.all([
      handler.execute({
        caseStudySlug: "crf-studio",
        takeaways: ["Architecture"],
        comments: "First concurrent submission",
        connectionHash: "conn-race",
      }),
      handler.execute({
        caseStudySlug: "crf-studio",
        takeaways: ["Testing"],
        comments: "Second concurrent submission",
        connectionHash: "conn-race",
      }),
    ]);

    expect(acquiredLocks).toEqual([
      "case-study-feedback:crf-studio:conn-race",
      "case-study-feedback:crf-studio:conn-race",
    ]);
    expect(callOrder[0]).toBe("lock:case-study-feedback:crf-studio:conn-race");
    expect(storedRows).toHaveLength(1);
    expect(feedbackPort.create).toHaveBeenCalledTimes(1);

    const successes = [first, second].filter((r) => r.success);
    const failures = [first, second].filter((r) => !r.success);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    if (!failures[0]?.success) {
      expect(failures[0]?.error.code).toBe("RATE_LIMITED");
    }

    // Concurrent replay with the same Idempotency-Key returns one created row and one replayed row
    const [replayFirst, replaySecond] = await Promise.all([
      handler.execute({
        caseStudySlug: "crf-studio",
        takeaways: ["Architecture"],
        comments: "Replayable submission",
        connectionHash: "conn-replay-race",
        operationKey: "op-same",
      }),
      handler.execute({
        caseStudySlug: "crf-studio",
        takeaways: ["Architecture"],
        comments: "Replayable submission",
        connectionHash: "conn-replay-race",
        operationKey: "op-same",
      }),
    ]);

    expect(replayFirst.success).toBe(true);
    expect(replaySecond.success).toBe(true);
    if (replayFirst.success && replaySecond.success) {
      expect(
        [replayFirst.data.replayed, replaySecond.data.replayed].sort()
      ).toEqual([false, true]);
      expect(replayFirst.data.feedback.id).toBe(replaySecond.data.feedback.id);
    }
    expect(storedRows).toHaveLength(2);
  });
});
