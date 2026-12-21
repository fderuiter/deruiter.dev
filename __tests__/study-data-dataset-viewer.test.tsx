import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatasetViewer } from "@/components/study-data/DatasetViewer";
import { PipelineCancelledError } from "@/components/study-data/pipeline-client";
import type {
  DatasetQuery,
  DatasetSummary,
  RowWindow,
} from "@/components/study-data/protocol";
import type { CellValue } from "@/lib/study-data";

afterEach(cleanup);

const DM_SUMMARY: DatasetSummary = {
  key: "sdtm:DM",
  name: "DM",
  label: "Demographics",
  layer: "sdtm",
  datasetClass: "Special Purpose",
  structure: "One record per subject",
  keys: ["STUDYID", "USUBJID"],
  rowCount: 4,
  variables: [
    {
      name: "USUBJID",
      label: "Unique Subject Identifier",
      type: "text",
      origin: "Collected",
    },
    {
      name: "ARMCD",
      label: "Planned Arm Code",
      type: "text",
      origin: "Assigned",
    },
    { name: "AGE", label: "Age", type: "integer", origin: "Collected" },
  ],
};

const AE_SUMMARY: DatasetSummary = {
  key: "sdtm:AE",
  name: "AE",
  label: "Adverse Events",
  layer: "sdtm",
  datasetClass: "Events",
  keys: ["STUDYID", "USUBJID", "AESEQ"],
  rowCount: 1,
  variables: [
    {
      name: "USUBJID",
      label: "Unique Subject Identifier",
      type: "text",
      origin: "Collected",
    },
    {
      name: "AETERM",
      label: "Reported Term",
      type: "text",
      origin: "Collected",
    },
  ],
};

const DM_ROWS: readonly (readonly CellValue[])[] = [
  ["DEMO-001", "PLACEBO", 64],
  ["DEMO-002", "ACTIVE", 51],
  ["DEMO-003", "ACTIVE", 72],
  ["DEMO-004", "PLACEBO", 45],
];

function createMockLoadRows() {
  return vi.fn(
    async (
      key: string,
      offset: number,
      limit: number,
      query?: DatasetQuery
    ): Promise<RowWindow> => {
      if (key === "sdtm:AE") {
        return {
          key,
          offset: 0,
          rows: [["DEMO-001", "Headache"]],
          totalRows: 1,
          sourceRows: [0],
        };
      }
      const indices = DM_ROWS.map((_, idx) => idx).filter((idx) => {
        const row = DM_ROWS[idx];
        if (query?.filters) {
          for (const [col, val] of Object.entries(query.filters)) {
            const colIdx = DM_SUMMARY.variables.findIndex(
              (variable) => variable.name === col
            );
            if (
              colIdx < 0 ||
              !String(row[colIdx] ?? "")
                .toLowerCase()
                .includes(val.toLowerCase())
            ) {
              return false;
            }
          }
        }
        if (query?.search) {
          const needle = query.search.toLowerCase();
          if (
            !row.some((cell) =>
              String(cell ?? "")
                .toLowerCase()
                .includes(needle)
            )
          ) {
            return false;
          }
        }
        return true;
      });
      if (query?.sort) {
        const colIdx = DM_SUMMARY.variables.findIndex(
          (variable) => variable.name === query.sort?.column
        );
        const dir = query.sort.direction === "asc" ? 1 : -1;
        indices.sort((a, b) => {
          const va = DM_ROWS[a][colIdx];
          const vb = DM_ROWS[b][colIdx];
          if (typeof va === "number" && typeof vb === "number") {
            return (va - vb) * dir;
          }
          return String(va).localeCompare(String(vb)) * dir;
        });
      }
      const slice = indices.slice(offset, offset + limit);
      return {
        key,
        offset,
        rows: slice.map((idx) => DM_ROWS[idx]),
        totalRows: indices.length,
        sourceRows: slice,
      };
    }
  );
}

describe("DatasetViewer", () => {
  it("filters, sorts with aria-sort, traces original sourceRows, and exports CSV", async () => {
    const loadRows = createMockLoadRows();
    const onTrace = vi.fn();
    const onExportCsv = vi.fn(async () => undefined);

    render(
      <DatasetViewer
        runId={1}
        datasets={[DM_SUMMARY, AE_SUMMARY]}
        selectedKey="sdtm:DM"
        onSelectKey={vi.fn()}
        loadRows={loadRows}
        onExportCsv={onExportCsv}
        onTrace={onTrace}
        tracedRow={null}
        reveal={null}
      />
    );

    await waitFor(() => expect(screen.getByText("DEMO-001")).toBeTruthy());

    // Unfiltered export calls onExportCsv with "all".
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() =>
      expect(onExportCsv).toHaveBeenCalledWith("sdtm:DM", "all", undefined)
    );

    // Filter column ARMCD = ACTIVE.
    fireEvent.change(screen.getByLabelText("Filter column"), {
      target: { value: "ARMCD" },
    });
    fireEvent.change(screen.getByLabelText("Column filter value"), {
      target: { value: "ACTIVE" },
    });

    await waitFor(() =>
      expect(screen.getByText(/2 of 4 rows match/)).toBeTruthy()
    );

    // Sort by AGE descending: DEMO-003 (age 72, sourceRow 2) comes first.
    const ageHeader = screen.getByRole("columnheader", { name: "AGE" });
    expect(ageHeader.getAttribute("aria-sort")).toBe("none");
    fireEvent.click(ageHeader);
    expect(ageHeader.getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(ageHeader);
    expect(ageHeader.getAttribute("aria-sort")).toBe("descending");

    await waitFor(() => {
      const grid = screen.getByRole("grid");
      const dataRows = within(grid).getAllByRole("row").slice(1);
      expect(within(dataRows[0]).getByText("DEMO-003")).toBeTruthy();
    });

    // Clicking the first visible row traces original dataset index 2 (not 0).
    fireEvent.click(screen.getByText("DEMO-003"));
    expect(onTrace).toHaveBeenCalledWith("sdtm", "DM", 2);

    // Filtered export passes scope "filtered" and the active query.
    fireEvent.click(
      screen.getByRole("button", { name: "Export filtered CSV" })
    );
    await waitFor(() =>
      expect(onExportCsv).toHaveBeenCalledWith("sdtm:DM", "filtered", {
        filters: { ARMCD: "ACTIVE" },
        sort: { column: "AGE", direction: "desc" },
      })
    );
  });

  it("clears active filters with a status announcement when lineage reveal arrives", async () => {
    const loadRows = createMockLoadRows();
    const { rerender } = render(
      <DatasetViewer
        runId={1}
        datasets={[DM_SUMMARY]}
        selectedKey="sdtm:DM"
        onSelectKey={vi.fn()}
        loadRows={loadRows}
        onTrace={vi.fn()}
        tracedRow={null}
        reveal={null}
      />
    );

    await waitFor(() => expect(screen.getByText("DEMO-001")).toBeTruthy());

    fireEvent.change(screen.getByLabelText("Search rows"), {
      target: { value: "DEMO-002" },
    });
    await waitFor(() =>
      expect(screen.getByText(/1 of 4 rows match/)).toBeTruthy()
    );

    // Reveal row 3 (DEMO-004), which was hidden by the search filter.
    rerender(
      <DatasetViewer
        runId={1}
        datasets={[DM_SUMMARY]}
        selectedKey="sdtm:DM"
        onSelectKey={vi.fn()}
        loadRows={loadRows}
        onTrace={vi.fn()}
        tracedRow={3}
        reveal={{ key: "sdtm:DM", row: 3, nonce: 101 }}
      />
    );

    await waitFor(() => expect(screen.getByText("DEMO-004")).toBeTruthy());
    expect(
      screen.getByText(/Cleared active filters to show row 4\./)
    ).toBeTruthy();
  });

  it("shows an inline error banner with Retry when loadRows rejects and recovers on Retry", async () => {
    let shouldFail = true;
    const loadRows = vi.fn(
      async (key: string, offset: number): Promise<RowWindow> => {
        if (shouldFail) {
          throw new Error("Worker timed out while reading page.");
        }
        return {
          key,
          offset,
          rows: DM_ROWS,
          totalRows: DM_ROWS.length,
          sourceRows: [0, 1, 2, 3],
        };
      }
    );

    render(
      <DatasetViewer
        runId={1}
        datasets={[DM_SUMMARY]}
        selectedKey="sdtm:DM"
        onSelectKey={vi.fn()}
        loadRows={loadRows}
        onTrace={vi.fn()}
        tracedRow={null}
        reveal={null}
      />
    );

    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getAllByText("Failed to load").length).toBeGreaterThan(0);
    expect(screen.queryByText("…")).toBeNull();

    shouldFail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(screen.getByText("DEMO-001")).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("resets filters and sort when switching datasets or starting a new run", async () => {
    const loadRows = createMockLoadRows();
    const { rerender } = render(
      <DatasetViewer
        runId={1}
        datasets={[DM_SUMMARY, AE_SUMMARY]}
        selectedKey="sdtm:DM"
        onSelectKey={vi.fn()}
        loadRows={loadRows}
        onTrace={vi.fn()}
        tracedRow={null}
        reveal={null}
      />
    );

    await waitFor(() => expect(screen.getByText("DEMO-001")).toBeTruthy());
    const searchInput = screen.getByLabelText(
      "Search rows"
    ) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "ACTIVE" } });
    expect(searchInput.value).toBe("ACTIVE");

    rerender(
      <DatasetViewer
        runId={2}
        datasets={[DM_SUMMARY, AE_SUMMARY]}
        selectedKey="sdtm:DM"
        onSelectKey={vi.fn()}
        loadRows={loadRows}
        onTrace={vi.fn()}
        tracedRow={null}
        reveal={null}
      />
    );

    expect(
      (screen.getByLabelText("Search rows") as HTMLInputElement).value
    ).toBe("");
  });

  it("supports keyboard grid navigation, header sort cycling, multi-column chips, Clear filters, and empty state", async () => {
    const loadRows = createMockLoadRows();
    const onSelectKey = vi.fn();
    const onTrace = vi.fn();
    const onExportCsv = vi.fn(async () => undefined);

    render(
      <DatasetViewer
        runId={1}
        datasets={[DM_SUMMARY, AE_SUMMARY]}
        selectedKey="sdtm:DM"
        onSelectKey={onSelectKey}
        loadRows={loadRows}
        onExportCsv={onExportCsv}
        onTrace={onTrace}
        tracedRow={null}
        reveal={null}
      />
    );

    await waitFor(() => expect(screen.getByText("DEMO-001")).toBeTruthy());

    // Selecting another dataset calls onSelectKey.
    fireEvent.change(screen.getByLabelText("Dataset"), {
      target: { value: "sdtm:AE" },
    });
    expect(onSelectKey).toHaveBeenCalledWith("sdtm:AE");

    // Mouse over a data cell inspects that variable.
    fireEvent.mouseOver(screen.getAllByText("PLACEBO")[0]);

    // Keyboard navigation across the ARIA grid and header sort via Enter/Space.
    const grid = screen.getByRole("grid");
    const ageHeader = screen.getByRole("columnheader", { name: "AGE" });
    fireEvent.focus(ageHeader);
    fireEvent.keyDown(grid, { key: "Enter" });
    expect(ageHeader.getAttribute("aria-sort")).toBe("ascending");
    fireEvent.keyDown(grid, { key: " " });
    expect(ageHeader.getAttribute("aria-sort")).toBe("descending");
    fireEvent.keyDown(grid, { key: "Enter" });
    expect(ageHeader.getAttribute("aria-sort")).toBe("none");
    await waitFor(() => expect(screen.getByText("DEMO-001")).toBeTruthy());

    // Arrow, PageDown/PageUp, Home/End, and Enter on a data row to trace.
    fireEvent.keyDown(grid, { key: "ArrowDown" });
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    fireEvent.keyDown(grid, { key: "ArrowLeft" });
    fireEvent.keyDown(grid, { key: "PageDown" });
    fireEvent.keyDown(grid, { key: "PageUp" });
    fireEvent.keyDown(grid, { key: "Home" });
    fireEvent.keyDown(grid, { key: "Home", ctrlKey: true });
    fireEvent.keyDown(grid, { key: "End" });
    fireEvent.keyDown(grid, { key: "End", ctrlKey: true });
    fireEvent.keyDown(grid, { key: "ArrowUp" });
    fireEvent.keyDown(grid, { key: "Tab" });
    fireEvent.keyDown(grid, { key: "Enter" });
    expect(onTrace).toHaveBeenCalled();

    // Focus row header and click it to trace.
    const rowHeader = screen.getByRole("columnheader", { name: "Row" });
    fireEvent.focus(rowHeader);
    const firstRowHeader = within(grid).getAllByRole("rowheader")[0];
    fireEvent.focus(firstRowHeader);
    fireEvent.click(firstRowHeader);

    // Add two column filters so chip sorting runs, remove one chip, then Clear filters.
    fireEvent.change(screen.getByLabelText("Filter column"), {
      target: { value: "USUBJID" },
    });
    fireEvent.change(screen.getByLabelText("Column filter value"), {
      target: { value: "DEMO" },
    });
    fireEvent.change(screen.getByLabelText("Filter column"), {
      target: { value: "ARMCD" },
    });
    fireEvent.change(screen.getByLabelText("Column filter value"), {
      target: { value: "ACTIVE" },
    });

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Remove ARMCD filter" })
      ).toBeTruthy()
    );

    // Export all CSV while filtered.
    fireEvent.click(screen.getByRole("button", { name: "Export all CSV" }));
    await waitFor(() =>
      expect(onExportCsv).toHaveBeenCalledWith("sdtm:DM", "all", undefined)
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Remove ARMCD filter" })
    );
    expect(
      screen.queryByRole("button", { name: "Remove ARMCD filter" })
    ).toBeNull();

    // Clear column filter value directly to empty string.
    fireEvent.change(screen.getByLabelText("Filter column"), {
      target: { value: "USUBJID" },
    });
    fireEvent.change(screen.getByLabelText("Column filter value"), {
      target: { value: "" },
    });

    // Non-matching search displays empty state; Clear filters resets it.
    fireEvent.change(screen.getByLabelText("Search rows"), {
      target: { value: "zz-no-row-matches-zz" },
    });
    await waitFor(() =>
      expect(
        screen.getByText("No rows match the current filters.")
      ).toBeTruthy()
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() =>
      expect(
        screen.getByText(/Cleared dataset filters and sort\./)
      ).toBeTruthy()
    );
  });

  it("handles export errors, cancelled requests, and empty datasets gracefully", async () => {
    const empty = render(
      <DatasetViewer
        runId={1}
        datasets={[]}
        selectedKey=""
        onSelectKey={vi.fn()}
        loadRows={vi.fn()}
        onTrace={vi.fn()}
        tracedRow={null}
        reveal={null}
      />
    );
    expect(empty.container.firstChild).toBeNull();
    empty.unmount();

    let firstCall = true;
    const loadRows = vi.fn(async (key: string): Promise<RowWindow> => {
      if (firstCall) {
        firstCall = false;
        throw new PipelineCancelledError();
      }
      return {
        key,
        offset: 0,
        rows: DM_ROWS,
        totalRows: DM_ROWS.length,
        sourceRows: [0, 1, 2, 3],
      };
    });

    let exportMode: "error" | "cancel" = "error";
    const onExportCsv = vi.fn(async () => {
      if (exportMode === "error") throw new Error("Dataset CSV export failed.");
      throw new PipelineCancelledError();
    });

    render(
      <DatasetViewer
        runId={1}
        datasets={[DM_SUMMARY]}
        selectedKey="sdtm:DM"
        onSelectKey={vi.fn()}
        loadRows={loadRows}
        onExportCsv={onExportCsv}
        onTrace={vi.fn()}
        tracedRow={null}
        reveal={null}
      />
    );

    // Cancelled loadRows does not trigger an error alert banner.
    await waitFor(() => expect(loadRows).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();

    // Export error displays plain-language message; PipelineCancelledError clears it.
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() =>
      expect(screen.getByText("Dataset CSV export failed.")).toBeTruthy()
    );
    exportMode = "cancel";
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() =>
      expect(screen.queryByText("Dataset CSV export failed.")).toBeNull()
    );
  });
});
