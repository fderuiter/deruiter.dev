// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FlushCaseStudyReactionsHandler,
  type BufferedReactionEvent,
} from "@/lib/services";
import { prisma } from "@/lib/db";
import { getScopedRedisKey } from "@/lib/redis";

const mocks = vi.hoisted(() => ({
  redisConfigured: { value: false },
  redis: {
    lrange: vi.fn(),
    llen: vi.fn(),
    hgetall: vi.fn(),
    hdel: vi.fn(),
    del: vi.fn(),
    srem: vi.fn(),
    pipeline: vi.fn(),
  },
  pipe: {
    lmove: vi.fn(),
    expire: vi.fn(),
    lrem: vi.fn(),
    hincrby: vi.fn(),
    del: vi.fn(),
    hgetall: vi.fn(),
    hdel: vi.fn(),
    srem: vi.fn(),
    exec: vi.fn(),
  },
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    caseStudyReaction: {
      createMany: vi.fn(),
    },
  },
}));

vi.mock("@/lib/redis", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/redis")>();
  return {
    ...actual,
    isRedisConfigured: () => mocks.redisConfigured.value,
    redis: {
      ...mocks.redis,
      pipeline: mocks.redis.pipeline.mockImplementation(() => mocks.pipe),
    },
  };
});

function makeEvent(
  id: string,
  caseStudySlug: string,
  reactionType = "insightful"
): BufferedReactionEvent {
  return {
    id,
    caseStudySlug,
    reactionType,
    connectionHash: `hash-${id}`,
    createdAt: "2026-06-01T12:00:00.000Z",
  };
}

describe("FlushCaseStudyReactionsHandler (Logic Test)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redisConfigured.value = false;
    mocks.redis.pipeline.mockImplementation(() => mocks.pipe);
    mocks.pipe.exec.mockResolvedValue([]);
  });

  it("returns zero counts cleanly when Redis is unconfigured in test environment", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 0 });
    const handler = new FlushCaseStudyReactionsHandler({
      reactions: { createMany },
    });

    const result = await handler.execute({ batchSize: 50 });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ processed: 0, inserted: 0 });
    }
  });

  it("flushes multiple slugs with O(1) pipelines, exact hdel/del/srem cleanup, and zero direct per-slug Redis calls", async () => {
    mocks.redisConfigured.value = true;
    const slugs = ["study-1", "study-2", "study-3", "study-4", "study-5"];
    const events = [
      makeEvent("e1", "study-1", "insightful"),
      makeEvent("e2", "study-2", "mind_blowing"),
      makeEvent("e3", "study-3", "actionable"),
      makeEvent("e4", "study-4", "thorough"),
      makeEvent("e5", "study-5", "insightful"),
    ];

    mocks.redis.lrange.mockResolvedValueOnce([]);
    mocks.redis.llen.mockResolvedValueOnce(events.length);
    mocks.pipe.exec
      // 1. Move pipeline
      .mockResolvedValueOnce([...events, 1])
      // 2. Ack pipeline
      .mockResolvedValueOnce([])
      // 3. Inspect pipeline across all 5 slugs
      .mockResolvedValueOnce([
        {}, // study-1: empty -> del + srem
        { mind_blowing: "0", insightful: "-1" }, // study-2: all <= 0 -> hdel x2 + del + srem
        { actionable: "0", thorough: "3" }, // study-3: mixed -> hdel(actionable) only, keep dirty
        null, // study-4: null -> del + srem
        { insightful: "2" }, // study-5: positive only -> no cleanup commands
      ])
      // 4. Cleanup pipeline
      .mockResolvedValueOnce([]);

    vi.mocked(prisma.caseStudyReaction.createMany).mockResolvedValueOnce({
      count: 5,
    });

    const result = await new FlushCaseStudyReactionsHandler().execute({
      batchSize: 50,
    });

    expect(result).toEqual({
      success: true,
      data: { processed: 5, inserted: 5 },
    });

    // Constant O(1) Redis pipelines (move + ack + inspect + cleanup)
    expect(mocks.redis.pipeline).toHaveBeenCalledTimes(4);
    expect(mocks.pipe.exec).toHaveBeenCalledTimes(4);

    // Zero direct per-slug Redis calls
    expect(mocks.redis.hgetall).not.toHaveBeenCalled();
    expect(mocks.redis.hdel).not.toHaveBeenCalled();
    expect(mocks.redis.del).not.toHaveBeenCalled();
    expect(mocks.redis.srem).not.toHaveBeenCalled();

    // All 5 slugs inspected in one pipeline
    expect(mocks.pipe.hgetall).toHaveBeenCalledTimes(5);
    for (const slug of slugs) {
      expect(mocks.pipe.hgetall).toHaveBeenCalledWith(
        getScopedRedisKey(`cs:reactions_buffer:${slug}`)
      );
    }

    // Exact hdel calls for <= 0 fields
    expect(mocks.pipe.hdel).toHaveBeenCalledTimes(3);
    expect(mocks.pipe.hdel).toHaveBeenCalledWith(
      getScopedRedisKey("cs:reactions_buffer:study-2"),
      "mind_blowing"
    );
    expect(mocks.pipe.hdel).toHaveBeenCalledWith(
      getScopedRedisKey("cs:reactions_buffer:study-2"),
      "insightful"
    );
    expect(mocks.pipe.hdel).toHaveBeenCalledWith(
      getScopedRedisKey("cs:reactions_buffer:study-3"),
      "actionable"
    );

    // Buffer deletions for empty/all-zero/null slugs only (in addition to 5 baseKey dels in ack)
    expect(mocks.pipe.del).toHaveBeenCalledWith(
      getScopedRedisKey("cs:reactions_buffer:study-1")
    );
    expect(mocks.pipe.del).toHaveBeenCalledWith(
      getScopedRedisKey("cs:reactions_buffer:study-2")
    );
    expect(mocks.pipe.del).toHaveBeenCalledWith(
      getScopedRedisKey("cs:reactions_buffer:study-4")
    );
    expect(mocks.pipe.del).not.toHaveBeenCalledWith(
      getScopedRedisKey("cs:reactions_buffer:study-3")
    );
    expect(mocks.pipe.del).not.toHaveBeenCalledWith(
      getScopedRedisKey("cs:reactions_buffer:study-5")
    );

    // Dirty set removals only for empty/all-zero/null slugs
    const dirtyKey = getScopedRedisKey("cs:dirty_reactions");
    expect(mocks.pipe.srem).toHaveBeenCalledTimes(3);
    expect(mocks.pipe.srem).toHaveBeenCalledWith(dirtyKey, "study-1");
    expect(mocks.pipe.srem).toHaveBeenCalledWith(dirtyKey, "study-2");
    expect(mocks.pipe.srem).toHaveBeenCalledWith(dirtyKey, "study-4");
    expect(mocks.pipe.srem).not.toHaveBeenCalledWith(dirtyKey, "study-3");
    expect(mocks.pipe.srem).not.toHaveBeenCalledWith(dirtyKey, "study-5");
  });

  it("skips executing the cleanup pipeline when all buffers retain strictly positive counts", async () => {
    mocks.redisConfigured.value = true;
    const events = [makeEvent("e1", "study-a"), makeEvent("e2", "study-b")];

    mocks.redis.lrange.mockResolvedValueOnce(events);
    mocks.redis.llen.mockResolvedValueOnce(0);
    mocks.pipe.exec
      // 1. Ack pipeline
      .mockResolvedValueOnce([])
      // 2. Inspect pipeline (all positive)
      .mockResolvedValueOnce([{ insightful: "3" }, { thorough: "2" }]);

    vi.mocked(prisma.caseStudyReaction.createMany).mockResolvedValueOnce({
      count: 2,
    });

    const result = await new FlushCaseStudyReactionsHandler().execute({
      batchSize: 50,
    });

    expect(result).toEqual({
      success: true,
      data: { processed: 2, inserted: 2 },
    });
    // Only ack + inspect pipelines executed (cleanup skipped)
    expect(mocks.redis.pipeline).toHaveBeenCalledTimes(2);
    expect(mocks.pipe.hdel).not.toHaveBeenCalled();
    expect(mocks.pipe.srem).not.toHaveBeenCalled();
  });

  it("tolerates Redis inspect and cleanup failures after createMany succeeds", async () => {
    mocks.redisConfigured.value = true;
    const events = [makeEvent("e1", "study-x"), makeEvent("e2", "study-y")];

    mocks.redis.lrange.mockResolvedValueOnce(events);
    mocks.redis.llen.mockResolvedValueOnce(0);
    mocks.pipe.exec
      // 1. Ack pipeline succeeds
      .mockResolvedValueOnce([])
      // 2. Inspect pipeline fails
      .mockRejectedValueOnce(new Error("Redis inspect timeout"))
      // 3. Cleanup pipeline fails
      .mockRejectedValueOnce(new Error("Redis cleanup timeout"));

    vi.mocked(prisma.caseStudyReaction.createMany).mockResolvedValueOnce({
      count: 2,
    });

    const result = await new FlushCaseStudyReactionsHandler().execute({
      batchSize: 50,
    });

    expect(result).toEqual({
      success: true,
      data: { processed: 2, inserted: 2 },
    });
    // Failed inspect still attempts buffer and dirty-key cleanup for both slugs
    expect(mocks.pipe.del).toHaveBeenCalledWith(
      getScopedRedisKey("cs:reactions_buffer:study-x")
    );
    expect(mocks.pipe.del).toHaveBeenCalledWith(
      getScopedRedisKey("cs:reactions_buffer:study-y")
    );
    expect(mocks.pipe.srem).toHaveBeenCalledTimes(2);
  });
});
