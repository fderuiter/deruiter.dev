// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FlushBlogReactionsHandler,
  hydrateBlogReactionCountsBatch,
  type BufferedBlogReactionEvent,
} from "@/lib/services";
import { prisma } from "@/lib/db";
import { getScopedRedisKey } from "@/lib/redis";

const mocks = vi.hoisted(() => ({
  redisConfigured: { value: false },
  redis: {
    lrange: vi.fn(),
    llen: vi.fn(),
    hgetall: vi.fn(),
    srem: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    pipeline: vi.fn(),
  },
  pipe: {
    lmove: vi.fn(),
    expire: vi.fn(),
    lrem: vi.fn(),
    hincrby: vi.fn(),
    del: vi.fn(),
    hgetall: vi.fn(),
    srem: vi.fn(),
    set: vi.fn(),
    exec: vi.fn(),
  },
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    blogPostReaction: {
      createMany: vi.fn(),
      groupBy: vi.fn(),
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
  blogPostSlug: string,
  reactionType = "insightful"
): BufferedBlogReactionEvent {
  return {
    id,
    blogPostSlug,
    reactionType,
    connectionHash: `hash-${id}`,
    createdAt: "2026-06-01T12:00:00.000Z",
  };
}

describe("FlushBlogReactionsHandler (Logic Test)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redisConfigured.value = false;
    mocks.redis.pipeline.mockImplementation(() => mocks.pipe);
    mocks.pipe.exec.mockResolvedValue([]);
  });

  it("returns zero counts when Redis is unconfigured", async () => {
    const handler = new FlushBlogReactionsHandler({
      reactions: { createMany: vi.fn().mockResolvedValue({ count: 0 }) },
    });

    const result = await handler.execute({ batchSize: 50 });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ processed: 0, inserted: 0 });
    }
  });

  it("flushes multiple slugs with O(1) pipelines, one batched groupBy, and zero per-slug Redis calls", async () => {
    mocks.redisConfigured.value = true;
    const slugs = ["post-1", "post-2", "post-3", "post-4", "post-5"];
    const events = [
      makeEvent("e1", "post-1", "insightful"),
      makeEvent("e2", "post-2", "mind_blowing"),
      makeEvent("e3", "post-3", "actionable"),
      makeEvent("e4", "post-4", "thorough"),
      makeEvent("e5", "post-5", "insightful"),
    ];

    mocks.redis.lrange.mockResolvedValueOnce([]);
    mocks.redis.llen.mockResolvedValueOnce(events.length);
    mocks.pipe.exec
      // 1. Move pipeline
      .mockResolvedValueOnce([...events, 1])
      // 2. Ack pipeline
      .mockResolvedValueOnce([])
      // 3. Inspect pipeline (mixed empty, zero, null, and positive buffers)
      .mockResolvedValueOnce([
        {}, // post-1: empty -> srem
        { mind_blowing: "0", insightful: "-1" }, // post-2: <= 0 -> srem
        { actionable: "2" }, // post-3: positive -> keep dirty
        null, // post-4: null -> srem
        { thorough: "0", insightful: "1" }, // post-5: positive -> keep dirty
      ])
      // 4. Cleanup pipeline
      .mockResolvedValueOnce([1, 1, 1])
      // 5. Hydration pipeline
      .mockResolvedValueOnce(["OK", "OK", "OK", "OK", "OK"]);

    vi.mocked(prisma.blogPostReaction.createMany).mockResolvedValueOnce({
      count: 5,
    });
    vi.mocked(prisma.blogPostReaction.groupBy).mockResolvedValueOnce([
      { blogPostSlug: "post-1", reactionType: "insightful", _count: { id: 7 } },
      {
        blogPostSlug: "post-3",
        reactionType: "actionable",
        _count: { id: 3 },
      },
    ] as never);

    const handler = new FlushBlogReactionsHandler();
    const result = await handler.execute({ batchSize: 50 });

    expect(result).toEqual({
      success: true,
      data: { processed: 5, inserted: 5 },
    });

    // Constant O(1) Redis pipelines (move + ack + inspect + cleanup + hydrate)
    expect(mocks.redis.pipeline).toHaveBeenCalledTimes(5);
    expect(mocks.pipe.exec).toHaveBeenCalledTimes(5);

    // Zero direct per-slug Redis calls
    expect(mocks.redis.hgetall).not.toHaveBeenCalled();
    expect(mocks.redis.srem).not.toHaveBeenCalled();
    expect(mocks.redis.set).not.toHaveBeenCalled();
    expect(mocks.redis.del).not.toHaveBeenCalled();

    // All 5 slugs inspected in one pipeline
    expect(mocks.pipe.hgetall).toHaveBeenCalledTimes(5);
    for (const slug of slugs) {
      expect(mocks.pipe.hgetall).toHaveBeenCalledWith(
        getScopedRedisKey(`blog:reactions_buffer:${slug}`)
      );
    }

    // Only empty/zero/null buffers removed from dirty set
    const dirtyKey = getScopedRedisKey("blog:dirty_reactions");
    expect(mocks.pipe.srem).toHaveBeenCalledTimes(3);
    expect(mocks.pipe.srem).toHaveBeenCalledWith(dirtyKey, "post-1");
    expect(mocks.pipe.srem).toHaveBeenCalledWith(dirtyKey, "post-2");
    expect(mocks.pipe.srem).toHaveBeenCalledWith(dirtyKey, "post-4");
    expect(mocks.pipe.srem).not.toHaveBeenCalledWith(dirtyKey, "post-3");
    expect(mocks.pipe.srem).not.toHaveBeenCalledWith(dirtyKey, "post-5");

    // Single batched Prisma groupBy across all flushed slugs
    expect(prisma.blogPostReaction.groupBy).toHaveBeenCalledTimes(1);
    expect(prisma.blogPostReaction.groupBy).toHaveBeenCalledWith({
      by: ["blogPostSlug", "reactionType"],
      where: { blogPostSlug: { in: slugs } },
      _count: { id: true },
    });

    // Pipelined Redis set for all 5 slugs
    expect(mocks.pipe.set).toHaveBeenCalledTimes(5);
    expect(mocks.pipe.set).toHaveBeenCalledWith(
      getScopedRedisKey("blog:reactions_counts:post-1"),
      { insightful: 7, mind_blowing: 0, actionable: 0, thorough: 0 }
    );
    expect(mocks.pipe.set).toHaveBeenCalledWith(
      getScopedRedisKey("blog:reactions_counts:post-2"),
      { insightful: 0, mind_blowing: 0, actionable: 0, thorough: 0 }
    );
    expect(mocks.pipe.set).toHaveBeenCalledWith(
      getScopedRedisKey("blog:reactions_counts:post-3"),
      { insightful: 0, mind_blowing: 0, actionable: 3, thorough: 0 }
    );
  });

  it("skips executing the cleanup pipeline when all buffers retain positive counts", async () => {
    mocks.redisConfigured.value = true;
    const events = [makeEvent("e1", "post-a"), makeEvent("e2", "post-b")];

    mocks.redis.lrange.mockResolvedValueOnce(events);
    mocks.redis.llen.mockResolvedValueOnce(0);
    mocks.pipe.exec
      // 1. Ack pipeline
      .mockResolvedValueOnce([])
      // 2. Inspect pipeline (all positive)
      .mockResolvedValueOnce([{ insightful: "2" }, { thorough: "1" }])
      // 3. Hydration pipeline (cleanup skipped)
      .mockResolvedValueOnce(["OK", "OK"]);

    vi.mocked(prisma.blogPostReaction.createMany).mockResolvedValueOnce({
      count: 2,
    });
    vi.mocked(prisma.blogPostReaction.groupBy).mockResolvedValueOnce(
      [] as never
    );

    const result = await new FlushBlogReactionsHandler().execute({
      batchSize: 50,
    });

    expect(result).toEqual({
      success: true,
      data: { processed: 2, inserted: 2 },
    });
    expect(mocks.redis.pipeline).toHaveBeenCalledTimes(3);
    expect(mocks.pipe.srem).not.toHaveBeenCalled();
  });

  it("tolerates Redis inspect, cleanup, and hydration failures after createMany succeeds", async () => {
    mocks.redisConfigured.value = true;
    const events = [makeEvent("e1", "post-x"), makeEvent("e2", "post-y")];

    mocks.redis.lrange.mockResolvedValueOnce(events);
    mocks.redis.llen.mockResolvedValueOnce(0);
    mocks.pipe.exec
      // 1. Ack pipeline succeeds
      .mockResolvedValueOnce([])
      // 2. Inspect pipeline fails
      .mockRejectedValueOnce(new Error("Redis inspect timeout"))
      // 3. Cleanup pipeline fails
      .mockRejectedValueOnce(new Error("Redis cleanup timeout"));

    vi.mocked(prisma.blogPostReaction.createMany).mockResolvedValueOnce({
      count: 2,
    });
    vi.mocked(prisma.blogPostReaction.groupBy).mockRejectedValueOnce(
      new Error("Neon timeout")
    );

    const result = await new FlushBlogReactionsHandler().execute({
      batchSize: 50,
    });

    expect(result).toEqual({
      success: true,
      data: { processed: 2, inserted: 2 },
    });
    // Failed inspect still attempts dirty-key cleanup for both slugs
    expect(mocks.pipe.srem).toHaveBeenCalledTimes(2);
  });

  it("preserves deps.hydrateCounts fallback support for existing DI callers", async () => {
    mocks.redisConfigured.value = true;
    const events = [makeEvent("e1", "post-1"), makeEvent("e2", "post-2")];

    mocks.redis.lrange.mockResolvedValueOnce(events);
    mocks.redis.llen.mockResolvedValueOnce(0);
    mocks.pipe.exec
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{}, {}])
      .mockResolvedValueOnce([1, 1]);

    const hydrateCounts = vi.fn().mockResolvedValue({
      insightful: 1,
      mind_blowing: 0,
      actionable: 0,
      thorough: 0,
    });

    const handler = new FlushBlogReactionsHandler({
      reactions: { createMany: vi.fn().mockResolvedValue({ count: 2 }) },
      hydrateCounts,
    });

    const result = await handler.execute({ batchSize: 50 });

    expect(result).toEqual({
      success: true,
      data: { processed: 2, inserted: 2 },
    });
    expect(hydrateCounts).toHaveBeenCalledTimes(2);
    expect(hydrateCounts).toHaveBeenCalledWith("post-1");
    expect(hydrateCounts).toHaveBeenCalledWith("post-2");
    expect(prisma.blogPostReaction.groupBy).not.toHaveBeenCalled();
  });

  it("hydrateBlogReactionCountsBatch deduplicates slugs and handles empty input", async () => {
    mocks.redisConfigured.value = true;

    const emptyResult = await hydrateBlogReactionCountsBatch([]);
    expect(emptyResult).toEqual({});
    expect(prisma.blogPostReaction.groupBy).not.toHaveBeenCalled();
    expect(mocks.redis.pipeline).not.toHaveBeenCalled();

    vi.mocked(prisma.blogPostReaction.groupBy).mockResolvedValueOnce([
      { blogPostSlug: "slug-a", reactionType: "thorough", _count: { id: 4 } },
    ] as never);
    mocks.pipe.exec.mockResolvedValueOnce(["OK", "OK"]);

    const batchResult = await hydrateBlogReactionCountsBatch([
      "slug-a",
      "slug-b",
      "slug-a",
    ]);

    expect(batchResult).toEqual({
      "slug-a": { insightful: 0, mind_blowing: 0, actionable: 0, thorough: 4 },
      "slug-b": { insightful: 0, mind_blowing: 0, actionable: 0, thorough: 0 },
    });
    expect(prisma.blogPostReaction.groupBy).toHaveBeenCalledTimes(1);
    expect(mocks.redis.pipeline).toHaveBeenCalledTimes(1);
    expect(mocks.pipe.set).toHaveBeenCalledTimes(2);
  });
});
