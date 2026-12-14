// @vitest-environment node
import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, it, vi } from "vitest";
import {
  SubmitCaseStudyReactionHandler,
  createSuccess,
  type CaseStudyData,
} from "@/lib/services";

describe("SubmitCaseStudyReactionHandler (Logic Test)", () => {
  it("writes directly to Postgres when Redis is unconfigured and surfaces STORAGE_UNAVAILABLE on DB failure", async () => {
    const publishedStudy = fromPartial<CaseStudyData>({
      id: "cs-1",
      slug: "crf-xl",
      published: true,
    });
    const okHandler = new SubmitCaseStudyReactionHandler({
      getCaseStudy: vi.fn().mockResolvedValue(createSuccess(publishedStudy)),
      reactions: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        groupBy: vi
          .fn()
          .mockResolvedValue([
            { reactionType: "insightful", _count: { id: 1 } },
          ]),
        findMany: vi.fn().mockResolvedValue([{ reactionType: "insightful" }]),
      },
    });

    const ok = await okHandler.execute({
      caseStudySlug: "crf-xl",
      reactionType: "insightful",
      connectionHash: "conn-1",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.counts.insightful).toBe(1);
    }

    const outageHandler = new SubmitCaseStudyReactionHandler({
      getCaseStudy: vi.fn().mockResolvedValue(createSuccess(publishedStudy)),
      reactions: {
        createMany: vi.fn().mockRejectedValue(new Error("DB down")),
        groupBy: vi.fn(),
        findMany: vi.fn(),
      },
    });
    const outage = await outageHandler.execute({
      caseStudySlug: "crf-xl",
      reactionType: "insightful",
      connectionHash: "conn-1",
    });
    expect(outage.success).toBe(false);
    if (!outage.success) {
      expect(outage.error.code).toBe("STORAGE_UNAVAILABLE");
    }
  });

  it("returns CASE_STUDY_NOT_FOUND for nonexistent or unpublished slugs without touching storage", async () => {
    const createMany = vi.fn();
    const notFoundHandler = new SubmitCaseStudyReactionHandler({
      getCaseStudy: vi.fn().mockResolvedValue(createSuccess(null)),
      reactions: {
        createMany,
        groupBy: vi.fn(),
        findMany: vi.fn(),
      },
    });

    const missing = await notFoundHandler.execute({
      caseStudySlug: "nonexistent-slug-canary-1",
      reactionType: "insightful",
      connectionHash: "conn-1",
    });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.error.code).toBe("CASE_STUDY_NOT_FOUND");
    }
    expect(createMany).not.toHaveBeenCalled();

    const draftStudy = fromPartial<CaseStudyData>({
      id: "cs-draft",
      slug: "draft-case-study",
      published: false,
    });
    const draftHandler = new SubmitCaseStudyReactionHandler({
      getCaseStudy: vi.fn().mockResolvedValue(createSuccess(draftStudy)),
      reactions: {
        createMany,
        groupBy: vi.fn(),
        findMany: vi.fn(),
      },
    });

    const draftResult = await draftHandler.execute({
      caseStudySlug: "draft-case-study",
      reactionType: "insightful",
      connectionHash: "conn-1",
    });
    expect(draftResult.success).toBe(false);
    if (!draftResult.success) {
      expect(draftResult.error.code).toBe("CASE_STUDY_NOT_FOUND");
    }
    expect(createMany).not.toHaveBeenCalled();
  });

  it("rejects oversized or malformed slugs with INVALID_REACTION_INPUT before querying existence", async () => {
    const getCaseStudy = vi.fn();
    const createMany = vi.fn();
    const handler = new SubmitCaseStudyReactionHandler({
      getCaseStudy,
      reactions: {
        createMany,
        groupBy: vi.fn(),
        findMany: vi.fn(),
      },
    });

    const oversized = await handler.execute({
      caseStudySlug: "a".repeat(121),
      reactionType: "insightful",
      connectionHash: "conn-1",
    });
    expect(oversized.success).toBe(false);
    if (!oversized.success) {
      expect(oversized.error.code).toBe("INVALID_REACTION_INPUT");
    }

    const malformed = await handler.execute({
      caseStudySlug: "Bad_Slug!",
      reactionType: "insightful",
      connectionHash: "conn-1",
    });
    expect(malformed.success).toBe(false);
    if (!malformed.success) {
      expect(malformed.error.code).toBe("INVALID_REACTION_INPUT");
    }

    expect(getCaseStudy).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
  });
});
