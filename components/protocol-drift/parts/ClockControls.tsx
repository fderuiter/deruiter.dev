"use client";

import React from "react";
import {
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerSkipForward,
  IconPlayerTrackNext,
} from "@tabler/icons-react";
import type { SimSpeed } from "@/lib/protocol-drift";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { useCabinetPause } from "@/components/arcade/pause";
import { TooltipButton } from "@/components/ui/Tooltip";
import { isTracerComplete, useProtocolDriftStore } from "../store";

const SPEEDS: SimSpeed[] = [1, 2, 5];
const BUTTON =
  "inline-flex min-h-9 items-center gap-1 border px-2.5 font-mono text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]";
const NEUTRAL = `${BUTTON} border-zinc-700 text-zinc-200 hover:border-amber-500 hover:text-amber-400`;

interface ClockControlsProps {
  readonly runHintId?: string;
  readonly stepHintId?: string;
}

/** Simulation transport controls: Run/Pause, speed selector, Step, and Skip. */
export function ClockControls({
  runHintId,
  stepHintId,
}: ClockControlsProps = {}) {
  const snapshot = useProtocolDriftStore((s) => s.snapshot);
  const togglePause = useProtocolDriftStore((s) => s.togglePause);
  const setSpeed = useProtocolDriftStore((s) => s.setSpeed);
  const step = useProtocolDriftStore((s) => s.step);
  const skip = useProtocolDriftStore((s) => s.skipToNextEvent);
  const nextEvent = useProtocolDriftStore(
    (s) => s.view?.nextEventMinute ?? null
  );
  const tracerDone = useProtocolDriftStore((s) => isTracerComplete(s.view));
  const touch = useCabinetTouch();
  const { resume: resumeCabinetPause } = useCabinetPause();

  const fsm = snapshot?.fsmState ?? "BRIEF";
  const running = fsm === "RUNNING";
  const frozen = fsm === "LOCKED" || fsm === "LOCK_REVIEW";

  return (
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
        aria-describedby={runHintId}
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
        aria-describedby={stepHintId}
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
  );
}
