// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  SubmitCaseStudyFeedbackErrorCode,
  SubmitCaseStudyFeedbackInputSchema,
} from "@/lib/services";

describe("SubmitCaseStudyFeedbackInputSchema (Contract Test)", () => {
  it("accepts valid feedback submission with optional operationKey", () => {
    const parsed = SubmitCaseStudyFeedbackInputSchema.safeParse({
      caseStudySlug: "crf-studio",
      takeaways: ["Vertical slice contracts"],
      comments: "Clean separation",
      connectionHash: "conn-1",
      operationKey: "op-123",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects blank caseStudySlug or connectionHash", () => {
    const parsed = SubmitCaseStudyFeedbackInputSchema.safeParse({
      caseStudySlug: "",
      takeaways: [],
      comments: "",
      connectionHash: "",
    });
    expect(parsed.success).toBe(false);
    expect(SubmitCaseStudyFeedbackErrorCode.options).toEqual([
      "INVALID_FEEDBACK_INPUT",
      "CASE_STUDY_NOT_FOUND",
      "RATE_LIMITED",
      "STORAGE_UNAVAILABLE",
    ]);
  });

  it("rejects oversized or non-kebab caseStudySlug", () => {
    const tooLong = SubmitCaseStudyFeedbackInputSchema.safeParse({
      caseStudySlug: "a".repeat(121),
      takeaways: ["Architecture"],
      comments: "Looks good",
      connectionHash: "conn-1",
    });
    expect(tooLong.success).toBe(false);

    const invalidPattern = SubmitCaseStudyFeedbackInputSchema.safeParse({
      caseStudySlug: "Invalid_Slug!",
      takeaways: ["Architecture"],
      comments: "Looks good",
      connectionHash: "conn-1",
    });
    expect(invalidPattern.success).toBe(false);
  });

  it("rejects oversized takeaways arrays, oversized takeaway items, and oversized comments or keys", () => {
    const tooManyTakeaways = SubmitCaseStudyFeedbackInputSchema.safeParse({
      caseStudySlug: "crf-studio",
      takeaways: Array.from({ length: 11 }, (_, i) => `Takeaway ${i + 1}`),
      comments: "Clean separation",
      connectionHash: "conn-1",
    });
    expect(tooManyTakeaways.success).toBe(false);

    const oversizedTakeawayItem = SubmitCaseStudyFeedbackInputSchema.safeParse({
      caseStudySlug: "crf-studio",
      takeaways: ["x".repeat(121)],
      comments: "Clean separation",
      connectionHash: "conn-1",
    });
    expect(oversizedTakeawayItem.success).toBe(false);

    const blankTakeawayItem = SubmitCaseStudyFeedbackInputSchema.safeParse({
      caseStudySlug: "crf-studio",
      takeaways: ["   "],
      comments: "Clean separation",
      connectionHash: "conn-1",
    });
    expect(blankTakeawayItem.success).toBe(false);

    const oversizedComments = SubmitCaseStudyFeedbackInputSchema.safeParse({
      caseStudySlug: "crf-studio",
      takeaways: ["Architecture"],
      comments: "c".repeat(2001),
      connectionHash: "conn-1",
    });
    expect(oversizedComments.success).toBe(false);

    const oversizedConnectionHash =
      SubmitCaseStudyFeedbackInputSchema.safeParse({
        caseStudySlug: "crf-studio",
        takeaways: ["Architecture"],
        comments: "Clean separation",
        connectionHash: "h".repeat(129),
      });
    expect(oversizedConnectionHash.success).toBe(false);

    const oversizedOperationKey = SubmitCaseStudyFeedbackInputSchema.safeParse({
      caseStudySlug: "crf-studio",
      takeaways: ["Architecture"],
      comments: "Clean separation",
      connectionHash: "conn-1",
      operationKey: "k".repeat(129),
    });
    expect(oversizedOperationKey.success).toBe(false);
  });
});
