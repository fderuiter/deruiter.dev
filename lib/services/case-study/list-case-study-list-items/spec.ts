import { z } from "zod";
import type { ServiceResult } from "@/lib/services/service-result";
import type { CaseStudyListItem } from "../shared";

export const ListCaseStudyListItemsInputSchema = z.object({}).optional();

export type ListCaseStudyListItemsInput = z.infer<
  typeof ListCaseStudyListItemsInputSchema
>;

export const ListCaseStudyListItemsErrorCode = z.enum([
  "INVALID_CASE_STUDY_LIST_QUERY",
]);

export type ListCaseStudyListItemsErrorCode = z.infer<
  typeof ListCaseStudyListItemsErrorCode
>;

export type ListCaseStudyListItemsResult = ServiceResult<
  CaseStudyListItem[],
  ListCaseStudyListItemsErrorCode
>;

export interface ListCaseStudyListItemsSpec {
  execute(
    input?: ListCaseStudyListItemsInput
  ): Promise<ListCaseStudyListItemsResult>;
}
