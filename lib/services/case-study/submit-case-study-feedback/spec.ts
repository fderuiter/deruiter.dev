import { z } from "zod";
import { BLOG_SLUG_PATTERN } from "@/lib/schemas";
import type { ServiceResult } from "@/lib/services/service-result";

export const SubmitCaseStudyFeedbackInputSchema = z.object({
  caseStudySlug: z
    .string()
    .trim()
    .min(1, "Case study slug is required")
    .max(120, "Case study slug cannot exceed 120 characters")
    .regex(BLOG_SLUG_PATTERN, "Case study slug must be lowercase kebab-case"),
  takeaways: z
    .array(
      z
        .string()
        .trim()
        .min(1, "Takeaway cannot be empty")
        .max(120, "Takeaway cannot exceed 120 characters")
    )
    .max(10, "At most 10 takeaways are allowed"),
  comments: z.string().max(2000, "Comments cannot exceed 2000 characters"),
  connectionHash: z
    .string()
    .min(1, "Connection hash is required")
    .max(128, "Connection hash cannot exceed 128 characters"),
  operationKey: z
    .string()
    .min(1)
    .max(128, "Operation key cannot exceed 128 characters")
    .optional(),
});

export type SubmitCaseStudyFeedbackInput = z.infer<
  typeof SubmitCaseStudyFeedbackInputSchema
>;

export interface SubmittedCaseStudyFeedbackRecord {
  id: string;
  caseStudySlug: string;
  takeaways: string[];
  comments: string;
  createdAt: Date | string;
}

export interface SubmitCaseStudyFeedbackData {
  replayed: boolean;
  message: string;
  feedback: SubmittedCaseStudyFeedbackRecord;
}

export const SubmitCaseStudyFeedbackErrorCode = z.enum([
  "INVALID_FEEDBACK_INPUT",
  "CASE_STUDY_NOT_FOUND",
  "RATE_LIMITED",
  "STORAGE_UNAVAILABLE",
]);

export type SubmitCaseStudyFeedbackErrorCode = z.infer<
  typeof SubmitCaseStudyFeedbackErrorCode
>;

export type SubmitCaseStudyFeedbackResult = ServiceResult<
  SubmitCaseStudyFeedbackData,
  SubmitCaseStudyFeedbackErrorCode
>;

export interface SubmitCaseStudyFeedbackSpec {
  execute(
    input: SubmitCaseStudyFeedbackInput
  ): Promise<SubmitCaseStudyFeedbackResult>;
}
