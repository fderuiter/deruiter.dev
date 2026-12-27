"use client";

import React from "react";
import { STUDY_ID, trialDayOf } from "@/lib/protocol-drift";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { useProtocolDriftStore } from "./store";
import { ClockControls } from "./parts/ClockControls";
import { GateBadges } from "./parts/GateBadges";
import { SaveButtons } from "./parts/SaveButtons";

const BUTTON =
  "inline-flex min-h-9 items-center gap-1 border px-2.5 font-mono text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]";
const NEUTRAL = `${BUTTON} border-zinc-700 text-zinc-200 hover:border-amber-500 hover:text-amber-400`;

/** Header bar: study, simulation clock, transport and publish controls. */
export function HeaderBar() {
  const snapshot = useProtocolDriftStore((s) => s.snapshot);
  const view = useProtocolDriftStore((s) => s.view);
  const validation = useProtocolDriftStore((s) => s.validation);
  const validate = useProtocolDriftStore((s) => s.validate);
  const publish = useProtocolDriftStore((s) => s.publish);
  const requestLock = useProtocolDriftStore((s) => s.requestLock);
  const touch = useCabinetTouch();

  const fsm = snapshot?.fsmState ?? "BRIEF";
  const frozen = fsm === "LOCKED" || fsm === "LOCK_REVIEW";
  // Touch only: why a control is disabled, shown on screen and linked to the
  // control with aria-describedby (#2045). Null when the control is enabled.
  const reasonFor = {
    run: !touch
      ? null
      : fsm === "BRIEF"
        ? "Accept the assignment first."
        : frozen
          ? "The database is locked."
          : null,
    // In a draft the Publish reason already names the next step.
    step:
      !touch || fsm === "PAUSED" || fsm === "DRAFT"
        ? null
        : fsm === "BRIEF"
          ? "Accept the assignment first."
          : frozen
            ? "The database is locked."
            : fsm === "RUNNING"
              ? "Pause the clock to step."
              : "Publish the revision before stepping.",
    validate: !touch
      ? null
      : fsm === "BRIEF"
        ? "Accept the assignment first."
        : frozen
          ? "The database is locked."
          : fsm === "RUNNING"
            ? "Pause the clock to run the local test."
            : null,
    // Paused after a publish there is nothing new to publish.
    publish:
      !touch || fsm === "DEPLOY_READY" || fsm === "PAUSED"
        ? null
        : fsm === "BRIEF"
          ? "Accept the assignment first."
          : frozen
            ? "The database is locked."
            : fsm === "RUNNING"
              ? "Pause the clock to publish."
              : "Run Local Test first.",
  };
  // One line under the controls holds each distinct reason once, so the
  // header grows by a single row rather than one row per group (#2045).
  const reasons = [
    ...new Set(Object.values(reasonFor).filter((r): r is string => !!r)),
  ];
  const hintId = (text: string | null) =>
    text ? `pd-hint-${reasons.indexOf(text)}` : undefined;
  const day = snapshot ? trialDayOf(snapshot.minute) : 0;
  const activeStudyId = view?.studyId ?? STUDY_ID;
  const finalWaveDay =
    view?.schedule.source === "workspace"
      ? (view.schedule.waves[2]?.releaseDay ?? 28)
      : 28;
  const canLock =
    view?.scenario === "full" && fsm === "PAUSED" && day >= finalWaveDay;
  return (
    <header
      className={`flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-800 bg-[#13151a] px-3 py-2${
        touch ? " pd-touch-header" : ""
      }`}
      aria-label="Simulation controls"
    >
      <div className="min-w-0">
        <p
          className="font-mono text-[11px] text-zinc-300"
          data-testid="active-study-id"
        >
          Study {activeStudyId}
        </p>
        <p
          className="font-mono text-lg font-semibold tabular-nums text-zinc-100"
          data-testid="sim-clock"
          aria-live="off"
        >
          {snapshot?.clockLabel ?? "Day 0 08:00"}
        </p>
      </div>

      <ClockControls
        runHintId={hintId(reasonFor.run)}
        stepHintId={hintId(reasonFor.step)}
      />

      {touch ? <div className="pd-touch-row-end" aria-hidden="true" /> : null}

      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Pipeline"
      >
        <button
          type="button"
          onClick={() => void validate()}
          disabled={fsm === "BRIEF" || fsm === "RUNNING" || frozen}
          aria-describedby={hintId(reasonFor.validate)}
          className={NEUTRAL}
        >
          Run Local Test
        </button>
        <button
          type="button"
          onClick={() => void publish()}
          disabled={fsm !== "DEPLOY_READY"}
          aria-describedby={hintId(reasonFor.publish)}
          className={`${NEUTRAL} ${fsm === "DEPLOY_READY" ? "!border-emerald-500 !text-emerald-400" : ""}`}
        >
          Publish Revision
        </button>
        {canLock ? (
          <button
            type="button"
            onClick={() => void requestLock()}
            className={`${NEUTRAL} !border-amber-500 !text-amber-400`}
          >
            Request Database Lock
          </button>
        ) : null}
      </div>

      {/* On desktop the save buttons sit in the footer, and below a 1024px
          cabinet the gate badges join them there, so the header stays one
          row and the canvas keeps the height (#2274). */}
      <div
        className={`flex-wrap items-center gap-1.5 @3xl:ml-auto ${
          touch ? "flex" : "hidden @5xl:flex"
        }`}
        role="group"
        aria-label={touch ? "Gates and saves" : "Gates"}
      >
        <GateBadges />
        {touch ? <SaveButtons /> : null}
      </div>
      {reasons.length > 0 ? (
        <p className="basis-full font-mono text-xs text-zinc-300">
          {reasons.map((text, i) => (
            <span key={text} id={`pd-hint-${i}`} className="mr-3 inline-block">
              {text}
            </span>
          ))}
        </p>
      ) : null}
      {validation && !validation.valid ? (
        <p
          role="alert"
          className="basis-full font-mono text-[11px] text-amber-400"
        >
          Local test failed: {validation.errors.join(" · ")}
        </p>
      ) : null}
    </header>
  );
}
