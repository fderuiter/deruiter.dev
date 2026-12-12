"use client";

import React, { useRef } from "react";
import {
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerSkipForward,
  IconPlayerTrackNext,
} from "@tabler/icons-react";
import { STUDY_ID, trialDayOf, type SimSpeed } from "@/lib/protocol-drift";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { useCabinetPause } from "@/components/arcade/pause";
import { isTracerComplete, useProtocolDriftStore } from "./store";

import { TooltipButton } from "@/components/ui/Tooltip";
const SPEEDS: SimSpeed[] = [1, 2, 5];
const BUTTON =
  "inline-flex min-h-9 items-center gap-1 border px-2.5 font-mono text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]";
const NEUTRAL = `${BUTTON} border-zinc-700 text-zinc-200 hover:border-amber-500 hover:text-amber-400`;

function GateBadge({
  label,
  tone,
}: {
  label: string;
  tone: "ok" | "warn" | "idle";
}) {
  const color =
    tone === "ok"
      ? "border-emerald-500/60 text-emerald-400"
      : tone === "warn"
        ? "border-amber-500/60 text-amber-400"
        : "border-slate-400/50 text-slate-300";
  return (
    <span
      className={`inline-flex min-h-7 items-center border px-2 font-mono text-[11px] ${color}`}
    >
      {label}
    </span>
  );
}

/** The SDTM, ADaM and clock-state badges. */
export function GateBadges() {
  const snapshot = useProtocolDriftStore((s) => s.snapshot);
  const touch = useCabinetTouch();
  const fsm = snapshot?.fsmState ?? "BRIEF";
  const sdtmClear =
    snapshot !== undefined &&
    snapshot !== null &&
    snapshot.openIssues === 0 &&
    snapshot.debt.fabricatedBits === 0 &&
    snapshot.debt.semanticLossCount === 0;
  return (
    <>
      <GateBadge
        label={`SDTM ${sdtmClear ? "CLEAR" : "OPEN"}`}
        tone={sdtmClear ? "ok" : "warn"}
      />
      <GateBadge
        label={`ADaM ${snapshot?.recordCounts.adamRows ?? 0} rows`}
        tone={(snapshot?.recordCounts.adamRows ?? 0) > 0 ? "ok" : "idle"}
      />
      <GateBadge
        label={touch ? fsm : `FSM ${fsm}`}
        tone={fsm === "RUNNING" ? "ok" : "idle"}
      />
    </>
  );
}

/**
 * Export and Import of the JSON save: in the header on touch, in the footer
 * on desktop (#2274).
 */
export function SaveButtons({ compact = false }: { compact?: boolean }) {
  const exportSave = useProtocolDriftStore((s) => s.exportSave);
  const importSave = useProtocolDriftStore((s) => s.importSave);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const touch = useCabinetTouch();
  const className = compact
    ? "min-h-6 border border-zinc-700 px-2 text-zinc-200 hover:border-amber-500 hover:text-amber-400"
    : NEUTRAL;

  const onImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    await importSave(await file.text());
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void exportSave()}
        className={className}
      >
        {touch ? "Export" : "Export JSON"}
      </button>
      <button
        type="button"
        onClick={() => fileInput.current?.click()}
        className={className}
      >
        {touch ? "Import" : "Import JSON"}
      </button>
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        // On touch the visible Import button opens it, so the input is
        // removed from focus and layout entirely (#2045).
        hidden={touch}
        aria-label="Import save file"
        onChange={(e) => void onImport(e)}
      />
    </>
  );
}

/** Header bar: study, simulation clock, transport and publish controls. */
export function HeaderBar() {
  const snapshot = useProtocolDriftStore((s) => s.snapshot);
  const view = useProtocolDriftStore((s) => s.view);
  const validation = useProtocolDriftStore((s) => s.validation);
  const togglePause = useProtocolDriftStore((s) => s.togglePause);
  const setSpeed = useProtocolDriftStore((s) => s.setSpeed);
  const step = useProtocolDriftStore((s) => s.step);
  const skip = useProtocolDriftStore((s) => s.skipToNextEvent);
  const nextEvent = useProtocolDriftStore(
    (s) => s.view?.nextEventMinute ?? null
  );
  const tracerDone = useProtocolDriftStore((s) => isTracerComplete(s.view));
  const validate = useProtocolDriftStore((s) => s.validate);
  const publish = useProtocolDriftStore((s) => s.publish);
  const requestLock = useProtocolDriftStore((s) => s.requestLock);
  const touch = useCabinetTouch();
  const { resume: resumeCabinetPause } = useCabinetPause();

  const fsm = snapshot?.fsmState ?? "BRIEF";
  const running = fsm === "RUNNING";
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
        <p className="font-mono text-[11px] text-zinc-300">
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

      <div
        className={`flex flex-wrap items-center gap-1.5${touch ? " pd-touch-clock" : ""}`}
        role="group"
        aria-label="Clock"
      >
        <button
          type="button"
          onClick={() => {
            if (!running) resumeCabinetPause();
            void togglePause();
          }}
          disabled={frozen || fsm === "BRIEF"}
          aria-label={running ? "Pause (Space)" : "Run (Space)"}
          aria-pressed={running}
          aria-describedby={hintId(reasonFor.run)}
          className={NEUTRAL}
        >
          {running ? (
            <IconPlayerPause className="h-4 w-4" aria-hidden="true" />
          ) : (
            <IconPlayerPlay className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{running ? "Pause" : "Run"}</span>
        </button>
        {SPEEDS.map((speed) => (
          <button
            key={speed}
            type="button"
            onClick={() => void setSpeed(speed)}
            disabled={frozen || fsm === "BRIEF"}
            aria-pressed={snapshot?.speed === speed}
            aria-label={`Speed ${speed}x`}
            className={`${NEUTRAL} ${snapshot?.speed === speed ? "!border-amber-500 !text-amber-400" : ""}`}
          >
            {speed}x
          </button>
        ))}
        <button
          type="button"
          onClick={() => void step()}
          disabled={fsm !== "PAUSED"}
          aria-label="Step one hour (N)"
          aria-describedby={hintId(reasonFor.step)}
          className={NEUTRAL}
        >
          <IconPlayerTrackNext className="h-4 w-4" aria-hidden="true" />
          <span>N</span>
        </button>
        <TooltipButton
          type="button"
          onClick={() => void skip()}
          disabled={
            (fsm !== "PAUSED" && fsm !== "RUNNING") ||
            nextEvent === null ||
            tracerDone
          }
          aria-label="Skip to next event (S)"
          tooltip="Skip to next event (S)"
          className={NEUTRAL}
        >
          <IconPlayerSkipForward className="h-4 w-4" aria-hidden="true" />
          <span>Skip</span>
        </TooltipButton>
      </div>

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
