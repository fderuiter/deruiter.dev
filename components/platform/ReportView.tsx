"use client";

import {
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { IntentLink } from "@/components/ui/IntentLink";
import { copyToClipboard } from "@/lib/clipboard";
import { downloadFile, sanitizeFilename } from "@/lib/download";
import {
  SYNTHETIC_DATA_NOTICE,
  WORKBENCH_HASH_MAX_LENGTH,
  checkWorkbenchSql,
  encodeWorkbenchPermalink,
  explorationCsv,
  reportTelemetrySlug,
  type ReportData,
  type ReportRow,
} from "@/lib/clinical-platform";
import { ReportChart } from "./ReportChart";
import { REPORT_TIERS, ReportTierBadge } from "./ReportTierBadge";
import { ScrollableRegion } from "@/components/ui/ScrollableRegion";

const STATUS_LABEL = {
  certified: "Certified",
  draft: "Draft",
  deprecated: "Deprecated",
} as const;

const COPY_FEEDBACK_MS = 2_500;

const ACTION_BUTTON_CLASS =
  "inline-flex min-h-11 items-center justify-center border border-white/[0.12] bg-[#13151a] px-3 text-xs font-medium text-slate-100 hover:border-amber-400/60 focus-visible:outline-2 focus-visible:outline-amber-400 active:scale-[0.98]";

type SortDirection = "ascending" | "descending";

type SortTarget =
  | {
      readonly kind: "dimension";
      readonly index: number;
      readonly direction: SortDirection;
    }
  | {
      readonly kind: "metric";
      readonly index: number;
      readonly direction: SortDirection;
    };

type SqlWorkbenchLink =
  | { readonly ok: true; readonly href: string }
  | { readonly ok: false; readonly reason: string };

interface CopyFeedback {
  readonly status: "copied" | "failed";
  readonly message: string;
}

function refreshText(hours: number): string {
  if (hours % 24 !== 0) return `every ${hours} hours`;
  const days = hours / 24;
  return days === 1 ? "daily" : `every ${days} days`;
}

function nextSortTarget(
  current: SortTarget | null,
  kind: SortTarget["kind"],
  index: number
): SortTarget | null {
  if (!current || current.kind !== kind || current.index !== index) {
    return { kind, index, direction: "ascending" };
  }
  if (current.direction === "ascending") {
    return { kind, index, direction: "descending" };
  }
  return null;
}

function compareStrings(
  a: string | undefined,
  b: string | undefined,
  direction: SortDirection
): number {
  const aMissing = a === undefined;
  const bMissing = b === undefined;
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  const order = a.localeCompare(b, "en");
  return direction === "ascending" ? order : -order;
}

function compareNumbers(
  a: number | null,
  b: number | null,
  direction: SortDirection
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const order = a < b ? -1 : a > b ? 1 : 0;
  return direction === "ascending" ? order : -order;
}

function sortReportRows(
  rows: readonly ReportRow[],
  sort: SortTarget | null
): readonly ReportRow[] {
  if (!sort) return rows;
  const copy = [...rows];
  if (sort.kind === "dimension") {
    copy.sort((a, b) =>
      compareStrings(a.labels[sort.index], b.labels[sort.index], sort.direction)
    );
  } else {
    copy.sort((a, b) =>
      compareNumbers(
        a.cells[sort.index]?.value ?? null,
        b.cells[sort.index]?.value ?? null,
        sort.direction
      )
    );
  }
  return copy;
}

function buildWorkbenchSqlLink(sql: string, title: string): SqlWorkbenchLink {
  const findings = checkWorkbenchSql(sql);
  if (findings.length > 0) {
    return {
      ok: false,
      reason:
        "This query cannot be opened in SQL Workbench via a link; use Copy SQL instead.",
    };
  }
  try {
    const encoded = encodeWorkbenchPermalink({ sql, title });
    if (encoded.length > WORKBENCH_HASH_MAX_LENGTH) {
      return {
        ok: false,
        reason:
          "This query exceeds the SQL Workbench URL limit; use Copy SQL instead.",
      };
    }
    return { ok: true, href: `/platform/sql#${encoded}` };
  } catch {
    return {
      ok: false,
      reason:
        "This query cannot be opened in SQL Workbench via a link; use Copy SQL instead.",
    };
  }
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

function ReportViewContent({ report }: { report: ReportData }) {
  const headingId = useId();
  const tableId = useId();
  const [sort, setSort] = useState<SortTarget | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<
    Readonly<Record<string, CopyFeedback>>
  >({});
  const copyTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  useEffect(() => {
    const timers = copyTimers.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const { spec } = report;
  const tier = REPORT_TIERS[spec.tier];

  const sortedRows = useMemo(
    () => sortReportRows(report.rows, sort),
    [report.rows, sort]
  );

  const handleSort = (kind: SortTarget["kind"], index: number) => {
    setSort((prev) => nextSortTarget(prev, kind, index));
  };

  const handleDownloadCsv = () => {
    const csv = explorationCsv({ ...report, rows: sortedRows });
    const filename = `${sanitizeFilename(spec.id, "report")}.csv`;
    downloadFile(csv, filename, { mimeType: "text/csv;charset=utf-8" });
  };

  const handleCopySql = (metricId: string, metricName: string, sql: string) => {
    const existingTimer = copyTimers.current.get(metricId);
    if (existingTimer !== undefined) {
      clearTimeout(existingTimer);
      copyTimers.current.delete(metricId);
    }

    copyToClipboard(sql).then(
      () => {
        setCopyFeedback((prev) => ({
          ...prev,
          [metricId]: {
            status: "copied",
            message: `Copied SQL for ${metricName}.`,
          },
        }));
        const timer = setTimeout(() => {
          setCopyFeedback((prev) => {
            const next = { ...prev };
            delete next[metricId];
            return next;
          });
          copyTimers.current.delete(metricId);
        }, COPY_FEEDBACK_MS);
        copyTimers.current.set(metricId, timer);
      },
      () => {
        setCopyFeedback((prev) => ({
          ...prev,
          [metricId]: {
            status: "failed",
            message: `Could not copy SQL for ${metricName} to clipboard.`,
          },
        }));
      }
    );
  };

  return (
    <article
      aria-labelledby={headingId}
      className="@container min-w-0 border border-white/[0.08] bg-[#0d0e11] p-4 text-[#f4f4f6] sm:p-6"
    >
      <header className="border-b border-white/[0.08] pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2
            id={headingId}
            className="min-w-0 break-words text-xl font-semibold tracking-[-0.02em]"
          >
            {spec.title}
          </h2>
          <ReportTierBadge tier={spec.tier} />
        </div>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">
          {spec.purpose}
        </p>
        <dl className="mt-4 grid gap-x-6 gap-y-2 font-mono text-xs text-slate-400 @md:grid-cols-2 @3xl:grid-cols-3">
          <div className="min-w-0">
            <dt className="inline text-slate-400">Audience: </dt>
            <dd className="inline text-slate-200">{spec.audience}</dd>
          </div>
          <div className="min-w-0">
            <dt className="inline text-slate-400">Owner: </dt>
            <dd className="inline text-slate-200">{spec.owner}</dd>
          </div>
          <div className="min-w-0">
            <dt className="inline text-slate-400">Version: </dt>
            <dd className="inline text-slate-200">{spec.version}</dd>
          </div>
          <div className="min-w-0">
            <dt className="inline text-slate-400">Data as of: </dt>
            <dd className="inline text-slate-200">{report.dataCut}</dd>
          </div>
          <div className="min-w-0">
            <dt className="inline text-slate-400">Refresh: </dt>
            <dd className="inline text-slate-200">
              {refreshText(spec.refreshSlaHours)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="inline text-slate-400">Tier: </dt>
            <dd className="inline text-slate-200">
              {tier.label}.{" "}
              {spec.signOff
                ? `Signed off by the ${spec.signOff.role} on ${spec.signOff.date} for version ${spec.signOff.version}.`
                : tier.meaning}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-amber-300">{SYNTHETIC_DATA_NOTICE}</p>
      </header>

      {spec.visual !== "table" && (
        <section aria-label={`${spec.title} chart`} className="mt-5">
          <ReportChart report={report} />
        </section>
      )}

      <section aria-label={`${spec.title} data section`} className="mt-6">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h3 id={tableId} className="text-sm font-semibold text-slate-200">
            {spec.visual === "table" ? "Data" : "Data table"}
          </h3>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className={ACTION_BUTTON_CLASS}
          >
            Download CSV
          </button>
        </div>
        <ScrollableRegion
          className="mt-2 max-h-[28rem] overflow-auto border border-white/[0.08]"
          role="region"
          aria-label={`${spec.title} data`}
        >
          <table className="w-full border-collapse text-left text-xs">
            <caption className="sr-only">
              {`${spec.title}, data as of ${report.dataCut}`}
            </caption>
            <thead className="sticky top-0 z-10 bg-[#13151a]">
              <tr>
                {report.dimensionLabels.map((label, dimIndex) => {
                  const activeDirection =
                    sort?.kind === "dimension" && sort.index === dimIndex
                      ? sort.direction
                      : null;
                  return (
                    <th
                      key={label}
                      scope="col"
                      aria-sort={activeDirection ?? "none"}
                      className="p-0 align-bottom font-medium text-slate-300"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort("dimension", dimIndex)}
                        className="flex min-h-11 w-full items-center justify-between gap-2 whitespace-nowrap px-3 py-2 text-left font-medium text-slate-300 transition-colors hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-400 active:scale-[0.98]"
                      >
                        <span>{label}</span>
                        <SortIndicator direction={activeDirection} />
                      </button>
                    </th>
                  );
                })}
                {report.columns.map((column, colIndex) => {
                  const activeDirection =
                    sort?.kind === "metric" && sort.index === colIndex
                      ? sort.direction
                      : null;
                  return (
                    <th
                      key={column.metricId}
                      scope="col"
                      aria-sort={activeDirection ?? "none"}
                      className="p-0 text-right align-bottom font-medium text-slate-300"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort("metric", colIndex)}
                        className="flex min-h-11 w-full items-center justify-end gap-2 px-3 py-2 text-right font-medium text-slate-300 transition-colors hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-400 active:scale-[0.98]"
                      >
                        <span className="min-w-0">
                          <span className="block">{column.name}</span>
                          <span className="block font-normal text-slate-400">
                            {column.unit}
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
              {sortedRows.map((row) => (
                <tr key={row.key} className="border-t border-white/[0.06]">
                  {row.labels.map((label, index) =>
                    index === 0 ? (
                      <th
                        key={index}
                        scope="row"
                        className="whitespace-nowrap px-3 py-1.5 font-mono font-normal text-slate-200"
                      >
                        {label}
                      </th>
                    ) : (
                      <td
                        key={index}
                        className="whitespace-nowrap px-3 py-1.5 font-mono text-slate-200"
                      >
                        {label}
                      </td>
                    )
                  )}
                  {row.cells.map((cell, index) => (
                    <td
                      key={report.columns[index].metricId}
                      className={`px-3 py-1.5 text-right font-mono tabular-nums ${
                        cell.value === null
                          ? "text-slate-400"
                          : "text-slate-100"
                      }`}
                    >
                      {cell.text}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableRegion>
      </section>

      <section
        aria-label={`How ${spec.title} numbers are calculated`}
        className="mt-6 space-y-2"
      >
        {report.calculations.map((calc) => {
          const workbenchLink = buildWorkbenchSqlLink(calc.sql, calc.name);
          const feedback = copyFeedback[calc.metricId];
          return (
            <details
              key={calc.metricId}
              className="group border border-white/[0.08] bg-[#13151a]"
            >
              <summary className="cursor-pointer px-3 py-2 text-sm text-slate-200 marker:text-slate-500 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-400">
                How “{calc.name}” is calculated
              </summary>
              <div className="space-y-3 border-t border-white/[0.08] px-3 py-3 text-xs leading-relaxed text-slate-300">
                <p>{calc.description}</p>
                <p>
                  <span className="text-slate-400">Formula: </span>
                  {calc.formula}
                </p>
                <p className="font-mono text-slate-400">
                  {calc.metricId} · version {calc.version} ·{" "}
                  {STATUS_LABEL[calc.status]}
                </p>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopySql(calc.metricId, calc.name, calc.sql)
                    }
                    className={ACTION_BUTTON_CLASS}
                  >
                    Copy SQL
                  </button>
                  {workbenchLink.ok ? (
                    <IntentLink
                      href={workbenchLink.href}
                      className={ACTION_BUTTON_CLASS}
                    >
                      Open in SQL Workbench
                    </IntentLink>
                  ) : (
                    <p className="min-w-0 text-xs text-slate-400">
                      {workbenchLink.reason}
                    </p>
                  )}
                  <p
                    aria-live="polite"
                    aria-atomic="true"
                    className={`min-w-0 text-xs ${
                      feedback?.status === "failed"
                        ? "text-amber-300"
                        : "text-emerald-300"
                    }`}
                  >
                    {feedback?.message ?? ""}
                  </p>
                </div>
                <ScrollableRegion
                  as="pre"
                  className="max-h-72 overflow-auto bg-[#0d0e11] p-3 font-mono text-[11px] leading-snug text-slate-200"
                  aria-label={`DuckDB SQL for ${calc.name}`}
                >
                  <code>{calc.sql}</code>
                </ScrollableRegion>
              </div>
            </details>
          );
        })}
      </section>
    </article>
  );
}

/**
 * One report, drawn from its render model by the shared renderer: the
 * header with tier and ownership, the chart, the data table every chart
 * has, and a "how this number is calculated" panel per metric with its
 * definition, version and SQL. No report computes a number itself; every
 * value comes from the metric registry through `buildReport`.
 *
 * @param report - The built report.
 * @param onView - Called with the report's telemetry slug once each time a
 *   report is shown, so a page can count the view through the telemetry
 *   outbox.
 */
export function ReportView({
  report,
  onView,
}: {
  report: ReportData;
  onView?: (telemetrySlug: string) => void;
}) {
  const { spec } = report;
  // Counted once per report shown, however often the page re-renders.
  const recordView = useEffectEvent((reportId: string) => {
    onView?.(reportTelemetrySlug(reportId));
  });
  useEffect(() => {
    recordView(spec.id);
  }, [spec.id]);

  return <ReportViewContent key={spec.id} report={report} />;
}
