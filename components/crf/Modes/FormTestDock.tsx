"use client";

import React, { useMemo, useRef, useEffect, useCallback } from "react";
import {
  IconFlask2,
  IconX,
  IconSparkles,
  IconRefresh,
  IconAlertTriangle,
  IconCircleCheck,
  IconEyeOff,
  IconHelpCircle,
  IconChevronDown,
  IconChevronUp,
  IconBug,
  IconPlus,
  IconTrash,
  IconTable,
} from "@tabler/icons-react";
import type { CRFField, CRFForm, CodelistDefinition } from "@/lib/crf/types";
import {
  runFormTest,
  fillSampleValues,
  resetScopeValues,
  setScopedValue,
  getScopedValue,
  buildScopedKey,
  buildScopedTableCellKey,
  getScopedTableValue,
  setScopedTableValue,
  removeScopedTableRow,
  listScopedTableRowKeys,
  allocateNextRepeatKey,
  SAMPLE_SUBJECT_PROFILES,
  type FormTestScope,
  type ConditionalFieldValues,
} from "@/lib/crf/core";
import { AstStepDebugger } from "@/components/crf/Debugger/AstStepDebugger";

import { TooltipButton } from "@/components/ui/Tooltip";
interface FormTestDockProps {
  isOpen: boolean;
  form: CRFForm | null;
  values: ConditionalFieldValues;
  scope: FormTestScope;
  /** Study codelists, so coded fields are filled with real option codes. */
  codelists?: CodelistDefinition[];
  onChangeValues: (next: ConditionalFieldValues) => void;
  onClose: () => void;
}

const RESULT_TONE: Record<string, string> = {
  true: "studio-accent-emerald",
  false: "studio-fg-muted studio-border-default studio-surface-subtle",
  missing: "studio-accent-amber",
  incompatible: "studio-accent-red",
};

const RESULT_LABEL: Record<string, string> = {
  true: "Fired",
  false: "Not fired",
  missing: "Waiting on input",
  incompatible: "Cannot evaluate",
};

/**
 * In-builder test dock (#541).
 *
 * Sits beneath the designer rather than replacing it, so an author can edit a
 * form and exercise it without losing their place. It renders nothing of its
 * own logic: every result comes from `runFormTest`, which composes the same
 * calculation, rule and conditional-visibility runtimes the EDC simulator
 * uses.
 */
export const FormTestDock: React.FC<FormTestDockProps> = ({
  isOpen,
  form,
  values,
  scope,
  codelists,
  onChangeValues,
  onClose,
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  // Restore focus to whatever opened the dock, so keyboard users are not
  // dropped at the top of the document when it closes or unmounts.
  useEffect(() => {
    if (!isOpen) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    const id = window.setTimeout(() => closeRef.current?.focus?.(), 50);
    return () => {
      window.clearTimeout(id);
      previouslyFocused.current?.focus?.();
      previouslyFocused.current = null;
    };
  }, [isOpen]);

  const report = useMemo(
    () => (isOpen && form ? runFormTest(form, values, scope) : null),
    [isOpen, form, values, scope]
  );

  const [expandedRuleIds, setExpandedRuleIds] = React.useState<
    Record<string, boolean>
  >({});
  const [tableExtraRowKeys, setTableExtraRowKeys] = React.useState<
    Record<string, string[]>
  >({});

  const toggleRuleExpansion = useCallback((ruleId: string) => {
    setExpandedRuleIds((prev) => ({
      ...prev,
      [ruleId]: !prev[ruleId],
    }));
  }, []);

  const handleApplyProfile = useCallback(
    (profileValues: Record<string, string | number | boolean | null>) => {
      if (!form) return;
      let next = { ...values };
      const fieldsList = (form.sections || []).flatMap((s) => s.fields);
      fieldsList.forEach((field) => {
        const profileVal =
          profileValues[field.id] ??
          profileValues[field.variableName] ??
          profileValues[field.variableName.toLowerCase()];
        if (profileVal !== undefined) {
          next = setScopedValue(next, scope, field.id, profileVal);
        }
      });
      onChangeValues(next);
    },
    [form, onChangeValues, scope, values]
  );

  const handleFieldChange = useCallback(
    (field: CRFField, raw: string) => {
      const numeric =
        field.dataType === "number" ||
        field.dataType === "integer" ||
        field.dataType === "vas_scale" ||
        field.dataType === "nrs_scale";
      const parsed = numeric ? (raw === "" ? null : Number(raw)) : raw;
      onChangeValues(setScopedValue(values, scope, field.id, parsed));
    },
    [onChangeValues, scope, values]
  );

  const handleTableCellChange = useCallback(
    (col: CRFField, rowKey: string, raw: string | boolean) => {
      if (typeof raw === "boolean") {
        onChangeValues(setScopedTableValue(values, scope, col.id, rowKey, raw));
        return;
      }
      const numeric = col.dataType === "number" || col.dataType === "integer";
      const parsed = numeric ? (raw === "" ? null : Number(raw)) : raw;
      onChangeValues(
        setScopedTableValue(values, scope, col.id, rowKey, parsed)
      );
    },
    [onChangeValues, scope, values]
  );

  const handleAddTableRow = useCallback(
    (tableField: CRFField) => {
      const scopeTableKey = `${scope.subjectId}::${scope.visitId}::${tableField.id}`;
      const existingRows = listScopedTableRowKeys(
        values,
        scope,
        tableField,
        tableExtraRowKeys[scopeTableKey]
      );
      const nextKey = allocateNextRepeatKey(existingRows);
      setTableExtraRowKeys((prev) => ({
        ...prev,
        [scopeTableKey]: Array.from(new Set([...existingRows, nextKey])),
      }));
    },
    [scope, tableExtraRowKeys, values]
  );

  const handleDeleteTableRow = useCallback(
    (tableField: CRFField, rowKey: string) => {
      const scopeTableKey = `${scope.subjectId}::${scope.visitId}::${tableField.id}`;
      setTableExtraRowKeys((prev) => ({
        ...prev,
        [scopeTableKey]: (prev[scopeTableKey] || []).filter(
          (k) => k !== rowKey
        ),
      }));
      onChangeValues(removeScopedTableRow(values, scope, tableField, rowKey));
    },
    [onChangeValues, scope, values]
  );

  if (!isOpen || !form || !report) return null;

  const fields = (form.sections || []).flatMap((section) => section.fields);

  return (
    <div
      role="region"
      aria-label="Form test dock"
      data-keyboard-boundary
      className="border-t studio-border-default studio-surface-subtle studio-fg-primary flex flex-col max-h-[60vh] min-h-[16rem] shadow-2xl relative z-20 motion-safe:animate-in motion-safe:slide-in-from-bottom-5 motion-safe:duration-200"
    >
      {/* Title bar */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2 studio-surface-card border-b studio-border-default shrink-0 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <IconFlask2 className="w-4 h-4 studio-fg-cyan shrink-0" />
          <span className="text-xs font-bold studio-fg-primary tracking-wide truncate">
            Test {form.name}
          </span>
          <span className="text-[10px] font-mono studio-fg-muted hidden sm:inline truncate">
            {scope.subjectId} · {scope.visitId}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              onChangeValues(fillSampleValues(form, values, scope, codelists))
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-mono studio-surface-subtle studio-hover-surface studio-fg-secondary studio-hover-fg-cyan border studio-border-default transition-colors focus:outline-none focus-visible:ring-2 studio-focus-ring"
          >
            <IconSparkles className="w-3 h-3" />
            <span>Fill sample</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const prefix = `${scope.subjectId}::${scope.visitId}::`;
              setTableExtraRowKeys((prev) => {
                const copy = { ...prev };
                for (const key of Object.keys(copy)) {
                  if (key.startsWith(prefix)) delete copy[key];
                }
                return copy;
              });
              onChangeValues(resetScopeValues(form, values, scope));
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-mono studio-surface-subtle studio-hover-surface studio-fg-secondary studio-hover-fg-amber border studio-border-default transition-colors focus:outline-none focus-visible:ring-2 studio-focus-ring"
          >
            <IconRefresh className="w-3 h-3" />
            <span>Reset</span>
          </button>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close form test dock"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg studio-surface-subtle studio-hover-surface studio-fg-muted studio-hover-fg-primary border studio-border-default transition-colors focus:outline-none focus-visible:ring-2 studio-focus-ring"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scope note: what Fill sample and Reset actually touch. */}
      <p className="px-3 sm:px-4 py-1.5 text-[10px] studio-fg-muted border-b studio-border-subtle shrink-0">
        Fill sample and Reset affect only{" "}
        <span className="font-mono studio-fg-muted">{form.name}</span> for
        subject{" "}
        <span className="font-mono studio-fg-muted">{scope.subjectId}</span> at
        visit <span className="font-mono studio-fg-muted">{scope.visitId}</span>
        . Other subjects and visits are untouched.
      </p>

      {/* Sample Subject Data Profile presets */}
      <div className="px-3 sm:px-4 py-1 border-b studio-border-subtle studio-surface-subtle text-[10px] font-mono flex items-center gap-2 overflow-x-auto shrink-0 scrollbar-none">
        <span className="studio-fg-muted whitespace-nowrap">Load Profile:</span>
        {SAMPLE_SUBJECT_PROFILES.map((p) => (
          <TooltipButton
            key={p.id}
            type="button"
            onClick={() => handleApplyProfile(p.values)}
            className="px-2 py-0.5 rounded studio-surface-subtle studio-hover-surface studio-fg-secondary studio-hover-fg-cyan border studio-border-default whitespace-nowrap transition-colors"
            tooltip={p.description}
          >
            {p.name}
          </TooltipButton>
        ))}
      </div>

      {/* Status strip */}
      <div className="flex items-center gap-3 px-3 sm:px-4 py-1.5 border-b studio-border-subtle text-[10px] font-mono shrink-0 overflow-x-auto scrollbar-none">
        <span className="studio-fg-muted whitespace-nowrap">
          {report.summary.fieldsVisible} visible
        </span>
        {report.summary.fieldsHidden > 0 && (
          <span className="studio-fg-muted whitespace-nowrap inline-flex items-center gap-1">
            <IconEyeOff className="w-3 h-3" />
            {report.summary.fieldsHidden} hidden
          </span>
        )}
        <span className="studio-fg-emerald whitespace-nowrap">
          {report.summary.rulesFired} rules fired
        </span>
        {report.summary.rulesUndecidable > 0 && (
          <span className="studio-fg-amber whitespace-nowrap inline-flex items-center gap-1">
            <IconHelpCircle className="w-3 h-3" />
            {report.summary.rulesUndecidable} waiting on input
          </span>
        )}
        {report.summary.openQueries > 0 && (
          <span className="studio-fg-amber whitespace-nowrap">
            {report.summary.openQueries} queries
          </span>
        )}
        <span
          className={
            report.summary.unsatisfiedRequired > 0
              ? "studio-fg-red whitespace-nowrap"
              : "studio-fg-emerald whitespace-nowrap"
          }
        >
          {report.summary.unsatisfiedRequired} required unanswered
        </span>
      </div>

      {/* Body: adapts to available width rather than forcing a split frame. */}
      <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-4 p-3 sm:p-4 min-h-0">
        {/* Inputs */}
        <section aria-label="Synthetic inputs" className="min-w-0 space-y-2">
          <h3 className="text-[10px] font-mono uppercase tracking-wide studio-fg-muted">
            Inputs
          </h3>
          {fields.map((field) => {
            const state = report.conditional.fields[field.id];
            if (state && !state.visible) return null;
            if (field.dataType === "calculated") return null;

            if (field.dataType === "repeating_table") {
              const scopeTableKey = `${scope.subjectId}::${scope.visitId}::${field.id}`;
              const rowKeys = listScopedTableRowKeys(
                values,
                scope,
                field,
                tableExtraRowKeys[scopeTableKey]
              );
              const cols = field.repeatingColumns || [];

              return (
                <div
                  key={field.id}
                  data-testid={`test-dock-table-${field.id}`}
                  className="rounded-lg border studio-border-default studio-surface-card p-2.5 space-y-2 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <IconTable className="w-3.5 h-3.5 studio-fg-cyan shrink-0" />
                      <span className="text-[11px] font-semibold studio-fg-primary truncate">
                        {field.label}
                        {state?.required && (
                          <span className="studio-fg-red ml-0.5">*</span>
                        )}
                      </span>
                      <span className="text-[10px] font-mono studio-fg-muted">
                        {field.variableName}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddTableRow(field)}
                      className="inline-flex items-center justify-center gap-1 px-2.5 min-h-12 rounded-lg text-[10px] font-mono font-bold studio-accent-cyan studio-hover-bg-cyan border transition-colors"
                    >
                      <IconPlus className="w-3 h-3" />
                      <span>Add Row</span>
                    </button>
                  </div>

                  {cols.length === 0 ? (
                    <p className="text-[11px] studio-fg-muted">
                      No columns configured yet. Add columns in the Field
                      Inspector.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded border studio-border-default">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="studio-surface-subtle border-b studio-border-default">
                            <th className="py-1.5 px-2 font-mono text-[10px] studio-fg-muted w-8 text-center border-r studio-border-default">
                              #
                            </th>
                            {cols.map((col) => (
                              <th
                                key={col.id}
                                className="py-1.5 px-2 font-mono text-[10px] studio-fg-secondary border-r studio-border-default"
                              >
                                <span className="font-sans font-semibold block studio-fg-primary">
                                  {col.label}
                                  {col.required && (
                                    <span className="studio-fg-red ml-0.5">
                                      *
                                    </span>
                                  )}
                                </span>
                                <span className="studio-fg-cyan">
                                  {col.variableName}
                                </span>
                              </th>
                            ))}
                            <th className="py-1.5 px-2 w-12 text-center font-mono text-[10px] studio-fg-muted">
                              Row
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y studio-divide-subtle">
                          {rowKeys.map((rowKey) => (
                            <tr key={rowKey}>
                              <td className="py-1.5 px-2 text-center font-mono text-[10px] studio-fg-muted border-r studio-border-default">
                                {rowKey}
                              </td>
                              {cols.map((col) => {
                                const cellKey = buildScopedTableCellKey(
                                  scope,
                                  col.id,
                                  rowKey
                                );
                                const cellVal = getScopedTableValue(
                                  values,
                                  scope,
                                  col.id,
                                  rowKey
                                );
                                return (
                                  <td
                                    key={cellKey}
                                    className="py-1.5 px-2 border-r studio-border-default"
                                  >
                                    {col.dataType === "checkbox" ? (
                                      <input
                                        type="checkbox"
                                        aria-label={`${col.label} row ${rowKey}`}
                                        data-testid={cellKey}
                                        checked={Boolean(cellVal)}
                                        onChange={(e) =>
                                          handleTableCellChange(
                                            col,
                                            rowKey,
                                            e.target.checked
                                          )
                                        }
                                        className="rounded studio-border-strong studio-surface-card studio-fg-cyan"
                                      />
                                    ) : (
                                      <input
                                        type={
                                          col.dataType === "number" ||
                                          col.dataType === "integer"
                                            ? "number"
                                            : "text"
                                        }
                                        aria-label={`${col.label} row ${rowKey}`}
                                        data-testid={cellKey}
                                        value={
                                          cellVal === null ||
                                          cellVal === undefined
                                            ? ""
                                            : String(cellVal)
                                        }
                                        onChange={(e) =>
                                          handleTableCellChange(
                                            col,
                                            rowKey,
                                            e.target.value
                                          )
                                        }
                                        className="w-full min-w-[96px] px-2 py-1 min-h-[36px] text-xs studio-surface-subtle border studio-border-strong rounded studio-fg-primary focus:outline-none focus-visible:ring-2 studio-focus-ring"
                                      />
                                    )}
                                  </td>
                                );
                              })}
                              <td className="py-1 px-1 text-center">
                                <button
                                  type="button"
                                  disabled={rowKeys.length <= 1}
                                  onClick={() =>
                                    handleDeleteTableRow(field, rowKey)
                                  }
                                  aria-label={`Remove row ${rowKey} from ${field.label}`}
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
                  )}
                </div>
              );
            }

            const inputId = `test-dock-${field.id}`;
            const raw = getScopedValue(values, scope, field.id);

            return (
              <div key={field.id} className="min-w-0">
                <label
                  htmlFor={inputId}
                  className="block text-[11px] studio-fg-secondary mb-1 break-words"
                >
                  {field.label}
                  {state?.required && (
                    <span className="studio-fg-red ml-0.5">*</span>
                  )}
                  <span className="ml-1.5 text-[10px] font-mono studio-fg-muted">
                    {field.variableName}
                  </span>
                </label>
                <input
                  id={inputId}
                  data-testid={buildScopedKey(scope, field.id)}
                  type={
                    field.dataType === "number" ||
                    field.dataType === "integer" ||
                    field.dataType === "vas_scale" ||
                    field.dataType === "nrs_scale"
                      ? "number"
                      : "text"
                  }
                  value={raw === null || raw === undefined ? "" : String(raw)}
                  onChange={(e) => handleFieldChange(field, e.target.value)}
                  className="w-full px-2.5 py-1.5 min-h-[36px] text-xs studio-surface-card border studio-border-strong rounded-lg studio-fg-primary studio-focus-input focus:outline-none focus-visible:ring-2 studio-focus-ring"
                />
              </div>
            );
          })}
        </section>

        {/* Explained results */}
        <section aria-label="Explained results" className="min-w-0 space-y-3">
          <div>
            <h3 className="text-[10px] font-mono uppercase tracking-wide studio-fg-muted mb-1.5">
              Calculations
            </h3>
            {report.calculations.length === 0 ? (
              <p className="text-[11px] studio-fg-muted">
                This form has no calculated fields.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {report.calculations.map((calc) => (
                  <li
                    key={calc.fieldId}
                    className="rounded-lg border studio-border-default studio-surface-subtle p-2 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] studio-fg-secondary break-words min-w-0">
                        {calc.label}
                      </span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                          calc.derivation.status === "success"
                            ? "studio-accent-emerald"
                            : calc.derivation.status === "missing_inputs"
                              ? "studio-accent-amber"
                              : "studio-accent-red"
                        }`}
                      >
                        {calc.derivation.status === "success"
                          ? (calc.derivation.formattedResult ??
                            String(calc.derivation.result))
                          : calc.derivation.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <p className="text-[10px] font-mono studio-fg-muted mt-1 break-words">
                      {calc.derivation.formula}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="text-[10px] font-mono uppercase tracking-wide studio-fg-muted">
                Rules
              </h3>
              <span className="text-[10px] font-mono studio-fg-muted">
                Click a rule to inspect AST Trace & Debugger
              </span>
            </div>
            {report.rules.length === 0 ? (
              <p className="text-[11px] studio-fg-muted">
                This form has no rules yet.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {report.rules.map((rule) => {
                  const isExpanded = !!expandedRuleIds[rule.ruleId];
                  const rawRule = (form.rules || []).find(
                    (r) => r.id === rule.ruleId
                  );

                  return (
                    <li
                      key={rule.ruleId}
                      className={`rounded-lg border p-2.5 min-w-0 transition-all ${RESULT_TONE[rule.result]}`}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-semibold break-words min-w-0">
                          {rule.ruleName}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-mono">
                            {RESULT_LABEL[rule.result]}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleRuleExpansion(rule.ruleId)}
                            className="px-2 py-0.5 rounded text-[10px] font-mono studio-surface-card studio-hover-surface studio-fg-secondary border studio-border-strong flex items-center gap-1 transition-colors"
                            aria-expanded={isExpanded}
                            aria-label={`Toggle AST trace for ${rule.ruleName}`}
                          >
                            <IconBug className="w-3 h-3 studio-fg-cyan" />
                            <span>
                              {isExpanded ? "Hide AST Trace" : "AST Trace"}
                            </span>
                            {isExpanded ? (
                              <IconChevronUp className="w-3 h-3" />
                            ) : (
                              <IconChevronDown className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>
                      <p className="text-[10px] studio-fg-muted mt-1 break-words">
                        {rule.explanation.summary}
                      </p>

                      {/* Expanded AST Condition Trace Breakdown & Stepper */}
                      {isExpanded && rawRule && (
                        <div className="mt-3 pt-3 border-t studio-border-default">
                          <AstStepDebugger
                            rule={rawRule}
                            fields={fields}
                            compact={true}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {report.unsatisfiedRequired.length > 0 && (
            <div>
              <h3 className="text-[10px] font-mono uppercase tracking-wide studio-fg-muted mb-1.5 inline-flex items-center gap-1">
                <IconAlertTriangle className="w-3 h-3 studio-fg-red" />
                Required and unanswered
              </h3>
              <ul className="space-y-1">
                {report.unsatisfiedRequired.map((state) => (
                  <li
                    key={state.fieldId}
                    className="text-[11px] studio-fg-red font-mono break-words"
                  >
                    {state.variableName}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {report.unsatisfiedRequired.length === 0 &&
            report.summary.openQueries === 0 && (
              <p className="text-[11px] studio-fg-emerald inline-flex items-center gap-1">
                <IconCircleCheck className="w-3.5 h-3.5" />
                No outstanding queries or unanswered required fields.
              </p>
            )}
        </section>
      </div>
    </div>
  );
};
