import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import {
  A11yProvider,
  LiveAnnouncer,
} from "@/components/providers/A11yProvider";
import { RecordedSuggestionsSection } from "@/components/study-data/RecordedSuggestionsSection";
import { findClinicalClaims } from "@/lib/clinical-platform";
import { loadRecordedSdtmSuggestions } from "@/lib/study-data";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const FORBIDDEN_CLAIMS =
  /\bcompliant\b|\bvalidated\b|\bPart\s*11\b|\b21\s*CFR\b|100\s*%\s*CDISC/i;

function renderWithAnnouncer() {
  const announcer = new LiveAnnouncer();
  const announceSpy = vi.spyOn(announcer, "announce");
  const utils = render(
    <A11yProvider announcer={announcer}>
      <RecordedSuggestionsSection />
    </A11yProvider>
  );
  return { ...utils, announceSpy };
}

describe("RecordedSuggestionsSection review queue UI (#3532)", () => {
  it("supports keyboard-only navigation, accepting without a reason, editing with required reason, and rejecting with required reason", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const fixture = loadRecordedSdtmSuggestions("DEMO-301");
    expect(fixture).not.toBeNull();
    if (!fixture) return;

    const { container, announceSpy } = renderWithAnnouncer();

    const countsBar = screen.getByTestId("review-status-counts");
    expect(countsBar.textContent).toContain(
      `Pending: ${fixture.suggestions.length}`
    );
    expect(countsBar.textContent).toContain("Accepted: 0");
    expect(countsBar.textContent).toContain("Edited: 0");
    expect(countsBar.textContent).toContain("Rejected: 0");

    // Navigate the review queue grid with keyboard arrows and Enter
    const grid = screen.getByRole("grid", { name: /Suggestion review queue/i });
    const headerCell = grid.querySelector<HTMLElement>(
      '[data-r="0"][data-c="0"]'
    );
    expect(headerCell).not.toBeNull();
    if (!headerCell) return;

    headerCell.focus();
    // Move down twice to reach row 2 (DM.USUBJID)
    fireEvent.keyDown(headerCell, { key: "ArrowDown" });
    const row1Cell = grid.querySelector<HTMLElement>(
      '[data-r="1"][data-c="0"]'
    );
    expect(document.activeElement).toBe(row1Cell);
    if (!row1Cell) return;

    fireEvent.keyDown(row1Cell, { key: "ArrowDown" });
    const row2Cell = grid.querySelector<HTMLElement>(
      '[data-r="2"][data-c="0"]'
    );
    expect(document.activeElement).toBe(row2Cell);
    if (!row2Cell) return;

    // Activate row 2 by keyboard Enter
    fireEvent.keyDown(row2Cell, { key: "Enter" });

    const activePanel = screen.getByTestId("active-suggestion-review");
    expect(activePanel.textContent).toContain("DM.USUBJID");
    expect(screen.getByTestId("active-suggestion-status").textContent).toMatch(
      /Pending/i
    );

    // 1) Accept without entering any reason
    fireEvent.click(
      within(activePanel).getByRole("button", { name: /^Accept$/i })
    );
    expect(screen.getByTestId("active-suggestion-status").textContent).toMatch(
      /Accepted/i
    );
    expect(countsBar.textContent).toContain("Accepted: 1");
    expect(announceSpy).toHaveBeenCalledWith(
      expect.stringMatching(/Accepted DM\.USUBJID/i),
      "polite"
    );

    const acceptedSummary = screen.getByTestId("accepted-mapping-summary");
    expect(acceptedSummary.textContent).toContain("DM.USUBJID");
    const derivedPreview = screen.getByTestId("derived-sdtm-preview");
    expect(derivedPreview.textContent).toContain("1 domains");
    expect(derivedPreview.textContent).toContain("DM");
    expect(derivedPreview.textContent).toContain("USUBJID");

    // 2) Move to row 5 (DM.CONSENTDTC) via ArrowDown + Enter and test Edit validation + save
    let currentCell: HTMLElement = row2Cell;
    for (let step = 0; step < 3; step += 1) {
      fireEvent.keyDown(currentCell, { key: "ArrowDown" });
      currentCell = document.activeElement as HTMLElement;
    }
    fireEvent.keyDown(currentCell, { key: "Enter" });
    expect(activePanel.textContent).toContain("DM.CONSENTDTC");

    fireEvent.click(
      within(activePanel).getByRole("button", { name: /Edit mapping/i })
    );
    const domainInput = within(activePanel).getByLabelText(/Target domain/i);
    const variableInput =
      within(activePanel).getByLabelText(/Target variable/i);
    const editReasonInput = within(activePanel).getByLabelText(/Edit reason/i);

    fireEvent.change(domainInput, { target: { value: "DS" } });
    fireEvent.change(variableInput, { target: { value: "DSSTDTC" } });
    // Attempt save with blank reason -> blocked and announced assertively
    fireEvent.click(
      within(activePanel).getByRole("button", { name: /Save edit/i })
    );

    const editAlert = within(activePanel).getByRole("alert");
    expect(editAlert.textContent).toMatch(/reason/i);
    expect(screen.getByTestId("active-suggestion-status").textContent).toMatch(
      /Pending/i
    );
    expect(announceSpy).toHaveBeenCalledWith(
      expect.stringMatching(/reason/i),
      "assertive"
    );

    // Provide non-empty reason and save edit
    fireEvent.change(editReasonInput, {
      target: { value: "Align consent date with DS start date" },
    });
    fireEvent.click(
      within(activePanel).getByRole("button", { name: /Save edit/i })
    );

    expect(screen.getByTestId("active-suggestion-status").textContent).toMatch(
      /Edited/i
    );
    expect(countsBar.textContent).toContain("Edited: 1");
    expect(acceptedSummary.textContent).toContain("DS.DSSTDTC");
    expect(derivedPreview.textContent).toContain("2 domains");
    expect(derivedPreview.textContent).toContain("DSSTDTC");

    // 3) Move down to DM.AGE and test Reject validation + confirm
    fireEvent.keyDown(currentCell, { key: "ArrowDown" });
    const ageCell = document.activeElement as HTMLElement;
    fireEvent.keyDown(ageCell, { key: "Enter" });
    expect(activePanel.textContent).toContain("DM.AGE");

    fireEvent.click(
      within(activePanel).getByRole("button", { name: /^Reject$/i })
    );
    // Attempt reject with empty reason -> blocked and announced
    fireEvent.click(
      within(activePanel).getByRole("button", { name: /Confirm reject/i })
    );
    const rejectAlert = within(activePanel).getByRole("alert");
    expect(rejectAlert.textContent).toMatch(/reason/i);
    expect(countsBar.textContent).toContain("Rejected: 0");

    // Provide non-empty rejection reason and confirm
    const rejectReasonInput =
      within(activePanel).getByLabelText(/Rejection reason/i);
    fireEvent.change(rejectReasonInput, {
      target: { value: "Exclude age from this demonstration slice" },
    });
    fireEvent.click(
      within(activePanel).getByRole("button", { name: /Confirm reject/i })
    );

    expect(screen.getByTestId("active-suggestion-status").textContent).toMatch(
      /Rejected/i
    );
    expect(countsBar.textContent).toContain("Rejected: 1");
    expect(acceptedSummary.textContent).not.toContain("DM.AGE");
    expect(derivedPreview.textContent).not.toContain("AGE");

    const renderedText = container.textContent ?? "";
    expect(findClinicalClaims(renderedText)).toEqual([]);
    expect(renderedText).not.toMatch(FORBIDDEN_CLAIMS);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
