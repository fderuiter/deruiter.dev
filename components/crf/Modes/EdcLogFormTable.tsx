"use client";

import React from "react";
import { CRFField, CRFForm, EDCQuery, StudyProtocol } from "@/lib/crf/types";
import { buildSimulationCellKey } from "@/lib/crf/edc-simulator";
import {
  IconCheck,
  IconClock,
  IconEdit,
  IconPlus,
  IconShieldCheck,
  IconTrash,
} from "@tabler/icons-react";

interface EdcLogFormTableProps {
  form: CRFForm;
  study: StudyProtocol;
  subjectId: string;
  visitId: string;
  rowKeys: string[];
  activeRowKey: string;
  formValues: Record<string, string | number | boolean | null>;
  sdvMap: Record<
    string,
    { verified: boolean; verifiedBy?: string; verifiedAt?: string }
  >;
  queries: EDCQuery[];
  canEdit: boolean;
  onSelectRow: (repeatKey: string) => void;
  onAddRow: () => void;
  onRetireRow: (repeatKey: string) => void;
}

function formatSummaryCellValue(
  field: CRFField,
  rawVal: string | number | boolean | null | undefined,
  study: StudyProtocol
): string {
  if (rawVal === undefined || rawVal === null || rawVal === "") {
    return "—";
  }
  if (typeof rawVal === "boolean") {
    return rawVal ? "Yes" : "No";
  }
  const str = String(rawVal);
  const options =
    field.customOptions ||
    study.codelists.find((cl) => cl.id === field.codelistId)?.options;
  if (options && options.length > 0) {
    const matched = options.find((opt) => opt.code === str);
    if (matched) {
      return `${matched.label} (${matched.code})`;
    }
  }
  return field.unit ? `${str} ${field.unit}` : str;
}

export const EdcLogFormTable: React.FC<EdcLogFormTableProps> = ({
  form,
  study,
  subjectId,
  visitId,
  rowKeys,
  activeRowKey,
  formValues,
  sdvMap,
  queries,
  canEdit,
  onSelectRow,
  onAddRow,
  onRetireRow,
}) => {
  const scalarFields = React.useMemo(
    () =>
      form.sections
        .flatMap((sec) => sec.fields)
        .filter(
          (f) => f.dataType !== "repeating_table" && f.dataType !== "signature"
        ),
    [form.sections]
  );

  const summaryColumns = React.useMemo(
    () => scalarFields.slice(0, 4),
    [scalarFields]
  );

  const rowStatuses = React.useMemo(() => {
    return rowKeys.map((rowKey) => {
      let populatedCount = 0;
      let sdvCount = 0;
      for (const fld of scalarFields) {
        const cellKey = buildSimulationCellKey(
          subjectId,
          visitId,
          fld.id,
          rowKey,
          "1"
        );
        const val = formValues[cellKey];
        if (val !== undefined && val !== null && val !== "") {
          populatedCount += 1;
          if (sdvMap[cellKey]?.verified) {
            sdvCount += 1;
          }
        }
      }
      const openQueryCount = queries.filter(
        (q) => q.status === "Open" && (q.formRepeatKey || "1") === rowKey
      ).length;
      const status: "verified" | "pending" | "empty" =
        populatedCount === 0
          ? "empty"
          : sdvCount === populatedCount
            ? "verified"
            : "pending";
      return { rowKey, populatedCount, sdvCount, openQueryCount, status };
    });
  }, [rowKeys, scalarFields, subjectId, visitId, formValues, sdvMap, queries]);

  const verifiedRowCount = rowStatuses.filter(
    (r) => r.status === "verified"
  ).length;
  const pendingRowCount = rowStatuses.filter(
    (r) => r.status === "pending"
  ).length;

  return (
    <div data-testid={`edc-log-form-table-${form.id}`} className="space-y-3">
      {/* Log Form Summary Card */}
      <div className="rounded-xl border studio-border-default studio-surface-card overflow-hidden">
        <div className="p-3 sm:p-4 border-b studio-border-default flex flex-wrap items-center justify-between gap-3 studio-surface-subtle">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold studio-accent-cyan border uppercase">
                LOG FORM
              </span>
              <h3 className="text-xs sm:text-sm font-bold studio-fg-primary font-mono">
                Continuous Log Lines (FormRepeatKey)
              </h3>
            </div>
            <p className="text-[11px] studio-fg-muted font-sans">
              Each log row is addressed by its own{" "}
              <code className="font-mono studio-fg-secondary">
                FormRepeatKey
              </code>{" "}
              so new events never overwrite prior entries.
            </p>
          </div>

          <button
            type="button"
            disabled={!canEdit}
            onClick={onAddRow}
            data-testid="edc-add-log-line-btn"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-12 rounded-xl font-mono text-xs font-bold studio-btn-cyan transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <IconPlus className="w-4 h-4" />
            <span>Add Log Line</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="studio-surface-subtle border-b studio-border-default text-[10px] font-mono uppercase studio-fg-muted">
                <th scope="col" className="py-2.5 px-3 w-14 text-center">
                  #
                </th>
                {summaryColumns.map((col) => (
                  <th key={col.id} scope="col" className="py-2.5 px-3">
                    <div className="font-sans font-semibold text-xs normal-case studio-fg-primary">
                      {col.label}
                    </div>
                    <div className="text-[10px] font-mono studio-fg-cyan">
                      {col.variableName}
                    </div>
                  </th>
                ))}
                <th scope="col" className="py-2.5 px-3 whitespace-nowrap">
                  SDV Status
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y studio-divide-default">
              {rowStatuses.map((rowMeta) => {
                const isSelected = rowMeta.rowKey === activeRowKey;
                return (
                  <tr
                    key={rowMeta.rowKey}
                    data-testid={`edc-log-row-${rowMeta.rowKey}`}
                    onClick={() => onSelectRow(rowMeta.rowKey)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? "studio-bg-cyan" : "studio-hover-subtle"
                    }`}
                  >
                    <td className="py-2 px-3 text-center font-mono font-bold studio-fg-cyan">
                      #{rowMeta.rowKey}
                    </td>
                    {summaryColumns.map((col) => {
                      const cellKey = buildSimulationCellKey(
                        subjectId,
                        visitId,
                        col.id,
                        rowMeta.rowKey,
                        "1"
                      );
                      return (
                        <td
                          key={cellKey}
                          className="py-2 px-3 studio-fg-primary font-sans max-w-[200px] truncate"
                        >
                          {formatSummaryCellValue(
                            col,
                            formValues[cellKey],
                            study
                          )}
                        </td>
                      );
                    })}
                    <td className="py-2 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {rowMeta.status === "verified" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold studio-accent-emerald border">
                            <IconShieldCheck className="w-3 h-3" />
                            <span>Verified</span>
                          </span>
                        ) : rowMeta.status === "pending" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold studio-accent-amber border">
                            <IconClock className="w-3 h-3" />
                            <span>Pending</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono studio-surface-subtle studio-fg-muted border studio-border-default">
                            <span>New Row</span>
                          </span>
                        )}
                        {rowMeta.openQueryCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold studio-accent-red border">
                            {rowMeta.openQueryCount}Q
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className="py-1.5 px-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          aria-label={`${isSelected ? "Active" : "Edit"} — select log line ${rowMeta.rowKey}`}
                          onClick={() => onSelectRow(rowMeta.rowKey)}
                          className={`inline-flex items-center justify-center gap-1 px-3 min-h-12 rounded-lg font-mono text-[11px] border transition-colors ${
                            isSelected
                              ? "studio-btn-cyan font-bold"
                              : "studio-surface-subtle studio-hover-surface studio-fg-secondary studio-border-default"
                          }`}
                        >
                          {isSelected ? (
                            <IconCheck className="w-3.5 h-3.5" />
                          ) : (
                            <IconEdit className="w-3.5 h-3.5" />
                          )}
                          <span>{isSelected ? "Active" : "Edit"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!canEdit || rowKeys.length <= 1}
                          aria-label={`Retire log line ${rowMeta.rowKey}`}
                          onClick={() => onRetireRow(rowMeta.rowKey)}
                          className="inline-flex items-center justify-center min-h-12 min-w-12 rounded-lg studio-surface-subtle studio-hover-surface studio-fg-muted studio-hover-fg-red border studio-border-default disabled:opacity-30 transition-colors"
                        >
                          <IconTrash className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-3.5 py-2 border-t studio-border-default studio-surface-subtle flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono studio-fg-muted">
          <span>
            Showing {rowKeys.length} Log{" "}
            {rowKeys.length === 1 ? "Record" : "Records"} • {verifiedRowCount}{" "}
            Source-Verified • {pendingRowCount} Verification Required
          </span>
          <span className="studio-fg-cyan font-bold">
            Active FormRepeatKey: #{activeRowKey}
          </span>
        </div>
      </div>

      {/* Selected Row Detail Banner */}
      <div className="px-3.5 py-2.5 rounded-xl studio-surface-card border studio-border-cyan flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-mono font-bold studio-fg-primary">
          Selected Log Line #{activeRowKey} — Detail &amp; Attributes
        </div>
        <div className="flex items-center gap-1.5 text-[10px] font-mono">
          <span className="px-2 py-0.5 rounded studio-accent-cyan border font-bold">
            FORMREPEATKEY: {activeRowKey}
          </span>
        </div>
      </div>
    </div>
  );
};
