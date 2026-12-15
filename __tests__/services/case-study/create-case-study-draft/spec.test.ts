// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  CreateCaseStudyDraftErrorCode,
  CreateCaseStudyDraftInputSchema,
} from "@/lib/services";

describe("CreateCaseStudyDraftInputSchema (Contract Test)", () => {
  it("accepts valid draft input including empty narrative strings", () => {
    const parsed = CreateCaseStudyDraftInputSchema.safeParse({
      title: "CRF Studio",
      slug: "crf-studio",
      primary_language: "TypeScript",
      editorial_content: "",
      architectural_narrative: "",
      tags: "clinical, typescript",
      github_url: "https://github.com/fderuiter/crf-studio",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects blank title or slug", () => {
    const parsed = CreateCaseStudyDraftInputSchema.safeParse({
      title: "",
      slug: "   ",
      primary_language: "TypeScript",
      editorial_content: "",
      architectural_narrative: "",
      tags: "clinical",
    });
    expect(parsed.success).toBe(false);
    expect(CreateCaseStudyDraftErrorCode.options).toContain(
      "DUPLICATE_CASE_STUDY_SLUG"
    );
  });

  it("accepts null, undefined, empty, and whitespace github_url values", () => {
    for (const github_url of [null, undefined, "", "   "]) {
      const parsed = CreateCaseStudyDraftInputSchema.safeParse({
        title: "CRF Studio",
        slug: "crf-studio",
        primary_language: "TypeScript",
        editorial_content: "",
        architectural_narrative: "",
        tags: "clinical",
        github_url,
      });
      expect(parsed.success).toBe(true);
    }
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "http://github.com/fderuiter/crf-studio",
    "https://user:pass@github.com/fderuiter/crf-studio",
    "not-a-url",
  ])("rejects unsafe or invalid github_url %s", (github_url) => {
    const parsed = CreateCaseStudyDraftInputSchema.safeParse({
      title: "CRF Studio",
      slug: "crf-studio",
      primary_language: "TypeScript",
      editorial_content: "",
      architectural_narrative: "",
      tags: "clinical",
      github_url,
    });
    expect(parsed.success).toBe(false);
  });
});
