"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { WorkbenchErrorBanner } from "@/components/clinical/WorkbenchErrorBanner";
import { formatWorkbenchError } from "@/components/clinical/workbench-error";
import { clamp } from "@/lib/game-utils";
import type {
  ConformanceReport,
  CoreViewReport,
  DataLayer,
  Finding,
  FindingSeverity,
  RecordedTwin,
} from "@/lib/study-data";
import { CoreFindingsPanel } from "./CoreFindingsPanel";
import { PipelineCancelledError } from "./pipeline-client";
import {
  FINDING_SAMPLE_SIZE,
  type FindingSample,
  type FindingsQuery,
  type FindingsWindow,
} from "./protocol";
import { useRovingGrid } from "./useRovingGrid";
import {
  BUTTON_SECONDARY,
  CELL,
  CELL_FOCUS,
  FIELD,
  FOCUS,
  SELECTED,
  TABLE_SCROLL,
} from "./ui";

interface ConformancePanelProps {
  readonly runId?: number;
  readonly report: ConformanceReport;
  readonly findings: FindingSample;
  readonly loadFindings?: (
    offset: number,
    limit: number,
    query?: FindingsQuery
  ) => Promise<FindingsWindow>;
  readonly onExportFindingsCsv?: (
    scope: "all" | "filtered",
    query?: FindingsQuery
  ) => Promise<void>;
  readonly pageSize?: number;
  readonly onTrace: (layer: DataLayer, dataset: string, row: number) => void;
  /** CDISC CORE's recorded findings for the run, and how they loaded. */
  readonly core: {
    readonly report: CoreViewReport | null;
    readonly loading: boolean;
    readonly failed: boolean;
    readonly onRetry?: () => void;
    readonly defaults: { readonly seed: number; readonly nSubjects: number };
    /** Local rule ids with the CORE rules measured to catch their defect. */
    readonly twins: Readonly<Record<string, RecordedTwin>>;
  };
}

/** How a local rule's CORE twins read in its Source cell. */
function twinText(twin: RecordedTwin | undefined): string | null {
  if (!twin || twin.core.length === 0) return null;
  return twin.coverage === "same-defect"
    ? `CDISC CORE also catches this: ${twin.core.join(", ")}.`
    : `CDISC CORE flags a consequence: ${twin.core.join(", ")}.`;
}

const STATUS_STYLE: Readonly<Record<string, string>> = {
  pass: "border-emerald-500/40 text-emerald-300",
  warning: "border-amber-500/50 text-amber-300",
  error: "border-rose-400/50 text-rose-300",
  failed: "border-rose-400/50 text-rose-300",
};

const STATUS_TEXT: Readonly<Record<string, string>> = {
  pass: "Pass",
  warning: "Warnings",
  failed: "Errors",
};

/** Splits a citation into its text and the address it ends with, if any. */
function citationParts(citation: string): { text: string; href?: string } {
  const match = /^(.*?):?\s*(https:\/\/\S+?)(?:\s+(.*))?$/.exec(citation);
  if (!match) return { text: citation };
  const rest = [match[1], match[3]].filter(Boolean).join(" ");
  return { text: rest || match[2], href: match[2] };
}

function filterFindingsLocal(
  items: readonly Finding[],
  query?: FindingsQuery
): readonly Finding[] {
  if (!query) return items;
  const dataset = query.dataset?.trim() || undefined;
  const ruleId = query.ruleId?.trim() || undefined;
  const severity = query.severity;
  const search = query.search?.trim().toLowerCase() ?? "";
  if (!dataset && !ruleId && !severity && search.length === 0) return items;
  return items.filter((finding) => {
    if (dataset !== undefined && finding.dataset !== dataset) return false;
    if (ruleId !== undefined && finding.ruleId !== ruleId) return false;
    if (severity !== undefined && finding.severity !== severity) return false;
    if (search.length > 0) {
      const haystack = [
        finding.ruleId,
        finding.severity,
        finding.dataset ?? "",
        finding.variable ?? "",
        finding.row === undefined ? "" : String(finding.row + 1),
        finding.message,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
}

/**
 * The conformance stage's report: the gate status, its scope, outcomes by
 * dataset and by rule, and the findings, each of which traces to its record.
 */
export function ConformancePanel({
  runId = 0,
  report,
  findings,
  loadFindings,
  onExportFindingsCsv,
  pageSize = FINDING_SAMPLE_SIZE,
  onTrace,
  core,
}: ConformancePanelProps) {
  const severityId = useId();
  const searchId = useId();
  const requestSeq = useRef(0);

  const [datasetFilter, setDatasetFilter] = useState<string | null>(null);
  const [ruleFilter, setRuleFilter] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<FindingSeverity | "">(
    ""
  );
  const [searchFilter, setSearchFilter] = useState("");
  const [page, setPage] = useState(0);
  const [remoteWindow, setRemoteWindow] = useState<FindingsWindow | null>(null);
  const [loadingPage, setLoadingPage] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [exportBusy, setExportBusy] = useState<"all" | "filtered" | null>(null);
  const [exportMessage, setExportMessage] = useState("");
  const [loadedRunId, setLoadedRunId] = useState(runId);

  if (loadedRunId !== runId) {
    setLoadedRunId(runId);
    setDatasetFilter(null);
    setRuleFilter(null);
    setSeverityFilter("");
    setSearchFilter("");
    setPage(0);
    setRemoteWindow(null);
    setLoadingPage(false);
    setPageError(null);
    setExportBusy(null);
    setExportMessage("");
  }

  const trimmedSearch = searchFilter.trim();
  const hasFilters = Boolean(
    datasetFilter || ruleFilter || severityFilter || trimmedSearch.length > 0
  );

  const query = useMemo<FindingsQuery | undefined>(() => {
    if (!hasFilters) return undefined;
    return {
      ...(datasetFilter ? { dataset: datasetFilter } : {}),
      ...(ruleFilter ? { ruleId: ruleFilter } : {}),
      ...(severityFilter ? { severity: severityFilter } : {}),
      ...(trimmedSearch.length > 0 ? { search: trimmedSearch } : {}),
    };
  }, [datasetFilter, hasFilters, ruleFilter, severityFilter, trimmedSearch]);

  const needsRemote = Boolean(loadFindings && (hasFilters || page > 0));

  useEffect(() => {
    if (!needsRemote || !loadFindings) return;
    const seq = ++requestSeq.current;
    let active = true;
    const offset = page * pageSize;
    loadFindings(offset, pageSize, query).then(
      (result) => {
        if (!active || seq !== requestSeq.current) return;
        setRemoteWindow(result);
        setLoadingPage(false);
        setPageError(null);
      },
      (error: unknown) => {
        if (!active || seq !== requestSeq.current) return;
        setLoadingPage(false);
        if (error instanceof PipelineCancelledError) return;
        setPageError(
          formatWorkbenchError(error, {
            fallback:
              "Could not load conformance findings. Select Retry to try again.",
          })
        );
      }
    );
    return () => {
      active = false;
    };
  }, [loadFindings, needsRemote, page, pageSize, query, retryNonce]);

  const localFiltered = useMemo(
    () => (needsRemote ? null : filterFindingsLocal(findings.items, query)),
    [findings.items, needsRemote, query]
  );

  const displayedItems = needsRemote
    ? (remoteWindow?.items ?? [])
    : (localFiltered ?? []).slice(page * pageSize, (page + 1) * pageSize);

  const totalFindings = needsRemote
    ? (remoteWindow?.total ?? findings.total)
    : findings.total;

  const totalMatching = needsRemote
    ? (remoteWindow?.totalMatching ?? (hasFilters ? 0 : findings.total))
    : hasFilters
      ? (localFiltered?.length ?? 0)
      : findings.total;

  const totalPages = Math.max(1, Math.ceil(totalMatching / pageSize));
  const offset = page * pageSize;

  const columns = ["Rule", "Severity", "Dataset", "Variable", "Row", "Message"];
  const findingGrid = useRovingGrid({
    rowCount: displayedItems.length + 1,
    colCount: columns.length,
  });

  const beginRemoteLoad = () => {
    if (loadFindings) {
      setLoadingPage(true);
      setPageError(null);
    }
  };

  const toggleDataset = (dataset: string) => {
    const next = datasetFilter === dataset ? null : dataset;
    setDatasetFilter(next);
    setPage(0);
    if (next || ruleFilter || severityFilter || trimmedSearch.length > 0) {
      beginRemoteLoad();
    } else {
      setRemoteWindow(null);
      setLoadingPage(false);
      setPageError(null);
    }
  };

  const toggleRule = (ruleId: string, dataset: string) => {
    const same = ruleFilter === ruleId && datasetFilter === dataset;
    const nextRule = same ? null : ruleId;
    const nextDataset = same ? null : dataset;
    setRuleFilter(nextRule);
    setDatasetFilter(nextDataset);
    setPage(0);
    if (nextRule || nextDataset || severityFilter || trimmedSearch.length > 0) {
      beginRemoteLoad();
    } else {
      setRemoteWindow(null);
      setLoadingPage(false);
      setPageError(null);
    }
  };

  const clearFilters = () => {
    setDatasetFilter(null);
    setRuleFilter(null);
    setSeverityFilter("");
    setSearchFilter("");
    setPage(0);
    setRemoteWindow(null);
    setLoadingPage(false);
    setPageError(null);
  };

  const goToPage = (nextPage: number) => {
    const clamped = clamp(nextPage, 0, totalPages - 1);
    setPage(clamped);
    if (loadFindings && (clamped > 0 || hasFilters)) {
      setLoadingPage(true);
      setPageError(null);
    } else if (clamped === 0 && !hasFilters) {
      setRemoteWindow(null);
      setLoadingPage(false);
      setPageError(null);
    }
  };

  const handleExport = (scope: "all" | "filtered") => {
    if (!onExportFindingsCsv || exportBusy !== null) return;
    setExportBusy(scope);
    setExportMessage("Building CSV…");
    onExportFindingsCsv(scope, scope === "filtered" ? query : undefined)
      .then(() => {
        setExportBusy(null);
        setExportMessage(
          scope === "filtered" && hasFilters
            ? `Exported ${totalMatching.toLocaleString("en-US")} filtered findings as CSV.`
            : `Exported ${totalFindings.toLocaleString("en-US")} findings as CSV.`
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
            fallback: "The findings CSV export could not be completed.",
          })
        );
      });
  };

  const findingsSummaryText = (() => {
    if (totalFindings === 0) return "The run raised no findings.";
    if (loadingPage && displayedItems.length === 0) {
      return "Loading findings…";
    }
    if (hasFilters) {
      if (totalMatching === 0) return "No findings match the current filters.";
      if (totalMatching > displayedItems.length) {
        return `Showing ${(offset + 1).toLocaleString("en-US")} to ${(offset + displayedItems.length).toLocaleString("en-US")} of ${totalMatching.toLocaleString("en-US")} matching findings (from ${totalFindings.toLocaleString("en-US")} total). Select one to trace its record.`;
      }
      return `${totalMatching.toLocaleString("en-US")} of ${totalFindings.toLocaleString("en-US")} findings match. Select one to trace its record.`;
    }
    if (offset > 0) {
      return `Showing ${(offset + 1).toLocaleString("en-US")} to ${(offset + displayedItems.length).toLocaleString("en-US")} of ${totalMatching.toLocaleString("en-US")} findings. Select one to trace its record.`;
    }
    if (totalMatching > displayedItems.length) {
      return `Showing the first ${displayedItems.length.toLocaleString("en-US")} of ${totalMatching.toLocaleString("en-US")} findings. Select one to trace its record.`;
    }
    return `${totalMatching.toLocaleString("en-US")} findings. Select one to trace its record.`;
  })();

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <span
          className={`border px-3 py-2 font-mono text-xs uppercase ${STATUS_STYLE[report.status]}`}
        >
          {STATUS_TEXT[report.status] ?? report.status}
        </span>
        <span className="font-mono text-xs text-slate-300">
          Rules {report.rulesVersion} · Terminology {report.terminologyVersion}
        </span>
      </div>
      <p className="max-w-3xl border-l-2 border-amber-500 pl-4 text-sm leading-relaxed text-slate-200">
        {report.scopeNotice} This stage is a demonstration, not a validator of
        record.{" "}
        <a
          href={report.coreUrl}
          className="text-amber-300 underline underline-offset-4 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
        >
          About CDISC CORE
        </a>
      </p>

      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <div className={TABLE_SCROLL}>
          <table className="w-full border-collapse">
            <caption className="px-3 pb-2 pt-3 text-left text-sm font-semibold text-white">
              Rule outcomes by dataset
            </caption>
            <thead>
              <tr className="border-y border-white/[0.12] text-slate-300">
                {["Dataset", "Pass", "Warning", "Error"].map((heading) => (
                  <th key={heading} scope="col" className={`${CELL} font-sans`}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-slate-100">
              {report.domains
                .filter(
                  (domain) => domain.pass + domain.warning + domain.error > 0
                )
                .map((domain) => {
                  const selected = datasetFilter === domain.dataset;
                  return (
                    <tr
                      key={domain.dataset}
                      className={`border-b border-white/[0.04] ${selected ? SELECTED : ""}`}
                    >
                      <th scope="row" className={`${CELL} font-semibold`}>
                        <button
                          type="button"
                          aria-pressed={selected}
                          onClick={() => toggleDataset(domain.dataset)}
                          className={`inline-flex min-h-8 items-center underline decoration-white/25 underline-offset-4 hover:text-amber-200 ${FOCUS}`}
                        >
                          {domain.dataset}
                        </button>
                      </th>
                      <td className={CELL}>{domain.pass}</td>
                      <td
                        className={`${CELL} ${domain.warning ? "text-amber-300" : ""}`}
                      >
                        {domain.warning}
                      </td>
                      <td
                        className={`${CELL} ${domain.error ? "text-rose-300" : ""}`}
                      >
                        {domain.error}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>

        <div className={TABLE_SCROLL}>
          <table className="w-full border-collapse">
            <caption className="px-3 pb-2 pt-3 text-left text-sm font-semibold text-white">
              Rules checked
            </caption>
            <thead>
              <tr className="border-y border-white/[0.12] text-slate-300">
                {["Rule", "Dataset", "Status", "Findings", "Source"].map(
                  (heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className={`${CELL} font-sans`}
                    >
                      {heading}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody className="text-slate-100">
              {report.ruleResults.map((result) => {
                const citation = citationParts(result.citation);
                const twin = twinText(core.twins[result.ruleId]);
                const selected =
                  ruleFilter === result.ruleId &&
                  datasetFilter === result.dataset;
                return (
                  <tr
                    key={`${result.ruleId}-${result.dataset}`}
                    className={`border-b border-white/[0.04] ${selected ? SELECTED : ""}`}
                  >
                    <th scope="row" className={`${CELL} font-semibold`}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        aria-label={`Filter findings by rule ${result.ruleId} on ${result.dataset}`}
                        onClick={() =>
                          toggleRule(result.ruleId, result.dataset)
                        }
                        className={`inline-flex min-h-8 items-center underline decoration-white/25 underline-offset-4 hover:text-amber-200 ${FOCUS}`}
                      >
                        {result.ruleId}
                      </button>
                    </th>
                    <td className={CELL}>{result.dataset}</td>
                    <td
                      className={`${CELL} ${STATUS_STYLE[result.status]?.split(" ")[1] ?? ""}`}
                    >
                      {result.status}
                    </td>
                    <td className={CELL}>{result.findingCount}</td>
                    <td className="min-w-[16rem] px-3 py-2 text-xs text-slate-300">
                      {citation.href ? (
                        <a
                          href={citation.href}
                          className="break-words underline decoration-zinc-600 underline-offset-4 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                        >
                          {citation.text}
                        </a>
                      ) : (
                        citation.text
                      )}
                      {twin ? (
                        <span className="mt-1 block break-words text-slate-400">
                          {twin}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="min-w-0 space-y-3">
        <h3 className="text-lg font-semibold tracking-[-0.035em] text-white">
          Findings
        </h3>

        {totalFindings > 0 ? (
          <div className="space-y-3 border border-white/[0.08] bg-[#0d0e11] p-4">
            <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] md:items-end">
              <div className="min-w-0">
                <label
                  htmlFor={severityId}
                  className="mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-slate-300"
                >
                  Severity
                </label>
                <select
                  id={severityId}
                  value={severityFilter}
                  onChange={(event) => {
                    const value = event.target.value as FindingSeverity | "";
                    setSeverityFilter(value);
                    setPage(0);
                    if (
                      value ||
                      datasetFilter ||
                      ruleFilter ||
                      trimmedSearch.length > 0
                    ) {
                      beginRemoteLoad();
                    } else {
                      setRemoteWindow(null);
                      setLoadingPage(false);
                      setPageError(null);
                    }
                  }}
                  className={FIELD}
                >
                  <option value="">All severities</option>
                  <option value="error">Error</option>
                  <option value="warning">Warning</option>
                  <option value="notice">Notice</option>
                </select>
              </div>
              <div className="min-w-0">
                <label
                  htmlFor={searchId}
                  className="mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-slate-300"
                >
                  Search findings
                </label>
                <input
                  id={searchId}
                  type="search"
                  value={searchFilter}
                  onChange={(event) => {
                    const value = event.target.value;
                    setSearchFilter(value);
                    setPage(0);
                    if (
                      value.trim().length > 0 ||
                      datasetFilter ||
                      ruleFilter ||
                      severityFilter
                    ) {
                      beginRemoteLoad();
                    } else {
                      setRemoteWindow(null);
                      setLoadingPage(false);
                      setPageError(null);
                    }
                  }}
                  placeholder="Search rule, variable, or message"
                  className={FIELD}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {hasFilters ? (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className={BUTTON_SECONDARY}
                  >
                    Clear filters
                  </button>
                ) : null}
                {onExportFindingsCsv ? (
                  hasFilters ? (
                    <>
                      <button
                        type="button"
                        disabled={exportBusy !== null || totalMatching === 0}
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

            {hasFilters ? (
              <div className="flex flex-wrap items-center gap-2">
                {datasetFilter ? (
                  <button
                    type="button"
                    onClick={() => toggleDataset(datasetFilter)}
                    aria-label={`Remove dataset ${datasetFilter} filter`}
                    className={`inline-flex min-h-8 items-center gap-1.5 border border-amber-500/50 bg-amber-500/10 px-2.5 font-mono text-xs text-amber-200 hover:bg-amber-500/20 ${FOCUS}`}
                  >
                    <span>Dataset: {datasetFilter}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ) : null}
                {ruleFilter ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRuleFilter(null);
                      setPage(0);
                      if (
                        datasetFilter ||
                        severityFilter ||
                        trimmedSearch.length > 0
                      ) {
                        beginRemoteLoad();
                      } else {
                        setRemoteWindow(null);
                        setLoadingPage(false);
                        setPageError(null);
                      }
                    }}
                    aria-label={`Remove rule ${ruleFilter} filter`}
                    className={`inline-flex min-h-8 items-center gap-1.5 border border-amber-500/50 bg-amber-500/10 px-2.5 font-mono text-xs text-amber-200 hover:bg-amber-500/20 ${FOCUS}`}
                  >
                    <span>Rule: {ruleFilter}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ) : null}
                {severityFilter ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSeverityFilter("");
                      setPage(0);
                      if (
                        datasetFilter ||
                        ruleFilter ||
                        trimmedSearch.length > 0
                      ) {
                        beginRemoteLoad();
                      } else {
                        setRemoteWindow(null);
                        setLoadingPage(false);
                        setPageError(null);
                      }
                    }}
                    aria-label={`Remove severity ${severityFilter} filter`}
                    className={`inline-flex min-h-8 items-center gap-1.5 border border-amber-500/50 bg-amber-500/10 px-2.5 font-mono text-xs text-amber-200 hover:bg-amber-500/20 ${FOCUS}`}
                  >
                    <span>Severity: {severityFilter}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ) : null}
                {trimmedSearch ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchFilter("");
                      setPage(0);
                      if (datasetFilter || ruleFilter || severityFilter) {
                        beginRemoteLoad();
                      } else {
                        setRemoteWindow(null);
                        setLoadingPage(false);
                        setPageError(null);
                      }
                    }}
                    aria-label="Remove search filter"
                    className={`inline-flex min-h-8 items-center gap-1.5 border border-amber-500/50 bg-amber-500/10 px-2.5 font-mono text-xs text-amber-200 hover:bg-amber-500/20 ${FOCUS}`}
                  >
                    <span>Search: {trimmedSearch}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {exportMessage ? (
              <p role="status" className="text-xs text-slate-300">
                {exportMessage}
              </p>
            ) : null}
          </div>
        ) : null}

        {pageError ? (
          <WorkbenchErrorBanner
            className="mb-0"
            message={pageError}
            onRetry={() => {
              setPageError(null);
              setLoadingPage(true);
              setRetryNonce((value) => value + 1);
            }}
          />
        ) : null}

        <p className="text-sm text-slate-300" role="status">
          {findingsSummaryText}
        </p>

        {displayedItems.length > 0 ? (
          <div className={`${TABLE_SCROLL} max-h-[28rem]`}>
            <table
              role="grid"
              aria-label="Conformance findings"
              className="w-full border-collapse"
              onKeyDown={findingGrid.onKeyDown}
            >
              <thead>
                <tr className="border-y border-white/[0.12] text-slate-300">
                  {columns.map((heading, index) => (
                    <th
                      key={heading}
                      scope="col"
                      {...findingGrid.cellProps(0, index)}
                      className={`${CELL} sticky top-0 bg-[#181b21] font-sans ${CELL_FOCUS}`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="text-slate-100">
                {displayedItems.map((finding, index) => {
                  const { dataset, row } = finding;
                  const traceable = dataset !== undefined && row !== undefined;
                  const trace = traceable
                    ? () => onTrace(finding.layer, dataset, row)
                    : undefined;
                  const values = [
                    finding.ruleId,
                    finding.severity,
                    finding.dataset ?? "",
                    finding.variable ?? "",
                    finding.row === undefined ? "" : String(finding.row + 1),
                    finding.message,
                  ];
                  return (
                    <tr
                      key={`${finding.ruleId}-${finding.dataset}-${finding.row}-${offset + index}`}
                      className="border-b border-white/[0.04]"
                    >
                      {values.map((value, col) => (
                        <td
                          key={columns[col]}
                          role="gridcell"
                          {...findingGrid.cellProps(index + 1, col)}
                          onClick={trace}
                          className={`${col === 5 ? "min-w-[18rem] whitespace-normal px-3 py-2 text-xs" : CELL} ${traceable ? "cursor-pointer hover:bg-white/[0.04]" : ""} ${col === 1 && finding.severity !== "notice" ? "text-amber-300" : ""} ${CELL_FOCUS}`}
                        >
                          {value}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {loadFindings && totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-mono text-xs tabular-nums text-slate-300">
              Page {(page + 1).toLocaleString("en-US")} of{" "}
              {totalPages.toLocaleString("en-US")}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page === 0 || loadingPage}
                onClick={() => goToPage(page - 1)}
                className={BUTTON_SECONDARY}
              >
                Previous page
              </button>
              <button
                type="button"
                disabled={page + 1 >= totalPages || loadingPage}
                onClick={() => goToPage(page + 1)}
                className={BUTTON_SECONDARY}
              >
                Next page
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <CoreFindingsPanel
        report={core.report}
        loading={core.loading}
        failed={core.failed}
        onRetry={core.onRetry}
        defaults={core.defaults}
      />
    </div>
  );
}
