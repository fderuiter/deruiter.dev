/**
 * @vitest-environment jsdom
 */

import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkbenchResult } from "@/lib/clinical-platform";

const copyMock = vi.hoisted(() => ({
  copyToClipboard: vi.fn<(text: string) => Promise<void>>(),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: copyMock.copyToClipboard,
}));

const { ResultGrid } = await import("@/components/platform/sql/ResultGrid");

async function violations(container: HTMLElement) {
  const result = await axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
    rules: { "color-contrast": { enabled: false } },
  });
  return result.violations.map((v) => v.id);
}

function makeLargeResult(count: number): WorkbenchResult {
  const rows: (string | null)[][] = [];
  for (let i = 1; i <= count; i++) {
    rows.push([
      `STUDY-${String(i).padStart(4, "0")}`,
      String(i),
      i % 10 === 0 ? null : `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
    ]);
  }
  return {
    columns: [
      { name: "study_id", type: "Text", numeric: false },
      { name: "seq", type: "Int64", numeric: true },
      { name: "visit_date", type: "Date", numeric: false },
    ],
    rows,
    rowCount: count,
    truncated: false,
    elapsedMs: 14,
  };
}

function bodyCellRows(): string[][] {
  const grid = screen.getByRole("region", { name: "Query result" });
  return within(grid)
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .queryAllByRole("cell")
        .map((cell) => cell.textContent ?? "")
    );
}

beforeEach(() => {
  copyMock.copyToClipboard.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ResultGrid", () => {
  it("pages through more than 500 rows with selectable page sizes and no 500-row truncation notice", async () => {
    const result = makeLargeResult(650);
    const { container } = render(<ResultGrid result={result} />);

    expect(screen.queryByText(/first 500 rows/i)).toBeNull();
    expect(screen.getByText("Showing 1–100 of 650 rows")).toBeTruthy();
    expect(screen.getByText("Page 1 of 7")).toBeTruthy();
    expect(bodyCellRows()).toHaveLength(100);
    expect(bodyCellRows()[0][0]).toBe("STUDY-0001");

    const first = screen.getByRole("button", {
      name: "First",
    }) as HTMLButtonElement;
    const prev = screen.getByRole("button", {
      name: "Previous",
    }) as HTMLButtonElement;
    const next = screen.getByRole("button", {
      name: "Next",
    }) as HTMLButtonElement;
    const last = screen.getByRole("button", {
      name: "Last",
    }) as HTMLButtonElement;

    expect(first.disabled).toBe(true);
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    expect(last.disabled).toBe(false);

    fireEvent.click(next);
    expect(screen.getByText("Showing 101–200 of 650 rows")).toBeTruthy();
    expect(screen.getByText("Page 2 of 7")).toBeTruthy();
    expect(bodyCellRows()[0][0]).toBe("STUDY-0101");

    fireEvent.click(last);
    expect(screen.getByText("Showing 601–650 of 650 rows")).toBeTruthy();
    expect(screen.getByText("Page 7 of 7")).toBeTruthy();
    expect(bodyCellRows()).toHaveLength(50);
    expect(bodyCellRows()[49][0]).toBe("STUDY-0650");
    expect(next.disabled).toBe(true);
    expect(last.disabled).toBe(true);

    fireEvent.click(prev);
    expect(screen.getByText("Showing 501–600 of 650 rows")).toBeTruthy();
    expect(bodyCellRows()[0][0]).toBe("STUDY-0501");

    fireEvent.click(first);
    expect(screen.getByText("Showing 1–100 of 650 rows")).toBeTruthy();

    const pageSizeSelect = screen.getByRole("combobox", {
      name: "Rows per page",
    }) as HTMLSelectElement;
    expect(pageSizeSelect.value).toBe("100");

    fireEvent.click(next);
    expect(screen.getByText("Page 2 of 7")).toBeTruthy();

    fireEvent.change(pageSizeSelect, { target: { value: "500" } });
    expect(screen.getByText("Showing 1–500 of 650 rows")).toBeTruthy();
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Showing 501–650 of 650 rows")).toBeTruthy();
    expect(bodyCellRows()[149][0]).toBe("STUDY-0650");

    fireEvent.change(pageSizeSelect, { target: { value: "50" } });
    expect(screen.getByText("Showing 1–50 of 650 rows")).toBeTruthy();
    expect(screen.getByText("Page 1 of 13")).toBeTruthy();

    expect(await violations(container)).toEqual([]);
  });

  it("sorts numeric columns numerically, text and ISO dates lexicographically, and keeps NULL last in both directions", async () => {
    const result: WorkbenchResult = {
      columns: [
        { name: "study_id", type: "Text", numeric: false },
        { name: "subjects", type: "Int64", numeric: true },
        { name: "visit_date", type: "Date", numeric: false },
      ],
      rows: [
        ["DEMO-302", "24", "2026-03-10"],
        ["DEMO-301", null, null],
        ["DEMO-303", "3", "2026-01-05"],
        ["DEMO-300", "100", "2026-02-14"],
      ],
      rowCount: 4,
      truncated: false,
      elapsedMs: 5,
    };

    const { container } = render(<ResultGrid result={result} />);
    const grid = screen.getByRole("region", { name: "Query result" });
    const headers = within(grid).getAllByRole("columnheader");

    expect(headers.map((th) => th.getAttribute("aria-sort"))).toEqual([
      "none",
      "none",
      "none",
    ]);

    const subjectsBtn = within(headers[1]).getByRole("button");

    // Ascending numeric sort: 3, 24, 100, NULL
    fireEvent.click(subjectsBtn);
    expect(headers[1].getAttribute("aria-sort")).toBe("ascending");
    expect(bodyCellRows().map((r) => r[1])).toEqual(["3", "24", "100", "NULL"]);

    // Descending numeric sort: 100, 24, 3, NULL (NULL still last)
    fireEvent.click(subjectsBtn);
    expect(headers[1].getAttribute("aria-sort")).toBe("descending");
    expect(bodyCellRows().map((r) => r[1])).toEqual(["100", "24", "3", "NULL"]);

    // Third click resets to none (original order)
    fireEvent.click(subjectsBtn);
    expect(headers[1].getAttribute("aria-sort")).toBe("none");
    expect(bodyCellRows().map((r) => r[1])).toEqual(["24", "NULL", "3", "100"]);

    // ISO date lexicographical sort with NULL last in both directions
    const dateBtn = within(headers[2]).getByRole("button");
    fireEvent.click(dateBtn);
    expect(headers[2].getAttribute("aria-sort")).toBe("ascending");
    expect(bodyCellRows().map((r) => r[2])).toEqual([
      "2026-01-05",
      "2026-02-14",
      "2026-03-10",
      "NULL",
    ]);

    fireEvent.click(dateBtn);
    expect(headers[2].getAttribute("aria-sort")).toBe("descending");
    expect(bodyCellRows().map((r) => r[2])).toEqual([
      "2026-03-10",
      "2026-02-14",
      "2026-01-05",
      "NULL",
    ]);

    // Switching sort to another column resets previous column's aria-sort
    const studyBtn = within(headers[0]).getByRole("button");
    fireEvent.click(studyBtn);
    expect(headers[0].getAttribute("aria-sort")).toBe("ascending");
    expect(headers[2].getAttribute("aria-sort")).toBe("none");
    expect(bodyCellRows().map((r) => r[0])).toEqual([
      "DEMO-300",
      "DEMO-301",
      "DEMO-302",
      "DEMO-303",
    ]);

    expect(await violations(container)).toEqual([]);
  });

  it("filters rows case-insensitively across all columns or one column, resets to page 1, and shows an empty state", async () => {
    const result = makeLargeResult(150);
    const { container } = render(<ResultGrid result={result} />);

    // Move to page 2 first
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();

    const filterInput = screen.getByRole("searchbox", { name: "Filter rows" });
    const columnSelect = screen.getByRole("combobox", {
      name: "Filter column",
    }) as HTMLSelectElement;
    const clearButton = screen.getByRole("button", {
      name: "Clear filter",
    }) as HTMLButtonElement;

    expect(clearButton.disabled).toBe(true);

    // Case-insensitive match across all columns resets to page 1
    fireEvent.change(filterInput, { target: { value: "study-014" } });
    expect(screen.getByText("10 of 150 rows match")).toBeTruthy();
    expect(screen.getByText("Page 1 of 1")).toBeTruthy();
    expect(bodyCellRows()).toHaveLength(10);
    expect(bodyCellRows()[0][0]).toBe("STUDY-0140");
    expect(clearButton.disabled).toBe(false);

    // Filter scoped to a single column
    fireEvent.change(columnSelect, { target: { value: "1" } }); // seq column
    fireEvent.change(filterInput, { target: { value: "145" } });
    expect(screen.getByText("1 of 150 rows match")).toBeTruthy();
    expect(bodyCellRows()).toEqual([["STUDY-0145", "145", "2026-01-06"]]);

    // Zero matches displays clear empty state
    fireEvent.change(filterInput, { target: { value: "no-such-row" } });
    expect(screen.getByText("0 of 150 rows match")).toBeTruthy();
    expect(screen.getByText('No rows match "no-such-row".')).toBeTruthy();
    expect(screen.getByText("Showing 0 of 150 rows")).toBeTruthy();
    expect(await violations(container)).toEqual([]);

    // Clear filter restores all rows and resets column selector
    fireEvent.click(clearButton);
    expect((filterInput as HTMLInputElement).value).toBe("");
    expect(columnSelect.value).toBe("all");
    expect(screen.getByText("150 rows loaded")).toBeTruthy();
    expect(screen.getByText("Showing 1–100 of 150 rows")).toBeTruthy();
  });

  it("copies cell values via copyToClipboard with visual feedback and polite status announcement", async () => {
    const result: WorkbenchResult = {
      columns: [
        { name: "study_id", type: "Text", numeric: false },
        { name: "note", type: "Text", numeric: false },
      ],
      rows: [["DEMO-301", null]],
      rowCount: 1,
      truncated: false,
      elapsedMs: 3,
    };

    const { container } = render(<ResultGrid result={result} />);
    const grid = screen.getByRole("region", { name: "Query result" });
    const valueButton = within(grid).getByRole("button", { name: "DEMO-301" });

    await act(async () => {
      fireEvent.click(valueButton);
    });

    expect(copyMock.copyToClipboard).toHaveBeenCalledWith("DEMO-301");
    expect(valueButton.getAttribute("title")).toBe("Copied");
    expect(screen.getByText('Copied "DEMO-301" from study_id.')).toBeTruthy();

    // Copying a NULL cell copies "NULL"
    const nullButton = within(grid).getByRole("button", { name: "NULL" });
    await act(async () => {
      fireEvent.click(nullButton);
    });
    expect(copyMock.copyToClipboard).toHaveBeenCalledWith("NULL");
    expect(screen.getByText('Copied "NULL" from note.')).toBeTruthy();

    // Clipboard failure announces error without throwing
    copyMock.copyToClipboard.mockRejectedValueOnce(new Error("denied"));
    await act(async () => {
      fireEvent.click(valueButton);
    });
    expect(
      screen.getByText("Could not copy study_id value to clipboard.")
    ).toBeTruthy();

    expect(await violations(container)).toEqual([]);
  });

  it("resets pagination, sort, and filter state when WorkbenchResult changes", () => {
    const firstResult = makeLargeResult(120);
    const secondResult = makeLargeResult(60);

    const { rerender } = render(<ResultGrid result={firstResult} />);

    // Apply sort, filter, and page change on first result
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();

    const grid = screen.getByRole("region", { name: "Query result" });
    const seqHeader = within(grid).getAllByRole("columnheader")[1];
    fireEvent.click(within(seqHeader).getByRole("button"));
    expect(seqHeader.getAttribute("aria-sort")).toBe("ascending");

    const filterInput = screen.getByRole("searchbox", { name: "Filter rows" });
    fireEvent.change(filterInput, { target: { value: "STUDY-005" } });
    expect(screen.getByText("10 of 120 rows match")).toBeTruthy();

    // Switch to a new WorkbenchResult (simulating tab switch or rerun)
    rerender(<ResultGrid result={secondResult} />);

    expect(
      (
        screen.getByRole("searchbox", {
          name: "Filter rows",
        }) as HTMLInputElement
      ).value
    ).toBe("");
    expect(screen.getByText("60 rows loaded")).toBeTruthy();
    expect(screen.getByText("Showing 1–60 of 60 rows")).toBeTruthy();
    expect(screen.getByText("Page 1 of 1")).toBeTruthy();

    const updatedGrid = screen.getByRole("region", { name: "Query result" });
    const updatedHeaders = within(updatedGrid).getAllByRole("columnheader");
    expect(updatedHeaders.map((th) => th.getAttribute("aria-sort"))).toEqual([
      "none",
      "none",
      "none",
    ]);
  });

  it("returns null for zero columns and shows an empty message for zero rows", () => {
    const emptyCols: WorkbenchResult = {
      columns: [],
      rows: [],
      rowCount: 0,
      truncated: false,
      elapsedMs: 1,
    };
    const { container, rerender } = render(<ResultGrid result={emptyCols} />);
    expect(container.firstChild).toBeNull();

    const emptyRows: WorkbenchResult = {
      columns: [{ name: "study_id", type: "Text", numeric: false }],
      rows: [],
      rowCount: 0,
      truncated: false,
      elapsedMs: 1,
    };
    rerender(<ResultGrid result={emptyRows} />);
    expect(screen.getByText("No rows returned.")).toBeTruthy();
    expect(screen.getByText("Showing 0 of 0 rows")).toBeTruthy();
  });
});
