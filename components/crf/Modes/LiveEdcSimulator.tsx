"use client";

import React, { useId, useMemo, useState } from "react";
import { buildRovingTabpanelProps } from "@/hooks/useRovingTablist";
import {
  CRFField,
  EDCQuery,
  EdcSimulationActionInput,
  EdcSimulationState,
  EdcUserRole,
  StudyProtocol,
} from "@/lib/crf/types";
import {
  DEFAULT_EDC_SUBJECTS,
  DEFAULT_REPEAT_KEY,
  type RepeatScopeQuery,
  buildSimulationCellKey,
  buildSubjectFieldValues,
  dispatchEdcSimulationAction,
  evaluateDerivedFormValues,
  getActiveRepeatKey,
  getEdcRoleActorLabel,
  getEdcRolePermissions,
  getFormSignatureStatus,
  getScheduledFormsForVisit,
  listActiveRepeatKeys,
  seedEdcSimulationState,
  validateEdcFormSubmission,
} from "@/lib/crf/edc-simulator";
import {
  CDISC_NULL_FLAVORS,
  describeFieldConditionalState,
  formatPrecisionDate,
  isCdiscNullFlavor,
  parsePrecisionDate,
  resolveFormConditionalState,
} from "@/lib/crf/core";
import { NoPhiNotice } from "../NoPhiNotice";
import { EdcClinicalDataExchangePanel } from "./EdcClinicalDataExchangePanel";
import { EdcLedgerViews } from "./EdcLedgerViews";
import { EdcLogFormTable } from "./EdcLogFormTable";
import { EdcManualQueryModal } from "./EdcManualQueryModal";
import { EdcRepeatingSectionHeader } from "./EdcRepeatingSectionHeader";
import { EdcRepeatingTableInput } from "./EdcRepeatingTableInput";
import { EdcUnlockRevocationModal } from "./EdcUnlockRevocationModal";
import { useAnnouncer } from "@/components/providers/A11yProvider";
import { ModalContainer } from "@/components/ui/ModalContainer";
import {
  IconAlertTriangle,
  IconCheck,
  IconDeviceFloppy,
  IconEyeOff,
  IconFileText,
  IconHistory,
  IconInfoCircle,
  IconLock,
  IconLockOpen,
  IconMessageCircleQuestion,
  IconPlus,
  IconShieldCheck,
  IconTable,
  IconX,
} from "@tabler/icons-react";
import { TooltipButton } from "@/components/ui/Tooltip";

interface LiveEdcSimulatorProps {
  study: StudyProtocol;
  simulationState?: EdcSimulationState;
  onDispatchSimulationAction?: (
    action: EdcSimulationActionInput,
    dispatcher?: (
      prev: StudyProtocol,
      input: EdcSimulationActionInput,
      nowIso: string
    ) => StudyProtocol
  ) => void;
  onUpdateSimulationState?: (nextState: EdcSimulationState) => void;
  onReplaceStudy?: (nextStudy: StudyProtocol) => void;
}

type EdcSubView = "form_entry" | "subject_matrix" | "audit_trail" | "queries";

export const LiveEdcSimulator: React.FC<LiveEdcSimulatorProps> = ({
  study,
  simulationState,
  onDispatchSimulationAction,
  onUpdateSimulationState,
  onReplaceStudy,
}) => {
  const { announce } = useAnnouncer();
  const repeatingSectionIdPrefix = useId();
  const [subView, setSubView] = useState<EdcSubView>("form_entry");
  const [subjectId, setSubjectId] = useState("001-101");
  const [newSubjectInput, setNewSubjectInput] = useState("");
  const [isAddingSubject, setIsAddingSubject] = useState(false);
  const [activeVisitId, setActiveVisitId] = useState<string>(
    study.visits[0]?.id || ""
  );
  const [activeFormId, setActiveFormId] = useState<string>(
    study.forms[0]?.id || ""
  );
  const [unscheduledFormOverrideId, setUnscheduledFormOverrideId] = useState<
    string | null
  >(null);
  const [currentRole, setCurrentRole] =
    useState<EdcUserRole>("Site Coordinator");

  // Uncontrolled fallback state used only when mounted standalone without a parent reducer dispatcher
  const [uncontrolledEntry, setUncontrolledEntry] = useState<{
    study: StudyProtocol;
    state: EdcSimulationState;
  } | null>(null);

  const activeUncontrolledState =
    !onDispatchSimulationAction &&
    simulationState === undefined &&
    study.simulationState === undefined &&
    uncontrolledEntry?.study === study
      ? uncontrolledEntry.state
      : undefined;

  const rawSimState =
    simulationState ?? study.simulationState ?? activeUncontrolledState;

  const resolvedSimState = useMemo(
    () => seedEdcSimulationState(study, rawSimState),
    [study, rawSimState]
  );

  const dispatchAction = (action: EdcSimulationActionInput) => {
    if (onDispatchSimulationAction) {
      onDispatchSimulationAction(action, dispatchEdcSimulationAction);
      return;
    }
    const nextStudy = dispatchEdcSimulationAction(
      { ...study, simulationState: rawSimState },
      action
    );
    const nextState =
      nextStudy.simulationState ?? seedEdcSimulationState(study, rawSimState);
    setUncontrolledEntry({ study, state: nextState });
    onUpdateSimulationState?.(nextState);
  };

  const availableSubjects = useMemo(
    () => resolvedSimState.availableSubjects || [...DEFAULT_EDC_SUBJECTS],
    [resolvedSimState.availableSubjects]
  );

  const effectiveSubjectId = availableSubjects.includes(subjectId)
    ? subjectId
    : availableSubjects[0] || "001-101";

  const effectiveVisit = useMemo(
    () => study.visits.find((v) => v.id === activeVisitId) || study.visits[0],
    [study.visits, activeVisitId]
  );
  const effectiveVisitId = effectiveVisit?.id || "";

  const scheduledForms = useMemo(
    () => getScheduledFormsForVisit(study, effectiveVisitId),
    [study, effectiveVisitId]
  );

  const explicitUnscheduledForm = useMemo(
    () =>
      unscheduledFormOverrideId &&
      !scheduledForms.some((f) => f.id === unscheduledFormOverrideId)
        ? study.forms.find((f) => f.id === unscheduledFormOverrideId)
        : undefined,
    [unscheduledFormOverrideId, scheduledForms, study.forms]
  );

  const activeForm = useMemo(
    () =>
      explicitUnscheduledForm ||
      scheduledForms.find((f) => f.id === activeFormId) ||
      scheduledForms[0],
    [explicitUnscheduledForm, scheduledForms, activeFormId]
  );
  const effectiveFormId = activeForm?.id || "";

  const logFormScope = useMemo<RepeatScopeQuery | null>(
    () =>
      activeForm?.isLogForm
        ? {
            scope: "form",
            subjectId: effectiveSubjectId,
            visitId: effectiveVisitId,
            formId: effectiveFormId,
          }
        : null,
    [
      activeForm?.isLogForm,
      effectiveSubjectId,
      effectiveVisitId,
      effectiveFormId,
    ]
  );

  const logFormRowKeys = useMemo(
    () =>
      logFormScope
        ? listActiveRepeatKeys(study, resolvedSimState, logFormScope)
        : [DEFAULT_REPEAT_KEY],
    [study, resolvedSimState, logFormScope]
  );

  const activeFormRepeatKey = useMemo(
    () =>
      logFormScope
        ? getActiveRepeatKey(study, resolvedSimState, logFormScope)
        : DEFAULT_REPEAT_KEY,
    [study, resolvedSimState, logFormScope]
  );

  const effectiveFormValues = useMemo(
    () =>
      evaluateDerivedFormValues(
        activeForm,
        effectiveSubjectId,
        effectiveVisitId,
        resolvedSimState.formValues || {}
      ),
    [
      activeForm,
      effectiveSubjectId,
      effectiveVisitId,
      resolvedSimState.formValues,
    ]
  );

  const sdvMap = useMemo(
    () => resolvedSimState.sdvMap || {},
    [resolvedSimState.sdvMap]
  );
  const queries = useMemo(
    () => resolvedSimState.queries || [],
    [resolvedSimState.queries]
  );
  const auditLog = useMemo(
    () => resolvedSimState.auditLog || [],
    [resolvedSimState.auditLog]
  );

  const signatureStatus = useMemo(
    () =>
      getFormSignatureStatus(
        resolvedSimState,
        effectiveSubjectId,
        effectiveVisitId,
        effectiveFormId
      ),
    [resolvedSimState, effectiveSubjectId, effectiveVisitId, effectiveFormId]
  );

  const rolePermissions = useMemo(
    () =>
      getEdcRolePermissions(currentRole, {
        isLocked: signatureStatus.isLocked,
      }),
    [currentRole, signatureStatus.isLocked]
  );

  const currentSimSnapshot = useMemo<EdcSimulationState>(
    () => ({
      ...resolvedSimState,
      availableSubjects,
      formValues: effectiveFormValues,
    }),
    [resolvedSimState, availableSubjects, effectiveFormValues]
  );

  // Reason For Change Modal State
  const [pendingChange, setPendingChange] = useState<{
    field: CRFField;
    oldVal: string | number | boolean | null;
    newVal: string | number | boolean | null;
    formRepeatKey: string;
    itemGroupRepeatKey: string;
  } | null>(null);
  const [changeReasonInput, setChangeReasonInput] = useState(
    "Transcription correction against source chart"
  );

  // PI Unlock & Signature Revocation Modal State
  const [isUnlockModalOpen, setIsUnlockModalOpen] = useState(false);

  // Query Response Modal State
  const [activeQueryToAnswer, setActiveQueryToAnswer] =
    useState<EDCQuery | null>(null);
  const [queryResponseText, setQueryResponseText] = useState("");
  const [queryResolutionNotes, setQueryResolutionNotes] = useState<
    Record<string, string>
  >({});

  // Manual Query Modal State
  const [isManualQueryModalOpen, setIsManualQueryModalOpen] = useState(false);

  // 3-Tier Missing Data & Validation State
  const [validationErrors, setValidationErrors] = useState<
    Record<string, string>
  >({});
  const [saveStatus, setSaveStatus] = useState<{
    type: "success" | "error";
    message: string;
    hardStops?: string[];
    autoQueries?: string[];
  } | null>(null);

  const clearTransientValidation = () => {
    setValidationErrors({});
    setSaveStatus(null);
  };

  const jumpToQueryForm = (query: EDCQuery) => {
    const targetScheduled = getScheduledFormsForVisit(study, query.visitId);
    const isScheduledTarget = targetScheduled.some(
      (f) => f.id === query.formId
    );
    setSubjectId(query.subjectId);
    setActiveVisitId(query.visitId);
    setActiveFormId(query.formId);
    setUnscheduledFormOverrideId(isScheduledTarget ? null : query.formId);
    clearTransientValidation();
    setSubView("form_entry");
    announce(
      `Opened ${query.fieldName} form for Subject ${query.subjectId}.`,
      "polite"
    );
  };

  const openManualQueryModal = () => {
    setIsManualQueryModalOpen(true);
  };

  const handleRaiseManualQuery = (submission: {
    subjectId: string;
    visitId: string;
    formId: string;
    fieldId: string;
    fieldName: string;
    severity: EDCQuery["severity"];
    message: string;
  }) => {
    dispatchAction({
      type: "RAISE_QUERY",
      input: {
        subjectId: submission.subjectId,
        visitId: submission.visitId,
        formId: submission.formId,
        fieldId: submission.fieldId,
        fieldName: submission.fieldName,
        severity: submission.severity,
        message: submission.message,
        actor: getEdcRoleActorLabel(currentRole),
        userRole: currentRole,
        formRepeatKey:
          submission.subjectId === effectiveSubjectId &&
          submission.visitId === effectiveVisitId &&
          submission.formId === effectiveFormId
            ? activeFormRepeatKey
            : undefined,
      },
    });
    setIsManualQueryModalOpen(false);
    setSubView("queries");
    announce("Manual discrepancy query raised.", "polite");
  };

  const handleSubmitQueryAnswer = () => {
    if (!activeQueryToAnswer || !queryResponseText.trim()) return;
    dispatchAction({
      type: "ANSWER_QUERY",
      input: {
        queryId: activeQueryToAnswer.id,
        response: queryResponseText,
        actor: getEdcRoleActorLabel(currentRole),
        userRole: currentRole,
      },
    });
    setActiveQueryToAnswer(null);
    setQueryResponseText("");
    announce("Discrepancy query response recorded.", "polite");
  };

  const handleCloseQuery = (queryId: string) => {
    const note = queryResolutionNotes[queryId];
    dispatchAction({
      type: "CLOSE_QUERY",
      input: {
        queryId,
        actor: getEdcRoleActorLabel(currentRole),
        userRole: currentRole,
        resolutionReason: note,
      },
    });
    setQueryResolutionNotes((prev) => {
      const copy = { ...prev };
      delete copy[queryId];
      return copy;
    });
    announce("Discrepancy query closed.", "polite");
  };

  const handleCancelQuery = (queryId: string) => {
    const note = queryResolutionNotes[queryId];
    dispatchAction({
      type: "CANCEL_QUERY",
      input: {
        queryId,
        actor: getEdcRoleActorLabel(currentRole),
        userRole: currentRole,
        resolutionReason: note,
      },
    });
    setQueryResolutionNotes((prev) => {
      const copy = { ...prev };
      delete copy[queryId];
      return copy;
    });
    announce("Discrepancy query cancelled.", "polite");
  };

  const handleReopenQuery = (queryId: string) => {
    const note = queryResolutionNotes[queryId];
    dispatchAction({
      type: "REOPEN_QUERY",
      input: {
        queryId,
        actor: getEdcRoleActorLabel(currentRole),
        userRole: currentRole,
        reason: note,
      },
    });
    setQueryResolutionNotes((prev) => {
      const copy = { ...prev };
      delete copy[queryId];
      return copy;
    });
    announce("Discrepancy query reopened.", "polite");
  };

  const handleApplyImportedSimulationState = (
    importedSim: EdcSimulationState,
    source: "odm" | "csv"
  ) => {
    const mergedState: EdcSimulationState = {
      availableSubjects:
        importedSim.availableSubjects ?? resolvedSimState.availableSubjects,
      formValues: importedSim.formValues ?? resolvedSimState.formValues,
      sdvMap: importedSim.sdvMap ?? resolvedSimState.sdvMap,
      lockedForms: importedSim.lockedForms ?? resolvedSimState.lockedForms,
      queries: importedSim.queries ?? resolvedSimState.queries,
      auditLog: importedSim.auditLog ?? resolvedSimState.auditLog,
      signatures: importedSim.signatures ?? resolvedSimState.signatures,
      repeatInstances:
        importedSim.repeatInstances ?? resolvedSimState.repeatInstances,
      activeRepeatKeys:
        importedSim.activeRepeatKeys ?? resolvedSimState.activeRepeatKeys,
      retiredRepeatKeys:
        importedSim.retiredRepeatKeys ?? resolvedSimState.retiredRepeatKeys,
    };

    dispatchAction({
      type: "REPLACE_SIMULATION_STATE",
      simulationState: mergedState,
    });

    if (
      source === "odm" &&
      importedSim.availableSubjects &&
      importedSim.availableSubjects.length > 0 &&
      !importedSim.availableSubjects.includes(effectiveSubjectId)
    ) {
      setSubjectId(importedSim.availableSubjects[0]);
    }
  };

  // Values for the active subject, keyed by both field id and variable name,
  // plus cross-visit keys. Shared by formula evaluation, edit checks and the
  // conditional visibility runtime so all three see identical inputs.
  const subjectVals = useMemo(
    () =>
      buildSubjectFieldValues(
        activeForm,
        effectiveSubjectId,
        effectiveVisitId,
        effectiveFormValues,
        activeFormRepeatKey
      ),
    [
      activeForm,
      effectiveSubjectId,
      effectiveVisitId,
      effectiveFormValues,
      activeFormRepeatKey,
    ]
  );

  /**
   * Conditional show/hide/require state (#670). One resolution per render
   * feeds both the rendered controls and the save-time validator, so the two
   * can never disagree about whether a field is on screen or mandatory.
   */
  const conditionalState = useMemo(() => {
    if (!activeForm) return null;
    return resolveFormConditionalState(
      activeForm.sections.flatMap((s) => s.fields),
      activeForm.rules || [],
      subjectVals,
      effectiveVisitId
    );
  }, [activeForm, subjectVals, effectiveVisitId]);

  const applyValueChange = (
    field: CRFField,
    _oldVal: string | number | boolean | null,
    newVal: string | number | boolean | null,
    reason: string,
    formRepeatKey: string = activeFormRepeatKey,
    itemGroupRepeatKey: string = DEFAULT_REPEAT_KEY
  ) => {
    if (!activeForm || !rolePermissions.canEditActiveForm) return;
    dispatchAction({
      type: "UPDATE_FIELD_VALUE",
      subjectId: effectiveSubjectId,
      visitId: effectiveVisitId,
      formId: activeForm.id,
      fieldId: field.id,
      value: newVal,
      role: currentRole,
      reasonForChange: reason,
      formRepeatKey,
      itemGroupRepeatKey,
    });
    setPendingChange(null);
  };

  const handleFieldChange = (
    field: CRFField,
    rawValue: string | number | boolean | null,
    formRepeatKey: string = activeFormRepeatKey,
    itemGroupRepeatKey: string = DEFAULT_REPEAT_KEY
  ) => {
    if (!rolePermissions.canEditActiveForm) {
      return;
    }

    const key = buildSimulationCellKey(
      effectiveSubjectId,
      effectiveVisitId,
      field.id,
      formRepeatKey,
      itemGroupRepeatKey
    );
    const previousVal = effectiveFormValues[key] ?? null;
    if (previousVal === rawValue) return;

    // Prompt for 21 CFR Part 11 Reason for Change if modifying existing non-empty value
    if (previousVal !== null && previousVal !== "") {
      setPendingChange({
        field,
        oldVal: previousVal,
        newVal: rawValue,
        formRepeatKey,
        itemGroupRepeatKey,
      });
      return;
    }

    applyValueChange(
      field,
      previousVal,
      rawValue,
      "Initial Entry",
      formRepeatKey,
      itemGroupRepeatKey
    );
  };

  const handleToggleSdv = (
    fieldId: string,
    fieldName: string,
    formRepeatKey: string = activeFormRepeatKey,
    itemGroupRepeatKey: string = DEFAULT_REPEAT_KEY
  ) => {
    if (!activeForm || !rolePermissions.canToggleSdv) return;
    dispatchAction({
      type: "TOGGLE_SDV",
      subjectId: effectiveSubjectId,
      visitId: effectiveVisitId,
      formId: activeForm.id,
      fieldId,
      fieldName,
      role: currentRole,
      formRepeatKey,
      itemGroupRepeatKey,
    });
  };

  const handleLockForm = () => {
    if (!activeForm || !rolePermissions.canLockAndSign) return;
    dispatchAction({
      type: "LOCK_FORM",
      subjectId: effectiveSubjectId,
      visitId: effectiveVisitId,
      formId: activeForm.id,
      role: currentRole,
    });
    announce("Form locked and signed by Principal Investigator.", "polite");
  };

  const handleConfirmUnlockForm = (reasonForChange: string) => {
    if (!activeForm || !rolePermissions.canUnlockForm) return;
    dispatchAction({
      type: "UNLOCK_FORM",
      subjectId: effectiveSubjectId,
      visitId: effectiveVisitId,
      formId: activeForm.id,
      role: currentRole,
      reasonForChange,
    });
    setIsUnlockModalOpen(false);
    announce("Data Lock signature revoked and form unlocked.", "polite");
  };

  // 3-Tier Missing Data & Date Validation Engine (Save / Complete Form)
  const handleSaveForm = () => {
    if (!activeForm) return;

    const saveTimestamp = new Date().toISOString();
    const validation = validateEdcFormSubmission(
      study,
      activeForm,
      effectiveSubjectId,
      effectiveVisitId,
      effectiveFormValues,
      saveTimestamp,
      { formRepeatKey: activeFormRepeatKey }
    );

    setValidationErrors(validation.errors);

    dispatchAction({
      type: "SAVE_FORM",
      subjectId: effectiveSubjectId,
      visitId: effectiveVisitId,
      formId: activeForm.id,
      role: currentRole,
      timestamp: saveTimestamp,
      formRepeatKey: activeFormRepeatKey,
    });

    if (!validation.isValid) {
      const errMsg = `Form submission blocked! ${validation.hardStops.length} field(s) failed hard-stop validation.`;
      setSaveStatus({
        type: "error",
        message: errMsg,
        hardStops: validation.hardStops,
      });
      announce(errMsg, "assertive");
      return;
    }

    const visitDisplayName = effectiveVisit?.name || effectiveVisitId;
    const successMsg = `Form saved successfully for Subject ${effectiveSubjectId} at ${visitDisplayName}.${
      validation.autoQueries.length > 0
        ? ` Registered ${validation.autoQueries.length} auto-query ticket(s).`
        : ""
    }`;
    setSaveStatus({
      type: "success",
      message: successMsg,
      autoQueries: validation.autoQueries,
    });
    announce(successMsg, "polite");
  };

  const activeFormQueries = queries.filter(
    (q) =>
      q.subjectId === effectiveSubjectId &&
      q.formId === effectiveFormId &&
      q.visitId === effectiveVisitId
  );

  const activeSignature =
    signatureStatus.activeDataLockSignature || signatureStatus.signatures[0];
  const visitDisplayLabel = effectiveVisit
    ? effectiveVisit.name.includes("(Day")
      ? effectiveVisit.name
      : `${effectiveVisit.name} (Day ${effectiveVisit.targetDay})`
    : effectiveVisitId;

  return (
    <div className="flex-1 flex flex-col h-full studio-surface-subtle p-4 sm:p-6 overflow-y-auto space-y-6">
      {/* Top Banner & Multi-Role Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 sm:pb-6 border-b studio-border-default">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg studio-accent-emerald border shrink-0">
              <IconShieldCheck className="w-5 h-5" />
            </span>
            <h2 className="text-base sm:text-lg font-bold studio-fg-primary font-mono truncate">
              Live EDC data entry
            </h2>
          </div>
          <p className="text-xs studio-fg-muted font-sans mt-1">
            Try a Part 11-style workflow: subject data entry, CRA source data
            verification (SDV), investigator locking and the longitudinal visit
            matrix.
          </p>
          <NoPhiNotice className="mt-2" />
        </div>

        {/* User Role Switcher */}
        <div className="flex items-center gap-1.5 studio-surface-card border studio-border-default p-1 rounded-xl shadow-inner max-w-full overflow-x-auto scrollbar-none">
          <span className="text-[10px] font-mono studio-fg-muted uppercase px-1.5 hidden sm:inline">
            Active Role:
          </span>
          {(
            [
              "Site Coordinator",
              "Principal Investigator",
              "CRA Monitor",
              "Data Manager",
            ] as EdcUserRole[]
          ).map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setCurrentRole(role)}
              className={`px-2.5 sm:px-3 py-1 rounded-lg text-xs font-mono whitespace-nowrap transition-all ${
                currentRole === role
                  ? "studio-btn-cyan font-bold shadow-sm"
                  : "studio-fg-muted studio-hover-fg-primary"
              }`}
            >
              {role}
            </button>
          ))}
        </div>
      </div>

      {/* Sub-View Navigation Tabs */}
      <div className="flex flex-wrap shrink-0 items-center justify-between gap-2 border-b studio-border-default pb-2">
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setSubView("form_entry")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono whitespace-nowrap transition-all ${
              subView === "form_entry"
                ? "studio-btn-cyan font-bold"
                : "studio-surface-card studio-fg-muted studio-hover-fg-primary"
            }`}
          >
            <IconFileText className="w-4 h-4" />
            <span>Patient Form Entry</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView("subject_matrix")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono whitespace-nowrap transition-all ${
              subView === "subject_matrix"
                ? "studio-btn-cyan font-bold"
                : "studio-surface-card studio-fg-muted studio-hover-fg-primary"
            }`}
          >
            <IconTable className="w-4 h-4" />
            <span>Subject Status Matrix</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView("queries")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono whitespace-nowrap transition-all ${
              subView === "queries"
                ? "studio-btn-cyan font-bold"
                : "studio-surface-card studio-fg-muted studio-hover-fg-primary"
            }`}
          >
            <IconMessageCircleQuestion className="w-4 h-4" />
            <span>
              Discrepancy Queries (
              {queries.filter((q) => q.status === "Open").length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubView("audit_trail")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono whitespace-nowrap transition-all ${
              subView === "audit_trail"
                ? "studio-btn-cyan font-bold"
                : "studio-surface-card studio-fg-muted studio-hover-fg-primary"
            }`}
          >
            <IconHistory className="w-4 h-4" />
            <span>Part 11 Audit Trail ({auditLog.length})</span>
          </button>
        </div>

        {rolePermissions.canManageQueries && (
          <button
            type="button"
            onClick={openManualQueryModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono font-bold studio-accent-cyan border studio-hover-cyan transition-all shrink-0"
          >
            <IconPlus className="w-3.5 h-3.5" />
            <span>Raise Manual Query</span>
          </button>
        )}
      </div>

      {/* Main Two-Column EDC Workspace + Clinical Data Exchange */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 min-w-0 space-y-6">
          {/* VIEW 1: PATIENT FORM ENTRY */}
          {subView === "form_entry" && activeForm && (
            <div className="space-y-6">
              {/* Protocol Navigation Context: Subject, Visit, Form */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-2xl studio-surface-subtle border studio-border-default">
                {/* Subject ID Selector */}
                <div>
                  <label
                    htmlFor="edc-active-subject-select"
                    className="block text-[10px] font-mono studio-fg-muted mb-1"
                  >
                    Active Subject / Patient ID
                  </label>
                  {isAddingSubject ? (
                    <div className="flex gap-2">
                      <input
                        id="edc-active-subject-select"
                        type="text"
                        value={newSubjectInput}
                        onChange={(e) => setNewSubjectInput(e.target.value)}
                        placeholder="e.g. 001-104"
                        className="w-full px-2.5 py-1 studio-surface-subtle border studio-border-strong rounded-lg text-xs studio-fg-primary font-mono"
                      />
                      <button
                        type="button"
                        aria-label="Confirm new subject"
                        onClick={() => {
                          const trimmed = newSubjectInput.trim();
                          if (trimmed) {
                            dispatchAction({
                              type: "ENROLL_SUBJECT",
                              subjectId: trimmed,
                            });
                            setSubjectId(trimmed);
                            setIsAddingSubject(false);
                            setNewSubjectInput("");
                            clearTransientValidation();
                          }
                        }}
                        className="p-1 rounded studio-btn-cyan"
                      >
                        <IconCheck className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <select
                        id="edc-active-subject-select"
                        value={effectiveSubjectId}
                        onChange={(e) => {
                          setSubjectId(e.target.value);
                          clearTransientValidation();
                        }}
                        className="flex-1 px-3 py-1.5 studio-surface-subtle border studio-border-strong rounded-xl text-xs studio-fg-primary font-mono studio-focus-input focus:outline-none"
                      >
                        {availableSubjects.map((s) => (
                          <option key={s} value={s}>
                            Subject: {s}
                          </option>
                        ))}
                      </select>
                      <TooltipButton
                        onClick={() => setIsAddingSubject(true)}
                        className="px-2.5 py-1 rounded-xl studio-surface-muted studio-hover-active studio-fg-primary text-xs font-mono"
                        tooltip="Enroll New Simulated Subject"
                        aria-label="Enroll New Simulated Subject"
                      >
                        <IconPlus className="w-3.5 h-3.5" />
                      </TooltipButton>
                    </div>
                  )}
                </div>

                {/* Visit Selector */}
                <div>
                  <label
                    htmlFor="edc-protocol-visit-select"
                    className="block text-[10px] font-mono studio-fg-muted mb-1"
                  >
                    Protocol Visit
                  </label>
                  <select
                    id="edc-protocol-visit-select"
                    value={effectiveVisitId}
                    onChange={(e) => {
                      const nextVisitId = e.target.value;
                      const nextScheduled = getScheduledFormsForVisit(
                        study,
                        nextVisitId
                      );
                      setActiveVisitId(nextVisitId);
                      setUnscheduledFormOverrideId(null);
                      if (
                        nextScheduled.length > 0 &&
                        !nextScheduled.some((f) => f.id === activeFormId)
                      ) {
                        setActiveFormId(nextScheduled[0].id);
                      }
                      clearTransientValidation();
                    }}
                    className="w-full px-3 py-1.5 studio-surface-subtle border studio-border-strong rounded-xl text-xs studio-fg-primary font-mono studio-focus-input focus:outline-none"
                  >
                    {study.visits.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} (Day {v.targetDay})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Form Selector (Scheduled forms + explicit unscheduled override when jumped) */}
                <div>
                  <label
                    htmlFor="edc-crf-form-select"
                    className="block text-[10px] font-mono studio-fg-muted mb-1"
                  >
                    CRF Form
                  </label>
                  <select
                    id="edc-crf-form-select"
                    value={effectiveFormId}
                    onChange={(e) => {
                      const nextFormId = e.target.value;
                      setActiveFormId(nextFormId);
                      setUnscheduledFormOverrideId(
                        scheduledForms.some((f) => f.id === nextFormId)
                          ? null
                          : nextFormId
                      );
                      clearTransientValidation();
                    }}
                    className="w-full px-3 py-1.5 studio-surface-subtle border studio-border-strong rounded-xl text-xs studio-fg-primary font-mono studio-focus-input focus:outline-none"
                  >
                    {scheduledForms.map((f) => (
                      <option key={f.id} value={f.id}>
                        [{f.domain}] {f.name}
                      </option>
                    ))}
                    {explicitUnscheduledForm && (
                      <option value={explicitUnscheduledForm.id}>
                        [{explicitUnscheduledForm.domain}]{" "}
                        {explicitUnscheduledForm.name} (Unscheduled Override)
                      </option>
                    )}
                  </select>
                </div>
              </div>

              {/* Form Header Card with PI Lock, Unlock Revocation, and Inline Role/Signature Banner */}
              <div className="p-5 rounded-2xl studio-surface-subtle border studio-border-default space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b studio-border-default pb-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded text-xs font-mono font-bold studio-accent-cyan-strong border">
                        {activeForm.domain}
                      </span>
                      <h2 className="text-base font-bold studio-fg-primary font-mono">
                        {activeForm.name}
                      </h2>
                      {explicitUnscheduledForm && (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] studio-accent-amber-strong px-2 py-0.5 rounded border uppercase font-bold">
                          Unscheduled Override
                        </span>
                      )}
                      {signatureStatus.isLocked && (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] studio-accent-sky px-2 py-0.5 rounded border">
                          <IconLock className="w-3 h-3" />
                          <span>Locked (PI)</span>
                        </span>
                      )}
                    </div>
                    <p className="text-xs studio-fg-muted font-sans">
                      {activeForm.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <TooltipButton
                      onClick={handleSaveForm}
                      disabled={signatureStatus.isLocked}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono text-xs font-bold studio-btn-cyan transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                      tooltip="Save Form Data and run 3-Tier Missing Data Engine"
                    >
                      <IconDeviceFloppy className="w-4 h-4" />
                      <span>Save Form</span>
                    </TooltipButton>

                    {currentRole === "Principal Investigator" &&
                      (signatureStatus.isLocked ? (
                        <button
                          type="button"
                          onClick={() => setIsUnlockModalOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono text-xs font-bold transition-all shadow-sm studio-surface-muted studio-hover-active studio-fg-primary border studio-border-strong"
                        >
                          <IconLockOpen className="w-4 h-4" />
                          <span>Unlock Form</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleLockForm}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono text-xs font-bold transition-all shadow-sm studio-btn-sky"
                        >
                          <IconLock className="w-4 h-4" />
                          <span>Lock &amp; Sign (PI)</span>
                        </button>
                      ))}

                    {signatureStatus.isSigned && (
                      <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl studio-accent-emerald border font-mono text-xs">
                        <IconShieldCheck className="w-4 h-4" />
                        <span>Signed</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Inline Role Permission & Electronic Signature Status Banner */}
                {(rolePermissions.readOnlyBanner ||
                  signatureStatus.isSigned) && (
                  <div
                    data-testid="edc-role-signature-banner"
                    className={`p-3 rounded-xl border flex flex-col gap-2 text-xs ${
                      signatureStatus.isLocked
                        ? "studio-accent-sky"
                        : signatureStatus.isSigned
                          ? "studio-accent-emerald"
                          : "studio-surface-card studio-border-default"
                    }`}
                  >
                    {activeSignature && (
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                        <div className="flex items-center gap-2 min-w-0">
                          <IconShieldCheck className="w-4 h-4 studio-fg-emerald shrink-0" />
                          <span className="font-bold studio-fg-primary">
                            Electronic Signature ({activeSignature.meaning}):
                          </span>
                          <span className="studio-fg-secondary truncate">
                            {activeSignature.signedBy}
                          </span>
                        </div>
                        <span className="text-[11px] studio-fg-muted">
                          Token:{" "}
                          <strong className="studio-fg-cyan">
                            {activeSignature.digest}
                          </strong>
                        </span>
                      </div>
                    )}
                    {rolePermissions.readOnlyBanner && (
                      <div className="flex items-start gap-2 font-sans studio-fg-secondary">
                        <IconInfoCircle className="w-4 h-4 studio-fg-cyan shrink-0 mt-0.5" />
                        <span>{rolePermissions.readOnlyBanner}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Save Status Notification Banner */}
                {saveStatus && (
                  <div
                    className={`p-3 rounded-xl border flex items-start gap-2.5 font-mono text-xs ${
                      saveStatus.type === "error"
                        ? "studio-accent-red"
                        : "studio-accent-emerald"
                    }`}
                  >
                    {saveStatus.type === "error" ? (
                      <IconAlertTriangle className="w-4 h-4 studio-fg-red shrink-0 mt-0.5" />
                    ) : (
                      <IconCheck className="w-4 h-4 studio-fg-emerald shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1 space-y-1">
                      <div className="font-bold">{saveStatus.message}</div>
                      {saveStatus.hardStops &&
                        saveStatus.hardStops.length > 0 && (
                          <div className="text-[11px] studio-fg-red font-sans">
                            Hard-stop blocked fields:{" "}
                            {saveStatus.hardStops.join(", ")}
                          </div>
                        )}
                      {saveStatus.autoQueries &&
                        saveStatus.autoQueries.length > 0 && (
                          <div className="text-[11px] studio-fg-amber font-sans">
                            Auto-generated open queries raised for:{" "}
                            {saveStatus.autoQueries.join(", ")}
                          </div>
                        )}
                    </div>
                  </div>
                )}

                {/* Log Form Multi-Row Summary Table */}
                {activeForm.isLogForm && logFormScope && (
                  <EdcLogFormTable
                    form={activeForm}
                    study={study}
                    subjectId={effectiveSubjectId}
                    visitId={effectiveVisitId}
                    rowKeys={logFormRowKeys}
                    activeRowKey={activeFormRepeatKey}
                    formValues={effectiveFormValues}
                    sdvMap={sdvMap}
                    queries={activeFormQueries}
                    canEdit={rolePermissions.canEditActiveForm}
                    onSelectRow={(repeatKey) => {
                      clearTransientValidation();
                      dispatchAction({
                        type: "SELECT_REPEAT_INSTANCE",
                        ...logFormScope,
                        repeatKey,
                      });
                    }}
                    onAddRow={() => {
                      clearTransientValidation();
                      dispatchAction({
                        type: "ADD_REPEAT_INSTANCE",
                        ...logFormScope,
                        role: currentRole,
                      });
                      announce("Added new continuous log line.", "polite");
                    }}
                    onRetireRow={(repeatKey) => {
                      clearTransientValidation();
                      dispatchAction({
                        type: "RETIRE_REPEAT_INSTANCE",
                        ...logFormScope,
                        repeatKey,
                        role: currentRole,
                      });
                      announce(`Retired log line #${repeatKey}.`, "polite");
                    }}
                  />
                )}

                {/* Form Fields Rendering */}
                {activeForm.sections.map((section) => {
                  const sectionScope: RepeatScopeQuery | null =
                    section.isRepeating
                      ? {
                          scope: "section",
                          subjectId: effectiveSubjectId,
                          visitId: effectiveVisitId,
                          formId: activeForm.id,
                          sectionId: section.id,
                          formRepeatKey: activeFormRepeatKey,
                        }
                      : null;
                  const sectionRowKeys = sectionScope
                    ? listActiveRepeatKeys(
                        study,
                        resolvedSimState,
                        sectionScope
                      )
                    : [DEFAULT_REPEAT_KEY];
                  const sectionRepeatKey = sectionScope
                    ? getActiveRepeatKey(study, resolvedSimState, sectionScope)
                    : DEFAULT_REPEAT_KEY;
                  const effectiveSectionConditionalState =
                    section.isRepeating &&
                    sectionRepeatKey !== DEFAULT_REPEAT_KEY
                      ? resolveFormConditionalState(
                          section.fields,
                          activeForm.rules || [],
                          buildSubjectFieldValues(
                            activeForm,
                            effectiveSubjectId,
                            effectiveVisitId,
                            effectiveFormValues,
                            activeFormRepeatKey,
                            sectionRepeatKey
                          ),
                          effectiveVisitId
                        )
                      : conditionalState;

                  const sectionTablistIdPrefix =
                    section.isRepeating && sectionScope
                      ? `${repeatingSectionIdPrefix}-${section.id}`
                      : undefined;

                  return (
                    <div key={section.id} className="space-y-3">
                      {section.isRepeating && sectionScope ? (
                        <EdcRepeatingSectionHeader
                          section={section}
                          instanceKeys={sectionRowKeys}
                          activeInstanceKey={sectionRepeatKey}
                          canEdit={rolePermissions.canEditActiveForm}
                          idPrefix={sectionTablistIdPrefix}
                          onSelectInstance={(repeatKey) => {
                            clearTransientValidation();
                            dispatchAction({
                              type: "SELECT_REPEAT_INSTANCE",
                              ...sectionScope,
                              repeatKey,
                            });
                          }}
                          onAddInstance={() => {
                            clearTransientValidation();
                            dispatchAction({
                              type: "ADD_REPEAT_INSTANCE",
                              ...sectionScope,
                              role: currentRole,
                            });
                            announce(
                              `Added row to repeating section ${section.title}.`,
                              "polite"
                            );
                          }}
                          onRetireInstance={(repeatKey) => {
                            clearTransientValidation();
                            dispatchAction({
                              type: "RETIRE_REPEAT_INSTANCE",
                              ...sectionScope,
                              repeatKey,
                              role: currentRole,
                            });
                            announce(
                              `Retired row #${repeatKey} from ${section.title}.`,
                              "polite"
                            );
                          }}
                        />
                      ) : (
                        <h3 className="text-xs font-bold studio-fg-secondary font-mono border-b studio-border-subtle pb-1.5">
                          {section.title}
                        </h3>
                      )}

                      <div
                        {...(sectionTablistIdPrefix
                          ? buildRovingTabpanelProps(
                              sectionTablistIdPrefix,
                              sectionRepeatKey
                            )
                          : {})}
                        className="grid grid-cols-12 gap-3 sm:gap-4"
                      >
                        {section.fields.map((field) => {
                          // Conditional visibility (#670): a hidden field is not
                          // rendered at all, so it is absent from the accessibility
                          // tree and the tab order rather than merely dimmed.
                          const fieldState =
                            effectiveSectionConditionalState?.fields[field.id];
                          if (fieldState && !fieldState.visible) return null;

                          const isFieldRequired =
                            fieldState?.required ?? field.required;
                          const conditionalExplanation = fieldState
                            ? describeFieldConditionalState(fieldState)
                            : null;

                          const key = buildSimulationCellKey(
                            effectiveSubjectId,
                            effectiveVisitId,
                            field.id,
                            activeFormRepeatKey,
                            sectionRepeatKey
                          );
                          const currentVal = effectiveFormValues[key];
                          const isSdv = sdvMap[key]?.verified || false;
                          const fieldQueries = activeFormQueries.filter(
                            (q) =>
                              q.fieldId === field.id &&
                              q.status === "Open" &&
                              (q.formRepeatKey || DEFAULT_REPEAT_KEY) ===
                                activeFormRepeatKey &&
                              (q.itemGroupRepeatKey || DEFAULT_REPEAT_KEY) ===
                                sectionRepeatKey
                          );
                          const fieldError =
                            validationErrors[key] ||
                            (activeFormRepeatKey === DEFAULT_REPEAT_KEY &&
                            sectionRepeatKey === DEFAULT_REPEAT_KEY
                              ? validationErrors[field.id]
                              : undefined);
                          const allowsNullFlavor = Boolean(
                            field.allowNullFlavor
                          );
                          const hasNullFlavor = isCdiscNullFlavor(currentVal);
                          const isFieldReadOnly =
                            !rolePermissions.canEditActiveForm;
                          const isBlindedForUser =
                            field.isBlinded &&
                            currentRole !== "Principal Investigator";
                          const onChangeField = (
                            val: string | number | boolean | null
                          ) =>
                            handleFieldChange(
                              field,
                              val,
                              activeFormRepeatKey,
                              sectionRepeatKey
                            );

                          const parsedPrecision =
                            field.dataType === "precision_date"
                              ? parsePrecisionDate(String(currentVal || ""))
                              : null;

                          const formDomain = activeForm.domain || activeForm.id;
                          const fieldKey = field.variableName || field.id;
                          const inputId = `ecrf-input-${formDomain.toLowerCase()}-${fieldKey.toLowerCase()}`;
                          const errorId = `ecrf-error-${formDomain.toLowerCase()}-${fieldKey.toLowerCase()}`;

                          return (
                            <div
                              key={field.id}
                              className={`p-3 rounded-xl border transition-all ${
                                fieldError
                                  ? "studio-bg-red studio-border-red ring-1 ring-red-500/30"
                                  : fieldQueries.length > 0
                                    ? "studio-bg-amber studio-border-amber ring-1 ring-amber-500/20"
                                    : "studio-surface-subtle studio-border-default"
                              }`}
                              style={{ gridColumn: `span ${field.columnSpan}` }}
                            >
                              {/* Field Header */}
                              <div className="flex items-start justify-between gap-2 mb-2">
                                <div>
                                  <label
                                    htmlFor={inputId}
                                    className="block text-xs font-semibold studio-fg-primary cursor-pointer"
                                  >
                                    {field.label}
                                    {isFieldRequired && (
                                      <span
                                        className="studio-fg-red ml-0.5"
                                        title={
                                          fieldState?.requirednessSource
                                            ? `Required by rule: ${fieldState.requirednessSource.ruleName}`
                                            : undefined
                                        }
                                      >
                                        *
                                      </span>
                                    )}
                                  </label>
                                  {conditionalExplanation && (
                                    <span className="sr-only">
                                      {conditionalExplanation}
                                    </span>
                                  )}
                                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                    <span className="text-[10px] font-mono studio-fg-muted">
                                      {field.variableName}
                                    </span>

                                    {/* Requirement Tier Badge */}
                                    <span
                                      className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-bold border ${
                                        field.requirementTier === "auto_query"
                                          ? "studio-accent-amber"
                                          : field.requirementTier ===
                                                "hard_stop" ||
                                              (!field.requirementTier &&
                                                isFieldRequired)
                                            ? "studio-accent-red"
                                            : "studio-surface-card studio-fg-muted studio-border-default"
                                      }`}
                                    >
                                      {field.requirementTier === "auto_query"
                                        ? "? Auto-Query"
                                        : field.requirementTier ===
                                              "hard_stop" ||
                                            (!field.requirementTier &&
                                              isFieldRequired)
                                          ? "* Hard Stop"
                                          : "Opt"}
                                    </span>

                                    {field.requiresSdv && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-mono studio-accent-emerald border">
                                        <IconShieldCheck className="w-3 h-3" />
                                        <span>SDV</span>
                                      </span>
                                    )}

                                    {field.isBlinded && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-mono studio-accent-indigo border">
                                        <span>Blinded</span>
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {/* CRA SDV Toggle */}
                                  {currentRole === "CRA Monitor" &&
                                    field.dataType !== "repeating_table" && (
                                      <TooltipButton
                                        disabled={!rolePermissions.canToggleSdv}
                                        onClick={() =>
                                          handleToggleSdv(
                                            field.id,
                                            field.variableName,
                                            activeFormRepeatKey,
                                            sectionRepeatKey
                                          )
                                        }
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono transition-colors border disabled:opacity-50 ${
                                          isSdv
                                            ? "studio-accent-emerald-strong"
                                            : "studio-surface-card studio-fg-muted studio-border-default studio-hover-fg-primary"
                                        }`}
                                        tooltip="Source Data Verification"
                                      >
                                        {isSdv ? "✓ SDV Done" : "SDV Verify"}
                                      </TooltipButton>
                                    )}

                                  {/* CDISC Null Flavor Toggle Pills (only when field.allowNullFlavor === true) */}
                                  {allowsNullFlavor &&
                                    field.dataType !== "calculated" && (
                                      <div className="flex items-center gap-0.5 studio-surface-card p-0.5 rounded-lg border studio-border-default">
                                        {(["ND", "NA", "UNK"] as const).map(
                                          (nf) => {
                                            const isSelectedNf =
                                              currentVal === nf;
                                            return (
                                              <TooltipButton
                                                key={nf}
                                                type="button"
                                                onClick={() => {
                                                  if (isSelectedNf) {
                                                    onChangeField(null);
                                                  } else {
                                                    onChangeField(nf);
                                                  }
                                                }}
                                                disabled={isFieldReadOnly}
                                                className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold transition-all border disabled:opacity-50 ${
                                                  isSelectedNf
                                                    ? "studio-btn-cyan font-extrabold"
                                                    : "studio-surface-subtle studio-fg-muted studio-border-default studio-hover-fg-primary"
                                                }`}
                                                tooltip={`Set Null Flavor: ${CDISC_NULL_FLAVORS[nf]} (${nf})`}
                                              >
                                                {nf}
                                              </TooltipButton>
                                            );
                                          }
                                        )}
                                      </div>
                                    )}
                                </div>
                              </div>

                              {/* Field Input Area */}
                              {isBlindedForUser ? (
                                <div className="p-2.5 studio-surface-card border studio-border-default rounded-lg studio-fg-muted font-mono text-xs flex items-center gap-2">
                                  <IconEyeOff className="w-4 h-4 studio-fg-indigo shrink-0" />
                                  <span>
                                    [MASKED PROTOCOL DATA: BLINDED TO SPONSOR]
                                  </span>
                                </div>
                              ) : allowsNullFlavor && hasNullFlavor ? (
                                <div className="p-2 studio-surface-card border studio-border-cyan rounded-lg studio-fg-cyan font-mono text-xs flex items-center justify-between">
                                  <span className="font-bold">
                                    Null Flavor: {currentVal} (
                                    {
                                      CDISC_NULL_FLAVORS[
                                        currentVal as keyof typeof CDISC_NULL_FLAVORS
                                      ]
                                    }
                                    )
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onChangeField(null)}
                                    disabled={isFieldReadOnly}
                                    className="text-[10px] studio-fg-muted studio-hover-fg-primary underline font-mono disabled:opacity-50"
                                  >
                                    Clear Null Flavor
                                  </button>
                                </div>
                              ) : (
                                <>
                                  {/* Precision Date Input */}
                                  {field.dataType === "precision_date" && (
                                    <div className="space-y-1.5">
                                      <div className="grid grid-cols-3 gap-2">
                                        {/* Day Selector */}
                                        <div>
                                          <label
                                            htmlFor={`${inputId}-day`}
                                            className="block text-[9px] font-mono studio-fg-muted mb-0.5"
                                          >
                                            Day
                                          </label>
                                          <select
                                            id={`${inputId}-day`}
                                            aria-invalid={
                                              fieldError ? "true" : undefined
                                            }
                                            aria-describedby={
                                              fieldError ? errorId : undefined
                                            }
                                            value={
                                              parsedPrecision?.day !== null &&
                                              parsedPrecision?.day !== undefined
                                                ? String(
                                                    parsedPrecision.day
                                                  ).padStart(2, "0")
                                                : parsedPrecision?.isPartial &&
                                                    parsedPrecision?.day ===
                                                      null
                                                  ? "UNK"
                                                  : ""
                                            }
                                            onChange={(e) => {
                                              const dVal = e.target.value;
                                              const yVal =
                                                parsedPrecision?.year || 2026;
                                              const mVal =
                                                parsedPrecision?.month !==
                                                  null &&
                                                parsedPrecision?.month !==
                                                  undefined
                                                  ? parsedPrecision.month
                                                  : field.allowPartial
                                                    ? "UNK"
                                                    : 1;
                                              const newIso =
                                                formatPrecisionDate(
                                                  yVal,
                                                  mVal,
                                                  dVal || null
                                                );
                                              onChangeField(newIso);
                                            }}
                                            disabled={isFieldReadOnly}
                                            className="w-full px-2 py-1 text-xs studio-surface-card border studio-border-strong rounded studio-fg-primary font-mono studio-focus-input focus:outline-none disabled:opacity-50"
                                          >
                                            <option value="">-- Day --</option>
                                            {field.allowPartial && (
                                              <option value="UNK">
                                                UNK (Unknown)
                                              </option>
                                            )}
                                            {Array.from(
                                              { length: 31 },
                                              (_, i) =>
                                                String(i + 1).padStart(2, "0")
                                            ).map((d) => (
                                              <option key={d} value={d}>
                                                {d}
                                              </option>
                                            ))}
                                          </select>
                                        </div>

                                        {/* Month Selector */}
                                        <div>
                                          <label
                                            htmlFor={`${inputId}-month`}
                                            className="block text-[9px] font-mono studio-fg-muted mb-0.5"
                                          >
                                            Month
                                          </label>
                                          <select
                                            id={`${inputId}-month`}
                                            aria-invalid={
                                              fieldError ? "true" : undefined
                                            }
                                            aria-describedby={
                                              fieldError ? errorId : undefined
                                            }
                                            value={
                                              parsedPrecision?.month !== null &&
                                              parsedPrecision?.month !==
                                                undefined
                                                ? String(
                                                    parsedPrecision.month
                                                  ).padStart(2, "0")
                                                : parsedPrecision?.isPartial &&
                                                    parsedPrecision?.month ===
                                                      null
                                                  ? "UNK"
                                                  : ""
                                            }
                                            onChange={(e) => {
                                              const mVal = e.target.value;
                                              const yVal =
                                                parsedPrecision?.year || 2026;
                                              const dVal =
                                                parsedPrecision?.day !== null &&
                                                parsedPrecision?.day !==
                                                  undefined
                                                  ? parsedPrecision.day
                                                  : field.allowPartial
                                                    ? "UNK"
                                                    : null;
                                              const newIso =
                                                formatPrecisionDate(
                                                  yVal,
                                                  mVal || null,
                                                  dVal
                                                );
                                              onChangeField(newIso);
                                            }}
                                            disabled={isFieldReadOnly}
                                            className="w-full px-2 py-1 text-xs studio-surface-card border studio-border-strong rounded studio-fg-primary font-mono studio-focus-input focus:outline-none disabled:opacity-50"
                                          >
                                            <option value="">
                                              -- Month --
                                            </option>
                                            {field.allowPartial && (
                                              <option value="UNK">
                                                UNK (Unknown)
                                              </option>
                                            )}
                                            {[
                                              "01 (Jan)",
                                              "02 (Feb)",
                                              "03 (Mar)",
                                              "04 (Apr)",
                                              "05 (May)",
                                              "06 (Jun)",
                                              "07 (Jul)",
                                              "08 (Aug)",
                                              "09 (Sep)",
                                              "10 (Oct)",
                                              "11 (Nov)",
                                              "12 (Dec)",
                                            ].map((m, idx) => (
                                              <option
                                                key={m}
                                                value={String(idx + 1).padStart(
                                                  2,
                                                  "0"
                                                )}
                                              >
                                                {m}
                                              </option>
                                            ))}
                                          </select>
                                        </div>

                                        {/* Year Input */}
                                        <div>
                                          <label
                                            htmlFor={inputId}
                                            className="block text-[9px] font-mono studio-fg-muted mb-0.5"
                                          >
                                            Year
                                          </label>
                                          <input
                                            id={inputId}
                                            type="number"
                                            min={1900}
                                            max={2100}
                                            aria-invalid={
                                              fieldError ? "true" : undefined
                                            }
                                            aria-describedby={
                                              fieldError ? errorId : undefined
                                            }
                                            value={
                                              parsedPrecision?.year !== null &&
                                              parsedPrecision?.year !==
                                                undefined
                                                ? parsedPrecision.year
                                                : ""
                                            }
                                            placeholder="YYYY"
                                            onChange={(e) => {
                                              const yVal = e.target.value;
                                              const mVal =
                                                parsedPrecision?.month !==
                                                  null &&
                                                parsedPrecision?.month !==
                                                  undefined
                                                  ? parsedPrecision.month
                                                  : field.allowPartial
                                                    ? "UNK"
                                                    : null;
                                              const dVal =
                                                parsedPrecision?.day !== null &&
                                                parsedPrecision?.day !==
                                                  undefined
                                                  ? parsedPrecision.day
                                                  : field.allowPartial
                                                    ? "UNK"
                                                    : null;
                                              const newIso =
                                                formatPrecisionDate(
                                                  yVal,
                                                  mVal,
                                                  dVal
                                                );
                                              onChangeField(newIso);
                                            }}
                                            disabled={isFieldReadOnly}
                                            className="w-full px-2 py-1 text-xs studio-surface-card border studio-border-strong rounded studio-fg-primary font-mono studio-focus-input focus:outline-none disabled:opacity-50"
                                          />
                                        </div>
                                      </div>

                                      <div className="flex items-center justify-between text-[10px] font-mono studio-fg-muted pt-0.5">
                                        <span>
                                          ISO:{" "}
                                          <strong className="studio-fg-cyan">
                                            {String(currentVal || "—")}
                                          </strong>
                                        </span>
                                        {field.preventFutureDate && (
                                          <span className="studio-fg-amber">
                                            ≤ Current UTC
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  )}

                                  {/* Standard Text Input */}
                                  {field.dataType === "text" && (
                                    <input
                                      id={inputId}
                                      type="text"
                                      aria-invalid={
                                        fieldError ? "true" : undefined
                                      }
                                      aria-describedby={
                                        fieldError ? errorId : undefined
                                      }
                                      value={String(currentVal || "")}
                                      onChange={(e) =>
                                        onChangeField(e.target.value)
                                      }
                                      disabled={isFieldReadOnly}
                                      className="w-full px-2.5 py-1.5 text-xs studio-surface-card border studio-border-strong rounded-lg studio-fg-primary font-sans studio-focus-input focus:outline-none disabled:opacity-50"
                                      placeholder={
                                        field.placeholder || "Enter value..."
                                      }
                                    />
                                  )}

                                  {field.dataType === "textarea" && (
                                    <textarea
                                      id={inputId}
                                      rows={2}
                                      aria-invalid={
                                        fieldError ? "true" : undefined
                                      }
                                      aria-describedby={
                                        fieldError ? errorId : undefined
                                      }
                                      value={String(currentVal || "")}
                                      onChange={(e) =>
                                        onChangeField(e.target.value)
                                      }
                                      disabled={isFieldReadOnly}
                                      className="w-full px-2.5 py-1.5 text-xs studio-surface-card border studio-border-strong rounded-lg studio-fg-primary font-sans studio-focus-input focus:outline-none resize-none disabled:opacity-50"
                                      placeholder={
                                        field.placeholder ||
                                        "Enter narrative..."
                                      }
                                    />
                                  )}

                                  {(field.dataType === "number" ||
                                    field.dataType === "integer") && (
                                    <div className="relative">
                                      <input
                                        id={inputId}
                                        type="number"
                                        min={field.minValue}
                                        max={field.maxValue}
                                        step={
                                          field.dataType === "integer"
                                            ? 1
                                            : "any"
                                        }
                                        aria-invalid={
                                          fieldError ? "true" : undefined
                                        }
                                        aria-describedby={
                                          fieldError ? errorId : undefined
                                        }
                                        value={
                                          currentVal !== undefined &&
                                          currentVal !== null &&
                                          !hasNullFlavor
                                            ? Number(currentVal)
                                            : ""
                                        }
                                        onChange={(e) =>
                                          onChangeField(
                                            e.target.value === ""
                                              ? null
                                              : parseFloat(e.target.value)
                                          )
                                        }
                                        disabled={isFieldReadOnly}
                                        className="w-full px-2.5 py-1.5 text-xs studio-surface-card border studio-border-strong rounded-lg studio-fg-primary font-mono studio-focus-input focus:outline-none disabled:opacity-50"
                                        placeholder={field.placeholder || "0"}
                                      />
                                      {field.unit && (
                                        <span className="absolute right-2.5 top-1.5 text-[11px] font-mono studio-fg-muted">
                                          {field.unit}
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  {(field.dataType === "date" ||
                                    field.dataType === "partial_date" ||
                                    field.dataType === "datetime") && (
                                    <input
                                      id={inputId}
                                      type="text"
                                      aria-invalid={
                                        fieldError ? "true" : undefined
                                      }
                                      aria-describedby={
                                        fieldError ? errorId : undefined
                                      }
                                      value={String(currentVal || "")}
                                      onChange={(e) =>
                                        onChangeField(e.target.value)
                                      }
                                      disabled={isFieldReadOnly}
                                      placeholder={
                                        field.placeholder ||
                                        (field.dataType === "partial_date"
                                          ? "YYYY-MM-DD (e.g. 2026-08-UNK)"
                                          : "YYYY-MM-DD")
                                      }
                                      className="w-full px-2.5 py-1.5 text-xs studio-surface-card border studio-border-strong rounded-lg studio-fg-primary font-mono studio-focus-input focus:outline-none disabled:opacity-50"
                                    />
                                  )}

                                  {field.dataType === "radio" && (
                                    <div
                                      id={inputId}
                                      role="radiogroup"
                                      aria-labelledby={inputId}
                                      aria-invalid={
                                        fieldError ? "true" : undefined
                                      }
                                      aria-describedby={
                                        fieldError ? errorId : undefined
                                      }
                                      className="space-y-1.5 pt-0.5"
                                    >
                                      {(
                                        field.customOptions ||
                                        study.codelists.find(
                                          (cl) => cl.id === field.codelistId
                                        )?.options || [
                                          { code: "Y", label: "Yes", order: 1 },
                                          { code: "N", label: "No", order: 2 },
                                        ]
                                      ).map((opt) => (
                                        <label
                                          key={opt.code}
                                          className="flex items-center gap-2 text-xs studio-fg-secondary cursor-pointer"
                                        >
                                          <input
                                            type="radio"
                                            name={key}
                                            value={opt.code}
                                            checked={currentVal === opt.code}
                                            onChange={(e) =>
                                              onChangeField(e.target.value)
                                            }
                                            disabled={isFieldReadOnly}
                                            className="studio-fg-cyan focus:ring-0"
                                          />
                                          <span>{opt.label}</span>
                                        </label>
                                      ))}
                                    </div>
                                  )}

                                  {field.dataType === "single_select" && (
                                    <select
                                      id={inputId}
                                      aria-invalid={
                                        fieldError ? "true" : undefined
                                      }
                                      aria-describedby={
                                        fieldError ? errorId : undefined
                                      }
                                      value={String(currentVal || "")}
                                      onChange={(e) =>
                                        onChangeField(e.target.value)
                                      }
                                      disabled={isFieldReadOnly}
                                      className="w-full px-2.5 py-1.5 text-xs studio-surface-card border studio-border-strong rounded-lg studio-fg-primary font-sans studio-focus-input focus:outline-none disabled:opacity-50"
                                    >
                                      <option value="">
                                        -- Select Option --
                                      </option>
                                      {(
                                        field.customOptions ||
                                        study.codelists.find(
                                          (cl) => cl.id === field.codelistId
                                        )?.options ||
                                        []
                                      ).map((opt) => (
                                        <option key={opt.code} value={opt.code}>
                                          {opt.label} ({opt.code})
                                        </option>
                                      ))}
                                    </select>
                                  )}

                                  {field.dataType === "multi_select" && (
                                    <div
                                      id={inputId}
                                      role="group"
                                      aria-labelledby={inputId}
                                      aria-describedby={
                                        fieldError ? errorId : undefined
                                      }
                                      className="space-y-1.5 pt-0.5"
                                    >
                                      {(
                                        field.customOptions ||
                                        study.codelists.find(
                                          (cl) => cl.id === field.codelistId
                                        )?.options ||
                                        []
                                      ).map((opt) => {
                                        const selectedArray: string[] =
                                          Array.isArray(currentVal)
                                            ? currentVal
                                            : typeof currentVal === "string" &&
                                                currentVal
                                              ? currentVal.split(",")
                                              : [];
                                        const isChecked =
                                          selectedArray.includes(opt.code);

                                        return (
                                          <label
                                            key={opt.code}
                                            className="flex items-center gap-2 text-xs studio-fg-secondary cursor-pointer"
                                          >
                                            <input
                                              type="checkbox"
                                              checked={isChecked}
                                              aria-invalid={
                                                fieldError ? "true" : undefined
                                              }
                                              aria-describedby={
                                                fieldError ? errorId : undefined
                                              }
                                              onChange={(e) => {
                                                const updated = e.target.checked
                                                  ? [...selectedArray, opt.code]
                                                  : selectedArray.filter(
                                                      (c) => c !== opt.code
                                                    );
                                                onChangeField(
                                                  updated.join(",")
                                                );
                                              }}
                                              disabled={isFieldReadOnly}
                                              className="studio-fg-cyan rounded studio-border-strong studio-surface-card focus:ring-0"
                                            />
                                            <span>{opt.label}</span>
                                          </label>
                                        );
                                      })}
                                    </div>
                                  )}

                                  {field.dataType === "checkbox" && (
                                    <label className="flex items-center gap-2 min-h-12 text-xs studio-fg-secondary cursor-pointer">
                                      <input
                                        id={inputId}
                                        type="checkbox"
                                        checked={Boolean(currentVal)}
                                        onChange={(e) =>
                                          onChangeField(e.target.checked)
                                        }
                                        disabled={isFieldReadOnly}
                                        className="studio-fg-cyan rounded studio-border-strong studio-surface-card focus:ring-0"
                                      />
                                      <span>Confirm / Flag</span>
                                    </label>
                                  )}

                                  {field.dataType === "repeating_table" &&
                                    (() => {
                                      const tableScope: RepeatScopeQuery = {
                                        scope: "table",
                                        subjectId: effectiveSubjectId,
                                        visitId: effectiveVisitId,
                                        formId: activeForm.id,
                                        tableFieldId: field.id,
                                        formRepeatKey: activeFormRepeatKey,
                                      };
                                      const tableRowKeys = listActiveRepeatKeys(
                                        study,
                                        resolvedSimState,
                                        tableScope
                                      );
                                      return (
                                        <EdcRepeatingTableInput
                                          field={field}
                                          study={study}
                                          subjectId={effectiveSubjectId}
                                          visitId={effectiveVisitId}
                                          formRepeatKey={activeFormRepeatKey}
                                          rowKeys={tableRowKeys}
                                          formValues={effectiveFormValues}
                                          sdvMap={sdvMap}
                                          validationErrors={validationErrors}
                                          currentRole={currentRole}
                                          canEdit={!isFieldReadOnly}
                                          canToggleSdv={
                                            rolePermissions.canToggleSdv
                                          }
                                          onCellChange={(
                                            col,
                                            rowRepeatKey,
                                            cellVal
                                          ) =>
                                            handleFieldChange(
                                              col,
                                              cellVal,
                                              activeFormRepeatKey,
                                              rowRepeatKey
                                            )
                                          }
                                          onToggleCellSdv={(
                                            col,
                                            rowRepeatKey
                                          ) =>
                                            handleToggleSdv(
                                              col.id,
                                              col.variableName,
                                              activeFormRepeatKey,
                                              rowRepeatKey
                                            )
                                          }
                                          onAddRow={() => {
                                            clearTransientValidation();
                                            dispatchAction({
                                              type: "ADD_REPEAT_INSTANCE",
                                              ...tableScope,
                                              role: currentRole,
                                            });
                                            announce(
                                              `Added row to ${field.label}.`,
                                              "polite"
                                            );
                                          }}
                                          onRetireRow={(rowRepeatKey) => {
                                            clearTransientValidation();
                                            dispatchAction({
                                              type: "RETIRE_REPEAT_INSTANCE",
                                              ...tableScope,
                                              repeatKey: rowRepeatKey,
                                              role: currentRole,
                                            });
                                            announce(
                                              `Retired row #${rowRepeatKey} from ${field.label}.`,
                                              "polite"
                                            );
                                          }}
                                        />
                                      );
                                    })()}

                                  {field.dataType === "calculated" && (
                                    <div
                                      id={inputId}
                                      aria-invalid={
                                        fieldError ? "true" : undefined
                                      }
                                      aria-describedby={
                                        fieldError ? errorId : undefined
                                      }
                                      className="p-2 rounded-lg studio-bg-cyan border studio-border-cyan flex items-center justify-between font-mono min-h-[34px]"
                                    >
                                      <span className="text-xs studio-fg-cyan font-bold">
                                        {currentVal !== undefined &&
                                        currentVal !== null
                                          ? String(currentVal)
                                          : ""}
                                      </span>
                                      {field.unit && (
                                        <span className="text-[10px] studio-fg-muted">
                                          {field.unit}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </>
                              )}

                              {/* Validation Error Feedback */}
                              {fieldError && (
                                <p
                                  id={errorId}
                                  role="alert"
                                  aria-live="polite"
                                  className="text-[10px] studio-fg-red font-mono mt-1.5 flex items-center gap-1"
                                >
                                  <IconAlertTriangle className="w-3 h-3 studio-fg-red shrink-0" />
                                  <span>{fieldError}</span>
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {/* Bottom Save Action */}
                <div className="pt-4 border-t studio-border-default flex items-center justify-between">
                  <div className="text-xs studio-fg-muted font-mono">
                    Active Form: <strong>{activeForm.name}</strong> (
                    {activeForm.domain})
                  </div>
                  <button
                    type="button"
                    disabled={signatureStatus.isLocked}
                    onClick={handleSaveForm}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl font-mono text-xs font-bold studio-btn-cyan transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <IconDeviceFloppy className="w-4 h-4" />
                    <span>Save &amp; Validate Form Data</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {subView !== "form_entry" && (
            <EdcLedgerViews
              subView={subView}
              study={study}
              resolvedSimState={resolvedSimState}
              availableSubjects={availableSubjects}
              queries={queries}
              auditLog={auditLog}
              rolePermissions={rolePermissions}
              queryResolutionNotes={queryResolutionNotes}
              onChangeQueryResolutionNote={(queryId, val) =>
                setQueryResolutionNotes((prev) => ({
                  ...prev,
                  [queryId]: val,
                }))
              }
              onSelectSubjectVisitForm={(subj, vId, fId) => {
                setSubjectId(subj);
                setActiveVisitId(vId);
                setActiveFormId(fId);
                setUnscheduledFormOverrideId(null);
                clearTransientValidation();
                setSubView("form_entry");
              }}
              onOpenQueryForm={jumpToQueryForm}
              onOpenManualQueryModal={openManualQueryModal}
              onSelectQueryToAnswer={setActiveQueryToAnswer}
              onCancelQuery={handleCancelQuery}
              onReopenQuery={handleReopenQuery}
              onCloseQuery={handleCloseQuery}
            />
          )}
        </div>

        {/* RIGHT SIDEBAR: CDISC CLINICAL DATA EXCHANGE */}
        <EdcClinicalDataExchangePanel
          study={study}
          currentSimSnapshot={currentSimSnapshot}
          currentRole={currentRole}
          onChangeRole={setCurrentRole}
          onReplaceStudy={onReplaceStudy}
          onApplyImportedSimulationState={handleApplyImportedSimulationState}
          announce={announce}
        />
      </div>

      {/* MODAL: 21 CFR Part 11 Unlock & Signature Revocation */}
      {isUnlockModalOpen && activeForm && (
        <EdcUnlockRevocationModal
          subjectId={effectiveSubjectId}
          visitLabel={visitDisplayLabel}
          formDomain={activeForm.domain}
          formName={activeForm.name}
          actorLabel={rolePermissions.actorLabel}
          revokedSignature={signatureStatus.activeDataLockSignature}
          onClose={() => setIsUnlockModalOpen(false)}
          onConfirm={handleConfirmUnlockForm}
        />
      )}

      {/* MODAL: 21 CFR Part 11 Reason for Change Prompt */}
      {pendingChange && (
        <ModalContainer
          isOpen={true}
          onClose={() => setPendingChange(null)}
          titleId="edc-audit-justification-title"
          maxWidth="max-w-md"
          overlayClassName="studio-surface-scrim"
          className="studio-surface-elevated studio-border-strong studio-fg-primary overflow-hidden"
        >
          <div className="px-5 py-4 studio-surface-subtle border-b studio-border-default flex items-center justify-between gap-3">
            <h3
              id="edc-audit-justification-title"
              className="text-sm font-bold studio-fg-primary font-mono flex items-center gap-2 min-w-0"
            >
              <IconShieldCheck className="w-5 h-5 studio-fg-cyan shrink-0" />
              <span className="truncate">
                21 CFR Part 11 Audit Justification
              </span>
            </h3>
            <button
              type="button"
              aria-label="Dismiss audit justification dialog"
              onClick={() => setPendingChange(null)}
              className="min-h-12 min-w-12 flex items-center justify-center rounded-xl studio-fg-muted studio-hover-fg-primary transition-colors shrink-0"
            >
              <IconX className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            <p className="text-xs studio-fg-muted font-sans">
              Modifying existing clinical observation data requires a documented
              Reason for Change.
            </p>

            <div className="p-3 rounded studio-surface-subtle border studio-border-default font-mono text-xs space-y-1">
              <div>
                Variable:{" "}
                <span className="studio-fg-cyan">
                  {pendingChange.field.variableName}
                </span>
              </div>
              <div>
                Previous Value:{" "}
                <span className="studio-fg-muted">
                  {String(pendingChange.oldVal)}
                </span>
              </div>
              <div>
                New Value:{" "}
                <span className="studio-fg-emerald">
                  {String(pendingChange.newVal)}
                </span>
              </div>
            </div>

            <div>
              <label
                htmlFor="edc-reason-for-change-input"
                className="block text-[10px] font-mono studio-fg-muted mb-1"
              >
                Reason for Change Justification:
              </label>
              <textarea
                id="edc-reason-for-change-input"
                rows={2}
                value={changeReasonInput}
                onChange={(e) => setChangeReasonInput(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs studio-surface-subtle border studio-border-strong rounded-lg studio-fg-primary font-sans studio-focus-input focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingChange(null)}
                className="min-h-12 px-4 py-2 rounded-xl studio-surface-muted studio-hover-active studio-fg-secondary text-xs font-mono"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  applyValueChange(
                    pendingChange.field,
                    pendingChange.oldVal,
                    pendingChange.newVal,
                    changeReasonInput,
                    pendingChange.formRepeatKey,
                    pendingChange.itemGroupRepeatKey
                  )
                }
                className="min-h-12 px-4 py-2 rounded-xl studio-btn-cyan font-bold text-xs font-mono"
              >
                Confirm Audit Signature
              </button>
            </div>
          </div>
        </ModalContainer>
      )}

      {/* MODAL: Query Response */}
      {activeQueryToAnswer && (
        <ModalContainer
          isOpen={true}
          onClose={() => setActiveQueryToAnswer(null)}
          titleId="edc-query-response-title"
          maxWidth="max-w-md"
          overlayClassName="studio-surface-scrim"
          className="studio-surface-elevated studio-border-strong studio-fg-primary overflow-hidden"
        >
          <div className="px-5 py-4 studio-surface-subtle border-b studio-border-default flex items-center justify-between gap-3">
            <h3
              id="edc-query-response-title"
              className="text-sm font-bold studio-fg-primary font-mono truncate"
            >
              Respond to Clinical Query
            </h3>
            <button
              type="button"
              aria-label="Dismiss query response dialog"
              onClick={() => setActiveQueryToAnswer(null)}
              className="min-h-12 min-w-12 flex items-center justify-center rounded-xl studio-fg-muted studio-hover-fg-primary transition-colors shrink-0"
            >
              <IconX className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            <p className="text-xs studio-fg-muted font-sans">
              {activeQueryToAnswer.message}
            </p>

            <div>
              <label
                htmlFor="edc-query-response-textarea"
                className="block text-[10px] font-mono studio-fg-muted mb-1"
              >
                Site Query Response &amp; Rationale:
              </label>
              <textarea
                id="edc-query-response-textarea"
                rows={3}
                value={queryResponseText}
                onChange={(e) => setQueryResponseText(e.target.value)}
                placeholder="Enter site investigator response and verification rationale..."
                className="w-full px-3 py-2 text-xs studio-surface-subtle border studio-border-strong rounded-lg studio-fg-primary font-sans studio-focus-input focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveQueryToAnswer(null)}
                className="min-h-12 px-4 py-2 rounded-xl studio-surface-muted studio-fg-secondary text-xs font-mono"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitQueryAnswer}
                className="min-h-12 px-4 py-2 rounded-xl studio-btn-cyan font-bold text-xs font-mono"
              >
                Submit Response
              </button>
            </div>
          </div>
        </ModalContainer>
      )}

      {/* MODAL: Raise Manual Query */}
      {isManualQueryModalOpen && (
        <EdcManualQueryModal
          study={study}
          availableSubjects={availableSubjects}
          defaultSubjectId={effectiveSubjectId}
          defaultVisitId={effectiveVisitId}
          defaultFormId={effectiveFormId}
          currentRole={currentRole}
          onClose={() => setIsManualQueryModalOpen(false)}
          onSubmit={handleRaiseManualQuery}
        />
      )}
    </div>
  );
};
