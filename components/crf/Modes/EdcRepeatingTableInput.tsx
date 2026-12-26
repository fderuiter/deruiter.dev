"use client";

import React from "react";
import { CRFField, EdcUserRole, StudyProtocol } from "@/lib/crf/types";
import {
  DEFAULT_REPEAT_KEY,
  buildSimulationCellKey,
} from "@/lib/crf/edc-simulator";
import {
  IconAlertTriangle,
  IconPlus,
  IconShieldCheck,
  IconTable,
  IconTrash,
} from "@tabler/icons-react";

interface EdcRepeatingTableInputProps {
  field: CRFField;
  study: StudyProtocol;
  subjectId: string;
  visitId: string;
  formRepeatKey: string;
  rowKeys: string[];
  formValues: Record<string, string | number | boolean | null>;
  sdvMap: Record<string, { verified: boolean }>;
  validationErrors: Record<string, string>;
  currentRole: EdcUserRole;
  canEdit: boolean;
  canToggleSdv: boolean;
  onCellChange: (
    col: CRFField,
    rowRepeatKey: string,
    value: string | number | boolean | null
  ) => void;
  onToggleCellSdv: (col: CRFField, rowRepeatKey: string) => void;
  onAddRow: () => void;
  onRetireRow: (rowRepeatKey: string) => void;
}

export const EdcRepeatingTableInput: React.FC<EdcRepeatingTableInputProps> = ({
  field,
  study,
  subjectId,
  visitId,
  formRepeatKey,
  rowKeys,
  formValues,
  sdvMap,
  validationErrors,
  currentRole,
  canEdit,
  canToggleSdv,
  onCellChange,
  onToggleCellSdv,
  onAddRow,
  onRetireRow,
}) => {
  const columns = field.repeatingColumns || [];

  if (columns.length === 0) {
    return (
      <div className="p-3 rounded-lg studio-surface-card border studio-border-default text-xs font-mono studio-fg-muted">
        No columns configured for this repeating table.
      </div>
    );
  }

  return (
    <div
      data-testid={`edc-repeating-table-${field.id}`}
      className="rounded-xl border studio-border-default studio-surface-card overflow-hidden space-y-0"
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="studio-surface-subtle border-b studio-border-default">
              <th
                scope="col"
                className="py-2 px-2.5 w-10 text-center font-mono text-[10px] studio-fg-muted border-r studio-border-default"
              >
                #
              </th>
              {columns.map((col) => (
                <th
                  key={col.id}
                  scope="col"
                  className="py-2 px-2.5 border-r studio-border-default min-w-[130px]"
                >
                  <div className="font-semibold studio-fg-primary text-xs leading-tight">
                    {col.label}
                    {col.required && (
                      <span className="studio-fg-red ml-0.5">*</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 mt-0.5 text-[10px] font-mono studio-fg-cyan">
                    <span>{col.variableName}</span>
                    {col.unit && (
                      <span className="studio-fg-muted">({col.unit})</span>
                    )}
                  </div>
                </th>
              ))}
              <th
                scope="col"
                className="py-2 px-2 w-14 text-center font-mono text-[10px] studio-fg-muted"
              >
                Row
              </th>
            </tr>
          </thead>
          <tbody className="divide-y studio-divide-default">
            {rowKeys.map((rowKey) => (
              <tr key={rowKey} className="studio-hover-subtle">
                <td className="py-2 px-2.5 text-center font-mono text-xs font-bold studio-fg-cyan border-r studio-border-default">
                  {rowKey}
                </td>
                {columns.map((col) => {
                  const cellKey = buildSimulationCellKey(
                    subjectId,
                    visitId,
                    col.id,
                    formRepeatKey,
                    rowKey
                  );
                  const currentVal = formValues[cellKey];
                  const isSdv = sdvMap[cellKey]?.verified || false;
                  const cellError =
                    validationErrors[cellKey] ||
                    (formRepeatKey === DEFAULT_REPEAT_KEY &&
                    rowKey === DEFAULT_REPEAT_KEY
                      ? validationErrors[col.id]
                      : undefined);
                  const options =
                    col.customOptions ||
                    study.codelists.find((cl) => cl.id === col.codelistId)
                      ?.options ||
                    [];
                  const testId = `edc-table-cell-${field.id}-${col.variableName.toLowerCase()}-row-${rowKey}`;

                  return (
                    <td
                      key={cellKey}
                      className="py-2 px-2.5 border-r studio-border-default align-top space-y-1"
                    >
                      {col.dataType === "calculated" ? (
                        <div
                          data-testid={testId}
                          className="px-2 py-1.5 min-h-[36px] rounded studio-bg-cyan border studio-border-cyan font-mono text-xs studio-fg-cyan font-bold flex items-center justify-between"
                        >
                          <span>
                            {currentVal !== undefined && currentVal !== null
                              ? String(currentVal)
                              : "—"}
                          </span>
                          {col.unit && (
                            <span className="text-[10px] studio-fg-muted">
                              {col.unit}
                            </span>
                          )}
                        </div>
                      ) : col.dataType === "single_select" ||
                        col.dataType === "radio" ? (
                        <select
                          aria-label={`${col.label} row ${rowKey}`}
                          data-testid={testId}
                          value={String(currentVal ?? "")}
                          disabled={!canEdit || !!col.readOnly}
                          onChange={(e) =>
                            onCellChange(
                              col,
                              rowKey,
                              e.target.value === "" ? null : e.target.value
                            )
                          }
                          className="w-full px-2 py-1.5 min-h-[36px] text-xs studio-surface-subtle border studio-border-strong rounded-lg studio-fg-primary focus:outline-none disabled:opacity-50"
                        >
                          <option value="">-- Select --</option>
                          {options.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.label} ({opt.code})
                            </option>
                          ))}
                        </select>
                      ) : col.dataType === "checkbox" ? (
                        <label className="inline-flex items-center gap-2 min-h-12 cursor-pointer">
                          <input
                            type="checkbox"
                            aria-label={`${col.label} row ${rowKey}`}
                            data-testid={testId}
                            checked={Boolean(currentVal)}
                            disabled={!canEdit || !!col.readOnly}
                            onChange={(e) =>
                              onCellChange(col, rowKey, e.target.checked)
                            }
                            className="rounded studio-border-strong studio-surface-card studio-fg-cyan"
                          />
                          <span className="text-xs studio-fg-secondary">
                            {currentVal ? "Checked" : "Unchecked"}
                          </span>
                        </label>
                      ) : col.dataType === "number" ||
                        col.dataType === "integer" ? (
                        <input
                          type="number"
                          step={col.dataType === "integer" ? 1 : "any"}
                          min={col.minValue}
                          max={col.maxValue}
                          aria-label={`${col.label} row ${rowKey}`}
                          data-testid={testId}
                          value={
                            currentVal !== undefined && currentVal !== null
                              ? String(currentVal)
                              : ""
                          }
                          disabled={!canEdit || !!col.readOnly}
                          onChange={(e) =>
                            onCellChange(
                              col,
                              rowKey,
                              e.target.value === ""
                                ? null
                                : parseFloat(e.target.value)
                            )
                          }
                          placeholder={col.placeholder || "0"}
                          className="w-full px-2 py-1.5 min-h-[36px] text-xs font-mono studio-surface-subtle border studio-border-strong rounded-lg studio-fg-primary focus:outline-none disabled:opacity-50"
                        />
                      ) : (
                        <input
                          type="text"
                          aria-label={`${col.label} row ${rowKey}`}
                          data-testid={testId}
                          value={String(currentVal ?? "")}
                          disabled={!canEdit || !!col.readOnly}
                          onChange={(e) =>
                            onCellChange(col, rowKey, e.target.value)
                          }
                          placeholder={
                            col.placeholder ||
                            (col.dataType === "date" ||
                            col.dataType === "partial_date" ||
                            col.dataType === "precision_date"
                              ? "YYYY-MM-DD"
                              : "Enter value...")
                          }
                          className="w-full px-2 py-1.5 min-h-[36px] text-xs studio-surface-subtle border studio-border-strong rounded-lg studio-fg-primary focus:outline-none disabled:opacity-50"
                        />
                      )}

                      {currentRole === "CRA Monitor" && (
                        <button
                          type="button"
                          disabled={!canToggleSdv}
                          onClick={() => onToggleCellSdv(col, rowKey)}
                          className={`inline-flex items-center justify-center gap-1 px-2 min-h-12 rounded-lg text-[10px] font-mono border transition-colors ${
                            isSdv
                              ? "studio-accent-emerald-strong"
                              : "studio-surface-subtle studio-fg-muted studio-border-default"
                          }`}
                        >
                          <IconShieldCheck className="w-3 h-3" />
                          <span>{isSdv ? "SDV Done" : "SDV Verify"}</span>
                        </button>
                      )}

                      {cellError && (
                        <p
                          role="alert"
                          className="text-[10px] studio-fg-red font-mono flex items-center gap-1"
                        >
                          <IconAlertTriangle className="w-3 h-3 shrink-0" />
                          <span>{cellError}</span>
                        </p>
                      )}
                    </td>
                  );
                })}
                <td className="py-1.5 px-1.5 text-center align-middle">
                  <button
                    type="button"
                    disabled={!canEdit || rowKeys.length <= 1}
                    aria-label={`Retire row ${rowKey} from ${field.label}`}
                    onClick={() => onRetireRow(rowKey)}
                    className="inline-flex items-center justify-center min-h-12 min-w-12 rounded-lg studio-surface-subtle studio-hover-surface studio-fg-muted studio-hover-fg-red border studio-border-default disabled:opacity-30 transition-colors"
                  >
                    <IconTrash className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="px-3 py-2 border-t studio-border-default studio-surface-subtle flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-mono studio-fg-muted">
          <IconTable className="w-3.5 h-3.5 studio-fg-cyan" />
          <span>
            ItemGroupRepeatKey · {rowKeys.length}{" "}
            {rowKeys.length === 1 ? "row" : "rows"}
          </span>
        </span>
        <button
          type="button"
          disabled={!canEdit}
          onClick={onAddRow}
          data-testid={`edc-add-table-row-${field.id}`}
          className="inline-flex items-center justify-center gap-1 px-3 min-h-12 rounded-lg font-mono text-xs font-bold studio-accent-cyan studio-hover-bg-cyan border transition-colors disabled:opacity-40"
        >
          <IconPlus className="w-3.5 h-3.5" />
          <span>Add Table Row</span>
        </button>
      </div>
    </div>
  );
};
