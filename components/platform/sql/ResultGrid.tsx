"use client";

import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { copyToClipboard } from "@/lib/clipboard";
import type {
  WorkbenchResult,
  WorkbenchResultColumn,
} from "@/lib/clinical-platform/types";
import { ScrollableRegion } from "@/components/ui/ScrollableRegion";

const PAGE_SIZES = [50, 100, 250, 500] as const;
type PageSize = (typeof PAGE_SIZES)[number];

const DEFAULT_PAGE_SIZE: PageSize = 100;
const COPY_FEEDBACK_MS = 2_000;

type SortDirection = "ascending" | "descending";

interface SortState {
  readonly columnIndex: number;
  readonly direction: SortDirection;
}

const number = new Intl.NumberFormat("en-US");

const controlClass =
  "min-h-12 min-w-0 border border-white/[0.12] bg-[#13151a] px-3 text-sm text-slate-100 focus-visible:outline-2 focus-visible:outline-amber-400";

const buttonClass =
  "inline-flex min-h-12 items-center justify-center border border-white/[0.12] bg-[#13151a] px-3 text-sm text-slate-100 hover:border-amber-400/60 focus-visible:outline-2 focus-visible:outline-amber-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

const resultKeys = new WeakMap<WorkbenchResult, number>();
let nextResultKey = 1;

function getResultKey(result: WorkbenchResult): number {
  const existing = resultKeys.get(result);
  if (existing !== undefined) return existing;
  const assigned = nextResultKey++;
  resultKeys.set(result, assigned);
  return assigned;
}

function parseNumeric(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

function compareCells(
  a: string | null,
  b: string | null,
  numeric: boolean,
  direction: SortDirection
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;

  let order: number;
  if (numeric) {
    const numA = parseNumeric(a);
    const numB = parseNumeric(b);
    if (numA !== null && numB !== null) {
      order = numA < numB ? -1 : numA > numB ? 1 : 0;
    } else if (numA !== null) {
      order = -1;
    } else if (numB !== null) {
      order = 1;
    } else {
      order = a < b ? -1 : a > b ? 1 : 0;
    }
  } else {
    order = a < b ? -1 : a > b ? 1 : 0;
  }

  return direction === "ascending" ? order : -order;
}

function nextSortState(
  current: SortState | null,
  columnIndex: number
): SortState | null {
  if (!current || current.columnIndex !== columnIndex) {
    return { columnIndex, direction: "ascending" };
  }
  if (current.direction === "ascending") {
    return { columnIndex, direction: "descending" };
  }
  return null;
}

function SortIndicator({ direction }: { direction: SortDirection | null }) {
  if (direction === "ascending") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="h-3.5 w-3.5 shrink-0 text-amber-300"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 12V4" />
        <path d="M4.5 7.5 8 4l3.5 3.5" />
      </svg>
    );
  }
  if (direction === "descending") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="h-3.5 w-3.5 shrink-0 text-amber-300"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 4v8" />
        <path d="M4.5 8.5 8 12l3.5-3.5" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 shrink-0 text-slate-400 opacity-60"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5.5 6 8 3.5 10.5 6" />
      <path d="M5.5 10 8 12.5 10.5 10" />
    </svg>
  );
}

function CopiedCheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 shrink-0 text-emerald-300"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
    </svg>
  );
}

interface IndexedRow {
  readonly row: readonly (string | null)[];
  readonly originalIndex: number;
}

function ResultGridContent({ result }: { result: WorkbenchResult }) {
  const id = useId();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(DEFAULT_PAGE_SIZE);
  const [sort, setSort] = useState<SortState | null>(null);
  const [filterText, setFilterText] = useState("");
  const [filterColumn, setFilterColumn] = useState<string>("all");
  const [copiedCellKey, setCopiedCellKey] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState("");

  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deferredFilterText = useDeferredValue(filterText);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) {
        clearTimeout(copyTimer.current);
      }
    };
  }, []);

  const normalizedQuery = deferredFilterText.trim().toLowerCase();
  const selectedColumnIndex =
    filterColumn === "all" ? null : Number.parseInt(filterColumn, 10);

  const filteredRows = useMemo<readonly IndexedRow[]>(() => {
    if (!normalizedQuery) {
      return result.rows.map((row, originalIndex) => ({ row, originalIndex }));
    }

    const matches: IndexedRow[] = [];
    for (let i = 0; i < result.rows.length; i++) {
      const row = result.rows[i];
      if (selectedColumnIndex !== null) {
        const cell = row[selectedColumnIndex] ?? null;
        if (cell !== null && cell.toLowerCase().includes(normalizedQuery)) {
          matches.push({ row, originalIndex: i });
        }
      } else {
        for (let col = 0; col < row.length; col++) {
          const cell = row[col];
          if (cell !== null && cell.toLowerCase().includes(normalizedQuery)) {
            matches.push({ row, originalIndex: i });
            break;
          }
        }
      }
    }
    return matches;
  }, [result.rows, normalizedQuery, selectedColumnIndex]);

  const sortedRows = useMemo<readonly IndexedRow[]>(() => {
    if (!sort) return filteredRows;
    const column: WorkbenchResultColumn | undefined =
      result.columns[sort.columnIndex];
    if (!column) return filteredRows;
    const copy = [...filteredRows];
    copy.sort((a, b) =>
      compareCells(
        a.row[sort.columnIndex] ?? null,
        b.row[sort.columnIndex] ?? null,
        column.numeric,
        sort.direction
      )
    );
    return copy;
  }, [filteredRows, result.columns, sort]);

  const totalRows = result.rows.length;
  const matchedRows = sortedRows.length;
  const totalPages = Math.max(1, Math.ceil(matchedRows / pageSize));
  const safePage = page < 1 ? 1 : page > totalPages ? totalPages : page;
  const startIndex = (safePage - 1) * pageSize;
  const pageRows = sortedRows.slice(startIndex, startIndex + pageSize);
  const hasFilter = filterText !== "" || filterColumn !== "all";
  const isFilterPending = filterText !== deferredFilterText;

  const rangeStart = matchedRows === 0 ? 0 : startIndex + 1;
  const rangeEnd = matchedRows === 0 ? 0 : startIndex + pageRows.length;

  const handleSort = (columnIndex: number) => {
    setSort((prev) => nextSortState(prev, columnIndex));
    setPage(1);
  };

  const handleFilterTextChange = (nextText: string) => {
    setFilterText(nextText);
    setPage(1);
  };

  const handleFilterColumnChange = (nextColumn: string) => {
    setFilterColumn(nextColumn);
    setPage(1);
  };

  const handleClearFilter = () => {
    setFilterText("");
    setFilterColumn("all");
    setPage(1);
  };

  const handlePageSizeChange = (nextSize: number) => {
    if (PAGE_SIZES.includes(nextSize as PageSize)) {
      setPageSize(nextSize as PageSize);
      setPage(1);
    }
  };

  const handleCopyCell = async (
    value: string | null,
    columnName: string,
    cellKey: string
  ) => {
    const text = value ?? "NULL";
    try {
      await copyToClipboard(text);
      setCopiedCellKey(cellKey);
      const preview = text.length > 48 ? `${text.slice(0, 48)}…` : text;
      setCopyStatus(`Copied "${preview}" from ${columnName}.`);
      if (copyTimer.current !== null) {
        clearTimeout(copyTimer.current);
      }
      copyTimer.current = setTimeout(() => {
        setCopiedCellKey(null);
      }, COPY_FEEDBACK_MS);
    } catch {
      setCopiedCellKey(null);
      setCopyStatus(`Could not copy ${columnName} value to clipboard.`);
    }
  };

  const copyHintId = `${id}-copy-hint`;
  const filterInputId = `${id}-filter`;
  const filterColumnId = `${id}-filter-column`;
  const pageSizeId = `${id}-page-size`;

  return (
    <div className="min-w-0 space-y-3">
      <div
        role="toolbar"
        aria-label="Filter query result"
        className="flex min-w-0 flex-wrap items-end gap-2"
      >
        <div className="min-w-0 flex-1 basis-48">
          <label
            htmlFor={filterInputId}
            className="block text-xs text-slate-300"
          >
            Filter rows
          </label>
          <input
            id={filterInputId}
            type="search"
            value={filterText}
            onChange={(event) => handleFilterTextChange(event.target.value)}
            placeholder="Search in loaded rows…"
            className={`${controlClass} mt-1 w-full font-mono text-xs`}
          />
        </div>

        <div className="min-w-0 flex-1 basis-40 sm:flex-none">
          <label
            htmlFor={filterColumnId}
            className="block text-xs text-slate-300"
          >
            Filter column
          </label>
          <select
            id={filterColumnId}
            value={filterColumn}
            onChange={(event) => handleFilterColumnChange(event.target.value)}
            className={`${controlClass} mt-1 w-full font-mono text-xs sm:w-44`}
          >
            <option value="all">All columns</option>
            {result.columns.map((column, colIndex) => (
              <option
                key={`${column.name}-${colIndex}`}
                value={String(colIndex)}
              >
                {column.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          className={`${buttonClass} text-xs`}
          onClick={handleClearFilter}
          disabled={!hasFilter}
        >
          Clear filter
        </button>

        <p
          role="status"
          aria-live="polite"
          className="min-w-0 self-center font-mono text-xs text-slate-300"
        >
          {normalizedQuery
            ? `${number.format(matchedRows)} of ${number.format(totalRows)} ${totalRows === 1 ? "row" : "rows"} match${isFilterPending ? "…" : ""}`
            : `${number.format(totalRows)} ${totalRows === 1 ? "row" : "rows"} loaded`}
        </p>
      </div>

      <span id={copyHintId} className="sr-only">
        Activate any cell to copy its value to the clipboard.
      </span>

      <ScrollableRegion
        role="region"
        aria-label="Query result"
        className="max-h-[32rem] min-w-0 overflow-auto border border-white/[0.08] focus-visible:outline-2 focus-visible:outline-amber-400"
      >
        <table className="min-w-full border-collapse text-left text-xs">
          <caption className="sr-only">
            {matchedRows === 0
              ? `Query result: 0 of ${result.rowCount} rows shown`
              : `Query result: rows ${rangeStart} to ${rangeEnd} of ${matchedRows} matching rows (${result.rowCount} total)`}
          </caption>
          <thead className="sticky top-0 z-10 bg-[#13151a]">
            <tr>
              {result.columns.map((column, at) => {
                const activeDirection =
                  sort?.columnIndex === at ? sort.direction : null;
                const ariaSort = activeDirection ?? "none";
                return (
                  <th
                    key={`${column.name}-${at}`}
                    scope="col"
                    aria-sort={ariaSort}
                    className={`border-b border-white/[0.08] p-0 align-bottom font-medium text-slate-200 ${column.numeric ? "text-right" : ""}`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSort(at)}
                      className={`flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left font-medium text-slate-200 transition-colors hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-400 active:scale-[0.98] ${
                        column.numeric
                          ? "justify-end text-right"
                          : "justify-between"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block whitespace-nowrap font-mono">
                          {column.name}
                        </span>
                        <span className="block whitespace-nowrap font-mono text-[11px] font-normal text-slate-400">
                          {column.type}
                        </span>
                      </span>
                      <SortIndicator direction={activeDirection} />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td
                  colSpan={result.columns.length}
                  className="px-3 py-6 text-center text-sm text-slate-300"
                >
                  {normalizedQuery
                    ? `No rows match "${deferredFilterText.trim()}".`
                    : "No rows returned."}
                </td>
              </tr>
            ) : (
              pageRows.map(({ row, originalIndex }) => (
                <tr key={originalIndex} className="odd:bg-white/[0.02]">
                  {row.map((value, at) => {
                    const column = result.columns[at];
                    const isNumeric = column?.numeric ?? false;
                    const columnName = column?.name ?? `column ${at + 1}`;
                    const cellKey = `${originalIndex}:${at}`;
                    const isCopied = copiedCellKey === cellKey;
                    return (
                      <td
                        key={at}
                        className={`whitespace-nowrap border-b border-white/[0.04] p-0 font-mono ${isNumeric ? "text-right tabular-nums" : ""}`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyCell(value, columnName, cellKey)
                          }
                          aria-describedby={copyHintId}
                          title={isCopied ? "Copied" : "Click to copy value"}
                          className={`flex w-full items-center gap-1.5 px-3 py-1.5 font-mono transition-colors hover:bg-white/[0.05] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-400 active:scale-[0.98] ${
                            isNumeric
                              ? "justify-end text-right tabular-nums"
                              : "text-left"
                          } ${
                            isCopied
                              ? "bg-emerald-500/10 text-emerald-300"
                              : value === null
                                ? "text-slate-400"
                                : "text-slate-100"
                          }`}
                        >
                          <span>{value ?? "NULL"}</span>
                          {isCopied && <CopiedCheckIcon />}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </ScrollableRegion>

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <p className="font-mono text-xs text-slate-300">
            {matchedRows === 0
              ? `Showing 0 of ${number.format(totalRows)} ${totalRows === 1 ? "row" : "rows"}`
              : `Showing ${number.format(rangeStart)}–${number.format(rangeEnd)} of ${number.format(matchedRows)} ${matchedRows === 1 ? "row" : "rows"}`}
          </p>
          <p className="font-mono text-xs text-slate-400">
            {`Page ${number.format(safePage)} of ${number.format(totalPages)}`}
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label htmlFor={pageSizeId} className="text-xs text-slate-300">
            Rows per page
          </label>
          <select
            id={pageSizeId}
            value={pageSize}
            onChange={(event) =>
              handlePageSizeChange(Number.parseInt(event.target.value, 10))
            }
            className={`${controlClass} font-mono text-xs`}
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Pagination"
            className="flex min-w-0 flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              className={`${buttonClass} text-xs`}
              onClick={() => setPage(1)}
              disabled={safePage <= 1}
            >
              First
            </button>
            <button
              type="button"
              className={`${buttonClass} text-xs`}
              onClick={() => setPage(safePage - 1)}
              disabled={safePage <= 1}
            >
              Previous
            </button>
            <button
              type="button"
              className={`${buttonClass} text-xs`}
              onClick={() => setPage(safePage + 1)}
              disabled={safePage >= totalPages}
            >
              Next
            </button>
            <button
              type="button"
              className={`${buttonClass} text-xs`}
              onClick={() => setPage(totalPages)}
              disabled={safePage >= totalPages}
            >
              Last
            </button>
          </div>
        </div>
      </div>

      <p
        role="status"
        aria-live="polite"
        className={`min-h-4 font-mono text-xs ${
          copyStatus.startsWith("Could not")
            ? "text-amber-300"
            : "text-emerald-300"
        }`}
      >
        {copyStatus}
      </p>
    </div>
  );
}

/**
 * Interactive SQL result grid with client-side pagination, single-column
 * numeric/text sorting, deferred case-insensitive filtering, and accessible
 * cell copy. State resets automatically whenever `result` changes.
 */
export function ResultGrid({ result }: { result: WorkbenchResult }) {
  if (result.columns.length === 0) return null;
  return <ResultGridContent key={getResultKey(result)} result={result} />;
}
