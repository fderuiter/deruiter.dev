// @vitest-environment node
import { fromAny } from "@total-typescript/shoehorn";
import { describe, expect, it } from "vitest";
import {
  SubmitCaseStudyReactionErrorCode,
  SubmitCaseStudyReactionInputSchema,
} from "@/lib/services";

describe("SubmitCaseStudyReactionInputSchema (Contract Test)", () => {
  it("accepts allowed case study reactionType and trims valid kebab-case slugs", () => {
    const parsed = SubmitCaseStudyReactionInputSchema.safeParse({
      caseStudySlug: "  crf-xl  ",
      reactionType: "insightful",
      connectionHash: "conn-1",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.caseStudySlug).toBe("crf-xl");
    }
  });

  it("rejects oversized (>120 chars) and malformed case study slugs", () => {
    const oversized = SubmitCaseStudyReactionInputSchema.safeParse({
      caseStudySlug: "a".repeat(121),
      reactionType: "insightful",
      connectionHash: "conn-1",
    });
    expect(oversized.success).toBe(false);

    for (const badSlug of [
      "Invalid_Slug",
      "Uppercase-Slug",
      "has spaces",
      "-leading-hyphen",
      "trailing-hyphen-",
      "double--hyphen",
      "slug/with/slash",
    ]) {
      const malformed = SubmitCaseStudyReactionInputSchema.safeParse({
        caseStudySlug: badSlug,
        reactionType: "insightful",
        connectionHash: "conn-1",
      });
      expect(malformed.success).toBe(false);
    }
  });

  it("rejects unsupported reactionType and exposes CASE_STUDY_NOT_FOUND error code", () => {
    const parsed = SubmitCaseStudyReactionInputSchema.safeParse({
      caseStudySlug: "crf-xl",
      reactionType: fromAny("dislike"),
      connectionHash: "conn-1",
    });
    expect(parsed.success).toBe(false);
    expect(SubmitCaseStudyReactionErrorCode.options).toContain(
      "CASE_STUDY_NOT_FOUND"
    );
    expect(SubmitCaseStudyReactionErrorCode.options).toContain(
      "STORAGE_UNAVAILABLE"
    );
  });
});
