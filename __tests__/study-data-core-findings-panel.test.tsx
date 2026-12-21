/**
 * The Study Data page's CDISC CORE section (#2992): CORE's recorded findings
 * for a run that matches a recorded view, and a plain note for any other.
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SEED,
  DEFAULT_SUBJECT_COUNT,
  coreViewReport,
  loadRecordedCoreFindings,
} from "@/lib/study-data";
import { CoreFindingsPanel } from "@/components/study-data/CoreFindingsPanel";

const defaults = { seed: DEFAULT_SEED, nSubjects: DEFAULT_SUBJECT_COUNT };

afterEach(cleanup);

describe("CDISC CORE findings panel", () => {
  it("lists the default run's findings with the reason each is accepted", async () => {
    const report = coreViewReport(await loadRecordedCoreFindings(), "default");
    render(
      <CoreFindingsPanel
        report={report}
        loading={false}
        failed={false}
        defaults={defaults}
      />
    );
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(report.findings.length + 1);
    const first = report.findings[0];
    expect(
      screen.getAllByRole("rowheader", {
        name: new RegExp(`^${first.coreId}`),
      }).length
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Not yet explained")).toBeNull();
    expect(
      screen.getByText(new RegExp(`Of ${report.ruleCount} SDTMIG rules`))
    ).toBeTruthy();
    expect(
      screen.getByText(/nothing here runs CORE in your browser/)
    ).toBeTruthy();
  });

  it("puts what an injected issue adds first", async () => {
    const report = coreViewReport(
      await loadRecordedCoreFindings(),
      "impossible-date"
    );
    render(
      <CoreFindingsPanel
        report={report}
        loading={false}
        failed={false}
        defaults={defaults}
      />
    );
    const firstRow = within(screen.getByRole("table")).getAllByRole("row")[1];
    expect(
      within(firstRow).getByText("Raised by the injected issue")
    ).toBeTruthy();
    expect(screen.getByText(/The injected issue adds 1 finding/)).toBeTruthy();
  });

  it("says when CORE never saw the run, is loading, or failed to load", () => {
    const { rerender } = render(
      <CoreFindingsPanel
        report={null}
        loading={false}
        failed={false}
        defaults={defaults}
      />
    );
    expect(
      screen.getByText(/only the local rules above checked it/)
    ).toBeTruthy();
    rerender(
      <CoreFindingsPanel
        report={null}
        loading
        failed={false}
        defaults={defaults}
      />
    );
    expect(screen.getByRole("status").textContent).toMatch(/Loading/);
    rerender(
      <CoreFindingsPanel
        report={null}
        loading={false}
        failed
        defaults={defaults}
      />
    );
    expect(screen.getByRole("status").textContent).toMatch(
      /could not be loaded/
    );
    expect(screen.queryByText(/Reload the page/)).toBeNull();
  });

  it("renders an inline Retry button when failed and invokes onRetry", () => {
    const onRetry = vi.fn();
    render(
      <CoreFindingsPanel
        report={null}
        loading={false}
        failed
        onRetry={onRetry}
        defaults={defaults}
      />
    );
    const retry = screen.getByRole("button", { name: "Retry" });
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("handles empty findings, matching terminology, zero-added scenario, and unexplained rows", async () => {
    const base = coreViewReport(await loadRecordedCoreFindings(), "default");
    const emptyScenario = {
      ...base,
      view: "impossible-date" as const,
      outcomes: { custom_status: 2 },
      terminology: {
        checked: base.terminology.cited,
        cited: base.terminology.cited,
      },
      findings: [],
    };
    const { rerender } = render(
      <CoreFindingsPanel
        report={emptyScenario}
        loading={false}
        failed={false}
        defaults={defaults}
      />
    );
    expect(screen.getByText("CORE reported no issues.")).toBeTruthy();
    expect(
      screen.getByText(/CORE raises nothing new for the injected issue/)
    ).toBeTruthy();
    expect(screen.getByText(/2 custom_status/)).toBeTruthy();

    const first = base.findings[0];
    const customFindingsReport = {
      ...base,
      view: "impossible-date" as const,
      findings: [
        {
          ...first,
          coreId: "CORE-CUSTOM-1",
          addedByScenario: 2,
          rule: { ...first.rule, cdisc: "", fda: "" },
          examples: [],
          explanation: undefined,
        },
        {
          ...first,
          coreId: "CORE-CUSTOM-2",
          addedByScenario: 0,
          examples: [],
          explanation: undefined,
        },
      ],
    };
    rerender(
      <CoreFindingsPanel
        report={customFindingsReport}
        loading={false}
        failed={false}
        defaults={defaults}
      />
    );
    expect(screen.getByText(/The injected issue adds 2 findings/)).toBeTruthy();
    expect(screen.getByText("Not yet explained")).toBeTruthy();
  });
});
