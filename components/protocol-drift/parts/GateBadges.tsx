"use client";

import React from "react";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { useProtocolDriftStore } from "../store";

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
