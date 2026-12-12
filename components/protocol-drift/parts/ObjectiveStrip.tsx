"use client";

import React from "react";
import { objectiveFor } from "../drift-gauge";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { useProtocolDriftStore } from "../store";
import { DriftGauge } from "./DriftGauge";

/** Objective, live epistemic debt counters and the Global Drift Gauge. */
export function ObjectiveStrip() {
  const view = useProtocolDriftStore((s) => s.view);
  const snapshot = useProtocolDriftStore((s) => s.snapshot);
  const debt = view?.debt;
  const touch = useCabinetTouch();

  return (
    <section
      aria-label="Objective and drift"
      className={`relative flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 border-b border-zinc-800 bg-[#0d0e11] px-3 py-1.5 font-mono text-xs${touch ? " pd-touch-strip" : ""}`}
    >
      <p className="min-w-0 flex-1 basis-60 break-words text-zinc-100">
        {view ? objectiveFor(view) : "Awaiting briefing"}
      </p>
      <ul
        className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-300"
        aria-label="Epistemic debt"
      >
        <li data-testid="debt-fab">
          FAB{" "}
          <b className="tabular-nums text-zinc-100">
            {(debt?.fabricatedBits ?? 0).toFixed(2)}
          </b>{" "}
          bits
        </li>
        <li data-testid="debt-loss">
          LOSS{" "}
          <b className="tabular-nums text-zinc-100">
            {debt?.semanticLossCount ?? 0}
          </b>
        </li>
        <li data-testid="debt-uncertain">
          UNCERTAIN{" "}
          <b className="tabular-nums text-zinc-100">
            {debt?.uncertainCount ?? 0}
          </b>
        </li>
        <li data-testid="debt-trace">
          TRACE{" "}
          <b className="tabular-nums text-zinc-100">{debt?.traceBreaks ?? 0}</b>
        </li>
        <li className="text-zinc-300">
          VS{" "}
          <b className="tabular-nums text-zinc-100">
            {snapshot?.recordCounts.sdtmVs ?? 0}
          </b>
        </li>
      </ul>
      <DriftGauge />
    </section>
  );
}
