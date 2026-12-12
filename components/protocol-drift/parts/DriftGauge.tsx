"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { computeDriftGauge, type Severity } from "../drift-gauge";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { useProtocolDriftStore } from "../store";

const SEVERITY_STYLE: Record<Severity, string> = {
  green: "border-emerald-500/60 text-emerald-400",
  amber: "border-amber-500/70 text-amber-400",
  red: "border-amber-500 bg-amber-500/10 text-amber-300",
};

const SEVERITY_WORD: Record<Severity, string> = {
  green: "steady",
  amber: "watch",
  red: "blocking",
};

/** Global Operational Drift Gauge button and detail popover. */
export function DriftGauge() {
  const view = useProtocolDriftStore((s) => s.view);
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const gauge = useMemo(() => (view ? computeDriftGauge(view) : null), [view]);
  const touch = useCabinetTouch();
  const gaugeRef = useRef<HTMLDivElement | null>(null);

  // On touch the stats popover is not a hover card: the next tap anywhere
  // outside it closes it, so it never sticks over the canvas (#2045).
  useEffect(() => {
    if (!touch || !open) return;
    const closeOnOutsideTap = (event: PointerEvent) => {
      if (!gaugeRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideTap);
    return () => document.removeEventListener("pointerdown", closeOnOutsideTap);
  }, [touch, open]);

  if (!gauge) return null;

  return (
    <div className="relative" ref={gaugeRef}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex min-h-8 items-center gap-2 border px-2 ${SEVERITY_STYLE[gauge.overall]}`}
      >
        {/* "Operational" folds away on narrower cabinets so the strip
            stays one row at 1280 (#2274). */}
        <span>
          <span className="hidden @6xl:inline">Operational </span>Drift
        </span>
        {gauge.segments.map((segment) => (
          <span
            key={segment.id}
            title={`${segment.label}: ${segment.detail}`}
            className={`border px-1 text-[10px] ${SEVERITY_STYLE[segment.severity]}`}
          >
            {segment.label} {SEVERITY_WORD[segment.severity]}
          </span>
        ))}
      </button>
      {open ? (
        <div
          id={popoverId}
          role="region"
          aria-label="Operational Drift detail"
          className="absolute right-0 top-full z-30 mt-1 w-80 max-w-[80vw] border border-zinc-700 bg-[#13151a] p-3 text-[11px] text-zinc-200"
        >
          <p className="mb-2 text-zinc-300">
            Overall severity is the worst segment. A low reading does not mean
            the data is true.
          </p>
          <ul className="space-y-1.5">
            {gauge.segments.map((segment) => (
              <li key={segment.id}>
                <b className="text-zinc-100">{segment.label}</b> (
                {SEVERITY_WORD[segment.severity]}): {segment.detail}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
