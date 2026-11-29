"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_DISPLAY_PROFILE,
  buildImmutableArtifact,
  decideRandomizationDataExport,
  decideRandomizationExport,
  prepareRandomizationExport,
  reduceAllocationRatios,
  resolvePresentation,
  type AllocationRow,
  type DisplayProfile,
  type RandomizationArtifact,
  type RandomizationDataExportKind,
  type RandomizationExportGate,
  type RandomizationRequest,
} from "@/lib/randomization";
import { downloadFile } from "@/lib/download";
import type { StudyRandomizationEvidenceBinding } from "@/lib/study-workspace";
import { useAnnouncer } from "@/components/providers/A11yProvider";
import { CodeExportPanel } from "./CodeExportPanel";
import { DisclosureControls } from "./DisclosureControls";
import { SimulationPanel } from "./SimulationPanel";
import {
  createRandomizationClient,
  type RandomizationClient,
} from "./randomization-client";
import { ResultsPanel } from "./ResultsPanel";
import { BUTTON } from "./RandomizationStageEditors";

/** Study metadata written into every export (RND-WORKS-001). */
interface StudyMetadata {
  readonly protocolId: string;
  readonly studyName: string;
  readonly phase: string;
}

/** Whether results belong to the plan as it is now, and why not. */
type Currency =
  | { readonly status: "current" }
  | { readonly status: "provenance-changed" }
  | { readonly status: "stale"; readonly reasons: readonly string[] };

/** "R7" to 7, for the client's revision guard. */
function revisionNumber(id: string): number {
  const n = Number.parseInt(id.replace(/^\D+/, ""), 10);
  return Number.isSafeInteger(n) ? n : 0;
}

/**
 * Run, cancel and review one ready randomization request (#4006). Run
 * freezes the request as it is at that moment; any later edit marks the
 * result stale instead of changing it. Results are shown through the
 * disclosure policy (#4005), masked by default. The CSV, JSON interchange
 * and validation manifest are serialized from one immutable artifact per
 * run (#4010), each through the single export gate.
 */
export function RandomizationRunPanel({
  request,
  revisionId,
  lifecycle,
  acknowledged,
  metadata,
  bind,
  checkCurrency,
  createClient,
}: {
  /** The ready request, or null while the plan is not ready to run. */
  readonly request: RandomizationRequest | null;
  readonly revisionId: string;
  readonly lifecycle: "exploration" | "promoted";
  readonly acknowledged: boolean;
  readonly metadata: StudyMetadata;
  /** Records what a run is made from, at the moment it starts. */
  readonly bind: () => StudyRandomizationEvidenceBinding | null;
  /** Says whether a frozen run still matches the workspace. */
  readonly checkCurrency: (
    frozen: RandomizationRequest,
    binding: StudyRandomizationEvidenceBinding | null
  ) => Currency;
  readonly createClient?: () => RandomizationClient;
}) {
  const { announce } = useAnnouncer();
  const [client] = useState<RandomizationClient>(
    () => createClient?.() ?? createRandomizationClient()
  );
  const state = useSyncExternalStore(
    client.subscribe,
    client.getState,
    client.getState
  );
  const [frozen, setFrozen] = useState<RandomizationRequest | null>(null);
  const [binding, setBinding] =
    useState<StudyRandomizationEvidenceBinding | null>(null);
  const [profile, setProfile] = useState<DisplayProfile>(
    DEFAULT_DISPLAY_PROFILE
  );
  const [fullDisclosureAcknowledged, setFullDisclosureAcknowledged] =
    useState(false);
  const [activePlanId, setActivePlanId] = useState<string | null>(
    request?.id ?? null
  );
  // One artifact per completed run, so every export names the same
  // generation time and digests, and repeat downloads are identical.
  const artifactCache = useRef<{
    readonly operationId: number;
    readonly artifact: RandomizationArtifact;
  } | null>(null);

  if ((request?.id ?? null) !== activePlanId) {
    setActivePlanId(request?.id ?? null);
    if (fullDisclosureAcknowledged) {
      setFullDisclosureAcknowledged(false);
    }
  }

  useEffect(() => () => client.dispose(), [client]);

  const running = state.status === "running";
  const summary =
    state.status === "complete" && state.summary ? state.summary : null;
  const currency: Currency | null =
    summary && frozen ? checkCurrency(frozen, binding) : null;
  const presentation = resolvePresentation(profile);

  const handleProfileChange = (nextProfile: DisplayProfile) => {
    setProfile(nextProfile);
    setFullDisclosureAcknowledged(false);
  };

  const run = () => {
    if (!request) return;
    setFullDisclosureAcknowledged(false);
    setBinding(bind());
    // The seed is already on the request, so a rerun is reproducible.
    const snapshot = JSON.parse(
      JSON.stringify(request)
    ) as RandomizationRequest;
    setFrozen(snapshot);
    announce("Generating the schedule.");
    void client
      .generate({
        plan: snapshot,
        workspaceRevision: revisionNumber(revisionId),
      })
      .then((outcome) => {
        if (outcome.status === "complete") {
          announce(
            `Generated ${outcome.summary.rowCount} allocations.${outcome.summary.shortfall > 0 ? ` ${outcome.summary.shortfall} short of the target.` : ""}`
          );
        } else if (outcome.status === "canceled") {
          announce("Generation canceled.");
        } else {
          announce(`Generation failed: ${outcome.code}.`, "assertive");
        }
      });
  };

  const disclosureMode = presentation.maskTreatment ? "masked" : "full";
  const gate: RandomizationExportGate = {
    lifecycle,
    disclosure: disclosureMode,
    fullDisclosureAcknowledged,
    useNoticeAcknowledged: acknowledged,
  };
  const csvExportDecision = decideRandomizationDataExport("csv", gate);
  const artifactExportDecision = decideRandomizationDataExport(
    "allocation-json",
    gate
  );
  const manifestExportDecision = decideRandomizationDataExport(
    "validation-manifest",
    gate
  );
  const workbookExportDecision = decideRandomizationExport({
    kind: "xlsx",
    ...gate,
  });
  const pdfExportDecision = decideRandomizationExport({ kind: "pdf", ...gate });
  const [documentBusy, setDocumentBusy] = useState(false);

  const collectAllRows = async (rowCount: number): Promise<AllocationRow[]> => {
    const rows: AllocationRow[] = [];
    for (let offset = 0; offset < rowCount; offset += 500) {
      const next = await client.page(offset, 500);
      rows.push(...next.rows);
    }
    return rows;
  };

  const artifactFor = async (
    run: RandomizationRequest,
    rowCount: number
  ): Promise<RandomizationArtifact | null> => {
    const operationId = state.identity?.operationId ?? 0;
    const cached = artifactCache.current;
    if (cached && cached.operationId === operationId) return cached.artifact;
    const reduced = reduceAllocationRatios(run.arms);
    if (!reduced.ok) return null;
    const artifact = buildImmutableArtifact({
      request: run,
      reducedRatios: reduced.ratios,
      rows: await collectAllRows(rowCount),
    });
    artifactCache.current = { operationId, artifact };
    return artifact;
  };

  const download = async (kind: RandomizationDataExportKind) => {
    if (!summary || !frozen) return;
    const artifact = await artifactFor(frozen, summary.rowCount);
    if (!artifact) return;
    const prepared = prepareRandomizationExport(kind, {
      artifact,
      study: metadata,
      gate,
    });
    if (!prepared.allowed) return;
    downloadFile(prepared.content, prepared.filename, {
      mimeType: prepared.mimeType,
    });
    announce(`Downloaded ${prepared.filename}.`);
  };

  // The workbook and PDF libraries load only when one is asked for (#4011).
  const downloadDocument = async (kind: "xlsx" | "pdf" | "bundle") => {
    if (!summary || !frozen || documentBusy) return;
    setDocumentBusy(true);
    try {
      const artifact = await artifactFor(frozen, summary.rowCount);
      if (!artifact) return;
      const documents = await import("@/lib/randomization/export-documents");
      const input = { artifact, study: metadata, gate };
      const prepared =
        kind === "xlsx"
          ? await documents.prepareRandomizationWorkbook(input)
          : kind === "pdf"
            ? await documents.prepareRandomizationPdf(input)
            : await documents.prepareRandomizationExportBundle(input);
      if (!prepared.allowed) return;
      downloadFile(prepared.content, prepared.filename, {
        mimeType: prepared.mimeType,
      });
      announce(`Downloaded ${prepared.filename}.`);
    } catch {
      announce("The file could not be built.", "assertive");
    } finally {
      setDocumentBusy(false);
    }
  };

  const exportNotice = !csvExportDecision.allowed
    ? csvExportDecision.code === "EXPLORATION_EXPORT_BLOCKED"
      ? "An exploration cannot be exported. Promote it to a plan for this study first."
      : csvExportDecision.code === "USE_NOTICE_REQUIRED"
        ? "Acknowledge the use notice before exporting."
        : csvExportDecision.code === "FULL_DISCLOSURE_NOT_ACKNOWLEDGED"
          ? "Acknowledge full treatment disclosure above to download unmasked CSV or artifact JSON."
          : "Masked export only. Mask the treatment column to download."
    : !artifactExportDecision.allowed
      ? "Artifact JSON includes full assignments and seed inputs; unmask treatment and acknowledge full disclosure to export it."
      : null;

  return (
    <div className="space-y-4 border-t border-white/[0.08] pt-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${BUTTON} min-w-12`}
          disabled={running || !request}
          onClick={run}
        >
          {summary ? "Run again" : "Run"}
        </button>
        <button
          type="button"
          className={`${BUTTON} min-w-12`}
          disabled={!running}
          onClick={() => client.cancel()}
        >
          Cancel
        </button>
      </div>
      <p role="status" aria-live="polite" className="text-sm text-slate-300">
        {running && "Generating the schedule…"}
        {state.status === "canceled" && "Canceled. Nothing was kept."}
        {state.status === "failed" &&
          `The run failed (${state.errorCode}). ${state.findings[0]?.message ?? ""}`}
        {summary &&
          `${summary.rowCount} of ${summary.requestedRows} allocations generated${summary.shortfall > 0 ? `, ${summary.shortfall} short because caps ran out` : ""}.`}
      </p>

      {summary && currency && currency.status !== "current" && (
        <p
          role="alert"
          className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-100"
        >
          {currency.status === "stale"
            ? `These results are stale: ${currency.reasons.join(", ")}. Run again to match the plan.`
            : "The study has changed since this run, but not the plan's inputs. The allocations still apply; run again to bind them to this revision."}
        </p>
      )}

      {summary && (
        <div className="space-y-4">
          <DisclosureControls
            profile={profile}
            onChange={handleProfileChange}
          />
          {frozen && (
            <ResultsPanel
              key={state.identity?.operationId ?? 0}
              client={client}
              summary={summary}
              request={frozen}
              presentation={presentation}
              protocolId={metadata.protocolId}
              stale={currency?.status === "stale"}
            />
          )}

          <div className="space-y-2">
            {!presentation.maskTreatment && (
              <label className="flex min-h-12 items-center gap-2 text-sm text-slate-200">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={fullDisclosureAcknowledged}
                  onChange={(event) =>
                    setFullDisclosureAcknowledged(event.target.checked)
                  }
                />
                I understand this export reveals or can rebuild every treatment
                assignment.
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={`${BUTTON} min-w-12`}
                disabled={!csvExportDecision.allowed}
                onClick={() => void download("csv")}
              >
                Download CSV
              </button>
              <button
                type="button"
                className={`${BUTTON} min-w-12`}
                disabled={!artifactExportDecision.allowed}
                onClick={() => void download("allocation-json")}
              >
                Download artifact JSON
              </button>
              <button
                type="button"
                className={`${BUTTON} min-w-12`}
                disabled={!manifestExportDecision.allowed}
                onClick={() => void download("validation-manifest")}
              >
                Download validation manifest
              </button>
              <button
                type="button"
                className={`${BUTTON} min-w-12`}
                disabled={!workbookExportDecision.allowed || documentBusy}
                onClick={() => void downloadDocument("xlsx")}
              >
                Download workbook (XLSX)
              </button>
              <button
                type="button"
                className={`${BUTTON} min-w-12`}
                disabled={!pdfExportDecision.allowed || documentBusy}
                onClick={() => void downloadDocument("pdf")}
              >
                Download PDF report
              </button>
              <button
                type="button"
                className={`${BUTTON} min-w-12`}
                disabled={!csvExportDecision.allowed || documentBusy}
                onClick={() => void downloadDocument("bundle")}
              >
                Download all formats (ZIP)
              </button>
            </div>
            <p className="text-sm text-slate-400">
              The full schedule: all {summary.rowCount} rows in generated order.
              Filters and sorting above don&apos;t apply to it. A masked file
              leaves out treatment, block sizes and the seed. The PDF is not
              tagged for screen readers; the CSV, the workbook and the table
              above hold the same rows. The ZIP holds every format this view
              allows and lists the ones it left out.
            </p>
            {exportNotice && (
              <p className="text-sm text-slate-400">{exportNotice}</p>
            )}
          </div>
          {frozen && (
            <CodeExportPanel
              runKey={state.identity?.operationId ?? 0}
              request={frozen}
              gate={gate}
              study={metadata}
              prepareArtifact={() => artifactFor(frozen, summary.rowCount)}
            />
          )}
        </div>
      )}

      {request && (
        <SimulationPanel
          plan={request}
          workspaceRevision={revisionNumber(revisionId)}
        />
      )}
    </div>
  );
}
