// @vitest-environment node
import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, it, vi } from "vitest";
import {
  DispatchNewsletterAnnouncementsHandler,
  createFailure,
  createSuccess,
  type DispatchDeliveryTransactionClient,
  type DispatchNewsletterPrismaPort,
} from "@/lib/services";

describe("DispatchNewsletterAnnouncementsHandler (Logic Test)", () => {
  it("completes cleanly with zero queued deliveries when no dispatches are pending", async () => {
    const db = fromPartial<DispatchNewsletterPrismaPort>({
      blogPost: { findMany: vi.fn().mockResolvedValue([]) },
      outboundEmailQueue: { count: vi.fn().mockResolvedValue(0) },
      newsletterDispatch: { findMany: vi.fn().mockResolvedValue([]) },
    });
    const handler = new DispatchNewsletterAnnouncementsHandler({
      db,
      queuePostAnnouncement: vi
        .fn()
        .mockResolvedValue(createSuccess({ queued: true, blogPostId: "p1" })),
      getSuppressedEmails: vi
        .fn()
        .mockResolvedValue(createSuccess(new Set<string>())),
    });

    const result = await handler.execute({
      now: new Date("2026-03-01T00:00:00Z"),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.queued).toBe(0);
      expect(result.data.openDispatches).toBe(0);
    }
  });

  it("batches all eligible recipients into 1 $transaction with 2 batch writes and 0 newsletterDelivery.update calls", async () => {
    const createManyAndReturn = vi
      .fn()
      .mockResolvedValue([{ id: "q-1" }, { id: "q-2" }, { id: "q-3" }]);
    const txDeliveryCreateMany = vi.fn().mockResolvedValue({ count: 3 });
    const txDeliveryUpdate = vi.fn();
    const tx = {
      outboundEmailQueue: {
        create: vi.fn(),
        createManyAndReturn,
      },
      newsletterDelivery: {
        createMany: txDeliveryCreateMany,
        update: txDeliveryUpdate,
      },
    };
    const $transaction = vi.fn(
      async <T>(
        fn: (client: DispatchDeliveryTransactionClient) => Promise<T>
      ) => fn(tx)
    );
    const db = fromPartial<DispatchNewsletterPrismaPort>({
      blogPost: { findMany: vi.fn().mockResolvedValue([]) },
      outboundEmailQueue: { count: vi.fn().mockResolvedValue(0) },
      newsletterDispatch: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "dsp-1",
            createdAt: new Date("2026-03-01T00:00:00Z"),
            blogPost: {
              title: "Batching Writes",
              dek: "One transaction per dispatch.",
              slug: "batching-writes",
              published: true,
            },
          },
        ]),
        update: vi.fn().mockResolvedValue({}),
      },
      newsletterSubscriber: {
        findMany: vi.fn().mockResolvedValue([
          { id: "sub-1", email: "a@example.com", unsubscribeToken: "tok-1" },
          { id: "sub-2", email: "b@example.com", unsubscribeToken: "tok-2" },
          { id: "sub-3", email: "c@example.com", unsubscribeToken: "tok-3" },
        ]),
        count: vi.fn().mockResolvedValue(0),
      },
      newsletterDelivery: {
        createMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction,
    });

    const handler = new DispatchNewsletterAnnouncementsHandler({
      db,
      getSuppressedEmails: vi
        .fn()
        .mockResolvedValue(createSuccess(new Set<string>())),
    });

    const result = await handler.execute({
      now: new Date("2026-03-01T01:00:00Z"),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toMatchObject({
        openDispatches: 1,
        queued: 3,
        skippedSuppressed: 0,
        completedDispatches: 1,
      });
    }
    expect($transaction).toHaveBeenCalledTimes(1);
    expect(createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(txDeliveryCreateMany).toHaveBeenCalledTimes(1);
    expect(txDeliveryCreateMany).toHaveBeenCalledWith({
      data: [
        { dispatchId: "dsp-1", subscriberId: "sub-1", queueId: "q-1" },
        { dispatchId: "dsp-1", subscriberId: "sub-2", queueId: "q-2" },
        { dispatchId: "dsp-1", subscriberId: "sub-3", queueId: "q-3" },
      ],
    });
    expect(txDeliveryUpdate).not.toHaveBeenCalled();
    expect(tx.outboundEmailQueue.create).not.toHaveBeenCalled();
  });

  it("skips opening a transaction when all recipients are suppressed or remaining capacity is zero", async () => {
    const $transaction = vi.fn();
    const skippedCreateMany = vi.fn().mockResolvedValue({ count: 2 });
    const dbAllSuppressed = fromPartial<DispatchNewsletterPrismaPort>({
      blogPost: { findMany: vi.fn().mockResolvedValue([]) },
      outboundEmailQueue: { count: vi.fn().mockResolvedValue(0) },
      newsletterDispatch: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "dsp-1",
            createdAt: new Date("2026-03-01T00:00:00Z"),
            blogPost: {
              title: "Suppressed Only",
              dek: "Nobody eligible.",
              slug: "suppressed-only",
              published: true,
            },
          },
        ]),
        update: vi.fn().mockResolvedValue({}),
      },
      newsletterSubscriber: {
        findMany: vi.fn().mockResolvedValue([
          { id: "sub-1", email: "s1@example.com", unsubscribeToken: "tok-1" },
          { id: "sub-2", email: "s2@example.com", unsubscribeToken: "tok-2" },
        ]),
        count: vi.fn().mockResolvedValue(0),
      },
      newsletterDelivery: { createMany: skippedCreateMany },
      $transaction,
    });

    const suppressedResult = await new DispatchNewsletterAnnouncementsHandler({
      db: dbAllSuppressed,
      getSuppressedEmails: vi
        .fn()
        .mockResolvedValue(
          createSuccess(new Set(["s1@example.com", "s2@example.com"]))
        ),
    }).execute({ now: new Date("2026-03-01T01:00:00Z") });

    expect(suppressedResult.success).toBe(true);
    if (suppressedResult.success) {
      expect(suppressedResult.data.queued).toBe(0);
      expect(suppressedResult.data.skippedSuppressed).toBe(2);
    }
    expect($transaction).not.toHaveBeenCalled();
    expect(skippedCreateMany).toHaveBeenCalledTimes(1);

    const dbZeroCapacity = fromPartial<DispatchNewsletterPrismaPort>({
      blogPost: { findMany: vi.fn().mockResolvedValue([]) },
      outboundEmailQueue: { count: vi.fn().mockResolvedValue(1000) },
      newsletterDispatch: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "dsp-2",
            createdAt: new Date("2026-03-01T00:00:00Z"),
            blogPost: {
              title: "No Capacity",
              dek: "Queue full.",
              slug: "no-capacity",
              published: true,
            },
          },
        ]),
      },
      $transaction,
    });

    const zeroCapResult = await new DispatchNewsletterAnnouncementsHandler({
      db: dbZeroCapacity,
    }).execute({ now: new Date("2026-03-01T01:00:00Z") });

    expect(zeroCapResult.success).toBe(true);
    if (zeroCapResult.success) {
      expect(zeroCapResult.data.capacity).toBe(0);
      expect(zeroCapResult.data.queued).toBe(0);
    }
    expect($transaction).not.toHaveBeenCalled();
  });

  it("queues unannounced posts concurrently and returns DISPATCH_FAILED if any fails", async () => {
    const started: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const queuePostAnnouncement = vi.fn(async (blogPostId: string) => {
      started.push(blogPostId);
      if (blogPostId === "post-1") {
        await firstGate;
        return createSuccess({ queued: true, blogPostId });
      }
      releaseFirst();
      return createFailure("QUEUE_FAILED", "Announcement insert failed");
    });

    const db = fromPartial<DispatchNewsletterPrismaPort>({
      blogPost: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: "post-1" }, { id: "post-2" }]),
      },
    });

    const result = await new DispatchNewsletterAnnouncementsHandler({
      db,
      queuePostAnnouncement,
    }).execute({ now: new Date("2026-03-01T01:00:00Z") });

    expect(started).toEqual(["post-1", "post-2"]);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.code).toBe("DISPATCH_FAILED");
    }
  });

  it("returns DISPATCH_FAILED when database query throws", async () => {
    const db = fromPartial<DispatchNewsletterPrismaPort>({
      blogPost: {
        findMany: vi.fn().mockRejectedValue(new Error("DB unreachable")),
      },
    });
    const handler = new DispatchNewsletterAnnouncementsHandler({ db });
    const result = await handler.execute();

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.code).toBe("DISPATCH_FAILED");
    }
  });
});
