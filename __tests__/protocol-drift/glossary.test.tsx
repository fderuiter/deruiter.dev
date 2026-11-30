// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, cleanup, screen } from "@testing-library/react";
import { getClinicalGlossaryEntry } from "@/lib/clinical-glossary";

vi.mock("next/dynamic", () => ({
  default: () => () => <div data-testid="protocol-drift-workbench" />,
}));

import { ProtocolDriftClient } from "@/components/arcade/ProtocolDriftClient";
import { BriefingModal } from "@/components/protocol-drift/Modals";

describe("Pipeline Simulator plain-language intro and glossary (#3169)", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders the three plain-language intro sentences in order with no job-role or architect wording", () => {
    const { container } = render(<ProtocolDriftClient />);
    const intro = container.querySelector("p");
    expect(intro).not.toBeNull();

    const text = intro!.textContent ?? "";
    const first =
      "You build the path from site data to the analysis, then see what breaks when the protocol changes.";
    const second =
      "What happens to collected data when a study's rules change partway through?";
    const third = "A dataset that passes the locks, with every gap explained.";

    const firstIndex = text.indexOf(first);
    const secondIndex = text.indexOf(second);
    const thirdIndex = text.indexOf(third);
    expect(firstIndex).toBeGreaterThanOrEqual(0);
    expect(secondIndex).toBeGreaterThan(firstIndex);
    expect(thirdIndex).toBeGreaterThan(secondIndex);

    expect(container.textContent).not.toMatch(/\barchitect\b/i);
    expect(container.textContent).not.toMatch(/Lead Clinical Data/i);
  });

  it("renders the five shared CLINICAL_GLOSSARY terms inside a closed details element labelled Terms used here", () => {
    const { container } = render(<ProtocolDriftClient />);
    const summary = screen.getByText("Terms used here");
    const details = summary.closest("details");
    expect(details).not.toBeNull();
    expect(details!.open).toBe(false);

    const dl = details!.querySelector("dl");
    expect(dl).not.toBeNull();

    const expectedIds = [
      "sdtm",
      "adam",
      "database-lock",
      "protocol-amendment",
      "crf",
    ] as const;
    const dts = Array.from(dl!.querySelectorAll("dt")).map((el) =>
      el.textContent?.trim()
    );
    const dds = Array.from(dl!.querySelectorAll("dd")).map((el) =>
      el.textContent?.trim()
    );

    expect(dts).toEqual(
      expectedIds.map((id) => getClinicalGlossaryEntry(id).term)
    );
    expect(dds).toEqual(
      expectedIds.map((id) => getClinicalGlossaryEntry(id).definition)
    );
    expect(container.querySelectorAll("details").length).toBe(1);
  });

  it("renders the Trial Briefing modal with four plain numbered steps and no job role", () => {
    render(<BriefingModal />);
    const dialog = screen.getByRole("dialog", { name: /Trial Briefing/i });
    const list = dialog.querySelector("ol");
    expect(list).not.toBeNull();

    const steps = Array.from(list!.querySelectorAll("li")).map(
      (el) => el.textContent ?? ""
    );
    expect(steps).toHaveLength(4);
    expect(steps[0]).toMatch(/place/i);
    expect(steps[1]).toMatch(/connect/i);
    expect(steps[2]).toMatch(/clock/i);
    expect(steps[3]).toMatch(/query/i);
    expect(dialog.textContent).not.toMatch(/\barchitect\b/i);
  });
});
