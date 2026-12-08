// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { CheckRecipientEligibilityHandler } from "@/lib/services";

describe("CheckRecipientEligibilityHandler (Logic Test)", () => {
  it("reports eligible, suppressed, or unknown recipient status", async () => {
    const eligibleFindMany = vi.fn().mockResolvedValue([]);
    const eligibleHandler = new CheckRecipientEligibilityHandler({
      prisma: {
        suppressionList: { findMany: eligibleFindMany },
      },
    });
    const eligible = await eligibleHandler.execute({
      recipients: ["ok@example.com", "second@example.com"],
    });
    expect(eligible.success).toBe(true);
    if (eligible.success) {
      expect(eligible.data.status).toBe("eligible");
    }
    expect(eligibleFindMany).toHaveBeenCalledTimes(1);
    expect(eligibleFindMany).toHaveBeenCalledWith({
      where: { email: { in: ["ok@example.com", "second@example.com"] } },
      select: { email: true, reason: true },
    });

    const suppressedFindMany = vi
      .fn()
      .mockResolvedValue([{ email: "bad@example.com", reason: "BOUNCE" }]);
    const suppressedHandler = new CheckRecipientEligibilityHandler({
      prisma: {
        suppressionList: {
          findMany: suppressedFindMany,
        },
      },
    });
    const suppressed = await suppressedHandler.execute({
      recipients: ["ok@example.com", "BAD@example.com "],
    });
    expect(suppressed.success).toBe(true);
    if (suppressed.success) {
      expect(suppressed.data).toEqual({
        status: "suppressed",
        reason: "BOUNCE",
      });
    }
    expect(suppressedFindMany).toHaveBeenCalledTimes(1);
  });

  it("returns INVALID_INPUT on empty recipient list and unknown on DB lookup error", async () => {
    const handler = new CheckRecipientEligibilityHandler({
      prisma: {
        suppressionList: {
          findMany: vi.fn().mockRejectedValue(new Error("DB offline")),
        },
      },
    });

    const invalid = await handler.execute({ recipients: [] });
    expect(invalid.success).toBe(false);

    const unknown = await handler.execute({ recipients: "user@example.com" });
    expect(unknown.success).toBe(true);
    if (unknown.success) {
      expect(unknown.data.status).toBe("unknown");
    }
  });
});
