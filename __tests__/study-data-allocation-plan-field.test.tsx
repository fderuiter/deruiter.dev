import { fromPartial } from "@total-typescript/shoehorn";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  AllocationPlanField,
  type AllocationChoice,
  type AllocationPlanOption,
} from "@/components/study-data/AllocationPlanField";
import type { RandomizationRequest } from "@/lib/randomization";

/**
 * The study data page's allocation choice (#4015): the keyed allocation by
 * default, or a ready Study Studio plan with a plan site for each synthetic
 * site.
 */

afterEach(cleanup);

const PLAN = {
  id: "plan-1",
  name: "Main plan",
  request: fromPartial<RandomizationRequest>({
    sites: [
      { id: "s-101", code: "101", label: "Coded", recruitmentWeight: 1 },
      { id: "north", code: "N", label: "North", recruitmentWeight: 1 },
    ],
  }),
} satisfies AllocationPlanOption;

const SITES = ["101", "102"];

function Harness({
  onChoice,
}: {
  readonly onChoice: (choice: AllocationChoice | null) => void;
}) {
  const [choice, setChoice] = useState<AllocationChoice | null>(null);
  return (
    <AllocationPlanField
      plans={[PLAN]}
      siteIds={SITES}
      choice={choice}
      onChange={(next) => {
        setChoice(next);
        onChoice(next);
      }}
    />
  );
}

describe("allocation plan field", () => {
  it("starts on the keyed allocation with no site choices", () => {
    render(<Harness onChoice={() => {}} />);
    const select = screen.getByLabelText("Allocation") as HTMLSelectElement;
    expect(select.value).toBe("");
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("maps coded sites itself and asks for the rest", () => {
    const choices: (AllocationChoice | null)[] = [];
    render(<Harness onChoice={(choice) => choices.push(choice)} />);
    fireEvent.change(screen.getByLabelText("Allocation"), {
      target: { value: "plan-1" },
    });
    expect(choices.at(-1)).toEqual({
      planId: "plan-1",
      sites: { "101": "s-101", "102": "" },
    });
    expect(
      screen.getByRole("group", { name: "Plan site for each synthetic site" })
    ).toBeTruthy();
    const unmapped = screen.getByLabelText("Site 102") as HTMLSelectElement;
    expect(unmapped.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(unmapped, { target: { value: "north" } });
    expect(choices.at(-1)?.sites).toEqual({ "101": "s-101", "102": "north" });
    expect(unmapped.getAttribute("aria-invalid")).toBeNull();
  });

  it("goes back to the keyed allocation", () => {
    const choices: (AllocationChoice | null)[] = [];
    render(<Harness onChoice={(choice) => choices.push(choice)} />);
    const select = screen.getByLabelText("Allocation");
    fireEvent.change(select, { target: { value: "plan-1" } });
    fireEvent.change(select, { target: { value: "" } });
    expect(choices.at(-1)).toBeNull();
    expect(screen.queryByRole("group")).toBeNull();
  });
});
