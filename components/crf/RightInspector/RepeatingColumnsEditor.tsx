"use client";

import React from "react";
import {
  CRFField,
  CodelistDefinition,
  ClinicalDataType,
} from "@/lib/crf/types";
import {
  generateCdashVariableName,
  generateEngineId,
  validateCdashVariableName,
} from "@/lib/crf/core";
import {
  IconPlus,
  IconTrash,
  IconArrowUp,
  IconArrowDown,
  IconTable,
} from "@tabler/icons-react";

interface RepeatingColumnsEditorProps {
  columns: CRFField[];
  allFieldsInForm: CRFField[];
  codelists: CodelistDefinition[];
  onChangeColumns: (next: CRFField[]) => void;
}

const COLUMN_DATA_TYPES: { type: ClinicalDataType; label: string }[] = [
  { type: "text", label: "Text" },
  { type: "number", label: "Decimal Number" },
  { type: "integer", label: "Integer" },
  { type: "date", label: "Standard Date" },
  { type: "partial_date", label: "Partial Date" },
  { type: "precision_date", label: "Precision Date" },
  { type: "single_select", label: "Dropdown Select" },
  { type: "checkbox", label: "Checkbox Flag" },
  { type: "calculated", label: "Calculated Formula" },
];

export const RepeatingColumnsEditor: React.FC<RepeatingColumnsEditorProps> = ({
  columns,
  allFieldsInForm,
  codelists,
  onChangeColumns,
}) => {
  const collectUsedVars = (excludeColId?: string): Set<string> => {
    const used = new Set<string>();
    for (const f of allFieldsInForm) {
      used.add(f.variableName.toUpperCase());
      for (const rc of f.repeatingColumns || []) {
        if (rc.id !== excludeColId) {
          used.add(rc.variableName.toUpperCase());
        }
      }
    }
    for (const col of columns) {
      if (col.id !== excludeColId) {
        used.add(col.variableName.toUpperCase());
      }
    }
    return used;
  };

  const handleAddColumn = () => {
    const used = collectUsedVars();
    const base = `COL_${columns.length + 1}`.slice(0, 8);
    const variableName = used.has(base)
      ? generateCdashVariableName(base, used)
      : base;

    const newCol: CRFField = {
      id: generateEngineId("fld"),
      variableName,
      label: `Column ${columns.length + 1}`,
      dataType: "text",
      required: false,
      columnSpan: 4,
    };
    onChangeColumns([...columns, newCol]);
  };

  const handleUpdateColumn = (index: number, updates: Partial<CRFField>) => {
    const next = columns.map((col, idx) =>
      idx === index ? { ...col, ...updates } : col
    );
    onChangeColumns(next);
  };

  const handleDeleteColumn = (index: number) => {
    if (columns.length <= 1) return;
    onChangeColumns(columns.filter((_, idx) => idx !== index));
  };

  const handleMoveColumn = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= columns.length) return;
    const next = [...columns];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChangeColumns(next);
  };

  return (
    <div className="p-3 rounded-xl studio-surface-subtle border studio-border-default space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <IconTable className="w-4 h-4 studio-fg-cyan shrink-0" />
          <span className="text-[11px] font-mono studio-fg-secondary font-bold uppercase truncate">
            Repeating Table Columns ({columns.length})
          </span>
        </div>
        <button
          type="button"
          onClick={handleAddColumn}
          className="inline-flex items-center justify-center gap-1 px-3 min-h-12 rounded-lg text-[11px] font-mono font-bold studio-accent-cyan studio-hover-bg-cyan border transition-colors shrink-0"
        >
          <IconPlus className="w-3.5 h-3.5" />
          <span>Add Column</span>
        </button>
      </div>

      <p className="text-[10px] studio-fg-muted leading-normal">
        Each column becomes an ODM <span className="font-mono">ItemDef</span>{" "}
        inside a repeating <span className="font-mono">ItemGroupDef</span> (
        <span className="font-mono">ItemGroupRepeatKey</span>) and a FHIR R4{" "}
        <span className="font-mono">gtable</span> child item.
      </p>

      <div className="space-y-2.5">
        {columns.map((col, idx) => {
          const usedOthers = collectUsedVars(col.id);
          const varValidation = validateCdashVariableName(col.variableName);
          const isDuplicateVar = usedOthers.has(col.variableName.toUpperCase());

          return (
            <div
              key={col.id}
              data-testid={`repeating-col-editor-${idx}`}
              className="p-2.5 rounded-lg studio-surface-card border studio-border-default space-y-2"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] font-mono font-bold studio-fg-cyan">
                  Col #{idx + 1} · {col.variableName}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleMoveColumn(idx, -1)}
                    disabled={idx === 0}
                    aria-label={`Move column ${col.label} up`}
                    className="inline-flex items-center justify-center min-h-12 min-w-12 rounded-lg studio-surface-subtle studio-hover-surface studio-fg-muted studio-hover-fg-primary border studio-border-default disabled:opacity-30 transition-colors"
                  >
                    <IconArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveColumn(idx, 1)}
                    disabled={idx === columns.length - 1}
                    aria-label={`Move column ${col.label} down`}
                    className="inline-flex items-center justify-center min-h-12 min-w-12 rounded-lg studio-surface-subtle studio-hover-surface studio-fg-muted studio-hover-fg-primary border studio-border-default disabled:opacity-30 transition-colors"
                  >
                    <IconArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteColumn(idx)}
                    disabled={columns.length <= 1}
                    aria-label={`Delete column ${col.label}`}
                    className="inline-flex items-center justify-center min-h-12 min-w-12 rounded-lg studio-surface-subtle studio-hover-surface studio-fg-muted studio-hover-fg-red border studio-border-default disabled:opacity-30 transition-colors"
                  >
                    <IconTrash className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor={`rep-col-label-${col.id}`}
                    className="block text-[10px] font-mono studio-fg-muted mb-0.5"
                  >
                    Column Header
                  </label>
                  <input
                    id={`rep-col-label-${col.id}`}
                    type="text"
                    value={col.label}
                    onChange={(e) =>
                      handleUpdateColumn(idx, { label: e.target.value })
                    }
                    className="w-full px-2 py-1.5 min-h-[36px] text-xs studio-surface-subtle border studio-border-default rounded-lg studio-fg-primary studio-focus-input focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`rep-col-var-${col.id}`}
                    className="block text-[10px] font-mono studio-fg-muted mb-0.5"
                  >
                    CDASH Variable (&le;8 chars)
                  </label>
                  <input
                    id={`rep-col-var-${col.id}`}
                    type="text"
                    maxLength={8}
                    value={col.variableName}
                    onChange={(e) =>
                      handleUpdateColumn(idx, {
                        variableName: e.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9_]/g, "")
                          .slice(0, 8),
                      })
                    }
                    className="w-full px-2 py-1.5 min-h-[36px] text-xs font-mono uppercase studio-surface-subtle border studio-border-default rounded-lg studio-fg-cyan studio-focus-input focus:outline-none"
                  />
                  {(!varValidation.isValid || isDuplicateVar) && (
                    <span className="block text-[10px] studio-fg-red font-mono mt-0.5">
                      {isDuplicateVar
                        ? "Variable name already in use on this form."
                        : varValidation.error}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor={`rep-col-type-${col.id}`}
                    className="block text-[10px] font-mono studio-fg-muted mb-0.5"
                  >
                    Column Type
                  </label>
                  <select
                    id={`rep-col-type-${col.id}`}
                    value={col.dataType}
                    onChange={(e) => {
                      const nextType = e.target.value as ClinicalDataType;
                      handleUpdateColumn(idx, {
                        dataType: nextType,
                        codelistId:
                          nextType === "single_select"
                            ? col.codelistId || codelists[0]?.id
                            : undefined,
                      });
                    }}
                    className="w-full px-2 py-1.5 min-h-[36px] text-xs studio-surface-subtle border studio-border-default rounded-lg studio-fg-primary studio-focus-input focus:outline-none"
                  >
                    {COLUMN_DATA_TYPES.map((dt) => (
                      <option key={dt.type} value={dt.type}>
                        {dt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor={`rep-col-unit-${col.id}`}
                    className="block text-[10px] font-mono studio-fg-muted mb-0.5"
                  >
                    Unit (Optional)
                  </label>
                  <input
                    id={`rep-col-unit-${col.id}`}
                    type="text"
                    placeholder="e.g. mg, mm"
                    value={col.unit || ""}
                    onChange={(e) =>
                      handleUpdateColumn(idx, {
                        unit: e.target.value || undefined,
                      })
                    }
                    className="w-full px-2 py-1.5 min-h-[36px] text-xs font-mono studio-surface-subtle border studio-border-default rounded-lg studio-fg-primary studio-focus-input focus:outline-none"
                  />
                </div>
              </div>

              {col.dataType === "single_select" && (
                <div>
                  <label
                    htmlFor={`rep-col-codelist-${col.id}`}
                    className="block text-[10px] font-mono studio-fg-muted mb-0.5"
                  >
                    Codelist
                  </label>
                  <select
                    id={`rep-col-codelist-${col.id}`}
                    value={col.codelistId || ""}
                    onChange={(e) =>
                      handleUpdateColumn(idx, {
                        codelistId: e.target.value || undefined,
                      })
                    }
                    className="w-full px-2 py-1.5 min-h-[36px] text-xs font-mono studio-surface-subtle border studio-border-default rounded-lg studio-fg-primary studio-focus-input focus:outline-none"
                  >
                    <option value="">Select study codelist...</option>
                    {codelists.map((cl) => (
                      <option key={cl.id} value={cl.id}>
                        {cl.name} ({cl.options.length})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {col.dataType === "calculated" && (
                <div>
                  <label
                    htmlFor={`rep-col-formula-${col.id}`}
                    className="block text-[10px] font-mono studio-fg-muted mb-0.5"
                  >
                    Row Calculation Formula
                  </label>
                  <input
                    id={`rep-col-formula-${col.id}`}
                    type="text"
                    placeholder="e.g. TBL_VAL * 2"
                    value={col.calculationFormula || ""}
                    onChange={(e) =>
                      handleUpdateColumn(idx, {
                        calculationFormula: e.target.value,
                        readOnly: true,
                      })
                    }
                    className="w-full px-2 py-1.5 min-h-[36px] text-xs font-mono studio-surface-subtle border studio-border-default rounded-lg studio-fg-cyan studio-focus-input focus:outline-none"
                  />
                </div>
              )}

              <label className="inline-flex items-center gap-2 min-h-12 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={!!col.required}
                  onChange={(e) =>
                    handleUpdateColumn(idx, { required: e.target.checked })
                  }
                  className="rounded studio-border-strong studio-surface-card studio-fg-cyan focus:ring-0"
                />
                <span className="text-xs studio-fg-secondary">
                  Required cell in populated rows
                </span>
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
};
