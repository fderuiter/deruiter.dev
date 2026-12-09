// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  SubscribeNewsletterErrorCode,
  SubscribeNewsletterInputSchema,
} from "@/lib/services";

describe("SubscribeNewsletterInputSchema (Contract Test)", () => {
  it("accepts valid email address", () => {
    const parsed = SubscribeNewsletterInputSchema.safeParse({
      email: "reader@example.com",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe("reader@example.com");
    }
  });

  it("trims surrounding whitespace before email validation", () => {
    const parsed = SubscribeNewsletterInputSchema.safeParse({
      email: "  reader@example.com  ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe("reader@example.com");
    }
  });

  it("rejects malformed email address with custom message", () => {
    const parsed = SubscribeNewsletterInputSchema.safeParse({
      email: "not-an-email",
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.message).toBe(
        "A valid email address is required"
      );
    }
    expect(SubscribeNewsletterErrorCode.options).toContain(
      "INVALID_NEWSLETTER_INPUT"
    );
  });
});
