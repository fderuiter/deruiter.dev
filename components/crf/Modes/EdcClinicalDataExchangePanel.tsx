"use client";

import React, { useRef, useState } from "react";
import { CLINICAL_STANDARDS_PROFILE } from "@/lib/clinical-standards";
import {
  ClinicalDataCsvKind,
  CommitStagedEdcImportResult,
  EdcParsedImportPayload,
  EdcSimulationState,
  EdcUserRole,
  StudyProtocol,
} from "@/lib/crf/types";
import {
  MAX_EDC_IMPORT_FILE_SIZE_BYTES,
  countSimulationRepeatMetrics,
  exportSimulationAuditsCsv,
  exportSimulationQueriesCsv,
  exportSimulationSnapshotCsv,
  exportSimulationSubjectsCsv,
  formatEdcImportSizeLimitError,
  parseEdcImportPayload,
} from "@/lib/crf/edc-simulator";
import {
  exportStudyToCdiscOdmXml,
  exportStudyToR,
  exportStudyToSas,
} from "@/lib/crf/exporters";
import { downloadFile } from "@/lib/download";
import { IconDownload, IconUpload } from "@tabler/icons-react";
import { EdcImportReviewModal } from "./EdcImportReviewModal";

interface EdcClinicalDataExchangePanelProps {
  study: StudyProtocol;
  currentSimSnapshot: EdcSimulationState;
  currentRole?: EdcUserRole;
  onChangeRole?: (nextRole: EdcUserRole) => void;
  onReplaceStudy?: (nextStudy: StudyProtocol) => void;
  onApplyImportedSimulationState: (
    importedSim: EdcSimulationState,
    source: "odm" | "csv"
  ) => void;
  announce: (message: string, priority?: "polite" | "assertive") => void;
}

export const EdcClinicalDataExchangePanel: React.FC<
  EdcClinicalDataExchangePanelProps
> = ({
  study,
  currentSimSnapshot,
  currentRole = "Site Coordinator",
  onChangeRole,
  onReplaceStudy,
  onApplyImportedSimulationState,
  announce,
}) => {
  const [exchangeFormat, setExchangeFormat] = useState<"odm" | "stat" | "csv">(
    "odm"
  );
  const [statScriptLang, setStatScriptLang] = useState<"sas" | "r">("sas");
  const [strictCapturedOnly, setStrictCapturedOnly] = useState(false);
  const [csvDatasetKind, setCsvDatasetKind] =
    useState<ClinicalDataCsvKind>("subjects");
  const [stagedPayload, setStagedPayload] =
    useState<EdcParsedImportPayload | null>(null);
  const [exchangeStatus, setExchangeStatus] = useState<string | null>(null);
  const [exchangeError, setExchangeError] = useState<string | null>(null);
  const exchangeFileInputRef = useRef<HTMLInputElement | null>(null);

  const availableSubjects = currentSimSnapshot.availableSubjects ?? [];
  const auditLog = currentSimSnapshot.auditLog ?? [];
  const signatures = currentSimSnapshot.signatures ?? [];
  const queries = currentSimSnapshot.queries ?? [];
  const repeatMetrics = React.useMemo(
    () => countSimulationRepeatMetrics(study, currentSimSnapshot),
    [study, currentSimSnapshot]
  );

  const handleExportClinicalData = () => {
    setExchangeError(null);
    const studyWithSim: StudyProtocol = {
      ...study,
      simulationState: currentSimSnapshot,
    };

    if (exchangeFormat === "odm") {
      const xml = exportStudyToCdiscOdmXml(studyWithSim);
      const filename = `study-${study.protocolNumber}-clinical-odm.xml`;
      downloadFile(xml, filename, { mimeType: "application/xml" });
      setExchangeStatus(
        `Exported ${filename} (ODM v${CLINICAL_STANDARDS_PROFILE.ODM} ClinicalData).`
      );
      return;
    }

    if (exchangeFormat === "stat") {
      if (statScriptLang === "sas") {
        const sas = exportStudyToSas(studyWithSim, {
          strictCapturedOnly,
        });
        const filename = `study-${study.protocolNumber}-live.sas`;
        downloadFile(sas, filename, { mimeType: "text/x-sas" });
        setExchangeStatus(`Exported ${filename} with live simulation rows.`);
      } else {
        const rCode = exportStudyToR(studyWithSim, {
          strictCapturedOnly,
        });
        const filename = `study-${study.protocolNumber}-live.R`;
        downloadFile(rCode, filename, { mimeType: "text/x-r" });
        setExchangeStatus(`Exported ${filename} with live simulation rows.`);
      }
      return;
    }

    const csvContent =
      csvDatasetKind === "snapshot"
        ? exportSimulationSnapshotCsv(studyWithSim)
        : csvDatasetKind === "subjects"
          ? exportSimulationSubjectsCsv(studyWithSim)
          : csvDatasetKind === "queries"
            ? exportSimulationQueriesCsv(studyWithSim)
            : exportSimulationAuditsCsv(studyWithSim);
    const filename = `${study.protocolNumber}-${csvDatasetKind}.csv`;
    downloadFile(csvContent, filename, { mimeType: "text/csv" });
    setExchangeStatus(`Exported RFC 4180 ${filename}.`);
  };

  const handleImportClinicalFile = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setExchangeError(null);
    setExchangeStatus(null);

    if (file.size > MAX_EDC_IMPORT_FILE_SIZE_BYTES) {
      const errorMessage = formatEdcImportSizeLimitError(file.name, file.size);
      setExchangeError(errorMessage);
      announce(errorMessage, "assertive");
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseEdcImportPayload(
        text,
        file.name,
        study,
        csvDatasetKind,
        file.size
      );
      setStagedPayload(parsed);
      announce(
        `Staged ${file.name} for clinical import diff review.`,
        "polite"
      );
    } catch (err: unknown) {
      setExchangeError(
        err instanceof Error
          ? err.message
          : "Failed to import ODM-XML or CSV file."
      );
    }
  };

  const handleCommitStagedImport = (result: CommitStagedEdcImportResult) => {
    const activePayload = stagedPayload;
    setStagedPayload(null);

    if (result.replacedSchema && onReplaceStudy) {
      onReplaceStudy(result.study);
      setExchangeStatus(
        `Replaced study schema and committed ${result.simulationState.availableSubjects?.length ?? 0} subjects.`
      );
      announce("Replaced study schema and committed staged import.", "polite");
      return;
    }

    const isOdm = activePayload?.sourceFormat === "odm_xml";
    if (activePayload && activePayload.sourceFormat !== "odm_xml") {
      setCsvDatasetKind(activePayload.sourceFormat);
    }
    onApplyImportedSimulationState(
      result.simulationState,
      isOdm ? "odm" : "csv"
    );
    setExchangeStatus(
      isOdm
        ? `Committed staged ODM v${CLINICAL_STANDARDS_PROFILE.ODM} ClinicalData (${result.simulationState.availableSubjects?.length ?? 0} subjects, ${result.appendedAuditEntries.length} audit entries recorded).`
        : `Committed staged RFC 4180 ${activePayload?.sourceFormat ?? "clinical"} CSV (${result.appendedAuditEntries.length} audit entries recorded).`
    );
    announce("Committed staged clinical import into simulation.", "polite");
  };

  return (
    <aside
      aria-label="CDISC Clinical Data Exchange"
      className="xl:col-span-4 min-w-0 p-5 rounded-2xl studio-surface-subtle border studio-border-default space-y-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-bold studio-fg-primary font-mono">
            CDISC Clinical Data Exchange
          </h2>
          <p className="text-xs studio-fg-muted font-sans mt-0.5">
            Bidirectional ODM v{CLINICAL_STANDARDS_PROFILE.ODM} ClinicalData,
            live statistical rows, and RFC 4180 CSV datasets.
          </p>
        </div>
        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold studio-accent-cyan border shrink-0">
          ODM v{CLINICAL_STANDARDS_PROFILE.ODM}
        </span>
      </div>

      {/* Exchange Format Selector */}
      <div
        role="group"
        aria-label="Clinical exchange format"
        className="grid grid-cols-3 gap-1.5 p-1 rounded-xl studio-surface-card border studio-border-default"
      >
        <button
          type="button"
          aria-pressed={exchangeFormat === "odm"}
          onClick={() => {
            setExchangeFormat("odm");
            setExchangeError(null);
          }}
          className={`px-2 py-1.5 rounded-lg text-[11px] font-mono transition-all ${
            exchangeFormat === "odm"
              ? "studio-btn-cyan font-bold"
              : "studio-fg-muted studio-hover-fg-primary"
          }`}
        >
          CDISC ODM-XML
        </button>
        <button
          type="button"
          aria-pressed={exchangeFormat === "stat"}
          onClick={() => {
            setExchangeFormat("stat");
            setExchangeError(null);
          }}
          className={`px-2 py-1.5 rounded-lg text-[11px] font-mono transition-all ${
            exchangeFormat === "stat"
              ? "studio-btn-cyan font-bold"
              : "studio-fg-muted studio-hover-fg-primary"
          }`}
        >
          SAS / R Script
        </button>
        <button
          type="button"
          aria-pressed={exchangeFormat === "csv"}
          onClick={() => {
            setExchangeFormat("csv");
            setExchangeError(null);
          }}
          className={`px-2 py-1.5 rounded-lg text-[11px] font-mono transition-all ${
            exchangeFormat === "csv"
              ? "studio-btn-cyan font-bold"
              : "studio-fg-muted studio-hover-fg-primary"
          }`}
        >
          RFC 4180 CSV
        </button>
      </div>

      {/* Live Simulation State Payload Summary */}
      <div className="p-3 rounded-xl studio-surface-card border studio-border-default space-y-2">
        <div className="text-[10px] font-mono uppercase tracking-wider studio-fg-muted font-bold">
          Live Simulation State Payload
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs font-mono">
          <div className="p-2 rounded-lg studio-surface-subtle border studio-border-default min-w-0">
            <div className="text-[10px] studio-fg-muted truncate">
              SubjectData
            </div>
            <div className="font-bold studio-fg-cyan">
              {availableSubjects.length} subjects
            </div>
          </div>
          <div className="p-2 rounded-lg studio-surface-subtle border studio-border-default min-w-0">
            <div className="text-[10px] studio-fg-muted truncate">
              AuditRecords
            </div>
            <div className="font-bold studio-fg-primary">
              {auditLog.length} entries
            </div>
          </div>
          <div className="p-2 rounded-lg studio-surface-subtle border studio-border-default min-w-0">
            <div className="text-[10px] studio-fg-muted truncate">
              Signatures (sim)
            </div>
            <div className="font-bold studio-fg-emerald">
              {signatures.length} records
            </div>
          </div>
          <div className="p-2 rounded-lg studio-surface-subtle border studio-border-default min-w-0">
            <div className="text-[10px] studio-fg-muted truncate">
              Annotations
            </div>
            <div className="font-bold studio-fg-amber">
              {queries.length} queries
            </div>
          </div>
          <div className="p-2 rounded-lg studio-surface-subtle border studio-border-default min-w-0">
            <div className="text-[10px] studio-fg-muted truncate">
              FormRepeatKey
            </div>
            <div
              data-testid="exchange-form-repeat-count"
              className="font-bold studio-fg-cyan"
            >
              {repeatMetrics.formRepeatRowCount} log rows
            </div>
          </div>
          <div className="p-2 rounded-lg studio-surface-subtle border studio-border-default min-w-0">
            <div className="text-[10px] studio-fg-muted truncate">
              ItemGroupRepeatKey
            </div>
            <div
              data-testid="exchange-itemgroup-repeat-count"
              className="font-bold studio-fg-cyan"
            >
              {repeatMetrics.itemGroupRepeatRowCount} group rows
            </div>
          </div>
        </div>
        <p className="text-[10px] studio-fg-muted font-sans leading-relaxed">
          Simulated signature tokens (not a validated system) serialize into
          plain ODM v{CLINICAL_STANDARDS_PROFILE.ODM}{" "}
          <code className="font-mono studio-fg-secondary">
            &lt;Signatures&gt;
          </code>{" "}
          and{" "}
          <code className="font-mono studio-fg-secondary">
            &lt;AdminData&gt;
          </code>
          .
        </p>
      </div>

      {/* Format-Specific Options */}
      {exchangeFormat === "odm" && (
        <div className="p-3 rounded-xl studio-surface-card border studio-border-default text-xs studio-fg-muted font-sans space-y-1">
          <div className="font-mono font-bold studio-fg-primary text-[11px]">
            ODM v{CLINICAL_STANDARDS_PROFILE.ODM} AdminData + ClinicalData
          </div>
          <p className="leading-relaxed">
            Emits study metadata plus captured subject items, audit trail
            records, simulated signatures, and discrepancy query annotations.
          </p>
        </div>
      )}

      {exchangeFormat === "stat" && (
        <div className="p-3 rounded-xl studio-surface-card border studio-border-default space-y-2.5">
          <div className="text-[11px] font-mono font-bold studio-fg-primary">
            Statistical Analysis Script Target
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={statScriptLang === "sas"}
              onClick={() => setStatScriptLang("sas")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono border transition-all ${
                statScriptLang === "sas"
                  ? "studio-accent-cyan font-bold"
                  : "studio-surface-subtle studio-border-default studio-fg-muted studio-hover-fg-primary"
              }`}
            >
              SAS (CARDS4;)
            </button>
            <button
              type="button"
              aria-pressed={statScriptLang === "r"}
              onClick={() => setStatScriptLang("r")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono border transition-all ${
                statScriptLang === "r"
                  ? "studio-accent-cyan font-bold"
                  : "studio-surface-subtle studio-border-default studio-fg-muted studio-hover-fg-primary"
              }`}
            >
              R (tibble)
            </button>
          </div>
          <div
            role="group"
            aria-label="Statistical export row fallback mode"
            className="grid grid-cols-2 gap-1.5 pt-1"
          >
            <button
              type="button"
              aria-pressed={!strictCapturedOnly}
              onClick={() => setStrictCapturedOnly(false)}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-mono border transition-all ${
                !strictCapturedOnly
                  ? "studio-accent-cyan font-bold"
                  : "studio-surface-subtle studio-border-default studio-fg-muted studio-hover-fg-primary"
              }`}
            >
              Per-Form Fallback
            </button>
            <button
              type="button"
              aria-pressed={strictCapturedOnly}
              onClick={() => setStrictCapturedOnly(true)}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-mono border transition-all ${
                strictCapturedOnly
                  ? "studio-accent-cyan font-bold"
                  : "studio-surface-subtle studio-border-default studio-fg-muted studio-hover-fg-primary"
              }`}
            >
              Strict Captured Rows
            </button>
          </div>
          <p className="text-[11px] studio-fg-muted font-sans leading-relaxed">
            {strictCapturedOnly
              ? "Emits only forms with captured simulation observations; uncaptured domains emit empty datasets."
              : "Serializes captured simulation rows per form and falls back to synthetic template rows on untouched forms."}
          </p>
        </div>
      )}

      {exchangeFormat === "csv" && (
        <div className="p-3 rounded-xl studio-surface-card border studio-border-default space-y-2.5">
          <div className="text-[11px] font-mono font-bold studio-fg-primary">
            RFC 4180 CSV Dataset
          </div>
          <div
            role="group"
            aria-label="EDC CSV dataset type"
            className="grid grid-cols-2 gap-1.5"
          >
            <button
              type="button"
              aria-pressed={csvDatasetKind === "snapshot"}
              onClick={() => setCsvDatasetKind("snapshot")}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-mono border transition-all ${
                csvDatasetKind === "snapshot"
                  ? "studio-accent-cyan font-bold"
                  : "studio-surface-subtle studio-border-default studio-fg-muted studio-hover-fg-primary"
              }`}
            >
              Snapshot CSV
            </button>
            <button
              type="button"
              aria-pressed={csvDatasetKind === "subjects"}
              onClick={() => setCsvDatasetKind("subjects")}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-mono border transition-all ${
                csvDatasetKind === "subjects"
                  ? "studio-accent-cyan font-bold"
                  : "studio-surface-subtle studio-border-default studio-fg-muted studio-hover-fg-primary"
              }`}
            >
              Subjects CSV
            </button>
            <button
              type="button"
              aria-pressed={csvDatasetKind === "queries"}
              onClick={() => setCsvDatasetKind("queries")}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-mono border transition-all ${
                csvDatasetKind === "queries"
                  ? "studio-accent-cyan font-bold"
                  : "studio-surface-subtle studio-border-default studio-fg-muted studio-hover-fg-primary"
              }`}
            >
              Queries CSV
            </button>
            <button
              type="button"
              aria-pressed={csvDatasetKind === "audits"}
              onClick={() => setCsvDatasetKind("audits")}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-mono border transition-all ${
                csvDatasetKind === "audits"
                  ? "studio-accent-cyan font-bold"
                  : "studio-surface-subtle studio-border-default studio-fg-muted studio-hover-fg-primary"
              }`}
            >
              Audits CSV
            </button>
          </div>
          <p className="text-[11px] studio-fg-muted font-sans leading-relaxed">
            Quoted CRLF flat files for full simulation snapshots (including
            simulated signature records), subjects, queries, and audit logs.
          </p>
        </div>
      )}

      {/* Primary Export Action */}
      <button
        type="button"
        onClick={handleExportClinicalData}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl studio-btn-cyan font-mono font-bold text-xs transition-all"
      >
        <IconDownload className="w-4 h-4 shrink-0" />
        <span>
          {exchangeFormat === "odm"
            ? `Export ODM v${CLINICAL_STANDARDS_PROFILE.ODM} + ClinicalData`
            : exchangeFormat === "stat"
              ? statScriptLang === "sas"
                ? "Export Live SAS Script"
                : "Export Live R Script"
              : csvDatasetKind === "snapshot"
                ? "Export Snapshot CSV"
                : csvDatasetKind === "subjects"
                  ? "Export Subjects CSV"
                  : csvDatasetKind === "queries"
                    ? "Export Queries CSV"
                    : "Export Audits CSV"}
        </span>
      </button>

      {/* Bidirectional Import Control */}
      <div className="pt-3 border-t studio-border-default space-y-2">
        <div className="text-[11px] font-mono font-bold studio-fg-secondary">
          Restore Simulation State (ODM-XML or CSV)
        </div>
        <input
          ref={exchangeFileInputRef}
          type="file"
          aria-label="Import ODM-XML or RFC 4180 CSV file"
          accept=".xml,.csv,application/xml,text/xml,text/csv"
          onChange={handleImportClinicalFile}
          className="sr-only"
        />
        <button
          type="button"
          onClick={() => exchangeFileInputRef.current?.click()}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl studio-surface-card border studio-border-strong studio-fg-primary studio-hover-border text-xs font-mono font-bold transition-all"
        >
          <IconUpload className="w-4 h-4 studio-fg-cyan shrink-0" />
          <span>Import ODM-XML / RFC 4180 CSV</span>
        </button>
      </div>

      {exchangeStatus && (
        <div
          role="status"
          className="p-2.5 rounded-xl studio-accent-emerald border text-xs font-sans"
        >
          {exchangeStatus}
        </div>
      )}

      {exchangeError && (
        <div
          role="alert"
          className="p-2.5 rounded-xl studio-accent-rose border text-xs font-sans"
        >
          {exchangeError}
        </div>
      )}

      {stagedPayload && (
        <EdcImportReviewModal
          study={study}
          currentSimulationState={currentSimSnapshot}
          payload={stagedPayload}
          currentRole={currentRole}
          onChangeRole={onChangeRole}
          canReplaceStudySchema={Boolean(onReplaceStudy)}
          onClose={() => setStagedPayload(null)}
          onCommit={handleCommitStagedImport}
        />
      )}
    </aside>
  );
};
