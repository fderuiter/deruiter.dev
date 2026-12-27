"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useStudyRepository } from "@/components/clinical/useStudyRepository";
import { useAnnouncer } from "@/components/providers/A11yProvider";
import {
  DEMO_STUDY_ID,
  readSelectedStudy,
  subscribeSelectedStudy,
  type ClinicalStudyId,
} from "@/lib/clinical-study-context";
import { downloadFile } from "@/lib/download";
import { DEFAULT_SEED, DEMO_301_STUDY } from "@/lib/study-data/presets";
import {
  buildAcceptedMappingTable,
  countSuggestionReviewStatuses,
  deriveSdtmFromAcceptedMappings,
  loadRecordedSdtmSuggestions,
  serializeDecisionLog,
} from "@/lib/study-data/review";
import type {
  Dataset,
  RecordedSdtmSuggestionSet,
  SuggestionReviewAction,
  SuggestionReviewStatus,
} from "@/lib/study-data/types";
import { ScrollableRegion } from "@/components/ui/ScrollableRegion";
import { SuggestionReviewQueue } from "./SuggestionReviewQueue";
import {
  dispatchSuggestionReview,
  getSuggestionReviewServerSnapshot,
  getSuggestionReviewSnapshot,
  resetAllSuggestionReviews,
  subscribeSuggestionReview,
} from "./suggestion-review-store";
import {
  BUTTON_PRIMARY,
  EYEBROW,
  FOCUS,
  HEADING,
  PANEL,
  SELECTED,
  TABLE_SCROLL,
} from "./ui";

const getServerSnapshot = (): ClinicalStudyId => DEMO_STUDY_ID;
const PREVIEW_SUBJECT_COUNT = 10;

const ROW_STATUS_STYLE: Readonly<Record<SuggestionReviewStatus, string>> = {
  pending: "border-slate-500/40 bg-slate-500/10 text-slate-300",
  accepted: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  edited: "border-amber-500/50 bg-amber-500/10 text-amber-300",
  rejected: "border-rose-400/50 bg-rose-500/10 text-rose-300",
};

const ROW_STATUS_LABEL: Readonly<Record<SuggestionReviewStatus, string>> = {
  pending: "Pending",
  accepted: "Accepted",
  edited: "Edited",
  rejected: "Rejected",
};

function formatSuggesterMeta(method: string, version: string): string {
  return `${method} · v${version}`;
}

function SyntheticBadge({ compact = false }: { readonly compact?: boolean }) {
  return (
    <span
      className={`inline-block border border-amber-500/40 bg-amber-500/10 font-mono uppercase text-amber-300 ${
        compact
          ? "px-2 py-0.5 text-[10px] tracking-[0.12em]"
          : "px-2.5 py-1 text-[11px] tracking-[0.14em]"
      }`}
    >
      Synthetic
    </span>
  );
}

function RecordedSuggestionsSession({
  suggestionSet,
}: {
  readonly suggestionSet: RecordedSdtmSuggestionSet;
}) {
  const { announce } = useAnnouncer();
  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      subscribeSuggestionReview(suggestionSet.studyId, onStoreChange),
    [suggestionSet.studyId]
  );
  const getSnapshot = useCallback(
    () => getSuggestionReviewSnapshot(suggestionSet),
    [suggestionSet]
  );
  const getReviewServerSnapshot = useCallback(
    () => getSuggestionReviewServerSnapshot(suggestionSet),
    [suggestionSet]
  );
  const reviewState = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getReviewServerSnapshot
  );
  const dispatch = useCallback(
    (action: SuggestionReviewAction) => {
      dispatchSuggestionReview(suggestionSet, action);
    },
    [suggestionSet]
  );
  const [selectedKey, setSelectedKey] = useState<string>(
    () => suggestionSet.suggestions[0]?.key ?? ""
  );

  const counts = useMemo(
    () => countSuggestionReviewStatuses(reviewState),
    [reviewState]
  );
  const acceptedMappings = useMemo(
    () => buildAcceptedMappingTable(reviewState),
    [reviewState]
  );

  const hasReviewedDecisions = counts.pending < counts.total;
  const loggedKeys = useMemo(
    () => new Set(reviewState.log.map((entry) => entry.suggestionId)),
    [reviewState.log]
  );
  // Decisions saved before the log existed have no timestamp to export.
  const unloggedCount = suggestionSet.suggestions.filter(
    (item) =>
      (reviewState.entries[item.key]?.status ?? "pending") !== "pending" &&
      !loggedKeys.has(item.key)
  ).length;

  const handleExportLog = () => {
    downloadFile(
      serializeDecisionLog(suggestionSet, reviewState),
      `${suggestionSet.studyId}-decision-log.json`,
      { mimeType: "application/json" }
    );
    announce(
      `Exported ${reviewState.log.length} logged ${reviewState.log.length === 1 ? "decision" : "decisions"}.`,
      "polite"
    );
  };

  const handleResetAllDecisions = () => {
    resetAllSuggestionReviews(suggestionSet);
    announce(
      `Reset all ${suggestionSet.studyId} mapping review decisions to pending.`,
      "polite"
    );
  };

  const needsCollectedPreview =
    acceptedMappings.length > 0 &&
    suggestionSet.studyId === DEMO_301_STUDY.studyId;

  const [previewState, setPreviewState] = useState<{
    readonly studyId: string | null;
    readonly datasets: readonly Dataset[];
    readonly error: string | null;
  }>({ studyId: null, datasets: [], error: null });

  useEffect(() => {
    if (!needsCollectedPreview) {
      return;
    }
    if (
      previewState.studyId === suggestionSet.studyId &&
      previewState.error === null
    ) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const { runPipeline } = await import("@/lib/study-data");
        if (cancelled) return;
        const sampleRun = runPipeline(DEMO_301_STUDY, {
          seed: DEFAULT_SEED,
          nSubjects: PREVIEW_SUBJECT_COUNT,
        });
        const collected = sampleRun.datasets.filter(
          (dataset) => dataset.layer === "collected"
        );
        if (cancelled) return;
        setPreviewState({
          studyId: suggestionSet.studyId,
          datasets: collected,
          error: null,
        });
      } catch (failure: unknown) {
        if (cancelled) return;
        setPreviewState({
          studyId: suggestionSet.studyId,
          datasets: [],
          error:
            failure instanceof Error && failure.message.trim().length > 0
              ? failure.message
              : "Could not load the synthetic preview pipeline.",
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    needsCollectedPreview,
    previewState.error,
    previewState.studyId,
    suggestionSet.studyId,
  ]);

  const isLoadingPreview =
    needsCollectedPreview && previewState.studyId !== suggestionSet.studyId;
  const previewError =
    needsCollectedPreview && previewState.studyId === suggestionSet.studyId
      ? previewState.error
      : null;

  const collectedDatasets = useMemo(
    () =>
      needsCollectedPreview &&
      previewState.studyId === suggestionSet.studyId &&
      previewState.error === null
        ? previewState.datasets
        : [],
    [
      needsCollectedPreview,
      previewState.datasets,
      previewState.error,
      previewState.studyId,
      suggestionSet.studyId,
    ]
  );

  const derivedSdtmDatasets = useMemo(
    () => deriveSdtmFromAcceptedMappings(collectedDatasets, acceptedMappings),
    [acceptedMappings, collectedDatasets]
  );

  return (
    <div className={`${PANEL} mt-6 space-y-6 p-4 sm:p-5`}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
        <span className="min-w-0 break-words font-mono text-slate-200">
          {suggestionSet.suggestions.length} raw columns ·{" "}
          {suggestionSet.studyId}
        </span>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div
            data-testid="review-status-counts"
            className="flex min-w-0 flex-wrap items-center gap-2 font-mono text-[11px]"
          >
            <span className="border border-slate-500/40 bg-slate-500/10 px-2 py-0.5 text-slate-200">
              Pending: {counts.pending}
            </span>
            <span className="border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
              Accepted: {counts.accepted}
            </span>
            <span className="border border-amber-500/50 bg-amber-500/10 px-2 py-0.5 text-amber-300">
              Edited: {counts.edited}
            </span>
            <span className="border border-rose-400/50 bg-rose-500/10 px-2 py-0.5 text-rose-300">
              Rejected: {counts.rejected}
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            Saved in browser
          </span>
          <button
            type="button"
            onClick={handleResetAllDecisions}
            disabled={!hasReviewedDecisions}
            className={`min-h-9 border border-white/[0.12] bg-[#0d0e11] px-2.5 py-1 font-mono text-[11px] text-slate-200 transition-colors hover:border-amber-500/50 hover:text-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}
          >
            Reset all decisions
          </button>
          <button
            type="button"
            onClick={handleExportLog}
            disabled={reviewState.log.length === 0}
            className={`min-h-9 border border-white/[0.12] bg-[#0d0e11] px-2.5 py-1 font-mono text-[11px] text-slate-200 transition-colors hover:border-amber-500/50 hover:text-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}
          >
            Export decision log
          </button>
        </div>
      </div>
      {unloggedCount > 0 ? (
        <p className="text-xs text-amber-200">
          {unloggedCount === 1
            ? "1 saved decision was"
            : `${unloggedCount} saved decisions were`}{" "}
          made before the decision log existed, so the export leaves it out.
          Review it again to log it.
        </p>
      ) : null}

      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <ScrollableRegion
          role="region"
          aria-label={`${suggestionSet.studyId} raw column suggestions table`}
          className={`${TABLE_SCROLL} max-h-[38rem] ${FOCUS}`}
        >
          <table className="w-full border-collapse text-left text-sm">
            <caption className="px-4 pb-2 pt-3 text-left text-sm font-semibold text-white">
              Recorded SDTM mapping suggestions for {suggestionSet.studyId}
            </caption>
            <thead>
              <tr className="border-y border-white/[0.12] bg-[#13151a] text-xs text-slate-300">
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Raw column &amp; suggester
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Domain
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Suggested variable
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Review
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Origin
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Deterministic key
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Source label
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04] text-slate-100">
              {suggestionSet.suggestions.map((item) => {
                const entry = reviewState.entries[item.key];
                const status = entry?.status ?? "pending";
                const isSelected = selectedKey === item.key;
                return (
                  <tr
                    key={item.key}
                    className={`align-top ${
                      isSelected ? SELECTED : "hover:bg-white/[0.02]"
                    }`}
                  >
                    <th
                      scope="row"
                      className="min-w-0 px-3 py-2.5 text-left font-normal"
                    >
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedKey(item.key)}
                        className={`block rounded-sm text-left font-mono text-xs font-semibold text-white underline-offset-2 hover:underline ${FOCUS}`}
                      >
                        {item.rawColumn}
                      </button>
                      <span className="mt-1 block break-words font-mono text-[11px] text-slate-400">
                        {formatSuggesterMeta(
                          item.method,
                          item.suggesterVersion
                        )}
                      </span>
                    </th>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-emerald-300">
                      {entry?.targetDomain ?? item.domain}
                      {entry && entry.targetDomain !== item.domain ? (
                        <span className="mt-0.5 block text-[10px] text-slate-400">
                          was {item.domain}
                        </span>
                      ) : null}
                    </td>
                    <td className="min-w-0 px-3 py-2.5">
                      <span className="block font-mono text-xs text-amber-200">
                        {entry?.targetVariable ?? item.suggestedVariable}
                      </span>
                      {entry &&
                      entry.targetVariable !== item.suggestedVariable ? (
                        <span className="mt-0.5 block font-mono text-[10px] text-slate-400">
                          was {item.suggestedVariable}
                        </span>
                      ) : null}
                      <span className="mt-1 block max-w-xs break-words text-xs text-slate-400">
                        {item.rationale}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <span
                        className={`inline-block border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] ${ROW_STATUS_STYLE[status]}`}
                      >
                        {ROW_STATUS_LABEL[status]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-slate-300">
                      {item.suggestedOrigin}
                    </td>
                    <td className="min-w-0 max-w-[16rem] break-all px-3 py-2.5 font-mono text-[11px] text-slate-300">
                      {item.key}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <SyntheticBadge compact />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollableRegion>

        <SuggestionReviewQueue
          state={reviewState}
          counts={counts}
          selectedKey={selectedKey}
          onSelectKey={setSelectedKey}
          onDispatch={dispatch}
        />
      </div>

      <div className="grid min-w-0 gap-6 border-t border-white/[0.08] pt-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div
          data-testid="accepted-mapping-summary"
          className="min-w-0 space-y-2"
        >
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              Accepted mapping table ({acceptedMappings.length})
            </h3>
            <span className="font-mono text-[11px] text-slate-400">
              Accepted + edited only
            </span>
          </div>
          {acceptedMappings.length === 0 ? (
            <p className="border border-white/[0.08] bg-[#0d0e11] p-3 text-xs text-slate-300">
              No mappings approved yet. Pending and rejected suggestions are
              excluded from the accepted mapping table.
            </p>
          ) : (
            <ScrollableRegion
              role="region"
              aria-label={`${suggestionSet.studyId} accepted SDTM mapping table`}
              className={`${TABLE_SCROLL} max-h-[14rem] ${FOCUS}`}
            >
              <table className="w-full border-collapse text-left text-xs">
                <caption className="sr-only">
                  Accepted SDTM mapping table
                </caption>
                <thead>
                  <tr className="border-y border-white/[0.12] bg-[#13151a] text-slate-300">
                    <th scope="col" className="px-3 py-2 font-medium">
                      Raw column
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Target
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Reason
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04] text-slate-100">
                  {acceptedMappings.map((row) => (
                    <tr key={row.key}>
                      <th
                        scope="row"
                        className="px-3 py-2 font-mono font-normal text-white"
                      >
                        {row.rawColumn}
                      </th>
                      <td className="px-3 py-2 font-mono text-emerald-300">
                        {row.targetDomain}.{row.targetVariable}
                      </td>
                      <td className="px-3 py-2 font-mono uppercase text-slate-200">
                        {row.reviewStatus}
                      </td>
                      <td className="min-w-0 break-words px-3 py-2 text-slate-300">
                        {row.reason ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableRegion>
          )}
        </div>

        <div data-testid="derived-sdtm-preview" className="min-w-0 space-y-2">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              Derived SDTM preview ({derivedSdtmDatasets.length} domains)
            </h3>
            <span className="font-mono text-[11px] text-slate-400">
              Local {PREVIEW_SUBJECT_COUNT}-subject synthetic preview · separate
              from main workbench run
            </span>
          </div>
          {isLoadingPreview ? (
            <p
              aria-live="polite"
              className="border border-white/[0.08] bg-[#0d0e11] p-3 text-xs text-slate-300"
            >
              Loading local {PREVIEW_SUBJECT_COUNT}-subject synthetic preview...
            </p>
          ) : previewError ? (
            <p
              role="alert"
              className="border border-rose-400/50 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              {previewError}
            </p>
          ) : derivedSdtmDatasets.length === 0 ? (
            <p className="border border-white/[0.08] bg-[#0d0e11] p-3 text-xs text-slate-300">
              0 derived SDTM datasets. Accept or edit a suggestion to include
              its mapped column in derived SDTM output.
            </p>
          ) : (
            <ul className="space-y-2">
              {derivedSdtmDatasets.map((dataset) => (
                <li
                  key={dataset.name}
                  className="min-w-0 border border-white/[0.08] bg-[#0d0e11] p-3"
                >
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-emerald-300">
                      {dataset.name}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {dataset.variables.length} vars · {dataset.rowCount} rows
                    </span>
                  </div>
                  <p className="mt-1 break-words font-mono text-[11px] text-amber-200">
                    {dataset.variables.map((v) => v.name).join(", ")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <footer
        data-testid="recorded-suggestions-footer"
        className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3 text-xs text-slate-300"
      >
        <span className="min-w-0 break-words font-mono text-slate-200">
          {formatSuggesterMeta(
            suggestionSet.method,
            suggestionSet.suggesterVersion
          )}
        </span>
        <span className="min-w-0 break-words text-amber-200">
          {suggestionSet.syntheticNotice}
        </span>
      </footer>
    </div>
  );
}

/**
 * Renders one recorded, synthetic SDTM mapping suggestion per raw collected
 * column for the study selected in `StudyPicker` (#3531) alongside the
 * keyboard-accessible review queue and accepted-mapping SDTM preview (#3532).
 * Reads only committed static fixtures via `lib/study-data` with no model or
 * network calls.
 */
export function RecordedSuggestionsSection() {
  const tabSelectedStudy = useSyncExternalStore(
    subscribeSelectedStudy,
    readSelectedStudy,
    getServerSnapshot
  );
  const { snapshot, repository } = useStudyRepository();
  const selectedStudy =
    snapshot.isHydrated && snapshot.activeRecord
      ? snapshot.activeRecord.protocolCode
      : tabSelectedStudy;
  const suggestionSet = loadRecordedSdtmSuggestions(selectedStudy);

  return (
    <section
      aria-labelledby="recorded-suggestions-title"
      data-testid="recorded-suggestions-section"
      className="min-w-0 border-t border-white/[0.08] py-12 sm:py-16"
    >
      <p className={EYEBROW}>Recorded suggester / 04</p>
      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-3">
        <h2 id="recorded-suggestions-title" className={`min-w-0 ${HEADING}`}>
          Recorded SDTM mapping suggestions
        </h2>
        <SyntheticBadge />
      </div>

      {suggestionSet ? (
        <>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-300">
            One committed suggestion per raw collected column in{" "}
            <span className="font-mono text-slate-100">{selectedStudy}</span>,
            keyed deterministically by study, raw column, suggested variable and
            suggester version. Review each row in the session queue; only
            accepted and edited mappings enter the local derived SDTM preview.
            No runtime model or network request runs here.
          </p>
          <RecordedSuggestionsSession
            key={suggestionSet.studyId}
            suggestionSet={suggestionSet}
          />
        </>
      ) : (
        <div
          data-testid="recorded-suggestions-empty"
          className="mt-6 space-y-4 border border-white/[0.08] bg-[#13151a] p-4 sm:p-5"
        >
          <p className="max-w-3xl text-sm leading-relaxed text-slate-300">
            No recorded SDTM mapping suggestions are committed for{" "}
            <span className="font-mono text-slate-100">{selectedStudy}</span>.
            Recorded synthetic mapping fixtures are currently committed only for{" "}
            <span className="font-mono text-slate-100">{DEMO_STUDY_ID}</span>.
            Any review decisions you saved for{" "}
            <span className="font-mono text-slate-100">{DEMO_STUDY_ID}</span>{" "}
            remain stored in your browser.
          </p>
          <button
            type="button"
            onClick={() => {
              void repository.selectStudy(DEMO_STUDY_ID);
            }}
            className={BUTTON_PRIMARY}
          >
            Switch to {DEMO_STUDY_ID}
          </button>
        </div>
      )}
    </section>
  );
}
