"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { useAnnouncer } from "@/components/providers/A11yProvider";
import { suggestionReviewReducer } from "@/lib/study-data/review";
import type {
  RecordedSdtmSuggestion,
  SuggestionReviewAction,
  SuggestionReviewCounts,
  SuggestionReviewState,
  SuggestionReviewStatus,
} from "@/lib/study-data/types";
import { useRovingGrid } from "./useRovingGrid";
import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  CELL,
  CELL_FOCUS,
  FIELD,
  FOCUS,
  SELECTED,
  TABLE_SCROLL,
} from "./ui";

type FilterStatus = "all" | SuggestionReviewStatus;
type ActiveFormMode = "none" | "edit" | "reject";

interface SuggestionReviewQueueProps {
  readonly state: SuggestionReviewState;
  readonly counts: SuggestionReviewCounts;
  readonly selectedKey: string;
  readonly onSelectKey: (key: string) => void;
  readonly onDispatch: (action: SuggestionReviewAction) => void;
}

const STATUS_BADGE_STYLE: Readonly<Record<SuggestionReviewStatus, string>> = {
  pending: "border-slate-500/40 bg-slate-500/10 text-slate-300",
  accepted: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  edited: "border-amber-500/50 bg-amber-500/10 text-amber-300",
  rejected: "border-rose-400/50 bg-rose-500/10 text-rose-300",
};

const STATUS_LABEL: Readonly<Record<SuggestionReviewStatus, string>> = {
  pending: "Pending",
  accepted: "Accepted",
  edited: "Edited",
  rejected: "Rejected",
};

/** The role this single-reviewer demo signs every decision with. */
const REVIEWER_ROLE = "Study data reviewer";

const decisionContext = () => ({
  decidedAt: new Date().toISOString(),
  reviewerRole: REVIEWER_ROLE,
});

/**
 * Keyboard-accessible review queue for recorded SDTM mapping suggestions.
 * Follows the `useRovingGrid` ARIA grid pattern from `ConformancePanel` and
 * announces transitions and validation errors through `useAnnouncer`.
 */
export function SuggestionReviewQueue({
  state,
  counts,
  selectedKey,
  onSelectKey,
  onDispatch,
}: SuggestionReviewQueueProps) {
  const { announce } = useAnnouncer();
  const [filter, setFilter] = useState<FilterStatus>("all");
  const [formMode, setFormMode] = useState<ActiveFormMode>("none");
  const [draftDomain, setDraftDomain] = useState("");
  const [draftVariable, setDraftVariable] = useState("");
  const [draftReason, setDraftReason] = useState("");

  const domainInputId = useId();
  const variableInputId = useId();
  const editReasonId = useId();
  const rejectReasonId = useId();
  const errorId = useId();

  const visibleSuggestions = useMemo(() => {
    if (filter === "all") return state.suggestions;
    return state.suggestions.filter(
      (item) => (state.entries[item.key]?.status ?? "pending") === filter
    );
  }, [filter, state.entries, state.suggestions]);

  const queueGrid = useRovingGrid({
    rowCount: visibleSuggestions.length + 1,
    colCount: 3,
  });

  const activeSuggestion: RecordedSdtmSuggestion | undefined = useMemo(() => {
    if (visibleSuggestions.length === 0) return undefined;
    return (
      visibleSuggestions.find((item) => item.key === selectedKey) ??
      visibleSuggestions[0]
    );
  }, [selectedKey, visibleSuggestions]);

  const activeEntry = activeSuggestion
    ? state.entries[activeSuggestion.key]
    : undefined;

  const activeError =
    state.lastError &&
    activeSuggestion &&
    state.lastError.key === activeSuggestion.key
      ? state.lastError
      : null;

  const selectSuggestion = (suggestion: RecordedSdtmSuggestion) => {
    onSelectKey(suggestion.key);
    setFormMode("none");
    if (state.lastError) {
      onDispatch({ type: "clearError" });
    }
  };

  const handleAccept = () => {
    if (!activeSuggestion) return;
    const action: SuggestionReviewAction = {
      type: "accept",
      ...decisionContext(),
      key: activeSuggestion.key,
    };
    const nextState = suggestionReviewReducer(state, action);
    onDispatch(action);
    if (nextState.lastError) {
      announce(nextState.lastError.message, "assertive");
      return;
    }
    setFormMode("none");
    setDraftReason("");
    announce(
      `Accepted ${activeSuggestion.rawColumn} mapped to ${activeSuggestion.domain}.${activeSuggestion.suggestedVariable}.`,
      "polite"
    );
  };

  const openEditForm = () => {
    if (!activeSuggestion || !activeEntry) return;
    setDraftDomain(activeEntry.targetDomain);
    setDraftVariable(activeEntry.targetVariable);
    setDraftReason(
      activeEntry.status === "edited" ? (activeEntry.reason ?? "") : ""
    );
    setFormMode("edit");
    if (state.lastError) {
      onDispatch({ type: "clearError" });
    }
  };

  const openRejectForm = () => {
    if (!activeSuggestion || !activeEntry) return;
    setDraftReason(
      activeEntry.status === "rejected" ? (activeEntry.reason ?? "") : ""
    );
    setFormMode("reject");
    if (state.lastError) {
      onDispatch({ type: "clearError" });
    }
  };

  const handleCancelForm = () => {
    setFormMode("none");
    if (state.lastError) {
      onDispatch({ type: "clearError" });
    }
  };

  const handleEditSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeSuggestion) return;
    const action: SuggestionReviewAction = {
      type: "edit",
      ...decisionContext(),
      key: activeSuggestion.key,
      targetDomain: draftDomain,
      targetVariable: draftVariable,
      reason: draftReason,
    };
    const nextState = suggestionReviewReducer(state, action);
    onDispatch(action);
    if (nextState.lastError) {
      announce(nextState.lastError.message, "assertive");
      return;
    }
    const updated = nextState.entries[activeSuggestion.key];
    setFormMode("none");
    announce(
      `Saved edit for ${activeSuggestion.rawColumn}: target ${updated.targetDomain}.${updated.targetVariable}.`,
      "polite"
    );
  };

  const handleRejectSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeSuggestion) return;
    const action: SuggestionReviewAction = {
      type: "reject",
      ...decisionContext(),
      key: activeSuggestion.key,
      reason: draftReason,
    };
    const nextState = suggestionReviewReducer(state, action);
    onDispatch(action);
    if (nextState.lastError) {
      announce(nextState.lastError.message, "assertive");
      return;
    }
    setFormMode("none");
    announce(
      `Rejected ${activeSuggestion.rawColumn}. Excluded from accepted mapping table and derived SDTM output.`,
      "polite"
    );
  };

  const handleReset = () => {
    if (!activeSuggestion) return;
    const action: SuggestionReviewAction = {
      type: "reset",
      ...decisionContext(),
      key: activeSuggestion.key,
    };
    onDispatch(action);
    setFormMode("none");
    announce(
      `Reset ${activeSuggestion.rawColumn} to pending. Excluded from derived SDTM output.`,
      "polite"
    );
  };

  const filterOptions: readonly {
    readonly id: FilterStatus;
    readonly label: string;
    readonly count: number;
  }[] = [
    { id: "all", label: "All", count: counts.total },
    { id: "pending", label: "Pending", count: counts.pending },
    { id: "accepted", label: "Accepted", count: counts.accepted },
    { id: "edited", label: "Edited", count: counts.edited },
    { id: "rejected", label: "Rejected", count: counts.rejected },
  ];

  return (
    <div
      data-testid="suggestion-review-queue"
      className="min-w-0 space-y-4 border border-white/[0.08] bg-[#0d0e11] p-4"
    >
      <div className="min-w-0">
        <h3 className="text-base font-semibold tracking-[-0.025em] text-white">
          Review queue
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-300">
          Use arrow keys in the queue grid and Enter or Space to select a row,
          then accept, edit target domain and variable, or reject by keyboard.
        </p>
      </div>

      <div
        role="group"
        aria-label="Filter review queue by status"
        className="flex min-w-0 flex-wrap gap-1.5"
      >
        {filterOptions.map((option) => {
          const active = filter === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setFilter(option.id);
                setFormMode("none");
                if (state.lastError) {
                  onDispatch({ type: "clearError" });
                }
              }}
              className={`min-h-9 border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.08em] transition-colors active:scale-[0.98] ${FOCUS} ${
                active
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-200"
                  : "border-white/[0.08] bg-[#13151a] text-slate-300 hover:border-white/20 hover:text-white"
              }`}
            >
              {option.label} ({option.count})
            </button>
          );
        })}
      </div>

      <div className={`${TABLE_SCROLL} max-h-[16rem]`}>
        <table
          role="grid"
          aria-label="Suggestion review queue"
          className="w-full border-collapse"
          onKeyDown={queueGrid.onKeyDown}
        >
          <thead>
            <tr className="border-y border-white/[0.12] text-slate-300">
              {["Raw column", "Target", "Status"].map((heading, colIndex) => (
                <th
                  key={heading}
                  scope="col"
                  {...queueGrid.cellProps(0, colIndex)}
                  className={`${CELL} sticky top-0 bg-[#181b21] font-sans ${CELL_FOCUS}`}
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.04] text-slate-100">
            {visibleSuggestions.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-3 py-4 text-xs text-slate-400">
                  No suggestions match the selected status filter.
                </td>
              </tr>
            ) : (
              visibleSuggestions.map((suggestion, index) => {
                const entry = state.entries[suggestion.key];
                const status = entry?.status ?? "pending";
                const isSelected = activeSuggestion?.key === suggestion.key;
                const rowIndex = index + 1;
                return (
                  <tr
                    key={suggestion.key}
                    aria-selected={isSelected}
                    className={isSelected ? SELECTED : "hover:bg-white/[0.02]"}
                  >
                    <td
                      {...queueGrid.cellProps(rowIndex, 0)}
                      onClick={() => selectSuggestion(suggestion)}
                      className={`${CELL} cursor-pointer font-semibold text-white ${CELL_FOCUS}`}
                    >
                      {suggestion.rawColumn}
                    </td>
                    <td
                      {...queueGrid.cellProps(rowIndex, 1)}
                      onClick={() => selectSuggestion(suggestion)}
                      className={`${CELL} cursor-pointer text-amber-200 ${CELL_FOCUS}`}
                    >
                      {entry
                        ? `${entry.targetDomain}.${entry.targetVariable}`
                        : `${suggestion.domain}.${suggestion.suggestedVariable}`}
                    </td>
                    <td
                      {...queueGrid.cellProps(rowIndex, 2)}
                      onClick={() => selectSuggestion(suggestion)}
                      className={`${CELL} cursor-pointer ${CELL_FOCUS}`}
                    >
                      <span
                        className={`inline-block border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] ${STATUS_BADGE_STYLE[status]}`}
                      >
                        {STATUS_LABEL[status]}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {activeSuggestion && activeEntry ? (
        <div
          data-testid="active-suggestion-review"
          className="min-w-0 space-y-4 border border-white/[0.08] bg-[#13151a] p-4"
        >
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-mono text-xs font-semibold text-white">
                {activeSuggestion.rawColumn}
              </p>
              <p className="mt-0.5 break-all font-mono text-[11px] text-slate-400">
                {activeSuggestion.key}
              </p>
            </div>
            <span
              data-testid="active-suggestion-status"
              className={`inline-block border px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.1em] ${STATUS_BADGE_STYLE[activeEntry.status]}`}
            >
              {STATUS_LABEL[activeEntry.status]}
            </span>
          </div>

          <dl className="grid min-w-0 grid-cols-2 gap-3 border-y border-white/[0.06] py-3 text-xs">
            <div className="min-w-0">
              <dt className="text-slate-400">Target domain</dt>
              <dd className="mt-0.5 font-mono text-emerald-300">
                {activeEntry.targetDomain}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-slate-400">Target variable</dt>
              <dd className="mt-0.5 font-mono text-amber-200">
                {activeEntry.targetVariable}
              </dd>
            </div>
            <div className="col-span-2 min-w-0">
              <dt className="text-slate-400">Recorded rationale</dt>
              <dd className="mt-0.5 break-words text-slate-200">
                {activeSuggestion.rationale}
              </dd>
            </div>
            {activeEntry.reason ? (
              <div className="col-span-2 min-w-0">
                <dt className="text-slate-400">Review reason</dt>
                <dd className="mt-0.5 break-words text-slate-100">
                  {activeEntry.reason}
                </dd>
              </div>
            ) : null}
          </dl>

          <p className="text-xs text-slate-400">
            Collected raw values are read-only and never modified. Edits update
            target domain and target variable only.
          </p>

          <div className="flex min-w-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={handleAccept}
              className={BUTTON_PRIMARY}
            >
              Accept
            </button>
            <button
              type="button"
              onClick={openEditForm}
              aria-expanded={formMode === "edit"}
              className={BUTTON_SECONDARY}
            >
              Edit mapping
            </button>
            <button
              type="button"
              onClick={openRejectForm}
              aria-expanded={formMode === "reject"}
              className={BUTTON_SECONDARY}
            >
              Reject
            </button>
            {activeEntry.status !== "pending" ? (
              <button
                type="button"
                onClick={handleReset}
                className={BUTTON_SECONDARY}
              >
                Reset to pending
              </button>
            ) : null}
          </div>

          {activeError ? (
            <p
              id={errorId}
              role="alert"
              className="border border-rose-400/50 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {activeError.message}
            </p>
          ) : null}

          {formMode === "edit" ? (
            <form
              onSubmit={handleEditSubmit}
              noValidate
              aria-label={`Edit mapping for ${activeSuggestion.rawColumn}`}
              className="min-w-0 space-y-3 border-t border-white/[0.08] pt-3"
            >
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor={domainInputId}
                    className="block text-xs font-medium text-slate-200"
                  >
                    Target domain
                  </label>
                  <input
                    id={domainInputId}
                    type="text"
                    value={draftDomain}
                    onChange={(event) => setDraftDomain(event.target.value)}
                    aria-describedby={activeError ? errorId : undefined}
                    className={`${FIELD} mt-1`}
                  />
                </div>
                <div className="min-w-0">
                  <label
                    htmlFor={variableInputId}
                    className="block text-xs font-medium text-slate-200"
                  >
                    Target variable
                  </label>
                  <input
                    id={variableInputId}
                    type="text"
                    value={draftVariable}
                    onChange={(event) => setDraftVariable(event.target.value)}
                    aria-describedby={activeError ? errorId : undefined}
                    className={`${FIELD} mt-1`}
                  />
                </div>
              </div>
              <div className="min-w-0">
                <label
                  htmlFor={editReasonId}
                  className="block text-xs font-medium text-slate-200"
                >
                  Edit reason (required)
                </label>
                <input
                  id={editReasonId}
                  type="text"
                  value={draftReason}
                  onChange={(event) => setDraftReason(event.target.value)}
                  placeholder="Why is this target domain or variable changed?"
                  aria-describedby={activeError ? errorId : undefined}
                  className={`${FIELD} mt-1 font-sans`}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={`min-h-12 ${BUTTON_PRIMARY}`}>
                  Save edit
                </button>
                <button
                  type="button"
                  onClick={handleCancelForm}
                  className={BUTTON_SECONDARY}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}

          {formMode === "reject" ? (
            <form
              onSubmit={handleRejectSubmit}
              noValidate
              aria-label={`Reject mapping for ${activeSuggestion.rawColumn}`}
              className="min-w-0 space-y-3 border-t border-white/[0.08] pt-3"
            >
              <div className="min-w-0">
                <label
                  htmlFor={rejectReasonId}
                  className="block text-xs font-medium text-slate-200"
                >
                  Rejection reason (required)
                </label>
                <input
                  id={rejectReasonId}
                  type="text"
                  value={draftReason}
                  onChange={(event) => setDraftReason(event.target.value)}
                  placeholder="Why should this mapping be excluded?"
                  aria-describedby={activeError ? errorId : undefined}
                  className={`${FIELD} mt-1 font-sans`}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={`min-h-12 ${BUTTON_PRIMARY}`}>
                  Confirm reject
                </button>
                <button
                  type="button"
                  onClick={handleCancelForm}
                  className={BUTTON_SECONDARY}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : (
        <div
          data-testid="empty-filter-state"
          className="min-w-0 space-y-3 border border-white/[0.08] bg-[#13151a] p-4"
        >
          <p className="text-xs leading-relaxed text-slate-300">
            No suggestions currently match the{" "}
            <span className="font-mono text-slate-100">
              {filter === "all" ? "All" : STATUS_LABEL[filter]}
            </span>{" "}
            filter.
          </p>
          {filter !== "all" ? (
            <button
              type="button"
              onClick={() => {
                setFilter("all");
                setFormMode("none");
              }}
              className={BUTTON_SECONDARY}
            >
              Show all suggestions
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
