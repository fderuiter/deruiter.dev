/**
 * @vitest-environment jsdom
 */

import React from "react";
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axe from "axe-core";
import { ReportCatalog } from "@/components/platform/ReportCatalog";
import { ReportView } from "@/components/platform/ReportView";
import {
  DEFAULT_PORTFOLIO_SEED,
  REPORT_PACK,
  SYNTHETIC_DATA_NOTICE,
  WORKBENCH_HASH_MAX_LENGTH,
  buildReport,
  buildWarehouse,
  decodeWorkbenchPermalink,
  explorationCsv,
  generatePortfolio,
  reportCatalog,
  type ReportData,
} from "@/lib/clinical-platform";

const warehouse = buildWarehouse(
  generatePortfolio({ seed: DEFAULT_PORTFOLIO_SEED })
);
const reports: readonly ReportData[] = REPORT_PACK.map((spec) =>
  buildReport(warehouse, spec)
);

function report(id: string): ReportData {
  return reports.find((item) => item.spec.id === id)!;
}

async function violations(container: HTMLElement) {
  const result = await axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
  });
  return result.violations.map((violation) => violation.id);
}

// jsdom cannot compute pseudo-element styles and reports every attempt as
// "Not implemented". axe asks for them while it checks these reports, so
// answer with the element's own style, which is all jsdom can give anyway.
beforeEach(() => {
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
    computed(element)
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ReportView (#2625)", () => {
  it.each(REPORT_PACK.map((spec) => spec.id))(
    "renders %s with zero axe violations",
    async (id) => {
      const { container } = render(
        <main>
          <ReportView report={report(id)} />
        </main>
      );
      expect(await violations(container)).toEqual([]);
    }
  );

  it("renders a chart and the same numbers as a data table", () => {
    const data = report("study-status");
    render(<ReportView report={data} />);
    expect(
      screen.getByRole("group", {
        name: /Bar chart of Subjects screened and Subjects enrolled by study/,
      })
    ).toBeTruthy();
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(data.rows.length + 1);
    const first = within(rows[1]).getAllByRole("cell");
    expect(first.map((cell) => cell.textContent)).toEqual(
      data.rows[0].cells.map((cell) => cell.text)
    );
    expect(within(rows[1]).getByRole("rowheader").textContent).toBe(
      data.rows[0].labels[0]
    );
    expect(screen.getByText(SYNTHETIC_DATA_NOTICE)).toBeTruthy();
  });

  it("labels every other gridline and the last on a narrow bar axis (#2912)", () => {
    const data = report("study-status");
    render(<ReportView report={data} />);
    const chart = screen.getByRole("group", { name: /Bar chart/ });
    const labels = [
      ...chart.querySelectorAll<HTMLElement>(
        '[aria-hidden="true"] > div > div > span'
      ),
    ];
    const ticks = data.scale!.ticks;
    // Enough gridlines that one is thinned out and the last kept.
    expect(ticks.length).toBeGreaterThan(3);
    expect(labels.map((label) => label.textContent)).toEqual(
      ticks.map((tick) => tick.text)
    );
    labels.forEach((label, index) => {
      const thinned = index % 2 === 1 && index < ticks.length - 1;
      expect(label.classList.contains("hidden"), `tick ${index}`).toBe(thinned);
    });
  });

  it("draws a table-only report without a chart", () => {
    render(<ReportView report={report("site-performance")} />);
    expect(screen.queryByRole("group", { name: /chart/ })).toBeNull();
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("reads each group's values with the arrow keys", () => {
    const data = report("monthly-portfolio-review");
    render(<ReportView report={data} />);
    const chart = screen.getByRole("group", { name: /Line chart/ });
    fireEvent.keyDown(chart, { key: "Home" });
    const live = chart.querySelector("[aria-live]")!;
    const first = data.rows[0];
    expect(live.textContent).toBe(
      `${first.labels[0]}: Subjects screened ${first.cells[0].text}; Subjects enrolled ${first.cells[1].text}.`
    );
    fireEvent.keyDown(chart, { key: "End" });
    expect(live.textContent).toContain(data.rows.at(-1)!.labels[0]);
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(live.textContent).toContain(data.rows.at(-2)!.labels[0]);
  });

  it("shows the tier, its sign-off and how each number is calculated", () => {
    const data = report("study-status");
    render(<ReportView report={data} />);
    expect(screen.getByText("Certified", { selector: "span" })).toBeTruthy();
    expect(
      screen.getByText(
        /Signed off by the Clinical Operations Lead on 2026-10-24 for version 1\.0\.0/
      )
    ).toBeTruthy();
    // The metric keeps its own name and capitals, so a plural name still
    // reads as one sentence (#2888).
    const panel = screen.getByText(
      "How “Subjects enrolled” is calculated"
    ).parentElement!;
    expect(panel.textContent).toContain("subjects_enrolled · version");
    expect(panel.querySelector("code")!.textContent).toBe(
      data.calculations[1].sql
    );
  });

  it("counts one view per report shown", () => {
    const onView = vi.fn();
    const { rerender } = render(
      <ReportView report={report("study-status")} onView={onView} />
    );
    rerender(<ReportView report={report("study-status")} onView={onView} />);
    expect(onView.mock.calls).toEqual([["platform-report-study-status"]]);
    rerender(
      <ReportView report={report("site-performance")} onView={onView} />
    );
    expect(onView.mock.calls.at(-1)).toEqual([
      "platform-report-site-performance",
    ]);
  });

  it("cycles dimension column sorting through ascending, descending, and default while updating aria-sort", () => {
    const data = report("study-status");
    render(<ReportView report={data} />);

    const table = screen.getByRole("table");
    const dimensionLabel = data.dimensionLabels[0];
    const headerButton = within(table).getByRole("button", {
      name: dimensionLabel,
    });
    const headerCell = headerButton.closest("th")!;
    const rowLabels = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getByRole("rowheader").textContent);

    const defaultOrder = data.rows.map((row) => row.labels[0]);
    const ascendingOrder = [...defaultOrder].sort((a, b) =>
      a.localeCompare(b, "en")
    );
    const descendingOrder = [...ascendingOrder].reverse();

    expect(headerCell.getAttribute("aria-sort")).toBe("none");
    expect(rowLabels()).toEqual(defaultOrder);

    fireEvent.click(headerButton);
    expect(headerCell.getAttribute("aria-sort")).toBe("ascending");
    expect(rowLabels()).toEqual(ascendingOrder);

    fireEvent.click(headerButton);
    expect(headerCell.getAttribute("aria-sort")).toBe("descending");
    expect(rowLabels()).toEqual(descendingOrder);

    fireEvent.click(headerButton);
    expect(headerCell.getAttribute("aria-sort")).toBe("none");
    expect(rowLabels()).toEqual(defaultOrder);
  });

  it("sorts metric columns numerically and keeps null values last in both directions", () => {
    const base = report("study-status");
    const withNulls: ReportData = {
      ...base,
      spec: { ...base.spec, id: "study-status-nulls" },
      rows: [
        {
          key: "r-10",
          labels: ["STUDY-B"],
          cells: [
            { value: 10, text: "10" },
            { value: 5, text: "5" },
          ],
        },
        {
          key: "r-null-1",
          labels: ["STUDY-N1"],
          cells: [
            { value: null, text: "—" },
            { value: 1, text: "1" },
          ],
        },
        {
          key: "r-2",
          labels: ["STUDY-A"],
          cells: [
            { value: 2, text: "2" },
            { value: 2, text: "2" },
          ],
        },
        {
          key: "r-100",
          labels: ["STUDY-C"],
          cells: [
            { value: 100, text: "100" },
            { value: 9, text: "9" },
          ],
        },
        {
          key: "r-null-2",
          labels: ["STUDY-N2"],
          cells: [
            { value: null, text: "—" },
            { value: 4, text: "4" },
          ],
        },
      ],
    };

    render(<ReportView report={withNulls} />);
    const table = screen.getByRole("table");
    const metricButton = within(table).getByRole("button", {
      name: new RegExp(base.columns[0].name),
    });
    const metricHeader = metricButton.closest("th")!;
    const rowLabels = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getByRole("rowheader").textContent);

    fireEvent.click(metricButton);
    expect(metricHeader.getAttribute("aria-sort")).toBe("ascending");
    expect(rowLabels()).toEqual([
      "STUDY-A",
      "STUDY-B",
      "STUDY-C",
      "STUDY-N1",
      "STUDY-N2",
    ]);

    fireEvent.click(metricButton);
    expect(metricHeader.getAttribute("aria-sort")).toBe("descending");
    expect(rowLabels()).toEqual([
      "STUDY-C",
      "STUDY-B",
      "STUDY-A",
      "STUDY-N1",
      "STUDY-N2",
    ]);

    fireEvent.click(metricButton);
    expect(metricHeader.getAttribute("aria-sort")).toBe("none");
    expect(rowLabels()).toEqual([
      "STUDY-B",
      "STUDY-N1",
      "STUDY-A",
      "STUDY-C",
      "STUDY-N2",
    ]);
  });

  it("resets active sort state automatically when report.spec.id changes", () => {
    const firstReport = report("study-status");
    const secondReport = report("site-performance");
    const { rerender } = render(<ReportView report={firstReport} />);

    const firstHeader = within(screen.getByRole("table"))
      .getByRole("button", { name: new RegExp(firstReport.columns[0].name) })
      .closest("th")!;
    fireEvent.click(within(firstHeader).getByRole("button"));
    expect(firstHeader.getAttribute("aria-sort")).toBe("ascending");

    rerender(<ReportView report={secondReport} />);
    for (const th of screen
      .getByRole("table")
      .querySelectorAll("thead th[scope='col']")) {
      expect(th.getAttribute("aria-sort")).toBe("none");
    }

    rerender(<ReportView report={firstReport} />);
    for (const th of screen
      .getByRole("table")
      .querySelectorAll("thead th[scope='col']")) {
      expect(th.getAttribute("aria-sort")).toBe("none");
    }
  });

  it("downloads the displayed sorted rows as CSV with a sanitized filename", async () => {
    const blobs: Blob[] = [];
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => {
          blobs.push(blob);
          return "blob:report-csv";
        },
        revokeObjectURL: () => {},
      })
    );
    const downloadedNames: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloadedNames.push(this.download);
    });

    const base = report("study-status");
    const customReport: ReportData = {
      ...base,
      spec: { ...base.spec, id: "study status / Q1:2026" },
    };

    render(<ReportView report={customReport} />);
    const table = screen.getByRole("table");
    const dimButton = within(table).getByRole("button", {
      name: customReport.dimensionLabels[0],
    });
    // Sort descending: click twice (ascending -> descending).
    fireEvent.click(dimButton);
    fireEvent.click(dimButton);

    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));

    expect(downloadedNames).toEqual(["study_status_Q1_2026.csv"]);
    const expectedRows = [...customReport.rows].sort((a, b) =>
      b.labels[0].localeCompare(a.labels[0], "en")
    );
    const csvText = await blobs[0].text();
    expect(csvText).toBe(
      explorationCsv({ ...customReport, rows: expectedRows })
    );
  });

  it("copies metric SQL with aria-live feedback and handles clipboard failure", async () => {
    const data = report("study-status");
    const calc = data.calculations[0];
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });

    render(<ReportView report={data} />);
    const panel = screen
      .getByText(`How “${calc.name}” is calculated`)
      .closest("details")!;
    const copyButton = within(panel).getByRole("button", { name: "Copy SQL" });

    await act(async () => {
      fireEvent.click(copyButton);
    });

    expect(writeText).toHaveBeenCalledWith(calc.sql);
    const status = panel.querySelector('[aria-live="polite"]')!;
    expect(status).not.toBeNull();
    expect(status.textContent).toContain(`Copied SQL for ${calc.name}.`);

    // Simulate clipboard failure (both modern API and execCommand fallback).
    writeText.mockRejectedValueOnce(new Error("denied"));
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: vi.fn(() => false),
    });

    await act(async () => {
      fireEvent.click(copyButton);
    });
    expect(status.textContent).toContain(
      `Could not copy SQL for ${calc.name} to clipboard.`
    );
  });

  it("links each valid metric SQL panel to SQL Workbench with a decodable permalink", () => {
    const data = report("study-status");
    render(<ReportView report={data} />);

    for (const calc of data.calculations) {
      const panel = screen
        .getByText(`How “${calc.name}” is calculated`)
        .closest("details")!;
      const link = within(panel).getByRole("link", {
        name: "Open in SQL Workbench",
      }) as HTMLAnchorElement;
      const href = link.getAttribute("href")!;
      expect(href.startsWith("/platform/sql#")).toBe(true);
      const hash = href.slice("/platform/sql#".length);
      expect(hash.length).toBeLessThanOrEqual(WORKBENCH_HASH_MAX_LENGTH);
      const decoded = decodeWorkbenchPermalink(hash);
      expect(decoded).toEqual({
        ok: true,
        permalink: { sql: calc.sql, title: calc.name },
      });
    }
  });

  it("handles oversized and invalid SQL permalinks gracefully while keeping Copy SQL functional", async () => {
    const base = report("study-status");
    const oversizedSql = `SELECT '${"x".repeat(WORKBENCH_HASH_MAX_LENGTH + 200)}' AS note`;
    const invalidSql = "DROP TABLE gold.fct_subject";
    const customReport: ReportData = {
      ...base,
      spec: { ...base.spec, id: "study-status-sql-edge-cases" },
      calculations: [
        {
          ...base.calculations[0],
          metricId: "oversized_metric",
          name: "Oversized metric",
          sql: oversizedSql,
        },
        {
          ...base.calculations[1],
          metricId: "invalid_metric",
          name: "Invalid metric",
          sql: invalidSql,
        },
      ],
    };

    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });

    render(<ReportView report={customReport} />);

    const oversizedPanel = screen
      .getByText("How “Oversized metric” is calculated")
      .closest("details")!;
    expect(
      within(oversizedPanel).queryByRole("link", {
        name: "Open in SQL Workbench",
      })
    ).toBeNull();
    expect(oversizedPanel.textContent).toContain(
      "exceeds the SQL Workbench URL"
    );

    await act(async () => {
      fireEvent.click(
        within(oversizedPanel).getByRole("button", { name: "Copy SQL" })
      );
    });
    expect(writeText).toHaveBeenCalledWith(oversizedSql);

    const invalidPanel = screen
      .getByText("How “Invalid metric” is calculated")
      .closest("details")!;
    expect(
      within(invalidPanel).queryByRole("link", {
        name: "Open in SQL Workbench",
      })
    ).toBeNull();
    expect(invalidPanel.textContent).toContain(
      "cannot be opened in SQL Workbench"
    );

    await act(async () => {
      fireEvent.click(
        within(invalidPanel).getByRole("button", { name: "Copy SQL" })
      );
    });
    expect(writeText).toHaveBeenCalledWith(invalidSql);
  });
});

describe("ReportCatalog (#2625)", () => {
  const entries = reportCatalog(REPORT_PACK, { lastRefresh: warehouse.asOf });

  it("has zero axe violations", async () => {
    const { container } = render(
      <main>
        <ReportCatalog entries={entries} hrefBase="#" />
      </main>
    );
    expect(await violations(container)).toEqual([]);
  });

  it("filters by words, tier and audience", () => {
    render(<ReportCatalog entries={entries} />);
    const titles = () =>
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titles()).toHaveLength(4);
    fireEvent.click(screen.getByRole("checkbox", { name: "Certified" }));
    expect(titles()).toEqual([
      "Study status report",
      "Monthly portfolio review",
    ]);
    expect(screen.getByText("2 of 4 reports")).toBeTruthy();
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search reports" }),
      {
        target: { value: "monthly" },
      }
    );
    expect(titles()).toEqual(["Monthly portfolio review"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Audience" }), {
      target: { value: "Study leadership" },
    });
    expect(screen.queryAllByRole("heading", { level: 3 })).toEqual([]);
    expect(screen.getByText(/No report matches/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Certified" }));
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search reports" }),
      {
        target: { value: "" },
      }
    );
    expect(titles()).toEqual(["Study status report"]);
  });

  it("says when usage was not recorded", () => {
    render(<ReportCatalog entries={entries} />);
    expect(screen.getAllByText("Not recorded")).toHaveLength(4);
    expect(screen.getAllByText("2026-09-30")).toHaveLength(4);
  });

  it("wraps the filter form in a native search landmark and cancels submit", () => {
    const { container } = render(<ReportCatalog entries={entries} />);
    const landmark = container.querySelector("search");
    expect(landmark).not.toBeNull();
    const form = landmark?.querySelector("form");
    expect(form).not.toBeNull();
    expect(form?.hasAttribute("role")).toBe(false);
    const submitEvent = createEvent.submit(form!);
    fireEvent(form!, submitEvent);
    expect(submitEvent.defaultPrevented).toBe(true);
  });
});
