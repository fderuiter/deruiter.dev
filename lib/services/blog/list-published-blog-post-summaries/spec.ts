import { z } from "zod";
import type { ServiceResult } from "@/lib/services/service-result";
import type { BlogPostSummaryRecord } from "../shared";

export const ListPublishedBlogPostSummariesInputSchema = z
  .object({})
  .optional();

export type ListPublishedBlogPostSummariesInput = z.infer<
  typeof ListPublishedBlogPostSummariesInputSchema
>;

export const ListPublishedBlogPostSummariesErrorCode = z.enum([
  "INVALID_BLOG_SUMMARY_QUERY",
]);

export type ListPublishedBlogPostSummariesErrorCode = z.infer<
  typeof ListPublishedBlogPostSummariesErrorCode
>;

export type ListPublishedBlogPostSummariesResult = ServiceResult<
  BlogPostSummaryRecord[],
  ListPublishedBlogPostSummariesErrorCode
>;

export interface ListPublishedBlogPostSummariesSpec {
  execute(
    input?: ListPublishedBlogPostSummariesInput
  ): Promise<ListPublishedBlogPostSummariesResult>;
}
