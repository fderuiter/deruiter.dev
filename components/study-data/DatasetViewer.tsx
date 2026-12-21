"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { WorkbenchErrorBanner } from "@/components/clinical/WorkbenchErrorBanner";
import { formatWorkbenchError } from "@/components/clinical/workbench-error";
import { clamp } from "@/lib/game-utils";
import type { CellValue, DataLayer, VariableMeta } from "@/lib/study-data";
import { PipelineCancelledError } from "./pipeline-client";
import {
  ROW_PAGE_SIZE,
  type DatasetQuery,
  type DatasetSort,
  type DatasetSummary,
  type RowWindow,
} from "./protocol";
import {
  BUTTON_SECONDARY,
  CELL,
  CELL_FOCUS,
  FIELD,
  FOCUS,
  SELECTED,
} from "./ui";

const ROW_HEIGHT = 36;
const VIEW_HEIGHT = 432;
const OVERSCAN = 8;
const VISIBLE_ROWS = Math.ceil(VIEW_HEIGHT / ROW_HEIGHT);

const LAYER_NAMES: Readonly<Record<DataLayer, string>> = {
  collected: "Collected",
  sdtm: "SDTM",
  adam: "ADaM",
};

/** A request to show and focus one row, from the lineage explorer. */
export interface RowReveal {
  readonly key: string;
  readonly row: number;
  /** Changes on every request, so the same row can be revealed twice. */
  readonly nonce: number;
}

interface CachedPage {
  readonly rows: readonly (readonly CellValue[])[];
  readonly sourceRows: readonly number[];
}

interface DatasetViewerProps {
  readonly runId: number;
  readonly datasets: readonly DatasetSummary[];
  readonly selectedKey: string;
  readonly onSelectKey: (key: string) => void;
  readonly loadRows: (
    key: string,
    offset: number,
    limit: number,
    query?: DatasetQuery
  ) => Promise<RowWindow>;
  readonly onExportCsv?: (
    key: string,
    scope: "all" | "filtered",
    query?: DatasetQuery
  ) => Promise<void>;
  readonly onTrace: (layer: DataLayer, dataset: string, row: number) => void;
  /** The row the lineage explorer is showing, if it is in this dataset. */
  readonly tracedRow: number | null;
  readonly reveal: RowReveal | null;
}

interface Position {
  /** Data row from 0, or -1 for the header row. */
  readonly row: number;
  /** Column from 0; column 0 is the row number. */
  readonly col: number;
}

function display(value: CellValue | undefined): string {
  if (value === undefined) return "…";
  return value === null ? "" : String(value);
}

function VariableInspector({ variable }: { variable: VariableMeta | null }) {
  const facts: [string, string | undefined][] = variable
    ? [
        [
          "Type",
          variable.length
            ? `${variable.type} (${variable.length})`
            : variable.type,
        ],
        ["Origin", variable.origin],
        ["Role", variable.role],
        ["Codelist", variable.codelist],
        ["Method", variable.method],
        ["Source", variable.source],
      ]
    : [];
  return (
    <div
      className="min-h-[7.5rem] border border-white/[0.08] bg-[#0d0e11] p-4"
      aria-live="polite"
    >
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">
        Variable metadata
      </p>
      {variable ? (
        <>
          <p className="mt-2 break-words text-sm">
            <span className="font-mono font-semibold text-amber-200">
              {variable.name}
            </span>{" "}
            <span className="text-slate-200">{variable.label}</span>
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3 lg:grid-cols-6">
            {facts
              .filter(([, value]) => value !== undefined)
              .map(([term, value]) => (
                <div key={term} className="min-w-0">
                  <dt className="text-slate-400">{term}</dt>
                  <dd className="break-words font-mono text-slate-100">
                    {value}
                  </dd>
                </div>
              ))}
          </dl>
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-400">
          Hover over or focus a column to read its metadata.
        </p>
      )}
    </div>
  );
}

/**
 * A virtualised dataset viewer following the ARIA grid pattern: only the
 * rows in view are rendered and fetched from the worker, a page at a time.
 * Arrow keys, Page Up and Page Down, Home and End move between cells; Enter
 * traces the focused row's lineage or sorts a focused column header.
 */
export function DatasetViewer({
  runId,
  datasets,
  selectedKey,
  onSelectKey,
  loadRows,
  onExportCsv,
  onTrace,
  tracedRow,
  reveal,
}: DatasetViewerProps) {
  const dataset =
    datasets.find((item) => item.key === selectedKey) ?? datasets[0];
  const selectId = useId();
  const searchId = useId();
  const filterColumnId = useId();
  const filterValueId = useId();
  const helpId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLTableElement>(null);
  /** Pages requested from the worker, keyed by run, dataset, query and page. */
  const requestedRef = useRef(new Set<string>());
  const focusPending = useRef(false);

  const [search, setSearch] = useState("");
  const [columnFilters, setColumnFilters] = useState<
    Readonly<Record<string, string>>
  >({});
  const [filterColumn, setFilterColumn] = useState(
    dataset?.variables[0]?.name ?? ""
  );
  const [sort, setSort] = useState<DatasetSort | null>(null);
  const [filterAnnouncement, setFilterAnnouncement] = useState("");
  const [exportBusy, setExportBusy] = useState<"all" | "filtered" | null>(null);
  const [exportMessage, setExportMessage] = useState("");

  const [pages, setPages] = useState<ReadonlyMap<string, CachedPage>>(
    () => new Map()
  );
  const [totalRows, setTotalRows] = useState<number | null>(null);
  const [failedPages, setFailedPages] = useState<ReadonlyMap<number, string>>(
    () => new Map()
  );
  const [retryNonce, setRetryNonce] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [active, setActive] = useState<Position>({ row: 0, col: 1 });
  const [inspected, setInspected] = useState(0);

  const baseKey = `${runId}:${dataset?.key ?? ""}`;
  const [loadedBase, setLoadedBase] = useState(baseKey);
  const [lastRevealNonce, setLastRevealNonce] = useState<number | null>(null);

  // Reset filters, sort and cached pages when switching datasets or starting a new run.
  if (loadedBase !== baseKey) {
    setLoadedBase(baseKey);
    setSearch("");
    setColumnFilters({});
    setFilterColumn(dataset?.variables[0]?.name ?? "");
    setSort(null);
    setFilterAnnouncement("");
    setExportBusy(null);
    setExportMessage("");
    setPages(new Map());
    setTotalRows(null);
    setFailedPages(new Map());
    setScrollTop(0);
    setActive({ row: 0, col: 1 });
    setInspected(0);
  }

  const activeFilters = useMemo(
    () =>
      Object.entries(columnFilters)
        .map(([col, val]) => [col, val.trim()] as const)
        .filter(([, val]) => val.length > 0)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    [columnFilters]
  );

  const trimmedSearch = search.trim();
  const hasFilters = trimmedSearch.length > 0 || activeFilters.length > 0;
  const hasActiveQuery = hasFilters || sort !== null;

  // If a lineage reveal arrives while filters or sort are active, clear them so
  // the target row is visible at its dataset index and announce the reset.
  if (
    reveal &&
    reveal.key === dataset?.key &&
    reveal.nonce !== lastRevealNonce
  ) {
    setLastRevealNonce(reveal.nonce);
    if (hasActiveQuery) {
      setSearch("");
      setColumnFilters({});
      setSort(null);
      setPages(new Map());
      setTotalRows(null);
      setFailedPages(new Map());
      setFilterAnnouncement(
        `Cleared active filters to show row ${reveal.row + 1}.`
      );
    }
  }

  const query = useMemo<DatasetQuery | undefined>(() => {
    if (!hasActiveQuery) return undefined;
    return {
      ...(trimmedSearch.length > 0 ? { search: trimmedSearch } : {}),
      ...(activeFilters.length > 0
        ? { filters: Object.fromEntries(activeFilters) }
        : {}),
      ...(sort ? { sort } : {}),
    };
  }, [activeFilters, hasActiveQuery, sort, trimmedSearch]);

  const queryKey = useMemo(() => (query ? JSON.stringify(query) : ""), [query]);
  const pageKey = `${baseKey}|${queryKey}`;
  const [loadedFor, setLoadedFor] = useState(pageKey);

  // A query change empties the page cache and returns to the top.
  if (loadedFor !== pageKey) {
    setLoadedFor(pageKey);
    setPages(new Map());
    setTotalRows(null);
    setFailedPages(new Map());
    setScrollTop(0);
    if (active.row >= 0) setActive({ row: 0, col: 1 });
  }

  useEffect(() => {
    requestedRef.current = new Set(
      [...requestedRef.current].filter((key) => key.startsWith(`${pageKey}|`))
    );
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [pageKey]);

  const datasetRowCount = dataset?.rowCount ?? 0;
  const rowCount = totalRows ?? datasetRowCount;
  const variables = dataset?.variables ?? [];
  const effectiveFilterColumn = variables.some(
    (variable) => variable.name === filterColumn
  )
    ? filterColumn
    : (variables[0]?.name ?? "");
  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(rowCount, first + VISIBLE_ROWS + OVERSCAN * 2);

  useEffect(() => {
    if (!dataset || last <= first) return;
    const key = dataset.key;
    const firstPage = Math.floor(first / ROW_PAGE_SIZE);
    const lastPage = Math.floor((last - 1) / ROW_PAGE_SIZE);
    for (let page = firstPage; page <= lastPage; page += 1) {
      const cacheKey = `${pageKey}|${page}`;
      if (requestedRef.current.has(cacheKey)) continue;
      requestedRef.current.add(cacheKey);
      loadRows(key, page * ROW_PAGE_SIZE, ROW_PAGE_SIZE, query).then(
        (window) => {
          if (!cacheKey.startsWith(`${pageKey}|`)) return;
          setTotalRows(window.totalRows);
          setFailedPages((previous) => {
            if (!previous.has(page)) return previous;
            const next = new Map(previous);
            next.delete(page);
            return next;
          });
          setPages((previous) =>
            new Map(previous).set(cacheKey, {
              rows: window.rows,
              sourceRows: window.sourceRows,
            })
          );
        },
        (error: unknown) => {
          if (error instanceof PipelineCancelledError) {
            requestedRef.current.delete(cacheKey);
            return;
          }
          if (!cacheKey.startsWith(`${pageKey}|`)) return;
          const message = formatWorkbenchError(error, {
            fallback: `Could not load rows for ${dataset.name}. Select Retry to try again.`,
          });
          setFailedPages((previous) => new Map(previous).set(page, message));
        }
      );
    }
  }, [dataset, first, last, loadRows, pageKey, query, retryNonce]);

  const cachedPage = (row: number): CachedPage | undefined =>
    pages.get(`${pageKey}|${Math.floor(row / ROW_PAGE_SIZE)}`);

  const cellValue = (row: number, col: number): CellValue | undefined =>
    cachedPage(row)?.rows[row % ROW_PAGE_SIZE]?.[col];

  const sourceRowAt = (row: number): number | undefined => {
    const page = cachedPage(row);
    if (!page) return undefined;
    return page.sourceRows[row % ROW_PAGE_SIZE];
  };

  /** Scrolls so a data row is in view, keeping the sticky header clear. */
  const scrollToRow = useCallback((row: number) => {
    const container = scrollRef.current;
    if (!container || row < 0) return;
    const top = row * ROW_HEIGHT;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight - ROW_HEIGHT * 2;
    let next = viewTop;
    if (top < viewTop) next = top;
    else if (top > viewBottom)
      next = top - container.clientHeight + ROW_HEIGHT * 2;
    if (next !== viewTop) {
      container.scrollTop = next;
      setScrollTop(next);
    }
  }, []);

  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    gridRef.current
      ?.querySelector<HTMLElement>(
        `[data-row="${active.row}"][data-col="${active.col}"]`
      )
      ?.focus();
  }, [active, scrollTop]);

  useEffect(() => {
    if (!reveal || reveal.key !== dataset?.key) return;
    focusPending.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setActive({ row: reveal.row, col: 1 });
    scrollToRow(reveal.row);
  }, [reveal, dataset?.key, scrollToRow]);

  const toggleSort = (column: string) => {
    setFilterAnnouncement("");
    setSort((currentSort) => {
      if (!currentSort || currentSort.column !== column) {
        return { column, direction: "asc" };
      }
      if (currentSort.direction === "asc") {
        return { column, direction: "desc" };
      }
      return null;
    });
  };

  const clearFilters = () => {
    setSearch("");
    setColumnFilters({});
    setSort(null);
    setFilterAnnouncement("Cleared dataset filters and sort.");
  };

  const handleRetryFailedPages = () => {
    for (const failedPage of failedPages.keys()) {
      requestedRef.current.delete(`${pageKey}|${failedPage}`);
    }
    setFailedPages(new Map());
    setRetryNonce((value) => value + 1);
  };

  const handleExport = (scope: "all" | "filtered") => {
    if (!dataset || !onExportCsv || exportBusy !== null) return;
    setExportBusy(scope);
    setExportMessage("Building CSV…");
    onExportCsv(dataset.key, scope, scope === "filtered" ? query : undefined)
      .then(() => {
        setExportBusy(null);
        setExportMessage(
          scope === "filtered" && hasActiveQuery
            ? `Exported ${rowCount.toLocaleString("en-US")} filtered rows from ${dataset.name}.`
            : `Exported ${dataset.rowCount.toLocaleString("en-US")} rows from ${dataset.name}.`
        );
      })
      .catch((error: unknown) => {
        setExportBusy(null);
        if (error instanceof PipelineCancelledError) {
          setExportMessage("");
          return;
        }
        setExportMessage(
          formatWorkbenchError(error, {
            fallback: "The CSV export could not be completed.",
          })
        );
      });
  };

  const traceVisibleRow = (visibleRow: number) => {
    if (!dataset) return;
    const originalRow = sourceRowAt(visibleRow);
    if (originalRow !== undefined) {
      onTrace(dataset.layer, dataset.name, originalRow);
    }
  };

  const moveTo = (row: number, col: number) => {
    const maxRow = Math.max(-1, rowCount - 1);
    const next = {
      row: clamp(row, -1, maxRow),
      col: clamp(col, 0, variables.length),
    };
    focusPending.current = true;
    setActive(next);
    if (next.col > 0) setInspected(next.col - 1);
    scrollToRow(next.row);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const { row, col } = active;
    const page = VISIBLE_ROWS - 2;
    switch (event.key) {
      case "ArrowDown":
        moveTo(row + 1, col);
        break;
      case "ArrowUp":
        moveTo(row - 1, col);
        break;
      case "ArrowRight":
        moveTo(row, col + 1);
        break;
      case "ArrowLeft":
        moveTo(row, col - 1);
        break;
      case "PageDown":
        moveTo(row + page, col);
        break;
      case "PageUp":
        moveTo(Math.max(0, row - page), col);
        break;
      case "Home":
        moveTo(event.ctrlKey ? 0 : row, 0);
        break;
      case "End":
        moveTo(
          event.ctrlKey ? Math.max(-1, rowCount - 1) : row,
          variables.length
        );
        break;
      case "Enter":
      case " ":
        if (row === -1 && col > 0) {
          const variable = variables[col - 1];
          if (variable) toggleSort(variable.name);
        } else if (row >= 0) {
          traceVisibleRow(row);
        }
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const onMouseOver = (event: MouseEvent<HTMLTableElement>) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-col]"
    );
    const col = Number(cell?.dataset.col);
    if (col > 0) setInspected(col - 1);
  };

  if (!dataset) return null;
  const activeRendered =
    active.row === -1 || (active.row >= first && active.row < last);
  const tabStop = (row: number, col: number) =>
    (activeRendered ? active.row === row : row === -1) && active.col === col
      ? 0
      : -1;
  const rows = [];
  for (let row = first; row < last; row += 1) rows.push(row);
  const groups = (["collected", "sdtm", "adam"] as const).map((layer) => ({
    layer,
    items: datasets.filter((item) => item.layer === layer),
  }));
  const firstFailedError = failedPages.values().next().value;

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] md:items-end">
        <div className="min-w-0">
          <label
            htmlFor={selectId}
            className="mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-slate-300"
          >
            Dataset
          </label>
          <select
            id={selectId}
            value={dataset.key}
            onChange={(event) => onSelectKey(event.target.value)}
            className={FIELD}
          >
            {groups.map((group) => (
              <optgroup key={group.layer} label={LAYER_NAMES[group.layer]}>
                {group.items.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.name} · {item.rowCount.toLocaleString("en-US")} rows
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
          <div className="min-w-0">
            <dt className="text-slate-400">Layer</dt>
            <dd className="text-slate-100">{LAYER_NAMES[dataset.layer]}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-slate-400">Class</dt>
            <dd className="break-words text-slate-100">
              {dataset.datasetClass}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-slate-400">Keys</dt>
            <dd className="break-words font-mono text-slate-100">
              {dataset.keys.join(", ")}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-slate-400">Records</dt>
            <dd className="font-mono tabular-nums text-slate-100">
              {dataset.rowCount.toLocaleString("en-US")}
            </dd>
          </div>
        </dl>
      </div>
      <p className="break-words text-sm text-slate-300">
        <span className="font-semibold text-white">{dataset.label}</span>
        {dataset.structure ? ` · ${dataset.structure}` : ""}
      </p>
      <VariableInspector variable={variables[inspected] ?? null} />

      <div className="space-y-3 border border-white/[0.08] bg-[#0d0e11] p-4">
        <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_minmax(0,1fr)] md:items-end">
          <div className="min-w-0">
            <label
              htmlFor={searchId}
              className="mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-slate-300"
            >
              Search rows
            </label>
            <input
              id={searchId}
              type="search"
              value={search}
              onChange={(event) => {
                setFilterAnnouncement("");
                setSearch(event.target.value);
              }}
              placeholder={`Search ${dataset.name} across all columns`}
              className={FIELD}
            />
          </div>
          <div className="min-w-0">
            <label
              htmlFor={filterColumnId}
              className="mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-slate-300"
            >
              Filter column
            </label>
            <select
              id={filterColumnId}
              value={effectiveFilterColumn}
              onChange={(event) => setFilterColumn(event.target.value)}
              className={FIELD}
            >
              {variables.map((variable) => (
                <option key={variable.name} value={variable.name}>
                  {variable.name}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0">
            <label
              htmlFor={filterValueId}
              className="mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-slate-300"
            >
              Column filter value
            </label>
            <input
              id={filterValueId}
              type="search"
              value={columnFilters[effectiveFilterColumn] ?? ""}
              onChange={(event) => {
                const value = event.target.value;
                setFilterAnnouncement("");
                setColumnFilters((previous) => {
                  const next = { ...previous };
                  if (value.length === 0) delete next[effectiveFilterColumn];
                  else next[effectiveFilterColumn] = value;
                  return next;
                });
              }}
              placeholder={
                effectiveFilterColumn
                  ? `Filter ${effectiveFilterColumn}`
                  : "Filter column"
              }
              className={FIELD}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <p
              role="status"
              className="font-mono text-xs tabular-nums text-slate-300"
            >
              {hasFilters
                ? `${rowCount.toLocaleString("en-US")} of ${dataset.rowCount.toLocaleString("en-US")} rows match`
                : `${dataset.rowCount.toLocaleString("en-US")} rows`}
              {sort ? ` · Sorted by ${sort.column} (${sort.direction})` : ""}
              {filterAnnouncement ? ` · ${filterAnnouncement}` : ""}
            </p>
            {activeFilters.map(([column, value]) => (
              <button
                key={column}
                type="button"
                onClick={() => {
                  setFilterAnnouncement("");
                  setColumnFilters((previous) => {
                    const next = { ...previous };
                    delete next[column];
                    return next;
                  });
                }}
                aria-label={`Remove ${column} filter`}
                className={`inline-flex min-h-8 items-center gap-1.5 border border-amber-500/50 bg-amber-500/10 px-2.5 font-mono text-xs text-amber-200 hover:bg-amber-500/20 ${FOCUS}`}
              >
                <span>
                  {column}: {value}
                </span>
                <span aria-hidden="true">×</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasActiveQuery ? (
              <button
                type="button"
                onClick={clearFilters}
                className={BUTTON_SECONDARY}
              >
                Clear filters
              </button>
            ) : null}
            {onExportCsv ? (
              hasActiveQuery ? (
                <>
                  <button
                    type="button"
                    disabled={exportBusy !== null || rowCount === 0}
                    onClick={() => handleExport("filtered")}
                    className={BUTTON_SECONDARY}
                  >
                    {exportBusy === "filtered"
                      ? "Exporting…"
                      : "Export filtered CSV"}
                  </button>
                  <button
                    type="button"
                    disabled={exportBusy !== null}
                    onClick={() => handleExport("all")}
                    className={BUTTON_SECONDARY}
                  >
                    {exportBusy === "all" ? "Exporting…" : "Export all CSV"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => handleExport("all")}
                  className={BUTTON_SECONDARY}
                >
                  {exportBusy === "all" ? "Exporting…" : "Export CSV"}
                </button>
              )
            ) : null}
          </div>
        </div>
        {exportMessage ? (
          <p role="status" className="text-xs text-slate-300">
            {exportMessage}
          </p>
        ) : null}
      </div>

      {failedPages.size > 0 ? (
        <WorkbenchErrorBanner
          className="mb-0"
          message={
            firstFailedError ??
            `Could not load rows for ${dataset.name}. Select Retry to try again.`
          }
          onRetry={handleRetryFailedPages}
        />
      ) : null}

      <p id={helpId} className="text-xs text-slate-400">
        Arrow keys, Page Up, Page Down, Home and End move between cells. Enter
        or a click traces a record&apos;s lineage, or sorts a column header.
      </p>
      <div
        ref={scrollRef}
        className="min-w-0 max-w-full overflow-auto border border-white/[0.08] bg-[#0d0e11]"
        style={{ height: VIEW_HEIGHT }}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        <table
          ref={gridRef}
          role="grid"
          aria-label={`${dataset.name}: ${dataset.label}`}
          aria-describedby={helpId}
          aria-rowcount={rowCount + 1}
          aria-colcount={variables.length + 1}
          className="border-separate border-spacing-0"
          onKeyDown={onKeyDown}
          onMouseOver={onMouseOver}
          onFocus={() => {}}
        >
          <thead>
            <tr aria-rowindex={1}>
              <th
                scope="col"
                aria-colindex={1}
                data-row={-1}
                data-col={0}
                tabIndex={tabStop(-1, 0)}
                onFocus={() => setActive({ row: -1, col: 0 })}
                className={`${CELL} sticky top-0 z-10 border-b border-white/[0.12] bg-[#181b21] text-slate-400 ${CELL_FOCUS}`}
              >
                Row
              </th>
              {variables.map((variable, index) => {
                const ariaSort =
                  sort?.column === variable.name
                    ? sort.direction === "asc"
                      ? "ascending"
                      : "descending"
                    : "none";
                return (
                  <th
                    key={variable.name}
                    scope="col"
                    aria-colindex={index + 2}
                    aria-sort={ariaSort}
                    data-row={-1}
                    data-col={index + 1}
                    tabIndex={tabStop(-1, index + 1)}
                    title={`${variable.label} (select to sort)`}
                    onFocus={() => {
                      setActive({ row: -1, col: index + 1 });
                      setInspected(index);
                    }}
                    onClick={() => toggleSort(variable.name)}
                    className={`${CELL} sticky top-0 z-10 cursor-pointer select-none border-b border-white/[0.12] bg-[#181b21] text-amber-200 hover:bg-white/[0.06] ${CELL_FOCUS}`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span>{variable.name}</span>
                      {ariaSort !== "none" ? (
                        <span aria-hidden="true" className="text-[10px]">
                          {ariaSort === "ascending" ? "▲" : "▼"}
                        </span>
                      ) : null}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rowCount === 0 ? (
              <tr>
                <td
                  colSpan={variables.length + 1}
                  className="px-4 py-8 text-center text-sm text-slate-300"
                >
                  No rows match the current filters.
                </td>
              </tr>
            ) : null}
            {first > 0 ? (
              <tr aria-hidden="true">
                <td style={{ height: first * ROW_HEIGHT, padding: 0 }} />
              </tr>
            ) : null}
            {rows.map((row) => {
              const pageIndex = Math.floor(row / ROW_PAGE_SIZE);
              const pageFailed = failedPages.has(pageIndex);
              const originalRow = sourceRowAt(row);
              const traced =
                tracedRow !== null &&
                originalRow !== undefined &&
                tracedRow === originalRow;
              return (
                <tr
                  key={row}
                  aria-rowindex={row + 2}
                  aria-selected={traced}
                  className={traced ? SELECTED : "text-slate-100"}
                  style={{ height: ROW_HEIGHT }}
                >
                  <th
                    scope="row"
                    aria-colindex={1}
                    data-row={row}
                    data-col={0}
                    tabIndex={tabStop(row, 0)}
                    onFocus={() => setActive({ row, col: 0 })}
                    onClick={() => traceVisibleRow(row)}
                    className={`${CELL} cursor-pointer border-b border-white/[0.04] font-normal text-slate-400 ${CELL_FOCUS}`}
                  >
                    {originalRow !== undefined ? originalRow + 1 : row + 1}
                  </th>
                  {variables.map((variable, index) => (
                    <td
                      key={variable.name}
                      role="gridcell"
                      aria-colindex={index + 2}
                      data-row={row}
                      data-col={index + 1}
                      tabIndex={tabStop(row, index + 1)}
                      onFocus={() => {
                        setActive({ row, col: index + 1 });
                        setInspected(index);
                      }}
                      onClick={() => traceVisibleRow(row)}
                      className={`${CELL} max-w-[18rem] cursor-pointer truncate border-b border-white/[0.04] hover:bg-white/[0.04] ${pageFailed ? "text-rose-300" : ""} ${CELL_FOCUS}`}
                    >
                      {pageFailed
                        ? index === 0
                          ? "Failed to load"
                          : "—"
                        : display(cellValue(row, index))}
                    </td>
                  ))}
                </tr>
              );
            })}
            {last < rowCount ? (
              <tr aria-hidden="true">
                <td
                  style={{ height: (rowCount - last) * ROW_HEIGHT, padding: 0 }}
                />
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
