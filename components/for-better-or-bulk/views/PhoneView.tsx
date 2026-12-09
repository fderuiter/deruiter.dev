"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CATEGORY_LABELS,
  FBB_ACTIONS,
  TOUCH_INTERACT_NAME,
  TOUCH_SWAP_NAME,
  TOUCH_WORK_NAME,
  assistJob,
  clockLabel,
  getHint,
  getPrompt,
  type FbbActionName,
  type PlayerId,
} from "@/lib/for-better-or-bulk";
import { ActionSinkProvider, type ActionInput } from "@/lib/arcade";
import { useAnimationFrame } from "@/hooks/useAnimationFrame";
import { useCanvasResolution } from "@/hooks/useCanvasResolution";
import { TouchButton, TouchControlsGate } from "@/components/arcade/mobile";
import {
  DOCK_KEY_CLASS,
  DpadDock,
  useDockSize,
} from "@/components/arcade/mobile/docks";
import {
  BottomSheet,
  CoachMarks,
  PhoneHud,
  type CoachMarkStep,
  type PhoneHudChip,
} from "@/components/arcade/mobile/ui";
import { PhoneStage } from "@/components/arcade/stage";
import { useCabinetTutorial } from "@/components/arcade/tutorial";
import { BrothersDialog } from "@/components/for-better-or-bulk/BrothersDialog";
import { BurstLayer } from "@/components/for-better-or-bulk/bursts";
import { CeremonyPlayback } from "@/components/for-better-or-bulk/CeremonyPlayback";
import { GAME_CODES } from "@/components/for-better-or-bulk/input";
import {
  CHECKLIST,
  activeEventLines,
  checklistLine,
} from "@/components/for-better-or-bulk/messages";
import { ReceiptView } from "@/components/for-better-or-bulk/ReceiptView";
import { ReplayControls } from "@/components/for-better-or-bulk/ReplayControls";
import { SetupScreen } from "@/components/for-better-or-bulk/SetupScreen";
import { TOUCH_KEYS } from "@/components/for-better-or-bulk/touch-input";
import {
  NAMES,
  clearRunHash,
} from "@/components/for-better-or-bulk/useForBetterOrBulkSession";
import { useForBetterOrBulkCabinetSession } from "@/components/for-better-or-bulk/ForBetterOrBulkSession";
import {
  VENUE_HEIGHT,
  VENUE_WIDTH,
  canvasBurstsFor,
  drawVenue,
} from "@/components/for-better-or-bulk/venue-canvas";
import {
  holdLine,
  stockLine,
} from "@/components/for-better-or-bulk/parts/ForBetterOrBulkLayout";
import "@/components/for-better-or-bulk/fbb-touch.css";

const FBB_DPAD_ACTIONS = {
  up: "move-up",
  down: "move-down",
  left: "move-left",
  right: "move-right",
} as const satisfies Record<string, FbbActionName>;

const FBB_PHONE_COACH_STEPS: readonly CoachMarkStep[] = [
  {
    id: "move",
    target: '[data-dock-preset="dpad"]',
    title: "Walk the venue",
    body: "Hold the directional pad with your left thumb to move Fred or Abbi.",
  },
  {
    id: "actions",
    target: '[data-testid="fbb-phone-actions"]',
    title: "Use & Work",
    body: "Tap Use to pick up or place items. Hold Work at the rose table or grill.",
  },
  {
    id: "checklist",
    target: '[data-testid="fbb-phone-checklist-btn"]',
    title: "Check your list",
    body: "Open List anytime to check remaining spots and coach tips while paused.",
  },
];

/**
 * For Better or Bulk's dedicated phone view (ADR 0062).
 * Plays in landscape on `PhoneStage` with `PhoneHud`, thumb-reach `DpadDock`
 * and action controls, a `BottomSheet` for the checklist and tips, and
 * first-run `CoachMarks`. Reads no device hooks and keeps all text >= 12px.
 */
export function PhoneView() {
  const { session, loud, boundaryRef } = useForBetterOrBulkCabinetSession();
  const tutorial = useCabinetTutorial();
  const dockSize = useDockSize(undefined);
  const keyClass = DOCK_KEY_CLASS[dockSize];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [listOpen, setListOpen] = useState(false);

  const {
    advanceFrame,
    active,
    activeRef,
    announcement,
    beginReplay,
    canvasBursts,
    changeReplaySpeed,
    decide,
    exitReplay,
    held,
    mode,
    paused,
    phase,
    pressed,
    receipt,
    removeTextBurst,
    replayAnnouncement,
    replayEnded,
    replayPlaying,
    replaySpeed,
    restartReplay,
    setPaused,
    setPhase,
    setSharedOffer,
    setup,
    share,
    sharedOffer,
    speed,
    start,
    stateRef,
    swapActive,
    tapped,
    textBursts,
    timeChallenge,
    toasts,
    toggleReplay,
    touchKey,
    userPaused,
    view,
  } = session;

  const draw = useCallback(
    (scale: number) => {
      const ctx = canvasRef.current?.getContext("2d");
      const state = stateRef.current;
      if (!ctx || !state) return;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      drawVenue(
        ctx,
        state,
        mode === "solo" ? activeRef.current : null,
        canvasBurstsFor(loud, canvasBursts.current)
      );
    },
    [mode, loud, stateRef, activeRef, canvasBursts]
  );

  const scaleRef = useCanvasResolution({
    canvasRef,
    logicalWidth: VENUE_WIDTH,
    logicalHeight: VENUE_HEIGHT,
    active: phase === "playing" || phase === "replay",
    onResize: draw,
  });

  const effectivePaused = paused || listOpen;

  useAnimationFrame(
    (deltaMs) => {
      if (advanceFrame(deltaMs)) draw(scaleRef.current);
    },
    {
      isActive:
        (phase === "playing" &&
          !effectivePaused &&
          view?.phase === "playing") ||
        (phase === "replay" && replayPlaying),
    }
  );

  useEffect(() => {
    if (phase === "playing" || phase === "replay") draw(scaleRef.current);
  }, [phase, view, active, draw, scaleRef]);

  const activeKeys = TOUCH_KEYS.fred;
  const onAction = useCallback(
    (input: ActionInput<FbbActionName>) => {
      const down = input.phase === "down";
      switch (input.action) {
        case "move-up":
          touchKey(activeKeys.up, down);
          break;
        case "move-down":
          touchKey(activeKeys.down, down);
          break;
        case "move-left":
          touchKey(activeKeys.left, down);
          break;
        case "move-right":
          touchKey(activeKeys.right, down);
          break;
        case "interact":
          touchKey(activeKeys.interact, down);
          break;
        case "work":
          touchKey(activeKeys.work, down);
          break;
        case "swap":
          if (down) swapActive();
          break;
        case "pause":
          if (down) setPaused(!userPaused);
          break;
      }
    },
    [activeKeys, touchKey, swapActive, setPaused, userPaused]
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (phase === "replay") {
      if (event.key === "Escape" && !event.repeat) {
        event.preventDefault();
        exitReplay();
      }
      return;
    }
    if (phase !== "playing") return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (listOpen) {
        setListOpen(false);
        return;
      }
      if (stateRef.current?.phase === "brothers") return;
      if (!event.repeat) setPaused(!userPaused);
      return;
    }
    if (event.target !== boundaryRef.current) return;
    if (effectivePaused) return;
    if (event.key === "Tab" && mode === "solo" && !event.shiftKey) {
      event.preventDefault();
      swapActive();
      return;
    }
    if (GAME_CODES.has(event.code)) {
      event.preventDefault();
      held.current.add(event.code);
      if (!event.repeat) {
        pressed.current.add(event.code);
        tapped.current.add(event.code);
      }
    }
  };

  const handleKeyUp = (event: React.KeyboardEvent<HTMLDivElement>) => {
    held.current.delete(event.code);
  };

  let body: React.ReactNode;
  if (phase === "setup") {
    body = (
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-14">
        {sharedOffer.status !== "none" ? (
          <section
            aria-labelledby="fbb-shared-title"
            data-testid="fbb-shared"
            className="mx-auto mb-3 flex w-full max-w-xl min-w-0 flex-col gap-2 rounded border border-[var(--fbb-rule)] bg-[var(--fbb-panel)] p-3 font-mono text-xs"
          >
            <h2
              id="fbb-shared-title"
              className="font-bold uppercase tracking-wide"
            >
              A shared run
            </h2>
            {sharedOffer.status === "offer" ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => beginReplay(sharedOffer.run, "setup")}
                  className="min-h-11 rounded border border-[var(--fbb-accent)] px-4 text-xs font-bold uppercase text-[var(--fbb-accent)]"
                >
                  Watch replay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearRunHash();
                    setSharedOffer({ status: "none" });
                  }}
                  className="min-h-11 rounded border border-[var(--fbb-control)] px-4 text-xs font-bold uppercase"
                >
                  Dismiss
                </button>
              </div>
            ) : (
              <p role="alert" className="text-xs text-[var(--fbb-alert)]">
                {sharedOffer.message}
              </p>
            )}
          </section>
        ) : null}
        <SetupScreen initial={setup} initialMode={mode} touch onStart={start} />
      </div>
    );
  } else if (phase === "receipt" && receipt) {
    body = (
      <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <ReceiptView
          receipt={receipt}
          runCode={share?.code ?? null}
          timeChallenge={timeChallenge}
          onPlayAgain={() => start(setup, mode)}
          onChangePlan={() => setPhase("setup")}
          onWatchReplay={() => {
            if (share) beginReplay(share.run, "receipt");
          }}
        />
      </div>
    );
  } else if (phase === "playback" && view) {
    body = (
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <CeremonyPlayback
          state={view}
          speed={speed}
          onDone={() => setPhase("receipt")}
        />
      </div>
    );
  } else if (phase === "replay" && view) {
    body = (
      <div
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2"
        data-testid="fbb-replay-view"
      >
        <ReplayControls
          clock={clockLabel(view.time, view.duration)}
          playing={replayPlaying}
          finished={replayEnded || view.phase === "done"}
          speed={replaySpeed}
          announcement={replayAnnouncement}
          onTogglePlay={toggleReplay}
          onRestart={restartReplay}
          onSpeedChange={changeReplaySpeed}
          onExit={exitReplay}
        />
        <canvas
          ref={canvasRef}
          width={VENUE_WIDTH}
          height={VENUE_HEIGHT}
          role="img"
          aria-label="Replay of the setup on the Plummer House patio and lawn."
          data-testid="fbb-replay-canvas"
          className="block aspect-[5/3] h-auto w-full rounded border border-[var(--fbb-rule)]"
        />
      </div>
    );
  } else if (view) {
    const partner: PlayerId = active === "fred" ? "abbi" : "fred";
    const canSwap = view.players[partner].presence !== "away";
    const eventLines = activeEventLines(view);
    const activePrompt = getPrompt(view, active, {
      waiting: false,
      touch: true,
    });
    const activeHint = getHint(view, active, {
      coop: mode === "coop",
      touch: true,
    });

    let totalDone = 0;
    let totalPlanned = 0;
    for (const cat of CHECKLIST) {
      const line = checklistLine(view, cat);
      if (line) {
        totalDone += line.done;
        totalPlanned += line.planned;
      }
    }

    const chips: PhoneHudChip[] = [
      {
        id: "clock",
        label: "Clock",
        value: clockLabel(view.time, view.duration),
        accent: true,
        announce: false,
        testId: "fbb-phone-clock",
      },
      {
        id: "spots",
        label: "Spots",
        value: `${totalDone}/${totalPlanned}`,
        testId: "fbb-phone-spots",
      },
      {
        id: "player",
        label: "Active",
        value: NAMES[active],
        testId: "fbb-phone-active",
      },
    ];

    const statusLine =
      eventLines[0] ??
      activePrompt.interact ??
      (activePrompt.work
        ? holdLine(activePrompt.work, mode, active, true)
        : activePrompt.status);

    body = (
      <ActionSinkProvider actions={FBB_ACTIONS} onAction={onAction}>
        <PhoneStage
          orientation="landscape"
          className="min-h-0 flex-1 [--arcade-stage-edge:4px]"
          hud={
            <PhoneHud
              chips={chips}
              label="Wedding setup status"
              action={
                <button
                  type="button"
                  data-testid="fbb-phone-checklist-btn"
                  aria-haspopup="dialog"
                  aria-expanded={listOpen}
                  onClick={() => setListOpen(true)}
                  className="flex min-h-11 min-w-11 shrink-0 items-center justify-center border-l border-white/10 px-3 font-mono text-xs font-bold text-amber-300 active:scale-[0.98]"
                >
                  List
                </button>
              }
            />
          }
          moveDock={
            <TouchControlsGate>
              <DpadDock
                map={FBB_ACTIONS}
                actions={FBB_DPAD_ACTIONS}
                size={dockSize}
                paused={effectivePaused || view.phase !== "playing"}
              />
            </TouchControlsGate>
          }
          actionDock={
            <TouchControlsGate>
              <div
                data-testid="fbb-phone-actions"
                className="flex flex-col items-center gap-1.5"
              >
                <div className="flex gap-1.5">
                  <TouchButton
                    action="interact"
                    label={`${TOUCH_INTERACT_NAME}: pick up or place`}
                    data-testid="fbb-phone-use"
                    className={`${keyClass} flex items-center justify-center rounded-xl border border-amber-500/60 bg-amber-950/50 text-xs font-bold text-amber-200`}
                  >
                    {TOUCH_INTERACT_NAME}
                  </TouchButton>
                  <TouchButton
                    action="work"
                    label={`${TOUCH_WORK_NAME}: hold to arrange or grill`}
                    data-testid="fbb-phone-work"
                    className={`${keyClass} flex items-center justify-center rounded-xl border border-emerald-500/60 bg-emerald-950/50 text-xs font-bold text-emerald-200`}
                  >
                    {TOUCH_WORK_NAME}
                  </TouchButton>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={!canSwap}
                    onClick={swapActive}
                    data-testid="fbb-phone-swap"
                    className={`${keyClass} flex items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 text-xs font-bold text-zinc-200 touch-manipulation active:scale-[0.98] disabled:opacity-40`}
                  >
                    {TOUCH_SWAP_NAME}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaused(true)}
                    data-testid="fbb-phone-pause"
                    className={`${keyClass} flex items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 text-xs font-bold text-zinc-200 touch-manipulation active:scale-[0.98]`}
                  >
                    Pause
                  </button>
                </div>
              </div>
            </TouchControlsGate>
          }
          status={
            <p
              data-testid="fbb-phone-status"
              className="truncate px-2 text-center font-mono text-xs text-amber-200"
            >
              {statusLine}
            </p>
          }
        >
          <div
            className="relative flex h-full w-full items-center justify-center"
            data-tutorial-target="venue"
          >
            <canvas
              ref={canvasRef}
              width={VENUE_WIDTH}
              height={VENUE_HEIGHT}
              role="img"
              aria-label="Top-down view of the Plummer House patio and lawn."
              data-testid="fbb-canvas"
              className="block aspect-[5/3] max-h-full max-w-full rounded border border-[var(--fbb-rule)]"
            />
            <ul
              className="pointer-events-none absolute inset-x-2 top-1 flex flex-col items-start gap-1"
              aria-hidden="true"
            >
              {toasts.map((toast) => (
                <li
                  key={toast.id}
                  className="rounded bg-[var(--fbb-toast)] px-2 py-1 font-mono text-xs text-[var(--fbb-text)]"
                >
                  {toast.text}
                </li>
              ))}
            </ul>
            <BurstLayer bursts={textBursts} onDone={removeTextBurst} />
          </div>
        </PhoneStage>

        <BottomSheet
          open={listOpen}
          onClose={() => setListOpen(false)}
          title="Setup Checklist & Tips"
          initialSnap="half"
          testId="fbb-phone-checklist-sheet"
        >
          <div className="flex flex-col gap-3 font-mono text-xs text-zinc-200">
            {activeHint ? (
              <p className="rounded border border-amber-500/40 bg-amber-950/30 p-2 text-amber-200">
                {activeHint}
              </p>
            ) : null}
            {mode === "solo" && view.setup.assist ? (
              <p className="text-zinc-300">{assistJob(view, partner)}</p>
            ) : null}
            <ul className="flex flex-col gap-1.5" aria-label="Still to do">
              {CHECKLIST.map((category) => {
                const line = checklistLine(view, category);
                if (!line) return null;
                const done = line.done === line.planned;
                return (
                  <li
                    key={category}
                    className={`flex justify-between gap-2 ${done ? "text-emerald-400" : "text-zinc-200"}`}
                  >
                    <span>{CATEGORY_LABELS[category]}</span>
                    <span className="tabular-nums">
                      {line.done}/{line.planned}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="text-zinc-400 tabular-nums">{stockLine(view)}</p>
          </div>
        </BottomSheet>

        <CoachMarks
          gameId="for-better-or-bulk"
          steps={FBB_PHONE_COACH_STEPS}
          active={
            phase === "playing" &&
            !effectivePaused &&
            !tutorial.active &&
            view.phase === "playing"
          }
        />

        {userPaused ? (
          <div
            role="region"
            aria-labelledby="fbb-phone-paused-title"
            className="absolute inset-0 z-50 flex items-center justify-center bg-[rgba(13,14,17,0.78)] p-4"
          >
            <div className="flex flex-col gap-2 rounded-xl border border-[var(--fbb-control)] bg-[var(--fbb-panel)] p-4 font-mono text-xs">
              <p id="fbb-phone-paused-title" className="text-sm font-bold">
                Paused at {clockLabel(view.time, view.duration)}
              </p>
              <button
                type="button"
                onClick={() => setPaused(false)}
                className="min-h-11 rounded border border-[var(--fbb-accent)] px-4 text-xs font-bold uppercase text-[var(--fbb-accent)] active:scale-[0.98]"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => setPhase("setup")}
                className="min-h-11 rounded border border-[var(--fbb-control)] px-4 text-xs font-bold uppercase active:scale-[0.98]"
              >
                Back to the plan
              </button>
            </div>
          </div>
        ) : null}

        {view.phase === "brothers" ? (
          <BrothersDialog state={view} onDecide={decide} />
        ) : null}
      </ActionSinkProvider>
    );
  }

  return (
    <div
      ref={boundaryRef}
      tabIndex={0}
      data-keyboard-boundary="true"
      data-fbb-cabinet=""
      data-fbb-loud={loud ? "on" : "off"}
      data-fbb-phase={phase}
      data-escape-docks={
        phase === "playing" || phase === "replay" || phase === "playback"
          ? "true"
          : undefined
      }
      data-testid="fbb-phone-view"
      aria-label="For Better or Bulk"
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      className="fbb-touch relative isolate flex h-full w-full min-w-0 flex-col bg-[var(--fbb-stage)] text-[var(--fbb-text)] focus:outline-none"
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {announcement}
      </div>
      {body}
    </div>
  );
}
