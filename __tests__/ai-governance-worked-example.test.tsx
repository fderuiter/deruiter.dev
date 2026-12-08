/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadWorkedExample } from "@/app/clinical/ai-governance/evidence";
import ClinicalAiGovernancePage from "@/app/clinical/ai-governance/page";
import {
  assessCoreFreshness,
  buildWorkedExample,
  coreFreshnessLabel,
  type CoreFreshnessIdentities,
  type WorkedExample,
  type WorkedExampleInput,
} from "@/lib/clinical-ai-governance";
import { findClinicalClaims } from "@/lib/clinical-platform";

// The worked example on /clinical/ai-governance (#3552): one recorded
// DEMO-301 origin suggestion through the seven template steps, with a CORE
// evidence line that is never shown as a pass when stale or unknown.

afterEach(cleanup);

const CURRENT: CoreFreshnessIdentities = {
  inputSha256: "a".repeat(64),
  coreTag: "v1.0.0",
  coreCommit: "f3282a0d870bbdf57e326e9992cceea3ed0d9af5",
  ctValidated: "2026-09-25",
};

describe("assessCoreFreshness", () => {
  it("is fresh only when every identity matches", () => {
    expect(assessCoreFreshness(CURRENT, CURRENT)).toEqual({
      status: "fresh",
      differs: [],
      missing: [],
    });
  });

  it.each([
    ["inputSha256", "input SHA-256"],
    ["coreTag", "CORE tag"],
    ["coreCommit", "CORE commit"],
    ["ctValidated", "CT release CORE checked against"],
  ] as const)("is stale when %s differs, and names it", (key, label) => {
    const check = assessCoreFreshness({ ...CURRENT, [key]: "other" }, CURRENT);
    expect(check).toEqual({ status: "stale", differs: [label], missing: [] });
    expect(coreFreshnessLabel(check)).toBe(
      `Stale: ${label} changed since CORE ran`
    );
  });

  it("is unknown, not stale, when metadata is missing on either side", () => {
    const recordedGap = assessCoreFreshness(
      { ...CURRENT, ctValidated: null, coreTag: "v0.9.0" },
      CURRENT
    );
    expect(recordedGap.status).toBe("unknown");
    expect(recordedGap.missing).toEqual(["CT release CORE checked against"]);
    expect(
      assessCoreFreshness(CURRENT, { ...CURRENT, inputSha256: undefined })
        .status
    ).toBe("unknown");
    expect(coreFreshnessLabel(recordedGap)).toBe(
      "Unknown: missing CT release CORE checked against"
    );
  });
});

const INPUT: WorkedExampleInput = {
  studyId: "DEMO-301",
  seed: 301,
  subjectCount: 90,
  suggestion: {
    rawColumn: "AE.AEREL",
    domain: "AE",
    suggestedVariable: "AEREL",
    suggestedOrigin: "Derived",
    rationale: "Collected relationship maps to standardized causality.",
    method: "Recorded fixture",
    suggesterVersion: "1.0.0",
  },
  pipelineOrigin: "Derived",
  freshness: { status: "fresh", differs: [], missing: [] },
  coreRuleCount: 120,
  coreIssuesReported: 4,
  coreReportHref: "https://example.test/core.json",
  coreTag: "v1.0.0",
};

describe("buildWorkedExample", () => {
  it("fills all seven template steps in order", () => {
    expect(buildWorkedExample(INPUT).steps.map((s) => s.step)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
  });

  it("never reports CORE counts or adequacy from a stale or unknown result", () => {
    for (const freshness of [
      { status: "stale", differs: ["input SHA-256"], missing: [] },
      { status: "unknown", differs: [], missing: ["CORE tag"] },
    ] as const) {
      const example = buildWorkedExample({ ...INPUT, freshness });
      const core = example.evidence.find((line) => line.id === "core-report")!;
      expect(core.detail).not.toMatch(/\bpass/i);
      expect(core.detail).toContain("Counts withheld");
      expect(core.detail).not.toContain("120 rules run");
      expect(example.steps[6]!.entry).toMatch(/^Not decided/);
    }
  });

  it("says when no artifact is published instead of linking", () => {
    const example = buildWorkedExample({ ...INPUT, coreReportHref: null });
    for (const line of example.evidence) {
      expect(line.href).toBeNull();
      expect(line.unpublishedNote).toMatch(/^No published/);
    }
  });

  it("reports an origin that differs from the pipeline", () => {
    const example = buildWorkedExample({
      ...INPUT,
      pipelineOrigin: "Assigned",
    });
    expect(example.steps[5]!.entry).toContain(
      "Origin differs: suggested Derived, pipeline Assigned"
    );
    expect(example.steps[6]!.entry).toMatch(/^Not decided/);
  });
});

describe("the worked example on the page", () => {
  let example: WorkedExample;
  beforeAll(async () => {
    example = await loadWorkedExample();
  }, 60000);

  it("follows the recorded AE.AEREL suggestion and finds the recorded CORE result current", () => {
    expect(example.suggestionLine).toContain("AE.AEREL to AE.AEREL");
    expect(example.steps[5]!.entry).toContain("Origin matches the pipeline");
    // Same fingerprint as scripts/study-data-core.ts, so a current recording
    // reads as current here; __tests__/study-data-core-recorded.test.ts fails
    // first when the recording goes stale.
    expect(example.core).toMatchObject({
      status: "fresh",
      differs: [],
      missing: [],
    });
  });

  it("renders every evidence line with a stable link or a no-artifact note", async () => {
    render(await ClinicalAiGovernancePage());
    const section = screen
      .getByRole("heading", { level: 2, name: "Worked example" })
      .closest("section")!;
    const core = within(section).getByTestId("worked-evidence-core-report");
    expect(within(core).getByRole("link").getAttribute("href")).toMatch(
      /^https:\/\/github\.com\/fderuiter\/deruiter\.dev\/blob\/[0-9a-f]{40}\/lib\/study-data\/internal\/core\/recorded-findings\.json$/
    );
    const define = within(section).getByTestId(
      "worked-evidence-define-xml-origin"
    );
    expect(within(define).queryByRole("link")).toBeNull();
    expect(define.textContent).toContain("No published Define-XML file");

    const text = section.textContent ?? "";
    expect(text).toContain("synthetic DEMO-301");
    expect(findClinicalClaims(text)).toEqual([]);
    expect(text).not.toMatch(/\b(validated|compliant)\b/i);
  }, 60000);
});
