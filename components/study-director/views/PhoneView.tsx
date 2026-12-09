"use client";

import React, { useState } from "react";
import {
  AUDIT_ATTENTION,
  computeMeters,
} from "@/lib/study-director";
import {
  BottomSheet,
  CoachMarks,
  PhoneHud,
  TouchTip,
  type CoachMarkStep,
  type PhoneHudChip,
} from "@/components/arcade/mobile/ui";
import { PhoneStage } from "@/components/arcade/stage";
import { useCabinetTutorial } from "@/components/arcade/tutorial";
import { BriefingView } from "@/components/study-director/BriefingView";
import { mergeCareers } from "@/components/study-director/career";
import { DecisionPanel } from "@/components/study-director/DecisionPanel";
import { DifficultyPicker } from "@/components/study-director/DifficultyPicker";
import { dailyHeadline } from "@/components/study-director/headline";
import { InboxPanel } from "@/components/study-director/InboxPanel";
import { OfficeScene } from "@/components/study-director/OfficeScene";
import { OutcomeStrip } from "@/components/study-director/OutcomeStrip";
import {
  DashboardPanel,
  MetersPanel,
  SitesPanel,
  TeamPanel,
} from "@/components/study-director/Panels";
import { PersonnelFile } from "@/components/study-director/PersonnelFile";
import { ReportView } from "@/components/study-director/ReportView";
import { SharePanel } from "@/components/study-director/ShareCard";
import { useStudyDirectorCabinetSession } from "@/components/study-director/StudyDirectorSession";
import {
  StudyDirectorWorld,
  enterStudyWorld,
  leaveStudyWorld,
} from "@/components/study-director/parts/StudyDirectorLayout";
import "@/components/study-director/study-director-touch.css";

type PhoneSheetSection = "dashboard" | "team" | "sites" | "office";

const SD_PHONE_COACH_STEPS: readonly CoachMarkStep[] = [
  {
    id: "inbox",
    target: '[data-testid="sd-phone-stage"]',
    title: "Triage your inbox",
    body: "Tap a message to read it, choose an option, and document high-risk calls.",
  },
  {
    id: "details",
    target: '[data-testid="sd-phone-details-btn"]',
    title: "Inspect study health",
    body: "Open Details anytime to check meters, team morale, and audit sites.",
  },
  {
    id: "end-day",
    target: '[data-testid="sd-phone-end-day"]',
    title: "Advance the study",
    body: "Tap End day in the bottom bar when you are ready for tomorrow.",
  },
];

/**
 * Study Director's dedicated portrait phone view (ADR 0062).
 * Uses `PhoneStage`, `PhoneHud`, `BottomSheet` for Dashboard/Team/Sites/Office,
 * `CoachMarks` for first-run tips, `TouchTip` for inline help, and thumb-reach
 * primary actions in the bottom dock. Reads no device hooks and keeps all text
 * at 12px or larger.
 */
export function PhoneView() {
  const tutorialActive = useCabinetTutorial().active;
  const [sheetSection, setSheetSection] = useState<PhoneSheetSection | null>(
    null
  );
  const {
    alert,
    audit,
    baseline,
    career,
    choose,
    closeWorldRun,
    confirmAbandon,
    countOfficeStart,
    difficulty,
    documented,
    events,
    finishDay,
    fromWorld,
    handleKeyDown,
    news,
    notice,
    outcome,
    primaryRef,
    report,
    restart,
    rootRef,
    saved,
    scenario,
    scene,
    selected,
    setConfirmAbandon,
    setDocumented,
    setOutcome,
    setPickedDifficulty,
    setScenario,
    setSelectedId,
    sharedDaily,
    sharedSeed,
    skipQuietDays,
    start,
    startNew,
    state,
    updateCareer,
    worldMode,
    worldRun,
  } = useStudyDirectorCabinetSession();

  if (worldMode || tutorialActive) {
    return (
      <div
        data-testid="sd-phone-world"
        className="sd-touch flex h-full w-full min-w-0 flex-col bg-[var(--sd-bg)] text-[var(--sd-text)]"
      >
        <StudyDirectorWorld
          onExit={leaveStudyWorld}
          onCloseout={closeWorldRun}
          onStart={countOfficeStart}
        />
      </div>
    );
  }

  if (!state) {
    return (
      <div
        role="region"
        aria-label="Study briefing"
        data-testid="sd-phone-briefing"
        className="sd-touch sd-touch-scroll h-full w-full overflow-y-auto bg-[var(--sd-bg)] p-3 pb-[max(1rem,env(safe-area-inset-bottom))] font-mono text-xs text-[var(--sd-text)]"
      >
        <BriefingView
          setup={scenario.setup}
          sites={scenario.sites}
          team={scenario.team}
          scenario={scenario}
          onScenarioChange={setScenario}
          actions={
            <div className="flex w-full flex-col gap-2">
              <DifficultyPicker
                value={difficulty}
                onChange={setPickedDifficulty}
              />
              <button
                type="button"
                ref={
                  saved && saved.status === "running" ? undefined : primaryRef
                }
                onClick={startNew}
                className="min-h-12 w-full rounded border border-amber-500 bg-amber-500/15 px-4 text-sm font-bold text-amber-300 active:scale-[0.98]"
              >
                Start the study (classic desk)
              </button>
              <button
                type="button"
                onClick={enterStudyWorld}
                className="min-h-12 w-full rounded border border-zinc-600 px-4 text-sm text-zinc-200 active:scale-[0.98]"
              >
                Walk the office
              </button>
              {saved && saved.status === "running" ? (
                <button
                  type="button"
                  ref={primaryRef}
                  onClick={() => start(saved)}
                  className="min-h-12 w-full rounded border border-zinc-600 px-4 text-sm text-zinc-200 active:scale-[0.98]"
                >
                  Resume day {saved.day}
                </button>
              ) : null}
              {sharedSeed ? (
                <p className="text-xs text-[var(--sd-muted)]">
                  {sharedDaily
                    ? `Arcade Daily study for ${sharedDaily}, seed `
                    : "Replaying a shared study, seed "}
                  <span className="text-zinc-200">{sharedSeed}</span>.
                </p>
              ) : null}
            </div>
          }
          footer={
            <PersonnelFile
              career={career}
              onImport={(imported) =>
                updateCareer(mergeCareers(career, imported))
              }
            />
          }
        />
      </div>
    );
  }

  if (report) {
    return (
      <div
        role="region"
        aria-label="Study report"
        data-testid="sd-phone-report"
        className="sd-touch sd-touch-scroll h-full w-full overflow-y-auto bg-[var(--sd-bg)] p-3 pb-[max(1rem,env(safe-area-inset-bottom))] font-mono text-xs text-[var(--sd-text)]"
      >
        <ReportView
          report={report}
          world={fromWorld ? worldRun : null}
          onRestart={restart}
          share={<SharePanel report={report} news={news} office={fromWorld} />}
        />
      </div>
    );
  }

  const running = state.status === "running";
  const criticalOpen = events.filter((e) => e.urgency === "critical").length;
  const meters = computeMeters(state);

  const chips: PhoneHudChip[] = [
    {
      id: "day",
      label: "Day",
      value: state.day,
      accent: true,
      testId: "sd-phone-day",
    },
    {
      id: "attention",
      label: "Attn",
      value: state.attention,
      testId: "sd-phone-attention",
    },
    {
      id: "inbox",
      label: "Inbox",
      value: events.length,
      testId: "sd-phone-inbox-count",
    },
    {
      id: "integrity",
      label: "Integrity",
      value: `${Math.round(meters.integrity)}%`,
      testId: "sd-phone-integrity",
    },
  ];

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      data-keyboard-boundary="true"
      data-escape-docks={outcome || sheetSection ? "true" : undefined}
      data-sd-desk=""
      data-testid="sd-phone-view"
      onKeyDown={handleKeyDown}
      className="sd-touch relative flex h-full w-full min-w-0 flex-col bg-[var(--sd-bg)] font-mono text-xs text-[var(--sd-text)] outline-none"
    >
      <div role="status" aria-live="polite" className="sr-only">
        {notice}
      </div>

      <PhoneStage
        orientation="portrait"
        className="min-h-0 flex-1 [--arcade-stage-edge:4px]"
        hud={
          <PhoneHud
            chips={chips}
            label="Study status"
            action={
              <button
                type="button"
                data-testid="sd-phone-details-btn"
                aria-haspopup="dialog"
                aria-expanded={sheetSection !== null}
                onClick={() => setSheetSection("dashboard")}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center border-l border-white/10 px-3 font-mono text-xs font-bold text-amber-300 active:scale-[0.98]"
              >
                Details
              </button>
            }
          />
        }
        status={
          criticalOpen > 0 ? (
            <p className="px-2 py-1 text-center text-xs font-semibold text-red-400">
              {criticalOpen} critical message{criticalOpen === 1 ? "" : "s"}{" "}
              will lapse if you end the day.
            </p>
          ) : alert ? (
            <p className="px-2 py-1 text-center text-xs font-semibold text-red-400">
              {alert}
            </p>
          ) : null
        }
        actionDock={
          running ? (
            <div
              data-testid="sd-phone-actions"
              className="flex w-full flex-col gap-2 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1"
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="sd-phone-end-day"
                  onClick={finishDay}
                  className="min-h-12 flex-1 rounded border border-[var(--sd-amber)] bg-[var(--sd-amber)]/15 px-4 text-sm font-bold text-amber-300 active:scale-[0.98]"
                >
                  End day
                </button>
                {events.length === 0 ? (
                  <button
                    type="button"
                    onClick={skipQuietDays}
                    className="min-h-12 rounded border border-zinc-600 px-3 text-xs font-bold text-zinc-200 active:scale-[0.98]"
                  >
                    Skip quiet
                  </button>
                ) : null}
                <TouchTip label="Attention and documentation">
                  Every decision costs attention. Toggle Document on high-risk
                  choices so decisions hold up at inspection.
                </TouchTip>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ["dashboard", "Meters"],
                    ["team", "Team"],
                    ["sites", "Sites"],
                    ["office", "Office"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSheetSection(id)}
                    className="min-h-11 rounded border border-zinc-700 bg-zinc-900 px-2 text-xs font-bold text-zinc-200 active:scale-[0.98]"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : null
        }
      >
        <div
          data-testid="sd-phone-stage"
          className="flex h-full w-full min-w-0 flex-col gap-3 overflow-y-auto p-2"
        >
          {outcome ? (
            <OutcomeStrip
              outcome={outcome}
              onDismiss={() => setOutcome(null)}
            />
          ) : null}
          <InboxPanel
            state={state}
            events={events}
            selectedId={selected?.id}
            onSelect={setSelectedId}
          />
          <DecisionPanel
            state={state}
            event={running ? selected : undefined}
            documented={documented}
            onDocumentedChange={setDocumented}
            onChoose={choose}
            banner={null}
            footer={null}
          />
        </div>
      </PhoneStage>

      <BottomSheet
        open={sheetSection !== null}
        onClose={() => setSheetSection(null)}
        title={
          sheetSection === "team"
            ? "Study Team"
            : sheetSection === "sites"
              ? "Clinical Sites"
              : sheetSection === "office"
                ? "Office Overview"
                : "Dashboard & Meters"
        }
        initialSnap="half"
        testId="sd-phone-details-sheet"
      >
        <div className="flex flex-col gap-3 font-mono text-xs">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["dashboard", "Meters"],
                ["team", "Team"],
                ["sites", "Sites"],
                ["office", "Office"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={sheetSection === id}
                onClick={() => setSheetSection(id)}
                className={`min-h-11 rounded border px-3 text-xs font-bold ${
                  sheetSection === id
                    ? "border-amber-500 bg-amber-500/15 text-amber-300"
                    : "border-zinc-700 bg-zinc-900 text-zinc-300"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {sheetSection === "dashboard" ? (
            <div className="flex flex-col gap-3">
              <DashboardPanel state={state} />
              <MetersPanel state={state} baseline={baseline} />
            </div>
          ) : null}
          {sheetSection === "team" ? <TeamPanel state={state} /> : null}
          {sheetSection === "sites" ? (
            <SitesPanel
              state={state}
              canAudit={running && state.attention >= AUDIT_ATTENTION}
              onAudit={audit}
            />
          ) : null}
          {sheetSection === "office" && scene ? (
            <OfficeScene
              scene={scene}
              headline={running ? dailyHeadline(state) : undefined}
            />
          ) : null}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3">
            <span className="text-zinc-400">Saved, day {state.day}</span>
            {confirmAbandon ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSheetSection(null);
                    restart();
                  }}
                  className="min-h-11 rounded border border-red-500/60 px-3 text-xs font-bold text-red-300"
                >
                  Confirm abandon
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAbandon(false)}
                  className="min-h-11 rounded border border-zinc-700 px-3 text-xs text-zinc-200"
                >
                  Keep going
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAbandon(true)}
                className="min-h-11 px-2 text-xs text-zinc-400 underline underline-offset-2"
              >
                Abandon study
              </button>
            )}
          </div>
        </div>
      </BottomSheet>

      <CoachMarks
        gameId="study-director"
        steps={SD_PHONE_COACH_STEPS}
        active={running && sheetSection === null}
      />
    </div>
  );
}
