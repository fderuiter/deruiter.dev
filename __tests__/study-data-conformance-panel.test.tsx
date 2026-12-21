import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import {
  render,
  screen,
  waitFor,
  within,
  fireEvent,
  cleanup,
} from "@testing-library/react";
import { ConformancePanel } from "@/components/study-data/ConformancePanel";
import { PipelineCancelledError } from "@/components/study-data/pipeline-client";
import { createStudyDataSession } from "@/components/study-data/pipeline-session";
import type {
  FindingsQuery,
  FindingsWindow,
  RunSummary,
} from "@/components/study-data/protocol";
import type { Finding } from "@/lib/study-data";

/**
 * The conformance panel rendered from runs the real pipeline session made
 * (#3482): one clean run and one with an injected messy-data scenario. The
 * engine is not mocked.
 */

const STATUS_TEXT: Record<string, string> = {
  pass: "Pass",
  warning: "Warnings",
  failed: "Errors",
};

let clean: RunSummary;
let messy: RunSummary;

beforeAll(async () => {
  const session = createStudyDataSession();
  clean = (await session.handle({
    id: 1,
    type: "run",
    seed: 301,
    nSubjects: 12,
  })) as RunSummary;
  messy = (await session.handle({
    id: 2,
    type: "run",
    seed: 301,
    nSubjects: 12,
    scenario: "impossible-date",
  })) as RunSummary;
}, 60_000);

afterEach(cleanup);

const CORE_IDLE = {
  report: null,
  loading: false,
  failed: false,
  defaults: { seed: 301, nSubjects: 12 },
  twins: {},
};

function renderPanel(
  run: RunSummary,
  overrides: Partial<Parameters<typeof ConformancePanel>[0]> = {}
) {
  const onTrace = vi.fn();
  render(
    <ConformancePanel
      report={run.conformance}
      findings={run.findings}
      onTrace={onTrace}
      core={CORE_IDLE}
      {...overrides}
    />
  );
  return onTrace;
}

function findingsText(total: number, shown: number): string {
  if (total === 0) return "The run raised no findings.";
  return total > shown
    ? `Showing the first ${shown.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} findings. Select one to trace its record.`
    : `${total.toLocaleString("en-US")} findings. Select one to trace its record.`;
}

describe("ConformancePanel", () => {
  it("shows the gate status and findings count of a clean run", () => {
    renderPanel(clean);
    expect(
      screen.getByText(
        STATUS_TEXT[clean.conformance.status] ?? clean.conformance.status
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        findingsText(clean.findings.total, clean.findings.items.length)
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        `Rules ${clean.conformance.rulesVersion} · Terminology ${clean.conformance.terminologyVersion}`
      )
    ).toBeTruthy();
  });

  it("shows the status, the count and a row per finding for a run with findings", () => {
    expect(messy.findings.total).toBeGreaterThan(clean.findings.total);
    renderPanel(messy);
    expect(
      screen.getByText(
        STATUS_TEXT[messy.conformance.status] ?? messy.conformance.status
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        findingsText(messy.findings.total, messy.findings.items.length)
      )
    ).toBeTruthy();
    const grid = screen.getByRole("grid", { name: "Conformance findings" });
    // A header row plus one row per finding shown.
    expect(within(grid).getAllByRole("row")).toHaveLength(
      messy.findings.items.length + 1
    );
  });

  it("lists every rule checked and only the datasets with outcomes", () => {
    renderPanel(messy);
    const rules = screen.getByRole("table", { name: "Rules checked" });
    expect(within(rules).getAllByRole("row")).toHaveLength(
      messy.conformance.ruleResults.length + 1
    );
    const domains = screen.getByRole("table", {
      name: "Rule outcomes by dataset",
    });
    const withOutcomes = messy.conformance.domains.filter(
      (d) => d.pass + d.warning + d.error > 0
    );
    expect(within(domains).getAllByRole("row")).toHaveLength(
      withOutcomes.length + 1
    );
  });

  it("traces a finding to its record when it is selected", () => {
    const finding = messy.findings.items.find(
      (item) => item.dataset !== undefined && item.row !== undefined
    )!;
    const onTrace = renderPanel(messy);
    const grid = screen.getByRole("grid", { name: "Conformance findings" });
    const index = messy.findings.items.indexOf(finding);
    const row = within(grid).getAllByRole("row")[index + 1];
    fireEvent.click(within(row).getAllByRole("gridcell")[0]);
    expect(onTrace).toHaveBeenCalledWith(
      finding.layer,
      finding.dataset,
      finding.row
    );
  });

  it("words the count for no findings and for a sample of more findings", () => {
    renderPanel(clean, {
      findings: { ...clean.findings, total: 0, items: [] },
    });
    expect(screen.getByText("The run raised no findings.")).toBeTruthy();
    expect(screen.queryByRole("grid")).toBeNull();
    cleanup();

    const shown = messy.findings.items.slice(0, 1);
    renderPanel(messy, {
      findings: { ...messy.findings, total: 1200, items: shown },
    });
    expect(
      screen.getByText(
        "Showing the first 1 of 1,200 findings. Select one to trace its record."
      )
    ).toBeTruthy();
  });

  it("names the CDISC CORE rules that also catch a local rule", () => {
    const [first, second] = messy.conformance.ruleResults;
    renderPanel(messy, {
      core: {
        ...CORE_IDLE,
        twins: {
          [first.ruleId]: { coverage: "same-defect", core: ["CORE-000001"] },
          [second.ruleId]: { coverage: "related", core: ["CORE-000002"] },
        },
      },
    });
    expect(
      screen.getAllByText("CDISC CORE also catches this: CORE-000001.").length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText("CDISC CORE flags a consequence: CORE-000002.").length
    ).toBeGreaterThan(0);
  });

  it("filters findings from summary tables, shows filter chips, paginates past 200 rows, and exports CSV", async () => {
    const manyFindings: Finding[] = Array.from({ length: 245 }, (_, index) => ({
      ruleId: index % 2 === 0 ? "SD0002" : "SD0010",
      severity: index % 3 === 0 ? "error" : "warning",
      layer: "sdtm",
      dataset: index % 2 === 0 ? "DM" : "AE",
      variable: "USUBJID",
      row: index,
      message: `Synthetic finding #${index + 1}`,
    }));

    const loadFindings = vi.fn(
      async (
        offset: number,
        limit: number,
        query?: FindingsQuery
      ): Promise<FindingsWindow> => {
        const filtered = manyFindings.filter((item) => {
          if (query?.dataset && item.dataset !== query.dataset) return false;
          if (query?.ruleId && item.ruleId !== query.ruleId) return false;
          if (query?.severity && item.severity !== query.severity) return false;
          if (
            query?.search &&
            !`${item.ruleId} ${item.message}`
              .toLowerCase()
              .includes(query.search.toLowerCase())
          ) {
            return false;
          }
          return true;
        });
        return {
          offset,
          total: manyFindings.length,
          totalMatching: filtered.length,
          items: filtered.slice(offset, offset + limit),
        };
      }
    );
    const onExportFindingsCsv = vi.fn(async () => undefined);

    renderPanel(messy, {
      runId: messy.runId,
      findings: {
        total: manyFindings.length,
        items: manyFindings.slice(0, 200),
      },
      loadFindings,
      onExportFindingsCsv,
    });

    // Paginate past row 200 to page 2 (rows 201 to 245).
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() =>
      expect(loadFindings).toHaveBeenCalledWith(200, 200, undefined)
    );
    await waitFor(() =>
      expect(screen.getByText("Synthetic finding #201")).toBeTruthy()
    );
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();

    // Click dataset "DM" in "Rule outcomes by dataset" to filter findings.
    const domainsTable = screen.getByRole("table", {
      name: "Rule outcomes by dataset",
    });
    const dmButton = within(domainsTable).getByRole("button", { name: "DM" });
    fireEvent.click(dmButton);

    await waitFor(() =>
      expect(loadFindings).toHaveBeenCalledWith(0, 200, { dataset: "DM" })
    );
    expect(dmButton.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.getByRole("button", { name: "Remove dataset DM filter" })
    ).toBeTruthy();

    // Export filtered findings CSV.
    fireEvent.click(
      screen.getByRole("button", { name: "Export filtered CSV" })
    );
    await waitFor(() =>
      expect(onExportFindingsCsv).toHaveBeenCalledWith("filtered", {
        dataset: "DM",
      })
    );

    // Clear filters removes active chips and restores full count.
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(
      screen.queryByRole("button", { name: "Remove dataset DM filter" })
    ).toBeNull();
  });

  it("supports local filtering by dataset, rule, severity, and search with removable chips", () => {
    const sample = messy.findings.items.find(
      (item) => item.dataset !== undefined
    )!;
    const ruleResult =
      messy.conformance.ruleResults.find(
        (r) => r.ruleId === sample.ruleId && r.dataset === sample.dataset
      ) ?? messy.conformance.ruleResults[0];

    renderPanel(messy);

    // Filter by rule from "Rules checked" table.
    const rulesTable = screen.getByRole("table", { name: "Rules checked" });
    const ruleButton = within(rulesTable).getByRole("button", {
      name: `Filter findings by rule ${ruleResult.ruleId} on ${ruleResult.dataset}`,
    });
    fireEvent.click(ruleButton);
    expect(ruleButton.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.getByRole("button", {
        name: `Remove rule ${ruleResult.ruleId} filter`,
      })
    ).toBeTruthy();

    // Remove rule chip individually, then dataset chip individually.
    fireEvent.click(
      screen.getByRole("button", {
        name: `Remove rule ${ruleResult.ruleId} filter`,
      })
    );
    expect(
      screen.queryByRole("button", {
        name: `Remove rule ${ruleResult.ruleId} filter`,
      })
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", {
        name: `Remove dataset ${ruleResult.dataset} filter`,
      })
    );
    expect(
      screen.queryByRole("button", {
        name: `Remove dataset ${ruleResult.dataset} filter`,
      })
    ).toBeNull();

    // Toggle rule twice to exercise toggle-off branch.
    fireEvent.click(ruleButton);
    expect(ruleButton.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(ruleButton);
    expect(ruleButton.getAttribute("aria-pressed")).toBe("false");

    // Filter by severity and remove severity chip.
    fireEvent.change(screen.getByLabelText("Severity"), {
      target: { value: sample.severity },
    });
    expect(
      screen.getByRole("button", {
        name: `Remove severity ${sample.severity} filter`,
      })
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", {
        name: `Remove severity ${sample.severity} filter`,
      })
    );
    expect(
      screen.queryByRole("button", {
        name: `Remove severity ${sample.severity} filter`,
      })
    ).toBeNull();

    // Filter by search text, verify empty match message, then remove search chip.
    const searchInput = screen.getByLabelText("Search findings");
    fireEvent.change(searchInput, {
      target: { value: sample.message.slice(0, 6) },
    });
    expect(
      screen.getByRole("button", { name: "Remove search filter" })
    ).toBeTruthy();
    fireEvent.change(searchInput, {
      target: { value: "zz-no-matching-finding-zz" },
    });
    expect(
      screen.getByText("No findings match the current filters.")
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove search filter" })
    );
    expect(
      screen.queryByRole("button", { name: "Remove search filter" })
    ).toBeNull();
  });

  it("recovers from loadFindings errors on Retry, handles Previous page, export errors, and runId resets", async () => {
    const manyFindings: Finding[] = Array.from({ length: 240 }, (_, index) => ({
      ruleId: "SD0002",
      severity: "error",
      layer: "sdtm",
      dataset: "DM",
      variable: "USUBJID",
      row: index,
      message: `Remote finding #${index + 1}`,
    }));

    let failMode: "none" | "error" | "cancel" = "error";
    const loadFindings = vi.fn(
      async (offset: number, limit: number): Promise<FindingsWindow> => {
        if (failMode === "error") {
          throw new Error("Findings page request failed.");
        }
        if (failMode === "cancel") {
          throw new PipelineCancelledError();
        }
        return {
          offset,
          total: manyFindings.length,
          totalMatching: manyFindings.length,
          items: manyFindings.slice(offset, offset + limit),
        };
      }
    );

    let exportMode: "ok" | "error" | "cancel" = "ok";
    const onExportFindingsCsv = vi.fn(async () => {
      if (exportMode === "error") throw new Error("Export worker failed.");
      if (exportMode === "cancel") throw new PipelineCancelledError();
    });

    const { rerender } = render(
      <ConformancePanel
        runId={1}
        report={messy.conformance}
        findings={{
          total: manyFindings.length,
          items: manyFindings.slice(0, 200),
        }}
        loadFindings={loadFindings}
        onExportFindingsCsv={onExportFindingsCsv}
        onTrace={vi.fn()}
        core={CORE_IDLE}
      />
    );

    // Unfiltered Export CSV succeeds.
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() =>
      expect(screen.getByText("Exported 240 findings as CSV.")).toBeTruthy()
    );

    // Export error surfaces plain-language message; PipelineCancelledError clears status.
    exportMode = "error";
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() =>
      expect(screen.getByText("Export worker failed.")).toBeTruthy()
    );
    exportMode = "cancel";
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() =>
      expect(screen.queryByText("Export worker failed.")).toBeNull()
    );

    // Trigger page 2 load failure -> WorkbenchErrorBanner -> Retry recovers.
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());

    failMode = "none";
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.getByText("Remote finding #201")).toBeTruthy()
    );
    expect(screen.queryByRole("alert")).toBeNull();

    // Return to page 1 via Previous page button.
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    await waitFor(() => expect(screen.getByText("Page 1 of 2")).toBeTruthy());

    // Apply severity + search filters, exercise Export all CSV, then reset on runId change.
    exportMode = "ok";
    fireEvent.change(screen.getByLabelText("Severity"), {
      target: { value: "error" },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Export all CSV" })
      ).toBeTruthy()
    );
    fireEvent.click(screen.getByRole("button", { name: "Export all CSV" }));
    await waitFor(() =>
      expect(onExportFindingsCsv).toHaveBeenLastCalledWith("all", undefined)
    );

    // PipelineCancelledError on search change does not show an alert banner.
    failMode = "cancel";
    fireEvent.change(screen.getByLabelText("Search findings"), {
      target: { value: "cancelled" },
    });
    await waitFor(() =>
      expect(loadFindings).toHaveBeenLastCalledWith(0, 200, {
        severity: "error",
        search: "cancelled",
      })
    );
    expect(screen.queryByRole("alert")).toBeNull();

    // Switching runId clears filters and resets state cleanly.
    rerender(
      <ConformancePanel
        runId={2}
        report={messy.conformance}
        findings={{
          total: manyFindings.length,
          items: manyFindings.slice(0, 200),
        }}
        loadFindings={loadFindings}
        onExportFindingsCsv={onExportFindingsCsv}
        onTrace={vi.fn()}
        core={CORE_IDLE}
      />
    );
    expect(
      (screen.getByLabelText("Search findings") as HTMLInputElement).value
    ).toBe("");
    expect(
      screen.queryByRole("button", { name: "Remove severity error filter" })
    ).toBeNull();
  });
});
