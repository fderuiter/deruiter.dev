import React from "react";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import {
  CASE_STUDY_TEMPLATE,
  type CaseStudySections as CaseStudySectionsData,
} from "@/lib/case-studies";
import { CaseStudySections } from "@/components/case-study/CaseStudySections";

const root = process.cwd();

const EXPECTED_ORDER = [
  "business-context",
  "stakeholders",
  "architecture-views",
  "standards",
  "compliance",
  "quality-metrics",
  "outcome",
];

/** Synthetic fixture: every section has a body. */
const ALL_SECTIONS: CaseStudySectionsData = {
  "business-context": { body: "Synthetic **business** context." },
  stakeholders: { body: "Synthetic stakeholders." },
  "architecture-views": {
    body: "Conceptual view.\n\nLogical view.\n\nPhysical view.",
  },
  standards: { body: "Synthetic `standards` enforcement." },
  compliance: { body: "Synthetic compliance constraints." },
  "quality-metrics": { body: "Synthetic quality metrics." },
  outcome: { body: "Synthetic outcome." },
};

const renderedSectionIds = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("section[data-section-id]")).map(
    (section) => section.getAttribute("data-section-id")
  );

describe("case-study template (#3557, ADR 0075)", () => {
  afterEach(() => cleanup());

  it("orders the seven template sections as the ADR states", () => {
    expect(CASE_STUDY_TEMPLATE.map((section) => section.id)).toEqual(
      EXPECTED_ORDER
    );
    for (const section of CASE_STUDY_TEMPLATE) {
      expect(section.title.trim()).not.toBe("");
      expect(section.prompt.trim()).not.toBe("");
    }
  });

  it("keeps one prompt module per section under lib/case-studies/template", () => {
    const files = readdirSync(path.join(root, "lib/case-studies/template"))
      .filter((file) => file !== "index.ts")
      .map((file) => file.replace(/\.ts$/, ""))
      .sort();
    expect(files).toEqual([...EXPECTED_ORDER].sort());
  });

  it("keeps prompt text out of the section component", () => {
    const source = readFileSync(
      path.join(root, "components/case-study/CaseStudySections.tsx"),
      "utf8"
    );
    for (const section of CASE_STUDY_TEMPLATE) {
      expect(source).not.toContain(section.prompt);
      expect(source).not.toContain(section.title);
    }
  });

  it("renders all seven sections in template order", () => {
    const { container } = render(<CaseStudySections sections={ALL_SECTIONS} />);

    expect(renderedSectionIds(container)).toEqual(EXPECTED_ORDER);
    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual(
      CASE_STUDY_TEMPLATE.map((section) => section.title)
    );
    // Blank lines split a body into paragraphs.
    const views = container.querySelector(
      'section[data-section-id="architecture-views"]'
    );
    expect(views?.querySelectorAll("p")).toHaveLength(3);
    expect(screen.queryByText(/Not applicable/)).toBeNull();
  });

  it("shows the reason for a section marked not applicable, with no empty heading", () => {
    const sections: CaseStudySectionsData = {
      ...ALL_SECTIONS,
      compliance: {
        notApplicable: "The tool handles no regulated or personal data.",
      },
    };
    const { container } = render(<CaseStudySections sections={sections} />);

    expect(renderedSectionIds(container)).toEqual(EXPECTED_ORDER);
    const section = screen.getByRole("region", {
      name: "Compliance Constraints",
    });
    expect(section.textContent).toContain("Not applicable");
    expect(section.textContent).toContain(
      "The tool handles no regulated or personal data."
    );

    for (const heading of screen.getAllByRole("heading", { level: 2 })) {
      const parent = heading.closest("section");
      const rest = (parent?.textContent ?? "").replace(
        heading.textContent ?? "",
        ""
      );
      expect(rest.trim()).not.toBe("");
    }
  });

  it("has zero axe violations with and without a skipped section", async () => {
    const { container } = render(
      <main>
        <h1>Synthetic case study</h1>
        <CaseStudySections
          sections={{
            ...ALL_SECTIONS,
            standards: { notApplicable: "Synthetic reason." },
          }}
        />
      </main>
    );
    const result = await axe.run(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
    });
    expect(result.violations).toEqual([]);
  });
});
