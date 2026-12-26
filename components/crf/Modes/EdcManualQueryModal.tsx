"use client";

import React, { useMemo, useState } from "react";
import { EDCQuery, EdcUserRole, StudyProtocol } from "@/lib/crf/types";
import {
  getEdcRoleActorLabel,
  getScheduledFormsForVisit,
} from "@/lib/crf/edc-simulator";
import { ModalContainer } from "@/components/ui/ModalContainer";
import { IconAlertTriangle, IconX } from "@tabler/icons-react";

interface ManualQueryDraftSubmission {
  subjectId: string;
  visitId: string;
  formId: string;
  fieldId: string;
  fieldName: string;
  severity: EDCQuery["severity"];
  message: string;
}

interface EdcManualQueryModalProps {
  study: StudyProtocol;
  availableSubjects: string[];
  defaultSubjectId: string;
  defaultVisitId: string;
  defaultFormId: string;
  currentRole: EdcUserRole;
  onClose: () => void;
  onSubmit: (submission: ManualQueryDraftSubmission) => void;
}

export const EdcManualQueryModal: React.FC<EdcManualQueryModalProps> = ({
  study,
  availableSubjects,
  defaultSubjectId,
  defaultVisitId,
  defaultFormId,
  currentRole,
  onClose,
  onSubmit,
}) => {
  const initialVisitId = defaultVisitId || study.visits[0]?.id || "";
  const initialScheduledForms = getScheduledFormsForVisit(
    study,
    initialVisitId
  );
  const initialForm =
    initialScheduledForms.find((f) => f.id === defaultFormId) ||
    initialScheduledForms[0] ||
    study.forms.find((f) => f.id === defaultFormId) ||
    study.forms[0];
  const initialFields = initialForm
    ? initialForm.sections.flatMap((s) => s.fields)
    : [];

  const [manualQuerySubjectId, setManualQuerySubjectId] = useState(
    defaultSubjectId || availableSubjects[0] || "001-101"
  );
  const [manualQueryVisitId, setManualQueryVisitId] = useState(initialVisitId);
  const [manualQueryFormId, setManualQueryFormId] = useState(
    initialForm?.id || ""
  );
  const [manualQueryFieldId, setManualQueryFieldId] = useState(
    initialFields[0]?.id || ""
  );
  const [manualQuerySeverity, setManualQuerySeverity] =
    useState<EDCQuery["severity"]>("warning");
  const [manualQueryMessage, setManualQueryMessage] = useState("");

  const scheduledFormsForVisit = useMemo(
    () => getScheduledFormsForVisit(study, manualQueryVisitId),
    [study, manualQueryVisitId]
  );

  const unscheduledFormsForVisit = useMemo(
    () =>
      study.forms.filter(
        (f) => !scheduledFormsForVisit.some((sf) => sf.id === f.id)
      ),
    [study.forms, scheduledFormsForVisit]
  );

  const manualQueryForm = useMemo(
    () =>
      study.forms.find((f) => f.id === manualQueryFormId) ||
      scheduledFormsForVisit[0] ||
      study.forms[0],
    [study.forms, scheduledFormsForVisit, manualQueryFormId]
  );

  const isSelectedFormUnscheduled = useMemo(
    () =>
      Boolean(
        manualQueryForm &&
        !scheduledFormsForVisit.some((sf) => sf.id === manualQueryForm.id)
      ),
    [manualQueryForm, scheduledFormsForVisit]
  );

  const manualQueryFields = useMemo(
    () =>
      manualQueryForm ? manualQueryForm.sections.flatMap((s) => s.fields) : [],
    [manualQueryForm]
  );

  const handleVisitChange = (nextVisitId: string) => {
    setManualQueryVisitId(nextVisitId);
    const nextScheduled = getScheduledFormsForVisit(study, nextVisitId);
    if (
      nextScheduled.length > 0 &&
      !nextScheduled.some((sf) => sf.id === manualQueryFormId)
    ) {
      const preferredForm = nextScheduled[0]!;
      setManualQueryFormId(preferredForm.id);
      const firstField = preferredForm.sections.flatMap((s) => s.fields)[0];
      setManualQueryFieldId(firstField?.id || "");
    }
  };

  const handleSubmit = () => {
    if (!manualQueryMessage.trim()) return;
    const resolvedFormId = manualQueryForm?.id || defaultFormId;
    const resolvedField =
      manualQueryFields.find((f) => f.id === manualQueryFieldId) ||
      manualQueryFields[0];
    if (!resolvedField) return;

    onSubmit({
      subjectId: manualQuerySubjectId || defaultSubjectId,
      visitId: manualQueryVisitId || defaultVisitId,
      formId: resolvedFormId,
      fieldId: resolvedField.id,
      fieldName: resolvedField.variableName || resolvedField.label,
      severity: manualQuerySeverity,
      message: manualQueryMessage,
    });
  };

  return (
    <ModalContainer
      isOpen={true}
      onClose={onClose}
      titleId="manual-query-dialog-title"
      maxWidth="max-w-md"
      overlayClassName="studio-surface-scrim"
      className="studio-surface-elevated studio-border-strong studio-fg-primary overflow-hidden"
    >
      <div className="px-5 py-3.5 studio-surface-subtle border-b studio-border-default flex items-center justify-between gap-2">
        <h3
          id="manual-query-dialog-title"
          className="text-sm font-bold studio-fg-primary font-mono"
        >
          Raise Manual Discrepancy Query
        </h3>
        <button
          type="button"
          aria-label="Close manual query dialog"
          onClick={onClose}
          className="min-h-12 min-w-12 flex items-center justify-center rounded-xl studio-fg-muted studio-hover-fg-primary transition-colors shrink-0"
        >
          <IconX className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-4">
        <p className="text-xs studio-fg-muted font-sans">
          Raising manual query as{" "}
          <span className="font-semibold studio-fg-primary">{currentRole}</span>{" "}
          · {getEdcRoleActorLabel(currentRole)}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
          <div>
            <label
              htmlFor="manual-query-subject"
              className="block text-[10px] studio-fg-muted mb-1"
            >
              Subject ID
            </label>
            <select
              id="manual-query-subject"
              value={manualQuerySubjectId}
              onChange={(e) => setManualQuerySubjectId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg studio-surface-subtle border studio-border-strong studio-fg-primary text-xs"
            >
              {availableSubjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="manual-query-visit"
              className="block text-[10px] studio-fg-muted mb-1"
            >
              Visit
            </label>
            <select
              id="manual-query-visit"
              value={manualQueryVisitId}
              onChange={(e) => handleVisitChange(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg studio-surface-subtle border studio-border-strong studio-fg-primary text-xs"
            >
              {study.visits.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between gap-1 mb-1">
              <label
                htmlFor="manual-query-form"
                className="block text-[10px] studio-fg-muted"
              >
                CRF Form
              </label>
              {isSelectedFormUnscheduled && (
                <span
                  data-testid="manual-query-unscheduled-badge"
                  className="px-1.5 py-0.5 rounded text-[9px] font-bold studio-accent-amber border"
                >
                  Unscheduled Override
                </span>
              )}
            </div>
            <select
              id="manual-query-form"
              value={manualQueryForm?.id || manualQueryFormId}
              onChange={(e) => {
                const nextFormId = e.target.value;
                setManualQueryFormId(nextFormId);
                const nextForm = study.forms.find((f) => f.id === nextFormId);
                const firstField = nextForm?.sections.flatMap(
                  (s) => s.fields
                )[0];
                setManualQueryFieldId(firstField?.id || "");
              }}
              className="w-full px-2.5 py-1.5 rounded-lg studio-surface-subtle border studio-border-strong studio-fg-primary text-xs"
            >
              {scheduledFormsForVisit.length > 0 && (
                <optgroup label="Scheduled for Visit">
                  {scheduledFormsForVisit.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.domain})
                    </option>
                  ))}
                </optgroup>
              )}
              {unscheduledFormsForVisit.length > 0 && (
                <optgroup label="Unscheduled Override Forms">
                  {unscheduledFormsForVisit.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.domain}) — Unscheduled
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div>
            <label
              htmlFor="manual-query-field"
              className="block text-[10px] studio-fg-muted mb-1"
            >
              Target Variable
            </label>
            <select
              id="manual-query-field"
              value={manualQueryFieldId}
              onChange={(e) => setManualQueryFieldId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg studio-surface-subtle border studio-border-strong studio-fg-primary text-xs"
            >
              {manualQueryFields.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.variableName} — {f.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isSelectedFormUnscheduled && (
          <div className="p-2.5 rounded-xl studio-accent-amber border flex items-start gap-2 text-xs font-sans">
            <IconAlertTriangle className="w-4 h-4 studio-fg-amber shrink-0 mt-0.5" />
            <span>
              <strong>[{manualQueryForm?.domain}]</strong> is not scheduled in
              the Schedule of Activities for this visit. This discrepancy query
              will surface in the Subject Matrix unscheduled lane.
            </span>
          </div>
        )}

        <div>
          <label
            htmlFor="manual-query-severity"
            className="block text-[10px] font-mono studio-fg-muted mb-1"
          >
            Severity
          </label>
          <select
            id="manual-query-severity"
            value={manualQuerySeverity}
            onChange={(e) =>
              setManualQuerySeverity(e.target.value as EDCQuery["severity"])
            }
            className="w-full px-2.5 py-1.5 rounded-lg studio-surface-subtle border studio-border-strong studio-fg-primary text-xs font-mono"
          >
            <option value="warning">Warning</option>
            <option value="error">Error</option>
            <option value="info">Info</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="manual-query-message"
            className="block text-[10px] font-mono studio-fg-muted mb-1"
          >
            Discrepancy Query Message
          </label>
          <textarea
            id="manual-query-message"
            rows={3}
            value={manualQueryMessage}
            onChange={(e) => setManualQueryMessage(e.target.value)}
            placeholder="Describe source discrepancy or missing clarification needed from site..."
            className="w-full px-3 py-2 text-xs studio-surface-subtle border studio-border-strong rounded-lg studio-fg-primary font-sans studio-focus-input focus:outline-none"
          />
        </div>
      </div>

      <div className="px-5 py-3.5 studio-surface-subtle border-t studio-border-default flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="min-h-12 px-4 py-2 rounded-xl studio-surface-muted studio-hover-active studio-fg-secondary text-xs font-mono font-semibold"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!manualQueryMessage.trim()}
          onClick={handleSubmit}
          className="min-h-12 px-4 py-2 rounded-xl studio-btn-cyan font-bold text-xs font-mono disabled:opacity-40"
        >
          Submit Manual Query
        </button>
      </div>
    </ModalContainer>
  );
};
