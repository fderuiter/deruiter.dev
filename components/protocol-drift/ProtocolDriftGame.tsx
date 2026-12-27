"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
// Scoped to `.pd-touch`, so only the touch cabinet sees these rules (#2045).
import "./protocol-drift-touch.css";
import { Inspector } from "./Inspector";
import {
  AmendmentMemoModal,
  BriefingModal,
  DebriefModal,
  LockReviewModal,
  WaveReviewModal,
} from "./Modals";
import { HeaderBar } from "./HeaderBar";
import { GateBadges } from "./parts/GateBadges";
import { ObjectiveStrip } from "./parts/ObjectiveStrip";
import { SaveButtons } from "./parts/SaveButtons";
import { PipelineCanvas } from "./PipelineCanvas";
import { PipelineTextView } from "./PipelineTextView";
import { SiteRail } from "./SiteRail";
import { Toolbox } from "./Toolbox";
import { isTracerComplete, useProtocolDriftStore } from "./store";
import {
  DEFAULT_SEED,
  type AdaptedProtocolDriftSchedule,
} from "@/lib/protocol-drift";
import { useProtocolDriftActions } from "./actions";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { useCabinetPause } from "@/components/arcade/pause";
import { ChipPickContext, useChipPick } from "./chip-pick";
import { KeyboardRegion } from "@/components/ui/KeyboardRegion";

/** Container width below which the workbench defaults to text-first phone reflow. */
const PHONE_CONTAINER_PX = 640;
/** Container width from which the toolbox shows chip names (1024 viewport). */
const TOOLBOX_OPEN_PX = 820;
/** Container width from which the site rail also stays fully open. */
const WIDE_CONTAINER_PX = 1400;
const TICK_MS = 250;
/** How long a notice stays on screen before it clears itself. */
const NOTICE_MS = 6000;

interface ProtocolDriftGameProps {
  /** Optional adapted USDM study schedule; null or omitted uses the classic PD-101 preset. */
  readonly schedule?: AdaptedProtocolDriftSchedule | null;
  /** When true, defaults to the single-column text-first phone workbench with collapsible canvas. */
  readonly phoneMode?: boolean;
}

/**
 * Protocol Drift workbench: pipeline canvas, toolbox, site rail, tri-pane
 * inspector and the modal flow from briefing to debrief. The simulation runs
 * in a Web Worker behind the Zustand store.
 */
export function ProtocolDriftGame({
  schedule,
  phoneMode = false,
}: ProtocolDriftGameProps = {}) {
  const root = useRef<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);
  const [roomy, setRoomy] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [toolboxOpen, setToolboxOpen] = useState<boolean | null>(null);
  const [railOpen, setRailOpen] = useState<boolean | null>(null);
  const [debriefOpen, setDebriefOpen] = useState(true);
  const handleActionKey = useProtocolDriftActions();
  // A toolbox chip picked up on touch, waiting for a tap on the canvas (#2360).
  const chipPick = useChipPick();
  const { picked: pickedChip, cancel: cancelChipPick } = chipPick;
  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      // Escape puts a picked chip back before it docks or leaves the cabinet.
      if (event.key === "Escape" && pickedChip) {
        event.preventDefault();
        event.stopPropagation();
        cancelChipPick();
        return;
      }
      handleActionKey(event);
    },
    [cancelChipPick, handleActionKey, pickedChip]
  );
  // The touch cabinet (ADR 0061) lays the workbench out to fit its stage. Its
  // panels stay open, since there is no keyboard toggle to reopen them.
  const touch = useCabinetTouch();
  const { paused: cabinetPaused, onPause: onCabinetPause } = useCabinetPause();

  const ready = useProtocolDriftStore((s) => s.ready);
  const inspectorExpanded = useProtocolDriftStore((s) => s.inspectorExpanded);
  const wireFrom = useProtocolDriftStore((s) => s.wireFrom);
  const wireSheet = useProtocolDriftStore((s) => s.wireSheet);
  const view = useProtocolDriftStore((s) => s.view);
  const fsm = useProtocolDriftStore((s) => s.snapshot?.fsmState);
  const waveSummary = useProtocolDriftStore((s) => s.waveSummary);
  const memoOpen = useProtocolDriftStore((s) => s.memoOpen);
  const lockAudit = useProtocolDriftStore((s) => s.lockAudit);
  const scorecard = useProtocolDriftStore((s) => s.scorecard);
  const notice = useProtocolDriftStore((s) => s.notice);
  // On touch an auto-pause shows only the pill in the wire bar (#2045).
  const pausedReason = useProtocolDriftStore((s) => s.pausedReason);
  const mode = useProtocolDriftStore((s) => s.mode);
  const init = useProtocolDriftStore((s) => s.init);
  const dispose = useProtocolDriftStore((s) => s.dispose);
  const tick = useProtocolDriftStore((s) => s.tick);
  const clearNotice = useProtocolDriftStore((s) => s.clearNotice);
  const tracerDone = isTracerComplete(view);

  const scheduleKey = schedule
    ? JSON.stringify([
        schedule.source,
        schedule.studyId,
        schedule.studyTitle,
        schedule.amendmentDay,
        schedule.waves.map((wave) => [wave.releaseDay, wave.encounterNames]),
      ])
    : "default-pd-101";

  const stableSchedule = React.useMemo(
    () => schedule,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by structural scheduleKey so identical adapted schedules do not reinitialize the worker
    [scheduleKey]
  );

  useEffect(() => {
    void init("full", DEFAULT_SEED, stableSchedule ?? null);
    return () => dispose();
  }, [init, dispose, stableSchedule]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      setWide(el.clientWidth >= WIDE_CONTAINER_PX);
      setRoomy(el.clientWidth >= TOOLBOX_OPEN_PX);
      setNarrow(el.clientWidth > 0 && el.clientWidth < PHONE_CONTAINER_PX);
    };
    measure();
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The pause service asks for a pause when the tab hides, blurs, or an
  // overlay opens (#3171). Only a running clock pauses; a paused or briefing
  // game is left alone.
  useEffect(
    () =>
      onCabinetPause(() => {
        const store = useProtocolDriftStore.getState();
        if (store.snapshot?.fsmState === "RUNNING") void store.togglePause();
      }),
    [onCabinetPause]
  );

  useEffect(() => {
    if (!notice) return;
    const handle = window.setTimeout(() => clearNotice(notice.id), NOTICE_MS);
    return () => window.clearTimeout(handle);
  }, [notice, clearNotice]);

  useEffect(() => {
    if (fsm !== "RUNNING" || cabinetPaused) return;
    let last = performance.now();
    const handle = window.setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min(now - last, 1000);
      last = now;
      void tick(elapsed);
    }, TICK_MS);
    return () => window.clearInterval(handle);
  }, [fsm, cabinetPaused, tick]);

  const isPhoneLayout = phoneMode || narrow;
  const showCanvas = !isPhoneLayout || canvasOpen;
  const compactToolbox = !touch && !(toolboxOpen ?? roomy);
  const compactRail = !touch && !(railOpen ?? wide);
  const showDebrief = fsm === "LOCKED" && scorecard && view && debriefOpen;
  const hintClass = touch ? undefined : "hidden @5xl:inline";
  const toast = notice ? (
    <p
      key={notice.id}
      data-tone={notice.tone}
      className={`pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 border bg-[#13151a] px-3 py-1.5 font-mono text-xs ${
        touch ? "top-48 max-w-[90%]" : "bottom-3 max-w-[70%]"
      } ${
        notice.tone === "error"
          ? "border-amber-500 text-amber-300"
          : notice.tone === "warn"
            ? "border-amber-500/60 text-amber-400"
            : "border-slate-400/60 text-zinc-100"
      }`}
    >
      {notice.text}
    </p>
  ) : null;

  return (
    <ChipPickContext.Provider value={chipPick}>
      <KeyboardRegion
        ref={root}
        role={undefined}
        tabIndex={0}
        data-keyboard-boundary="true"
        data-game="protocol-drift"
        data-fsm={fsm ?? "BRIEF"}
        data-phone-mode={isPhoneLayout ? "true" : undefined}
        // A touch cabinet's Escape closes the open sheet or cancels a started
        // wire before it leaves the cabinet (#2045).
        data-escape-docks={
          touch && (inspectorExpanded || wireFrom || wireSheet || pickedChip)
            ? "true"
            : undefined
        }
        onKeyDown={onKeyDown}
        // A tap clears the last notice, so a message never sits over the canvas
        // after the next tap (#2045).
        onPointerDownCapture={
          touch && notice ? () => clearNotice(notice.id) : undefined
        }
        // Desktop: the whole workbench fits under the navbar and the cabinet's
        // title bar, so focus returning to it never scrolls the header out of
        // view (#2166). On phones, the workbench flows vertically with zero
        // horizontal overflow (WCAG 2.2 SC 1.4.10 Reflow).
        className={
          isPhoneLayout
            ? `${touch ? "pd-touch pd-phone " : ""}@container relative flex min-h-[420px] w-full min-w-0 flex-col bg-[#0d0e11] text-zinc-100 outline-none focus-visible:ring-1 focus-visible:ring-amber-500`
            : touch
              ? "pd-touch @container relative flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden bg-[#0d0e11] text-zinc-100 outline-none focus-visible:ring-1 focus-visible:ring-amber-500"
              : "@container relative flex h-[max(560px,calc(100dvh-9rem))] scroll-mt-nav-24 w-full min-w-0 flex-col overflow-hidden bg-[#0d0e11] text-zinc-100 outline-none focus-visible:ring-1 focus-visible:ring-amber-500"
        }
      >
        <HeaderBar />
        <ObjectiveStrip />
        <div
          className={`flex min-h-0 min-w-0 flex-1 ${
            isPhoneLayout ? "flex-col" : touch ? "pd-touch-body" : ""
          }`}
        >
          {showCanvas ? (
            <Toolbox
              compact={compactToolbox}
              onToggle={() => setToolboxOpen(compactToolbox)}
            />
          ) : null}
          <div
            className={`flex min-h-0 min-w-0 flex-1 flex-col ${
              isPhoneLayout ? "" : "overflow-y-auto"
            }`}
          >
            {isPhoneLayout ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-[#13151a] px-3 py-2">
                <span className="font-mono text-xs text-zinc-300">
                  Text workbench
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {!showCanvas && tracerDone && !waveSummary ? (
                    <button
                      type="button"
                      onClick={() => void init("full")}
                      className="min-h-11 border border-amber-500 bg-[#0d0e11] px-3 font-mono text-xs text-amber-400"
                    >
                      Start the full study
                    </button>
                  ) : null}
                  {!showCanvas && fsm === "LOCKED" && !showDebrief ? (
                    <button
                      type="button"
                      onClick={() => setDebriefOpen(true)}
                      className="min-h-11 border border-amber-500 bg-[#0d0e11] px-3 font-mono text-xs text-amber-400"
                    >
                      Show debrief
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-expanded={canvasOpen}
                    onClick={() => setCanvasOpen((prev) => !prev)}
                    className="min-h-11 border border-zinc-700 px-3 font-mono text-xs text-zinc-200 hover:border-amber-500 active:scale-[0.98]"
                  >
                    {canvasOpen
                      ? "Hide interactive canvas"
                      : "Show interactive canvas"}
                  </button>
                </div>
              </div>
            ) : null}
            {showCanvas ? (
              <div
                className={
                  isPhoneLayout
                    ? "relative h-[320px] min-h-[240px] w-full min-w-0 border-b border-zinc-800"
                    : "relative min-h-[200px] flex-1"
                }
              >
                <PipelineCanvas />
                {/* On desktop the notice sits at the foot of the canvas, clear of
                  the chips the player is wiring (#2274). */}
                {!touch ? toast : null}
                {tracerDone && !waveSummary ? (
                  <button
                    type="button"
                    onClick={() => void init("full")}
                    className="absolute right-3 top-3 z-10 min-h-9 border border-amber-500 bg-[#0d0e11] px-3 font-mono text-xs text-amber-400"
                  >
                    Start the full study
                  </button>
                ) : null}
                {fsm === "LOCKED" && !showDebrief ? (
                  <button
                    type="button"
                    onClick={() => setDebriefOpen(true)}
                    className="absolute right-3 top-3 z-10 min-h-9 border border-amber-500 bg-[#0d0e11] px-3 font-mono text-xs text-amber-400"
                  >
                    Show debrief
                  </button>
                ) : null}
              </div>
            ) : null}
            <PipelineTextView phoneMode={isPhoneLayout} />
          </div>
          <SiteRail
            compact={compactRail}
            onToggle={() => setRailOpen(compactRail)}
          />
        </div>
        <Inspector />
        <footer className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-zinc-800 bg-[#0d0e11] px-3 font-mono text-[11px] text-zinc-300">
          <span>Seed #{view?.seed ?? DEFAULT_SEED}</span>
          {/* Below a 1024px cabinet the key hints give way to the gate badges;
            each control still names its key (#2274). */}
          <span className={hintClass}>[Space] Pause</span>
          <span className={hintClass}>[N] Step</span>
          <span className={hintClass}>[S] Skip</span>
          <span className={hintClass}>[I] Inspect</span>
          <span className={hintClass}>[Esc] Return</span>
          {touch ? null : (
            <span
              role="group"
              aria-label="Gates"
              className="flex items-center gap-1.5 @5xl:hidden"
            >
              <GateBadges />
            </span>
          )}
          <span className="ml-auto flex items-center gap-2">
            {touch ? null : <SaveButtons compact />}
          </span>
          <span>engine: {mode ?? "starting"}</span>
        </footer>

        <div role="status" aria-live="polite" className="sr-only">
          {notice?.text}
        </div>
        <p {...chipPick.liveRegionProps} data-testid="chip-pick-status">
          {chipPick.announcement}
        </p>
        {touch && notice && notice.text !== pausedReason ? toast : null}

        {ready && fsm === "BRIEF" ? <BriefingModal /> : null}
        {fsm === "LOCK_REVIEW" && lockAudit && view ? (
          <LockReviewModal audit={lockAudit} view={view} />
        ) : null}
        {showDebrief ? (
          <DebriefModal
            scorecard={scorecard}
            view={view}
            onClose={() => setDebriefOpen(false)}
          />
        ) : null}
        {memoOpen && fsm !== "LOCK_REVIEW" ? <AmendmentMemoModal /> : null}
        {waveSummary && fsm === "WAVE_REVIEW" && !memoOpen ? (
          <WaveReviewModal summary={waveSummary} />
        ) : null}
      </KeyboardRegion>
    </ChipPickContext.Provider>
  );
}
