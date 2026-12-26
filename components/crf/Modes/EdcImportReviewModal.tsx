"use client";

import React, { useMemo, useState } from "react";
import {
  CommitStagedEdcImportResult,
  EdcImportSchemaScope,
  EdcParsedImportPayload,
  EdcSimulationState,
  EdcUserRole,
  StudyProtocol,
} from "@/lib/crf/types";
import {
  DEFAULT_REPEAT_KEY,
  commitStagedEdcImport,
  getEdcRoleActorLabel,
  stageEdcClinicalImport,
} from "@/lib/crf/edc-simulator";
import { ModalContainer } from "@/components/ui/ModalContainer";
import { NoPhiNotice } from "../NoPhiNotice";
import {
  IconAlertTriangle,
  IconCheck,
  IconLock,
  IconLockOpen,
  IconShieldCheck,
  IconUpload,
  IconX,
} from "@tabler/icons-react";

interface EdcImportReviewModalProps {
  study: StudyProtocol;
  currentSimulationState?: EdcSimulationState;
  payload: EdcParsedImportPayload;
  currentRole: EdcUserRole;
  onChangeRole?: (nextRole: EdcUserRole) => void;
  canReplaceStudySchema?: boolean;
  onClose: () => void;
  onCommit: (result: CommitStagedEdcImportResult) => void;
}

const MAX_REASON_LENGTH = 250;

const EDC_ROLES: EdcUserRole[] = [
  "Site Coordinator",
  "Principal Investigator",
  "CRA Monitor",
  "Data Manager",
];

function formatCellValue(val: string | number | boolean | null): string {
  if (val === null || val === undefined || val === "") return "— (Empty)";
  if (typeof val === "boolean") return val ? "true" : "false";
  return String(val);
}

function formatRepeatContext(
  formRepeatKey: string,
  itemGroupRepeatKey: string
): string | undefined {
  if (
    formRepeatKey === DEFAULT_REPEAT_KEY &&
    itemGroupRepeatKey === DEFAULT_REPEAT_KEY
  ) {
    return undefined;
  }
  return `Form repeat: ${formRepeatKey} · Item group repeat: ${itemGroupRepeatKey}`;
}

export const EdcImportReviewModal: React.FC<EdcImportReviewModalProps> = ({
  study,
  currentSimulationState,
  payload,
  currentRole,
  onChangeRole,
  canReplaceStudySchema = true,
  onClose,
  onCommit,
}) => {
  const [schemaScope, setSchemaScope] =
    useState<EdcImportSchemaScope>("match_forms");
  const [reasonForChange, setReasonForChange] = useState("");
  const [confirmUnlock, setConfirmUnlock] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);

  const effectiveScope: EdcImportSchemaScope =
    payload.sourceFormat === "odm_xml" && canReplaceStudySchema
      ? schemaScope
      : "match_forms";

  const plan = useMemo(
    () =>
      stageEdcClinicalImport({
        study,
        currentSimulationState,
        payload,
        role: currentRole,
        schemaScope: effectiveScope,
      }),
    [study, currentSimulationState, payload, currentRole, effectiveScope]
  );

  const trimmedReason = reasonForChange.trim();
  const canCommit =
    plan.roleGate.allowed &&
    (!plan.roleGate.requiresUnlockConfirmation || confirmUnlock) &&
    trimmedReason.length > 0;

  const totalStructuredDiffs =
    plan.fieldDiffs.length +
    plan.lockDiffs.length +
    plan.signatureDiffs.length +
    plan.sdvDiffs.length;

  const handleConfirmCommit = () => {
    setCommitError(null);
    try {
      const committed = commitStagedEdcImport({
        plan,
        role: currentRole,
        actorName: getEdcRoleActorLabel(currentRole),
        reasonForChange: trimmedReason,
        confirmUnlock,
        timestamp: new Date().toISOString(),
      });
      onCommit(committed);
    } catch (err: unknown) {
      setCommitError(
        err instanceof Error
          ? err.message
          : "Unable to commit staged clinical import."
      );
    }
  };

  const formatBadgeLabel =
    payload.sourceFormat === "odm_xml"
      ? "CDISC ODM-XML"
      : payload.sourceFormat === "snapshot"
        ? "Snapshot CSV"
        : `${payload.sourceFormat.toUpperCase()} CSV`;

  return (
    <ModalContainer
      isOpen={true}
      onClose={onClose}
      titleId="edc-staged-import-review-title"
      maxWidth="max-w-4xl"
      overlayClassName="studio-surface-scrim"
      className="studio-surface-elevated studio-border-strong studio-fg-primary overflow-hidden flex flex-col max-h-[90vh]"
    >
      {/* Modal Header */}
      <div className="px-5 py-4 studio-surface-subtle border-b studio-border-default flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl studio-accent-cyan border flex items-center justify-center shrink-0">
            <IconUpload className="w-4 h-4 studio-fg-cyan" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="edc-staged-import-review-title"
                className="text-sm font-bold studio-fg-primary font-mono truncate"
              >
                Staged Clinical Import Review
              </h3>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold studio-accent-cyan border">
                {formatBadgeLabel}
              </span>
            </div>
            <p className="text-[11px] font-mono studio-fg-muted truncate mt-0.5">
              Source: {plan.fileName} · {plan.incomingSubjectCount} Subjects ·{" "}
              {plan.incomingSignatureCount} Signatures ·{" "}
              {plan.fieldDiffs.length} Cell Diffs
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close staged import review dialog"
          onClick={onClose}
          className="min-h-12 min-w-12 flex items-center justify-center rounded-xl studio-fg-muted studio-hover-fg-primary transition-colors shrink-0"
        >
          <IconX className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Modal Body */}
      <div className="p-5 space-y-4 overflow-y-auto min-h-0 flex-1">
        <NoPhiNotice />

        {/* Active Role & Optional Role Switcher */}
        <div className="p-3 rounded-xl studio-surface-card border studio-border-default flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <IconShieldCheck className="w-4 h-4 studio-fg-cyan shrink-0" />
            <div className="text-xs font-mono min-w-0">
              <span className="studio-fg-muted">Reviewer Role: </span>
              <strong className="studio-fg-primary">{currentRole}</strong>
              <span className="studio-fg-muted">
                {" "}
                · {plan.roleGate.actorLabel}
              </span>
            </div>
          </div>
          {onChangeRole && (
            <div className="flex items-center gap-2">
              <label
                htmlFor="edc-import-reviewer-role"
                className="text-[10px] font-mono uppercase studio-fg-muted"
              >
                Switch Role
              </label>
              <select
                id="edc-import-reviewer-role"
                value={currentRole}
                onChange={(e) => {
                  onChangeRole(e.target.value as EdcUserRole);
                  setConfirmUnlock(false);
                  setCommitError(null);
                }}
                className="px-2.5 py-1.5 rounded-lg studio-surface-subtle border studio-border-strong studio-fg-primary text-xs font-mono"
              >
                {EDC_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Role Blocking Banner */}
        {!plan.roleGate.allowed && plan.roleGate.blockingReason && (
          <div
            role="alert"
            data-testid="edc-import-role-blocked-banner"
            className="p-3.5 rounded-xl studio-accent-red border flex items-start gap-2.5 text-xs font-sans"
          >
            <IconAlertTriangle className="w-4 h-4 studio-fg-red shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="font-mono font-bold studio-fg-red uppercase text-[11px]">
                Role Authorization Required
              </div>
              <p className="studio-fg-primary leading-relaxed">
                {plan.roleGate.blockingReason}
              </p>
            </div>
          </div>
        )}

        {/* PI Data Lock Conflict & Revocation Confirmation Banner */}
        {plan.lockedConflictForms.length > 0 && (
          <div
            data-testid="edc-import-lock-conflict-banner"
            className="p-3.5 rounded-xl studio-accent-amber border space-y-2.5 text-xs"
          >
            <div className="flex items-start gap-2.5">
              <IconLockOpen className="w-4 h-4 studio-fg-amber shrink-0 mt-0.5" />
              <p className="font-sans studio-fg-primary leading-relaxed">
                <strong>
                  {plan.lockedConflictForms.length} target form
                  {plan.lockedConflictForms.length === 1 ? "" : "s"}
                </strong>{" "}
                (
                {plan.lockedConflictForms
                  .map(
                    (c) =>
                      `[${c.formDomain}] ${c.visitName} for Subject ${c.subjectId}`
                  )
                  .join("; ")}
                ) currently sealed under{" "}
                <strong className="font-mono">Locked (PI)</strong>. Confirming
                this import revokes active Data Lock signature records and logs{" "}
                <code className="font-mono">FORM_UNLOCK</code> audit entries.
              </p>
            </div>

            {plan.roleGate.allowed && (
              <label
                htmlFor="edc-import-confirm-unlock"
                className="flex items-center gap-2.5 pt-1 font-mono text-xs studio-fg-primary cursor-pointer"
              >
                <input
                  id="edc-import-confirm-unlock"
                  type="checkbox"
                  checked={confirmUnlock}
                  onChange={(e) => setConfirmUnlock(e.target.checked)}
                  className="h-4 w-4 rounded border studio-border-strong"
                />
                <span>
                  Confirm Principal Investigator Data Lock signature revocation
                </span>
              </label>
            )}
          </div>
        )}

        {/* Protocol Schema Scope Toggle (ODM-XML Imports) */}
        {plan.supportsSchemaScopeToggle && (
          <div
            data-testid="edc-import-schema-scope-section"
            className="p-3.5 rounded-xl studio-surface-card border studio-border-default space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-[11px] font-mono font-bold uppercase tracking-wider studio-fg-primary">
                  Protocol Schema Scope
                </div>
                <p className="text-xs studio-fg-muted font-sans">
                  {plan.hasForeignSchema
                    ? "Foreign ODM-XML protocol metadata detected. Choose whether to merge matching scheduled forms or replace the study schema."
                    : "Choose whether to reconcile incoming ClinicalData onto scheduled forms or replace the active study schema."}
                </p>
              </div>
              {plan.unmappedItemCount > 0 &&
                effectiveScope === "match_forms" && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold studio-accent-amber border">
                    {plan.unmappedItemCount} unmapped foreign item
                    {plan.unmappedItemCount === 1 ? "" : "s"} skipped
                  </span>
                )}
            </div>

            <div
              role="group"
              aria-label="Protocol Schema Scope"
              className="grid grid-cols-1 sm:grid-cols-2 gap-2"
            >
              <button
                type="button"
                aria-pressed={effectiveScope === "match_forms"}
                onClick={() => {
                  setSchemaScope("match_forms");
                  setConfirmUnlock(false);
                }}
                className={`min-h-12 px-3 py-2 rounded-xl text-xs font-mono border transition-all text-left flex items-center justify-between gap-2 ${
                  effectiveScope === "match_forms"
                    ? "studio-btn-cyan font-bold"
                    : "studio-surface-subtle studio-border-default studio-fg-muted studio-hover-fg-primary"
                }`}
              >
                <span>Match Scheduled Forms</span>
                {effectiveScope === "match_forms" && (
                  <IconCheck className="w-4 h-4 shrink-0" />
                )}
              </button>
              <button
                type="button"
                disabled={!canReplaceStudySchema}
                aria-pressed={effectiveScope === "replace_schema"}
                onClick={() => {
                  setSchemaScope("replace_schema");
                  setConfirmUnlock(false);
                }}
                className={`min-h-12 px-3 py-2 rounded-xl text-xs font-mono border transition-all text-left flex items-center justify-between gap-2 disabled:opacity-40 disabled:cursor-not-allowed ${
                  effectiveScope === "replace_schema"
                    ? "studio-btn-cyan font-bold"
                    : "studio-surface-subtle studio-border-default studio-fg-muted studio-hover-fg-primary"
                }`}
              >
                <span>Replace Study Schema</span>
                {effectiveScope === "replace_schema" && (
                  <IconCheck className="w-4 h-4 shrink-0" />
                )}
              </button>
            </div>
          </div>
        )}

        {/* Diff Table */}
        <div className="rounded-xl border studio-border-default studio-surface-card overflow-x-auto max-h-72 overflow-y-auto">
          <table
            data-testid="edc-staged-import-diff-table"
            className="w-full text-left border-collapse font-mono text-xs"
          >
            <caption className="sr-only">
              Staged clinical import field, lock, signature, and SDV differences
            </caption>
            <thead className="sticky top-0 studio-surface-subtle border-b studio-border-default studio-fg-muted text-[10px] uppercase">
              <tr>
                <th scope="col" className="p-2.5">
                  Subject &amp; Visit
                </th>
                <th scope="col" className="p-2.5">
                  Form / Variable
                </th>
                <th scope="col" className="p-2.5">
                  Current
                </th>
                <th scope="col" className="p-2.5">
                  Incoming
                </th>
              </tr>
            </thead>
            <tbody className="divide-y studio-divide-default">
              {plan.fieldDiffs.map((diff) => (
                <tr key={`fld-${diff.key}`} className="studio-hover-surface">
                  <td className="p-2.5 align-top">
                    <div className="font-bold studio-fg-cyan">
                      {diff.subjectId}
                    </div>
                    <div className="text-[10px] studio-fg-muted">
                      {diff.visitName}
                    </div>
                  </td>
                  <td className="p-2.5 align-top">
                    <div className="font-bold studio-fg-primary">
                      [{diff.formDomain}] {diff.variableName}
                    </div>
                    <div className="text-[10px] studio-fg-muted font-sans">
                      {diff.fieldLabel}
                    </div>
                    <div className="text-[10px] studio-fg-muted">
                      {formatRepeatContext(
                        diff.formRepeatKey,
                        diff.itemGroupRepeatKey
                      )}
                    </div>
                  </td>
                  <td className="p-2.5 align-top studio-fg-red line-through">
                    {formatCellValue(diff.previousValue)}
                  </td>
                  <td className="p-2.5 align-top studio-fg-emerald font-bold">
                    {formatCellValue(diff.newValue)}
                  </td>
                </tr>
              ))}

              {plan.lockDiffs.map((lock) => (
                <tr
                  key={`lock-${lock.lockKey}`}
                  className="studio-hover-surface"
                >
                  <td className="p-2.5 align-top">
                    <div className="font-bold studio-fg-cyan">
                      {lock.subjectId}
                    </div>
                    <div className="text-[10px] studio-fg-muted">
                      {lock.visitName}
                    </div>
                  </td>
                  <td className="p-2.5 align-top">
                    <span className="inline-flex items-center gap-1 font-bold studio-fg-primary">
                      <IconLock className="w-3.5 h-3.5 studio-fg-sky" />
                      <span>[{lock.formDomain}] Form Lock</span>
                    </span>
                  </td>
                  <td className="p-2.5 align-top studio-fg-muted">
                    {lock.previousLocked ? "Locked (PI)" : "Unlocked"}
                  </td>
                  <td
                    className={`p-2.5 align-top font-bold ${
                      lock.newLocked ? "studio-fg-sky" : "studio-fg-amber"
                    }`}
                  >
                    {lock.newLocked ? "Locked (PI)" : "Unlocked"}
                  </td>
                </tr>
              ))}

              {plan.signatureDiffs.map((sig) => (
                <tr key={`sig-${sig.id}`} className="studio-hover-surface">
                  <td className="p-2.5 align-top">
                    <div className="font-bold studio-fg-cyan">
                      {sig.subjectId}
                    </div>
                    <div className="text-[10px] studio-fg-muted">
                      {sig.visitName}
                    </div>
                  </td>
                  <td className="p-2.5 align-top">
                    <span className="font-bold studio-fg-primary">
                      [{sig.formDomain}] Electronic Signature
                    </span>
                  </td>
                  <td className="p-2.5 align-top studio-fg-muted">
                    {sig.previousDigest ? sig.previousDigest : "Unsigned"}
                  </td>
                  <td
                    className={`p-2.5 align-top font-bold ${
                      sig.transition === "revoked"
                        ? "studio-fg-red"
                        : "studio-fg-emerald"
                    }`}
                  >
                    {sig.transition === "revoked"
                      ? "Revoked"
                      : `${sig.newDigest} (${sig.newSignedBy || "PI"})`}
                  </td>
                </tr>
              ))}

              {plan.sdvDiffs.map((sdv) => (
                <tr key={`sdv-${sdv.cellKey}`} className="studio-hover-surface">
                  <td className="p-2.5 align-top">
                    <div className="font-bold studio-fg-cyan">
                      {sdv.subjectId}
                    </div>
                    <div className="text-[10px] studio-fg-muted">
                      {sdv.visitName}
                    </div>
                  </td>
                  <td className="p-2.5 align-top font-bold studio-fg-primary">
                    [{sdv.formDomain}] SDV ({sdv.variableName})
                    <div className="text-[10px] studio-fg-muted">
                      {formatRepeatContext(
                        sdv.formRepeatKey,
                        sdv.itemGroupRepeatKey
                      )}
                    </div>
                  </td>
                  <td className="p-2.5 align-top studio-fg-muted">
                    {sdv.previousVerified ? "SDV Verified" : "Unverified"}
                  </td>
                  <td className="p-2.5 align-top font-bold studio-fg-emerald">
                    {sdv.newVerified ? "SDV Verified" : "Unverified"}
                  </td>
                </tr>
              ))}

              {(plan.addedQueryCount > 0 || plan.addedAuditCount > 0) && (
                <tr className="studio-hover-surface">
                  <td className="p-2.5 studio-fg-cyan font-bold">
                    Ledger Records
                  </td>
                  <td className="p-2.5 studio-fg-primary">
                    Queries &amp; Audit Entries
                  </td>
                  <td className="p-2.5 studio-fg-muted">Current Ledger</td>
                  <td className="p-2.5 studio-fg-emerald font-bold">
                    +{plan.addedQueryCount} Queries · +{plan.addedAuditCount}{" "}
                    Audit Rows
                  </td>
                </tr>
              )}

              {totalStructuredDiffs === 0 &&
                plan.addedQueryCount === 0 &&
                plan.addedAuditCount === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="p-4 text-center studio-fg-muted font-sans"
                    >
                      Incoming payload matches current captured values, locks,
                      and signatures ({plan.incomingQueryCount} queries,{" "}
                      {plan.incomingAuditCount} audit rows).
                    </td>
                  </tr>
                )}
            </tbody>
          </table>
        </div>

        {/* Mandatory Audit Justification */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="edc-import-justification"
              className="text-[11px] font-mono uppercase tracking-wider studio-fg-primary font-bold"
            >
              Reason for Import Justification{" "}
              <span className="studio-fg-red">*</span>
            </label>
            <span className="text-[10px] font-mono studio-fg-muted">
              {reasonForChange.length} / {MAX_REASON_LENGTH}
            </span>
          </div>
          <textarea
            id="edc-import-justification"
            rows={2}
            maxLength={MAX_REASON_LENGTH}
            value={reasonForChange}
            onChange={(e) => setReasonForChange(e.target.value)}
            placeholder="Document clinical rationale for applying staged records (e.g., External site transfer reconciliation)..."
            className="w-full px-3 py-2 text-xs studio-surface-card border studio-border-strong rounded-xl studio-fg-primary font-sans studio-focus-input focus:outline-none resize-none"
          />
        </div>

        {commitError && (
          <div
            role="alert"
            className="p-2.5 rounded-xl studio-accent-red border text-xs font-mono"
          >
            {commitError}
          </div>
        )}
      </div>

      {/* Modal Footer */}
      <div className="px-5 py-3.5 studio-surface-subtle border-t studio-border-default flex items-center justify-end gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="min-h-12 px-4 py-2 rounded-xl studio-surface-muted studio-hover-active studio-fg-secondary text-xs font-mono font-semibold transition-colors"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!canCommit}
          onClick={handleConfirmCommit}
          className="min-h-12 px-4 py-2 rounded-xl studio-btn-cyan text-xs font-mono font-bold inline-flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {plan.lockedConflictForms.length > 0 ? (
            <>
              <IconLockOpen className="w-4 h-4" />
              <span>Revoke Lock &amp; Commit Import</span>
            </>
          ) : (
            <>
              <IconCheck className="w-4 h-4" />
              <span>Commit Staged Import</span>
            </>
          )}
        </button>
      </div>
    </ModalContainer>
  );
};
