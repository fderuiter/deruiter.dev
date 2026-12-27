import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { getSharedStudyRepository } from "@/components/clinical/study-repository-client";
import {
  A11yProvider,
  LiveAnnouncer,
} from "@/components/providers/A11yProvider";
import { RecordedSuggestionsSection } from "@/components/study-data/RecordedSuggestionsSection";
import { findClinicalClaims } from "@/lib/clinical-platform";
import { safeClear, safeSetItem } from "@/lib/safe-storage";
import { loadRecordedSdtmSuggestions } from "@/lib/study-data";

afterEach(async () => {
  cleanup();
  safeClear();
  const repository = getSharedStudyRepository();
  await repository.initialize();
  await repository.selectStudy("DEMO-301");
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
  it("supports keyboard-only navigation, accepting without a reason, editing with required reason, and rejecting with required reason", async () => {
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
    await waitFor(() => {
      expect(derivedPreview.textContent).toContain("1 domains");
      expect(derivedPreview.textContent).toContain("DM");
      expect(derivedPreview.textContent).toContain("USUBJID");
    });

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
    await waitFor(() => {
      expect(derivedPreview.textContent).toContain("2 domains");
      expect(derivedPreview.textContent).toContain("DSSTDTC");
    });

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

  it("exposes native row buttons with aria-pressed, keeps a tab stop and syncs detail panel when filtering to Accepted, and wraps accepted mappings in a focusable ScrollableRegion", () => {
    const fixture = loadRecordedSdtmSuggestions("DEMO-301");
    expect(fixture).not.toBeNull();
    if (!fixture) return;

    renderWithAnnouncer();

    // Every raw column row exposes a focusable native button inside <th scope="row">
    const rawTable = screen.getByRole("table", {
      name: /Recorded SDTM mapping suggestions/i,
    });
    const rawButtons = within(rawTable).getAllByRole("button");
    expect(rawButtons).toHaveLength(fixture.suggestions.length);
    expect(rawButtons[0].getAttribute("aria-pressed")).toBe("true");
    expect(rawButtons[4].getAttribute("aria-pressed")).toBe("false");

    // Accept row 1 (DM.SRCID) first
    const activePanel = screen.getByTestId("active-suggestion-review");
    expect(activePanel.textContent).toContain("DM.SRCID");
    fireEvent.click(
      within(activePanel).getByRole("button", { name: /^Accept$/i })
    );

    // Accepted mapping table is wrapped in a focusable ScrollableRegion
    const acceptedRegion = screen.getByRole("region", {
      name: /DEMO-301 accepted SDTM mapping table/i,
    });
    expect(acceptedRegion.getAttribute("tabindex")).toBe("0");

    // Derived SDTM preview header clearly labels local synthetic preview
    const derivedPreview = screen.getByTestId("derived-sdtm-preview");
    expect(derivedPreview.textContent).toMatch(
      /Local 10-subject synthetic preview/i
    );
    expect(derivedPreview.textContent).toMatch(
      /separate from main workbench run/i
    );

    // Select row 5 (DM.CONSENTDTC) via its native raw column button
    const consentBtn = within(rawTable).getByRole("button", {
      name: "DM.CONSENTDTC",
    });
    fireEvent.click(consentBtn);
    expect(consentBtn.getAttribute("aria-pressed")).toBe("true");
    expect(activePanel.textContent).toContain("DM.CONSENTDTC");

    // Move roving focus to row 5 in the queue grid
    const grid = screen.getByRole("grid", { name: /Suggestion review queue/i });
    const row5Cell = grid.querySelector<HTMLElement>(
      '[data-r="5"][data-c="0"]'
    );
    expect(row5Cell).not.toBeNull();
    if (!row5Cell) return;
    fireEvent.focus(row5Cell);
    expect(row5Cell.getAttribute("tabindex")).toBe("0");

    // Filter to Accepted -> grid keeps a valid tabIndex="0" cell and detail panel updates to DM.SRCID
    const filterGroup = screen.getByRole("group", {
      name: /Filter review queue by status/i,
    });
    fireEvent.click(
      within(filterGroup).getByRole("button", { name: /^Accepted \(1\)$/i })
    );

    const tabStops = grid.querySelectorAll('[tabindex="0"]');
    expect(tabStops).toHaveLength(1);
    expect(
      screen.getByTestId("active-suggestion-review").textContent
    ).toContain("DM.SRCID");

    // Filter to Rejected (0) -> renders empty-filter state with Show all recovery
    fireEvent.click(
      within(filterGroup).getByRole("button", { name: /^Rejected \(0\)$/i })
    );
    expect(screen.queryByTestId("active-suggestion-review")).toBeNull();
    const emptyFilter = screen.getByTestId("empty-filter-state");
    expect(emptyFilter.textContent).toMatch(/No suggestions currently match/i);
    expect(grid.querySelectorAll('[tabindex="0"]')).toHaveLength(1);

    fireEvent.click(
      within(emptyFilter).getByRole("button", { name: /Show all suggestions/i })
    );
    expect(screen.getByTestId("active-suggestion-review")).toBeDefined();
  });

  it("persists decisions across reloads, ignores stale/malformed entries, and supports Reset all decisions with announcement", () => {
    // Seed a mix of valid, stale, and malformed entries before mount
    const fixture = loadRecordedSdtmSuggestions("DEMO-301");
    expect(fixture).not.toBeNull();
    if (!fixture) return;
    const validKey = fixture.suggestions[1].key; // DM.USUBJID

    safeSetItem("study-data:suggestion-review:v1:DEMO-301", {
      version: 1,
      studyId: "DEMO-301",
      entries: {
        [validKey]: {
          status: "accepted",
          targetDomain: "DM",
          targetVariable: "USUBJID",
          reason: null,
        },
        "DEMO-301:STALE.COL:VAR:0.0.1": {
          status: "accepted",
          targetDomain: "DM",
          targetVariable: "VAR",
          reason: null,
        },
        [fixture.suggestions[2].key]: {
          status: "edited",
          targetDomain: "DM",
          targetVariable: "SITEID",
          reason: "", // malformed: edited requires non-empty reason
        },
      },
    });

    const first = renderWithAnnouncer();
    expect(screen.getByTestId("review-status-counts").textContent).toContain(
      "Accepted: 1"
    );
    expect(screen.getByTestId("review-status-counts").textContent).toContain(
      "Edited: 0"
    );

    // Accept DM.SRCID as well, then unmount and remount to simulate full page reload
    const activePanel = screen.getByTestId("active-suggestion-review");
    fireEvent.click(
      within(activePanel).getByRole("button", { name: /^Accept$/i })
    );
    expect(screen.getByTestId("review-status-counts").textContent).toContain(
      "Accepted: 2"
    );
    first.unmount();

    const second = renderWithAnnouncer();
    expect(screen.getByTestId("review-status-counts").textContent).toContain(
      "Accepted: 2"
    );

    // Reset all decisions clears persisted state and announces politely
    fireEvent.click(
      screen.getByRole("button", { name: /Reset all decisions/i })
    );
    expect(screen.getByTestId("review-status-counts").textContent).toContain(
      "Accepted: 0"
    );
    expect(second.announceSpy).toHaveBeenCalledWith(
      expect.stringMatching(/Reset all DEMO-301 mapping review decisions/i),
      "polite"
    );
  });

  it("exports the decision log across a reload, and says when older decisions are not in it (#3533)", async () => {
    const fixture = loadRecordedSdtmSuggestions("DEMO-301")!;
    // Saved before the log existed: an entry with no log.
    safeSetItem("study-data:suggestion-review:v1:DEMO-301", {
      version: 1,
      studyId: "DEMO-301",
      entries: {
        [fixture.suggestions[1].key]: {
          status: "accepted",
          targetDomain: "DM",
          targetVariable: "USUBJID",
          reason: null,
        },
      },
    });
    const blobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return "blob:log";
    });
    const exportButton = () =>
      screen.getByRole("button", { name: "Export decision log" });

    const first = renderWithAnnouncer();
    expect(exportButton().hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByText(/1 saved decision was made before the decision log/)
    ).toBeDefined();
    fireEvent.click(
      within(screen.getByTestId("active-suggestion-review")).getByRole(
        "button",
        { name: /^Accept$/i }
      )
    );
    fireEvent.click(exportButton());
    first.unmount();

    renderWithAnnouncer();
    fireEvent.click(exportButton());
    expect(blobs).toHaveLength(2);
    const [before, after] = await Promise.all(blobs.map((b) => b.text()));
    expect(after).toBe(before);
    expect(JSON.parse(after)).toMatchObject({
      synthetic: true,
      suggesterVersion: fixture.suggesterVersion,
      entries: [
        { suggestionId: fixture.suggestions[0].key, action: "accepted" },
      ],
    });
  });

  it("shows honest empty-state copy on TAVR-SAVR-001 and restores DEMO-301 via Switch to DEMO-301", async () => {
    const repository = getSharedStudyRepository();
    await act(async () => {
      await repository.initialize();
      await repository.selectStudy("tavr-savr");
    });

    renderWithAnnouncer();

    const section = screen.getByTestId("recorded-suggestions-section");
    expect(section.textContent).not.toContain(
      "One committed suggestion per raw collected column in TAVR-SAVR-001"
    );
    const emptyState = screen.getByTestId("recorded-suggestions-empty");
    expect(emptyState.textContent).toContain("TAVR-SAVR-001");
    expect(emptyState.textContent).toContain("DEMO-301");

    await act(async () => {
      fireEvent.click(
        within(emptyState).getByRole("button", { name: /Switch to DEMO-301/i })
      );
      await repository.whenIdle();
    });

    expect(screen.queryByTestId("recorded-suggestions-empty")).toBeNull();
    expect(screen.getByTestId("review-status-counts")).toBeDefined();
  });
});
