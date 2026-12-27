/**
 * @vitest-environment jsdom
 */

import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axe from "axe-core";
import StrategyStudio from "@/app/platform/strategy/StrategyStudio";
import { cashFlow } from "@/lib/clinical-platform";

async function axeViolations(container: HTMLElement) {
  const result = await axe.run(container, {
    runOnly: {
      type: "tag",
      values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"],
    },
  });
  return result.violations.map((violation) => violation.id);
}

beforeEach(() => {
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
    computed(element)
  );
  window.history.replaceState(null, "", "/platform/strategy");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("StrategyStudio accessibility and financial input guardrails", () => {
  it("wraps all strategy data tables in keyboard-focusable ScrollableRegion landmarks", () => {
    render(
      <main>
        <StrategyStudio />
      </main>
    );

    const expectedRegions = [
      "Fictional vendor comparison matrix",
      "Weight sensitivity table",
      "Five-year cash flow table for build",
      "Five-year cash flow table for buy",
    ];

    for (const name of expectedRegions) {
      const region = screen.getByRole("region", { name });
      expect(region.getAttribute("tabindex")).toBe("0");
      expect(within(region).getByRole("table")).toBeTruthy();
    }
  });

  it("renders typed human-readable labels, units, steps, and min/max bounds for all 7 Build vs. Buy fields", () => {
    render(
      <main>
        <StrategyStudio />
      </main>
    );

    const expectedFields = [
      { label: "Implementation cost (k)", step: "10", min: "0", max: "100000" },
      { label: "Validation cost (k)", step: "10", min: "0", max: "100000" },
      { label: "Annual license (k)", step: "10", min: "0", max: "100000" },
      { label: "Annual run cost (k)", step: "10", min: "0", max: "100000" },
      { label: "Annual benefit (k)", step: "10", min: "0", max: "100000" },
      {
        label: "Decommission savings (k)",
        step: "10",
        min: "0",
        max: "100000",
      },
      { label: "Discount rate (%)", step: "0.5", min: "0", max: "50" },
    ];

    for (const option of ["build", "buy"] as const) {
      const heading = screen.getByRole("heading", {
        level: 3,
        name: new RegExp(`^${option}$`, "i"),
      });
      const card = heading.parentElement!;

      for (const field of expectedFields) {
        const input = within(card).getByLabelText(
          field.label
        ) as HTMLInputElement;
        expect(input.type).toBe("number");
        expect(input.step).toBe(field.step);
        expect(input.min).toBe(field.min);
        expect(input.max).toBe(field.max);
      }

      // Ensure no split camelCase labels remain
      expect(within(card).queryByText(/annual License/)).toBeNull();
      expect(within(card).queryByText(/discount Rate/)).toBeNull();
      expect(within(card).queryByText(/decommission Savings/)).toBeNull();
    }
  });

  it("clamps negative and out-of-range financial inputs on change and stays aligned with cashFlow()", () => {
    render(
      <main>
        <StrategyStudio />
      </main>
    );

    const buildHeading = screen.getByRole("heading", {
      level: 3,
      name: /^build$/i,
    });
    const buildCard = buildHeading.parentElement!;
    const discountInput = within(buildCard).getByLabelText(
      "Discount rate (%)"
    ) as HTMLInputElement;
    const implementationInput = within(buildCard).getByLabelText(
      "Implementation cost (k)"
    ) as HTMLInputElement;

    // Negative discount rate clamps to 0 so input matches cashFlow() NPV math
    fireEvent.change(discountInput, { target: { value: "-2" } });
    expect(discountInput.value).toBe("0");

    const expectedAtZero = cashFlow({
      implementation: 700,
      validation: 250,
      annualLicense: 0,
      annualRun: 210,
      annualBenefit: 480,
      decommissionSavings: 80,
      discountRate: 0,
    });
    const npvTerm = within(buildCard).getByText("NPV");
    expect(npvTerm.parentElement?.querySelector("dd")?.textContent).toBe(
      `${Math.round(expectedAtZero.npv).toLocaleString()}k`
    );

    // Discount rate above 50 clamps to 50
    fireEvent.change(discountInput, { target: { value: "85" } });
    expect(discountInput.value).toBe("50");

    // Negative currency cost clamps to 0
    fireEvent.change(implementationInput, { target: { value: "-150" } });
    expect(implementationInput.value).toBe("0");
  });

  it("normalizes out-of-range URL hash financial values in readState while preserving backward compatibility", () => {
    const legacyState = {
      category: "Clinical data hub",
      scenario: {
        criteria: [
          {
            id: "fit",
            label: "Functional fit",
            group: "Capability",
            weight: 2,
          },
        ],
        vendors: [{ id: "a", name: "Fictional Cedar", ratings: { fit: 4 } }],
      },
      build: {
        implementation: -300,
        validation: 250,
        annualLicense: 0,
        annualRun: 210,
        annualBenefit: 480,
        decommissionSavings: 80,
        discountRate: -5,
      },
      buy: {
        implementation: 300,
        validation: 170,
        annualLicense: 160,
        annualRun: 90,
        annualBenefit: 480,
        decommissionSavings: 80,
        discountRate: 99,
      },
    };
    const params = new URLSearchParams();
    params.set("strategy", JSON.stringify(legacyState));
    window.history.replaceState(null, "", `/platform/strategy#${params}`);

    render(
      <main>
        <StrategyStudio />
      </main>
    );

    expect(
      (screen.getByLabelText("Platform category") as HTMLSelectElement).value
    ).toBe("Clinical data hub");

    const buildCard = screen.getByRole("heading", {
      level: 3,
      name: /^build$/i,
    }).parentElement!;
    const buyCard = screen.getByRole("heading", {
      level: 3,
      name: /^buy$/i,
    }).parentElement!;

    expect(
      (
        within(buildCard).getByLabelText(
          "Implementation cost (k)"
        ) as HTMLInputElement
      ).value
    ).toBe("0");
    expect(
      (
        within(buildCard).getByLabelText(
          "Discount rate (%)"
        ) as HTMLInputElement
      ).value
    ).toBe("0");
    expect(
      (within(buyCard).getByLabelText("Discount rate (%)") as HTMLInputElement)
        .value
    ).toBe("50");

    const expectedBuild = cashFlow({
      implementation: 0,
      validation: 250,
      annualLicense: 0,
      annualRun: 210,
      annualBenefit: 480,
      decommissionSavings: 80,
      discountRate: 0,
    });
    expect(
      within(buildCard).getByText("NPV").parentElement?.querySelector("dd")
        ?.textContent
    ).toBe(`${Math.round(expectedBuild.npv).toLocaleString()}k`);
  });

  it("reports zero WCAG 2.2 AA axe violations including scrollable-region-focusable", async () => {
    const { container } = render(
      <main>
        <StrategyStudio />
      </main>
    );
    expect(await axeViolations(container)).toEqual([]);
  }, 30_000);
});
