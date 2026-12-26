"use client";

import React from "react";
import {
  AuditTrailEntry,
  EDCQuery,
  EdcRolePermissions,
  EdcSimulationState,
  StudyProtocol,
} from "@/lib/crf/types";
import {
  getScheduledFormsForVisit,
  getSubjectFormStatus,
  isUnscheduledEdcQuery,
} from "@/lib/crf/edc-simulator";
import {
  IconAlertTriangle,
  IconArrowUpRight,
  IconCheck,
  IconPlus,
} from "@tabler/icons-react";
import { TooltipButton } from "@/components/ui/Tooltip";

interface EdcLedgerViewsProps {
  subView: "subject_matrix" | "queries" | "audit_trail";
  study: StudyProtocol;
  resolvedSimState: EdcSimulationState;
  availableSubjects: string[];
  queries: EDCQuery[];
  auditLog: AuditTrailEntry[];
  rolePermissions: EdcRolePermissions;
  queryResolutionNotes: Record<string, string>;
  onChangeQueryResolutionNote: (queryId: string, value: string) => void;
  onSelectSubjectVisitForm: (
    subjectId: string,
    visitId: string,
    formId: string
  ) => void;
  onOpenQueryForm: (query: EDCQuery) => void;
  onOpenManualQueryModal: () => void;
  onSelectQueryToAnswer: (query: EDCQuery) => void;
  onCancelQuery: (queryId: string) => void;
  onReopenQuery: (queryId: string) => void;
  onCloseQuery: (queryId: string) => void;
}

export const EdcLedgerViews: React.FC<EdcLedgerViewsProps> = ({
  subView,
  study,
  resolvedSimState,
  availableSubjects,
  queries,
  auditLog,
  rolePermissions,
  queryResolutionNotes,
  onChangeQueryResolutionNote,
  onSelectSubjectVisitForm,
  onOpenQueryForm,
  onOpenManualQueryModal,
  onSelectQueryToAnswer,
  onCancelQuery,
  onReopenQuery,
  onCloseQuery,
}) => {
  if (subView === "subject_matrix") {
    const unscheduledQueries = queries.filter((query) =>
      isUnscheduledEdcQuery(study, query)
    );
    return (
      <div className="p-5 rounded-2xl studio-surface-subtle border studio-border-default space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold studio-fg-primary font-mono">
              Longitudinal Subject vs. Visit Progression Matrix
            </h2>
            <p className="text-xs studio-fg-muted font-sans mt-0.5">
              Click any cell to jump into patient form data entry.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[10px] font-mono">
            <span className="flex items-center gap-1 studio-fg-emerald">
              <span className="w-2 h-2 rounded-full studio-dot-emerald" />{" "}
              Complete
            </span>
            <span className="flex items-center gap-1 studio-fg-amber">
              <span className="w-2 h-2 rounded-full studio-dot-amber" />{" "}
              Incomplete
            </span>
            <span className="flex items-center gap-1 studio-fg-sky">
              <span className="w-2 h-2 rounded-full studio-dot-sky" /> Locked
            </span>
            <span className="flex items-center gap-1 studio-fg-red">
              <span className="w-2 h-2 rounded-full studio-dot-red" /> Query
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table
            className="w-full text-left font-mono text-xs border-collapse"
            role="grid"
            aria-label="Subject Status Progression Matrix"
          >
            <caption className="sr-only">
              Subject Status Progression Matrix
            </caption>
            <thead>
              <tr
                className="border-b studio-border-default studio-surface-subtle studio-fg-muted"
                role="row"
              >
                <th scope="col" role="columnheader" className="p-3">
                  Subject ID
                </th>
                {study.visits.map((v) => (
                  <th
                    key={v.id}
                    scope="col"
                    role="columnheader"
                    className="p-3 text-center"
                  >
                    <div>{v.name}</div>
                    <div className="text-[10px] studio-fg-muted">
                      Day {v.targetDay}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y studio-divide-default">
              {availableSubjects.map((subj) => (
                <tr
                  key={subj}
                  role="row"
                  className="studio-hover-surface transition-colors"
                >
                  <th
                    scope="row"
                    role="rowheader"
                    className="p-3 font-bold studio-fg-cyan text-left font-normal"
                  >
                    {subj}
                  </th>
                  {study.visits.map((v) => {
                    const formsForVisit = getScheduledFormsForVisit(
                      study,
                      v.id
                    );

                    return (
                      <td
                        key={v.id}
                        role="gridcell"
                        className="p-3 text-center align-top"
                      >
                        <div className="flex flex-wrap justify-center gap-1.5">
                          {formsForVisit.map((form) => {
                            const status = getSubjectFormStatus(
                              study,
                              resolvedSimState,
                              subj,
                              v.id,
                              form.id
                            );

                            return (
                              <TooltipButton
                                key={form.id}
                                onClick={() =>
                                  onSelectSubjectVisitForm(subj, v.id, form.id)
                                }
                                className={`px-2 py-1 rounded text-[10px] font-mono font-bold transition-all border ${
                                  status.openQueriesCount > 0
                                    ? "studio-accent-red-strong motion-safe:animate-pulse"
                                    : status.isLocked
                                      ? "studio-accent-sky-strong"
                                      : status.isComplete
                                        ? "studio-accent-emerald-strong"
                                        : "studio-surface-muted studio-fg-muted studio-border-strong studio-hover-fg-primary"
                                }`}
                                tooltip={`Open ${form.name} for ${subj}`}
                              >
                                <span>{form.domain}</span>
                                {status.openQueriesCount > 0 && <span> !</span>}
                                {status.isLocked && <span> 🔒</span>}
                              </TooltipButton>
                            );
                          })}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {unscheduledQueries.length > 0 && (
          <div
            data-testid="edc-unscheduled-queries-bar"
            className="p-3.5 rounded-xl studio-surface-card border studio-border-strong space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-mono text-xs font-bold studio-fg-amber">
                <IconAlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Unscheduled Discrepancy Queries ({unscheduledQueries.length})
                </span>
              </div>
              <span className="text-[11px] font-sans studio-fg-muted">
                Queries raised outside the Visit Schedule Matrix
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {unscheduledQueries.map((uq) => {
                const uqVisit = study.visits.find((v) => v.id === uq.visitId);
                const uqForm = study.forms.find((f) => f.id === uq.formId);
                return (
                  <button
                    key={uq.id}
                    type="button"
                    onClick={() => onOpenQueryForm(uq)}
                    className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg studio-surface-subtle border studio-border-strong studio-hover-border text-left font-mono text-[11px] transition-all"
                  >
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${
                        uq.status === "Open"
                          ? "studio-accent-red-strong"
                          : uq.status === "Answered"
                            ? "studio-accent-amber-strong"
                            : "studio-surface-muted studio-fg-muted studio-border-default"
                      }`}
                    >
                      {uq.status}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase studio-accent-amber-strong border">
                      Unscheduled
                    </span>
                    <span className="font-bold studio-fg-cyan">
                      {uq.subjectId}
                    </span>
                    <span className="studio-fg-secondary">
                      {uqVisit ? uqVisit.name : uq.visitId} ·{" "}
                      {uqForm ? `[${uqForm.domain}] ${uqForm.name}` : uq.formId}{" "}
                      · {uq.fieldName}
                    </span>
                    <IconArrowUpRight className="w-3.5 h-3.5 studio-fg-cyan shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (subView === "queries") {
    return (
      <div className="p-5 rounded-2xl studio-surface-subtle border studio-border-default space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-bold studio-fg-primary font-mono">
              Clinical Discrepancy &amp; Query Management Ledger
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <span className="px-2 py-0.5 rounded studio-accent-red-strong border">
                {queries.filter((q) => q.status === "Open").length} Open
              </span>
              <span className="px-2 py-0.5 rounded studio-accent-amber-strong border">
                {queries.filter((q) => q.status === "Answered").length} Answered
              </span>
              <span className="px-2 py-0.5 rounded studio-accent-emerald-strong border">
                {queries.filter((q) => q.status === "Closed").length} Closed
              </span>
              <span className="px-2 py-0.5 rounded studio-surface-card studio-fg-muted border studio-border-default">
                {queries.filter((q) => q.status === "Cancelled").length}{" "}
                Cancelled
              </span>
            </div>
          </div>

          {rolePermissions.canManageQueries && (
            <button
              type="button"
              onClick={onOpenManualQueryModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg studio-btn-cyan font-mono font-bold text-xs"
            >
              <IconPlus className="w-3.5 h-3.5" />
              <span>New Manual Query</span>
            </button>
          )}
        </div>

        {queries.length === 0 ? (
          <div className="p-8 text-center studio-fg-muted font-mono text-xs border border-dashed studio-border-default rounded-xl">
            No open queries or validation discrepancies across subjects.
          </div>
        ) : (
          <div className="space-y-3">
            {queries.map((q) => {
              const queryVisit = study.visits.find((v) => v.id === q.visitId);
              const queryForm = study.forms.find((f) => f.id === q.formId);
              const isUnscheduled = isUnscheduledEdcQuery(study, q);
              return (
                <div
                  key={q.id}
                  data-testid={`edc-query-card-${q.id}`}
                  className="p-4 rounded-xl studio-surface-card border studio-border-default space-y-2.5 font-mono text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                          q.status === "Open"
                            ? "studio-accent-red-strong"
                            : q.status === "Answered"
                              ? "studio-accent-amber-strong"
                              : q.status === "Closed"
                                ? "studio-accent-emerald-strong"
                                : "studio-surface-muted studio-fg-muted studio-border-default"
                        }`}
                      >
                        {q.status}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                          q.severity === "error"
                            ? "studio-accent-red-strong"
                            : "studio-accent-amber-strong"
                        }`}
                      >
                        {q.severity}
                      </span>
                      {isUnscheduled && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase border studio-accent-amber-strong">
                          Unscheduled Override
                        </span>
                      )}
                      <span className="font-bold studio-fg-primary">
                        Subject {q.subjectId}
                      </span>
                      <span className="px-2 py-0.5 rounded studio-surface-subtle border studio-border-default text-[10px] studio-fg-secondary">
                        Visit: {queryVisit ? queryVisit.name : q.visitId}
                      </span>
                      <span className="px-2 py-0.5 rounded studio-surface-subtle border studio-border-default text-[10px] studio-fg-secondary">
                        Form:{" "}
                        {queryForm
                          ? `[${queryForm.domain}] ${queryForm.name}`
                          : q.formId}
                      </span>
                      <span className="studio-fg-muted">
                        • Variable: {q.fieldName}
                      </span>
                      {q.formRepeatKey && q.formRepeatKey !== "1" && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold studio-accent-cyan border">
                          Form #{q.formRepeatKey}
                        </span>
                      )}
                      {q.itemGroupRepeatKey && q.itemGroupRepeatKey !== "1" && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold studio-accent-cyan border">
                          Row #{q.itemGroupRepeatKey}
                        </span>
                      )}
                      <span className="text-[10px] studio-fg-muted">
                        (
                        {q.ruleId
                          ? `Rule ${q.ruleId}`
                          : `Raised by ${q.raisedBy}`}
                        )
                      </span>
                    </div>
                    <span className="text-[10px] studio-fg-muted">
                      {q.raisedAt.slice(0, 19)}
                    </span>
                  </div>

                  <p className="studio-fg-secondary font-sans text-xs">
                    {q.message}
                  </p>

                  {q.response && (
                    <div className="p-2.5 rounded-lg studio-surface-subtle border studio-border-default text-[11px] studio-fg-muted font-sans space-y-0.5">
                      <div>
                        <span className="font-bold studio-fg-primary">
                          Site Response:
                        </span>{" "}
                        {q.response}
                      </div>
                      {q.respondedBy && (
                        <div className="text-[10px] font-mono studio-fg-muted">
                          Responded by {q.respondedBy}
                          {q.respondedAt
                            ? ` · ${q.respondedAt.slice(0, 19)}`
                            : ""}
                        </div>
                      )}
                    </div>
                  )}

                  {(q.status === "Closed" || q.status === "Cancelled") &&
                    (q.resolvedBy || q.resolutionReason) && (
                      <div className="p-2.5 rounded-lg studio-surface-subtle border studio-border-default text-[11px] studio-fg-muted font-sans space-y-0.5">
                        <div>
                          <span className="font-bold studio-fg-primary">
                            {q.status} Resolution:
                          </span>{" "}
                          {q.resolutionReason || "Completed"}
                        </div>
                        {q.resolvedBy && (
                          <div className="text-[10px] font-mono studio-fg-muted">
                            {q.status} by {q.resolvedBy}
                            {q.resolvedAt
                              ? ` · ${q.resolvedAt.slice(0, 19)}`
                              : ""}
                          </div>
                        )}
                      </div>
                    )}

                  <div className="pt-2 border-t studio-border-default flex flex-wrap items-center justify-between gap-2">
                    {rolePermissions.canManageQueries ? (
                      <input
                        type="text"
                        aria-label={`Resolution note for query ${q.id}`}
                        value={queryResolutionNotes[q.id] || ""}
                        onChange={(e) =>
                          onChangeQueryResolutionNote(q.id, e.target.value)
                        }
                        placeholder="Optional resolution / transition note..."
                        className="flex-1 min-w-[180px] px-2.5 py-1 rounded-lg studio-surface-subtle border studio-border-default text-xs font-sans studio-fg-primary focus:outline-none studio-focus-input"
                      />
                    ) : (
                      <span className="text-[11px] font-sans studio-fg-muted">
                        {q.status === "Answered"
                          ? "Awaiting CRA Monitor / Data Manager review"
                          : ""}
                      </span>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
                      <button
                        type="button"
                        onClick={() => onOpenQueryForm(q)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg studio-surface-subtle border studio-border-strong studio-fg-cyan studio-hover-border text-xs font-bold"
                      >
                        <span>Open Form</span>
                        <IconArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                      {q.status === "Open" &&
                        rolePermissions.canRespondToQueries && (
                          <button
                            type="button"
                            onClick={() => onSelectQueryToAnswer(q)}
                            className="px-3 py-1.5 rounded-lg studio-btn-cyan font-bold text-xs"
                          >
                            Respond to Query
                          </button>
                        )}

                      {q.status === "Open" &&
                        rolePermissions.canManageQueries && (
                          <button
                            type="button"
                            onClick={() => onCancelQuery(q.id)}
                            className="px-3 py-1.5 rounded-lg studio-surface-muted border studio-border-strong studio-fg-secondary studio-hover-fg-primary text-xs font-bold"
                          >
                            Cancel Query
                          </button>
                        )}

                      {q.status === "Answered" &&
                        rolePermissions.canManageQueries && (
                          <>
                            <button
                              type="button"
                              onClick={() => onReopenQuery(q.id)}
                              className="px-3 py-1.5 rounded-lg studio-surface-muted border studio-border-strong studio-fg-primary studio-hover-border text-xs font-bold"
                            >
                              Reopen Query
                            </button>
                            <button
                              type="button"
                              onClick={() => onCloseQuery(q.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg studio-btn-cyan font-bold text-xs"
                            >
                              <IconCheck className="w-3.5 h-3.5" />
                              <span>Close Query</span>
                            </button>
                          </>
                        )}

                      {(q.status === "Closed" || q.status === "Cancelled") &&
                        rolePermissions.canManageQueries && (
                          <button
                            type="button"
                            onClick={() => onReopenQuery(q.id)}
                            className="px-3 py-1.5 rounded-lg studio-surface-muted border studio-border-strong studio-fg-primary studio-hover-border text-xs font-bold"
                          >
                            Reopen Query
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="p-5 rounded-2xl studio-surface-subtle border studio-border-default space-y-4">
      <h2 className="text-sm font-bold studio-fg-primary font-mono">
        Part 11-style audit trail (simulation)
      </h2>

      <div className="overflow-x-auto">
        <table className="w-full text-left font-mono text-xs border-collapse">
          <caption className="sr-only">
            Part 11-style audit trail (simulation)
          </caption>
          <thead>
            <tr className="border-b studio-border-default studio-surface-subtle studio-fg-muted">
              <th scope="col" className="p-2.5">
                Timestamp
              </th>
              <th scope="col" className="p-2.5">
                Subject
              </th>
              <th scope="col" className="p-2.5">
                Action
              </th>
              <th scope="col" className="p-2.5">
                Variable
              </th>
              <th scope="col" className="p-2.5">
                Previous Value
              </th>
              <th scope="col" className="p-2.5">
                New Value
              </th>
              <th scope="col" className="p-2.5">
                Actor &amp; Role
              </th>
              <th scope="col" className="p-2.5">
                Justification Reason
              </th>
            </tr>
          </thead>
          <tbody className="divide-y studio-divide-default">
            {auditLog.map((entry) => (
              <tr key={entry.id} className="studio-hover-surface">
                <td className="p-2.5 studio-fg-muted whitespace-nowrap">
                  {entry.timestamp.slice(0, 19)}
                </td>
                <td className="p-2.5 studio-fg-cyan font-bold">
                  {entry.subjectId}
                </td>
                <td className="p-2.5 whitespace-nowrap">
                  {(() => {
                    const actionLabel =
                      entry.actionType || entry.action || "UPDATE";
                    return (
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                          actionLabel === "FORM_UNLOCK"
                            ? "studio-accent-red"
                            : actionLabel === "FORM_LOCK"
                              ? "studio-accent-sky"
                              : "studio-surface-card studio-border-default studio-fg-secondary"
                        }`}
                      >
                        {actionLabel}
                      </span>
                    );
                  })()}
                </td>
                <td className="p-2.5 studio-fg-primary">
                  <div className="flex flex-wrap items-center gap-1">
                    <span>{entry.fieldName}</span>
                    {(() => {
                      const entryForm = entry.formId
                        ? study.forms.find((f) => f.id === entry.formId)
                        : undefined;
                      const effectiveFrk = entry.formRepeatKey || "1";
                      if (
                        entryForm?.isLogForm ||
                        (entry.formRepeatKey && entry.formRepeatKey !== "1")
                      ) {
                        return (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-bold studio-accent-cyan border">
                            Form #{effectiveFrk}
                          </span>
                        );
                      }
                      return null;
                    })()}
                    {entry.itemGroupRepeatKey &&
                      entry.itemGroupRepeatKey !== "1" && (
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold studio-accent-cyan border">
                          Row #{entry.itemGroupRepeatKey}
                        </span>
                      )}
                  </div>
                </td>
                <td className="p-2.5 studio-fg-muted">
                  {String(entry.previousValue ?? "—")}
                </td>
                <td className="p-2.5 studio-fg-emerald font-bold">
                  {String(entry.newValue ?? "—")}
                </td>
                <td className="p-2.5 studio-fg-secondary">
                  <div>{entry.changedBy}</div>
                  <div className="text-[10px] studio-fg-muted">
                    {entry.userRole}
                  </div>
                </td>
                <td className="p-2.5 studio-fg-muted font-sans text-xs">
                  {entry.reasonForChange}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
