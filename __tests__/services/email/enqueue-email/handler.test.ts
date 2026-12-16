// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { EMAIL_PRIORITY_HEADER, EnqueueEmailHandler } from "@/lib/services";

describe("EnqueueEmailHandler (Logic Test)", () => {
  it("persists retry row and triggers QStash scheduleRetry", async () => {
    const create = vi.fn().mockResolvedValue({ id: "queue-1" });
    const scheduleRetry = vi.fn().mockResolvedValue(true);
    const handler = new EnqueueEmailHandler({
      prisma: { outboundEmailQueue: { create } },
      scheduleRetry,
    });

    const result = await handler.execute({
      options: {
        to: "reader@example.com",
        subject: "Update",
        html: "<p>Update</p>",
      },
      mode: "retry",
      errorReason: "429 rate limited",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.queueId).toBe("queue-1");
    }
    expect(scheduleRetry).toHaveBeenCalledWith("queue-1", 1);
  });

  it("returns ENQUEUE_FAILED when database insert throws", async () => {
    const handler = new EnqueueEmailHandler({
      prisma: {
        outboundEmailQueue: {
          create: vi.fn().mockRejectedValue(new Error("DB write failed")),
        },
      },
    });

    const result = await handler.execute({
      options: {
        to: "reader@example.com",
        subject: "Update",
        html: "<p>Update</p>",
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.code).toBe("ENQUEUE_FAILED");
      expect(result.error.recoverable).toBe(true);
    }
  });

  it("enqueues a pending batch with consistent sender defaults and priority headers", async () => {
    const createManyAndReturn = vi
      .fn()
      .mockResolvedValue([{ id: "q-1" }, { id: "q-2" }]);
    const handler = new EnqueueEmailHandler({
      prisma: {
        outboundEmailQueue: {
          create: vi.fn(),
          createManyAndReturn,
        },
      },
    });

    const result = await handler.enqueuePendingBatch(
      [
        {
          to: "a@example.com",
          subject: "Dispatch A",
          html: "<p>A</p>",
          headers: { "List-Unsubscribe": "<https://example.com/u/1>" },
          priority: "critical",
        },
        {
          to: ["b1@example.com", "b2@example.com"],
          from: "custom@example.com",
          subject: "Dispatch B",
          html: "<p>B</p>",
        },
      ],
      { nextRetryAt: new Date("2026-03-01T00:00:00Z") }
    );

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.queueIds).toEqual(["q-1", "q-2"]);
    }
    expect(createManyAndReturn).toHaveBeenCalledTimes(1);
    const callArg = createManyAndReturn.mock.calls[0]?.[0];
    expect(callArg.select).toEqual({ id: true });
    expect(callArg.data).toHaveLength(2);
    expect(callArg.data[0]).toMatchObject({
      to: "a@example.com",
      status: "PENDING",
      attempts: 0,
      headers: {
        "List-Unsubscribe": "<https://example.com/u/1>",
        [EMAIL_PRIORITY_HEADER]: "critical",
      },
    });
    expect(callArg.data[1]).toMatchObject({
      to: "b1@example.com, b2@example.com",
      from: "custom@example.com",
      status: "PENDING",
      attempts: 0,
    });
  });

  it("returns empty queueIds without querying DB when batch is empty", async () => {
    const createManyAndReturn = vi.fn();
    const handler = new EnqueueEmailHandler({
      prisma: {
        outboundEmailQueue: {
          create: vi.fn(),
          createManyAndReturn,
        },
      },
    });

    const result = await handler.enqueuePendingBatch([]);

    expect(result).toEqual({ success: true, data: { queueIds: [] } });
    expect(createManyAndReturn).not.toHaveBeenCalled();
  });

  it("returns INVALID_INPUT when a batch item fails validation", async () => {
    const createManyAndReturn = vi.fn();
    const handler = new EnqueueEmailHandler({
      prisma: {
        outboundEmailQueue: {
          create: vi.fn(),
          createManyAndReturn,
        },
      },
    });

    const result = await handler.enqueuePendingBatch([
      { to: "", subject: "Missing recipient", html: "<p>Hi</p>" },
    ]);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.code).toBe("INVALID_INPUT");
      expect(result.error.recoverable).toBe(false);
    }
    expect(createManyAndReturn).not.toHaveBeenCalled();
  });

  it("returns ENQUEUE_FAILED when batch insert throws", async () => {
    const handler = new EnqueueEmailHandler({
      prisma: {
        outboundEmailQueue: {
          create: vi.fn(),
          createManyAndReturn: vi
            .fn()
            .mockRejectedValue(new Error("Batch insert failed")),
        },
      },
    });

    const result = await handler.enqueuePendingBatch([
      { to: "reader@example.com", subject: "Update", html: "<p>Update</p>" },
    ]);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.code).toBe("ENQUEUE_FAILED");
      expect(result.error.recoverable).toBe(true);
    }
  });
});
