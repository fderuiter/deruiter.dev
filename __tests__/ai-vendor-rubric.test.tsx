/**
 * @vitest-environment jsdom
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { AiVendorRubric } from "@/components/clinical/AiVendorRubric";
import {
  RUBRIC_QUESTIONS,
  scoreVendorRubric,
  type RubricAnswer,
} from "@/lib/clinical-ai-governance";

// The AI vendor-evaluation rubric on /clinical/ai-governance (#3551):
// seven GAMP AI themes, yes / no / unknown, and the approved rule that an
// unknown answer raises the tier one step and never lowers it.

afterEach(cleanup);

const all = (answer: RubricAnswer) =>
  Object.fromEntries(RUBRIC_QUESTIONS.map((q) => [q.id, answer]));

describe("scoreVendorRubric", () => {
  it("has one question for each of the seven GAMP AI themes", () => {
    expect(RUBRIC_QUESTIONS.map((q) => q.theme)).toEqual([
      "Intended use",
      "Risk-based effort",
      "Supplier and user responsibilities",
      "Data provenance",
      "Audit trail",
      "Human oversight",
      "Ongoing monitoring",
    ]);
  });

  it("is low with every theme answered yes, and asks for nothing", () => {
    expect(scoreVendorRubric(all("yes"))).toEqual({
      baseTier: "low",
      tier: "low",
      unknownCount: 0,
      evidenceToRequest: [],
      missingEvidence: [],
    });
  });

  it("is moderate on one or two no answers, with their evidence", () => {
    const one = scoreVendorRubric({ ...all("yes"), "audit-trail": "no" });
    expect(one.tier).toBe("moderate");
    expect(one.evidenceToRequest).toEqual([
      "Sample audit trail export for one accepted output",
    ]);
    expect(one.missingEvidence).toEqual([]);
    expect(
      scoreVendorRubric({
        ...all("yes"),
        "audit-trail": "no",
        monitoring: "no",
      }).tier
    ).toBe("moderate");
  });

  it("is high on three no answers or a no on human oversight", () => {
    expect(
      scoreVendorRubric({
        ...all("yes"),
        "intended-use": "no",
        "audit-trail": "no",
        monitoring: "no",
      }).tier
    ).toBe("high");
    expect(
      scoreVendorRubric({ ...all("yes"), "human-oversight": "no" }).tier
    ).toBe("high");
  });

  it("raises the tier one step for each unknown answer and never lowers it", () => {
    const low = scoreVendorRubric({ ...all("yes"), monitoring: "unknown" });
    expect(low).toMatchObject({
      baseTier: "low",
      tier: "moderate",
      unknownCount: 1,
      missingEvidence: ["Monitoring plan and change notification procedure"],
    });
    expect(
      scoreVendorRubric({
        ...all("yes"),
        monitoring: "unknown",
        "audit-trail": "unknown",
      }).tier
    ).toBe("high");
    const moderate = scoreVendorRubric({
      ...all("yes"),
      "audit-trail": "no",
      monitoring: "unknown",
    });
    expect(moderate.baseTier).toBe("moderate");
    expect(moderate.tier).toBe("high");
  });

  it("keeps the top tier on an unknown answer and lists the missing evidence", () => {
    const top = scoreVendorRubric({
      ...all("yes"),
      "human-oversight": "no",
      "data-provenance": "unknown",
    });
    expect(top.baseTier).toBe("high");
    expect(top.tier).toBe("high");
    expect(top.missingEvidence).toEqual([
      "Training and test data description with the separation method",
    ]);
    expect(top.evidenceToRequest).toEqual([
      "Training and test data description with the separation method",
      "Description of the review and override workflow",
    ]);
  });

  it("counts an unanswered question as unknown", () => {
    const result = scoreVendorRubric({});
    expect(result.tier).toBe("high");
    expect(result.unknownCount).toBe(RUBRIC_QUESTIONS.length);
    expect(result.missingEvidence).toHaveLength(RUBRIC_QUESTIONS.length);
  });
});

describe("AiVendorRubric", () => {
  it("labels every question and updates the tier and evidence as answers change", () => {
    render(<AiVendorRubric />);

    const groups = screen.getAllByRole("radiogroup");
    expect(groups).toHaveLength(RUBRIC_QUESTIONS.length);
    for (const [index, question] of RUBRIC_QUESTIONS.entries()) {
      expect(groups[index]!.getAttribute("aria-labelledby")).toBeTruthy();
      expect(screen.getByRole("radiogroup", { name: question.question })).toBe(
        groups[index]
      );
      expect(within(groups[index]!).getAllByRole("radio")).toHaveLength(3);
    }

    const result = screen.getByTestId("vendor-rubric-result");
    expect(result.getAttribute("role")).toBe("status");
    expect(result.getAttribute("aria-live")).toBe("polite");
    expect(result.textContent).toContain("Tier: High");

    for (const group of groups) {
      fireEvent.click(within(group).getByRole("radio", { name: "Yes" }));
    }
    expect(result.textContent).toContain("Tier: Low");
    expect(result.textContent).toContain("7 of 7 questions answered");

    const oversight = screen.getByRole("radiogroup", {
      name: RUBRIC_QUESTIONS[5]!.question,
    });
    fireEvent.click(within(oversight).getByRole("radio", { name: "Unknown" }));
    expect(result.textContent).toContain(
      "Tier: Moderate (raised from low by 1 unknown answer)"
    );
    expect(result.textContent).toContain(
      "Description of the review and override workflow (missing)"
    );

    fireEvent.click(within(oversight).getByRole("radio", { name: "No" }));
    expect(result.textContent).toContain("Tier: High");
    expect(result.textContent).not.toContain("(missing)");
  });

  it("groups each question's radios under one name, so arrow keys move within it", () => {
    render(<AiVendorRubric />);
    for (const group of screen.getAllByRole("radiogroup")) {
      const names = new Set(
        within(group)
          .getAllByRole("radio")
          .map((radio) => radio.getAttribute("name"))
      );
      expect(names.size).toBe(1);
    }
  });

  it("writes nothing to storage", () => {
    window.localStorage.clear();
    render(<AiVendorRubric />);
    fireEvent.click(screen.getAllByRole("radio", { name: "No" })[0]!);
    expect(window.localStorage.length).toBe(0);
  });

  it("has no WCAG 2.1 AA violations before and after answering", async () => {
    const { container } = render(<AiVendorRubric />);
    const run = () =>
      axe.run(container, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
      });
    expect((await run()).violations.map((v) => v.id)).toEqual([]);
    fireEvent.click(screen.getAllByRole("radio", { name: "Unknown" })[0]!);
    expect((await run()).violations.map((v) => v.id)).toEqual([]);
  });
});
