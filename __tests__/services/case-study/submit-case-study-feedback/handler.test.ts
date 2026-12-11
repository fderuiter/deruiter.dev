// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { SubmitCaseStudyFeedbackHandler, createSuccess } from "@/lib/services";

describe("SubmitCaseStudyFeedbackHandler (Logic Test)", () => {
  it("persists feedback entry and returns STORAGE_UNAVAILABLE instead of fake success on DB outage", async () => {
    const publishedStudyLookup = {
      execute: vi
        .fn()
        .mockResolvedValue(createSuccess({ slug: "crf-studio" } as never)),
    };

    const okHandler = new SubmitCaseStudyFeedbackHandler({
      getCaseStudyBySlug: publishedStudyLookup,
      feedback: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({
          id: "fb-1",
          caseStudySlug: "crf-studio",
          comments: "Nice",
          createdAt: new Date("2026-03-01T00:00:00Z"),
        }),
      },
    });
    const ok = await okHandler.execute({
      caseStudySlug: "crf-studio",
      takeaways: ["Testing"],
      comments: "Nice",
      connectionHash: "conn-1",
    });
    expect(ok.success).toBe(true);

    const outageHandler = new SubmitCaseStudyFeedbackHandler({
      getCaseStudyBySlug: publishedStudyLookup,
      feedback: {
        findFirst: vi.fn().mockRejectedValue(new Error("Postgres unreachable")),
        create: vi.fn(),
      },
    });
    const outage = await outageHandler.execute({
      caseStudySlug: "crf-studio",
      takeaways: ["Testing"],
      comments: "Nice",
      connectionHash: "conn-1",
    });
    expect(outage.success).toBe(false);
    if (!outage.success) {
      expect(outage.error.code).toBe("STORAGE_UNAVAILABLE");
      expect(outage.error.recoverable).toBe(true);
    }
  });
});
