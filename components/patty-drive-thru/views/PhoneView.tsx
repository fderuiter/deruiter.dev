"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  IconCashRegister,
  IconChevronLeft,
  IconChevronRight,
  IconEraser,
  IconPlayerPause,
} from "@tabler/icons-react";
import {
  PATTY_ACTIONS,
  PATTY_TUTORIAL_DILEMMA,
  PATTY_TUTORIAL_SHIFT,
  PATTY_TUTORIAL_SIGNALS,
  formatClock,
  getKdsTickets,
  isWeekOver,
  type PattyActionName,
} from "@/lib/patty-drive-thru";
import { ActionSinkProvider, type ActionInput } from "@/lib/arcade";
import { getSoundEngine } from "@/lib/audio/sound-engine";
import { useAnimationFrame } from "@/hooks/useAnimationFrame";
import { TouchButton, TouchControlsGate } from "@/components/arcade/mobile";
import {
  BottomSheet,
  CoachMarks,
  PhoneHud,
  type CoachMarkStep,
  type PhoneHudChip,
} from "@/components/arcade/mobile/ui";
import { PhoneStage } from "@/components/arcade/stage";
import { useCabinetTutorial } from "@/components/arcade/tutorial";
import { playShiftEvents } from "../booth-audio";
import {
  DiaryIntroPage,
  ShiftEndPage,
  WeekDayEndPage,
  WeekSummaryPage,
} from "../DiaryPages";
import { DilemmaPrompt } from "../DilemmaPrompt";
import { useBooth } from "../hooks";
import { KdsBoard } from "../KdsBoard";
import { Register } from "../Register";
import { ShiftCaption } from "../ShiftHud";
import {
  BOOTH_DESCRIPTION,
  BoothScene,
  useWebglSupport,
  type ViewChoice,
} from "../parts/PattyLayout";
import { usePattyCabinetSession } from "../PattySession";
import { TOUCH_LEFT, TOUCH_RIGHT } from "../usePattySession";
import "../patty-touch.css";

const DRAG_RADIANS_PER_PX = 0.0045;
const DRAG_THRESHOLD_PX = 5;

const LEFT_KEYS = new Set(["a", "A", "ArrowLeft", TOUCH_LEFT]);
const RIGHT_KEYS = new Set(["d", "D", "ArrowRight", TOUCH_RIGHT]);

const PHONE_COACH_MARKS: readonly CoachMarkStep[] = [
  {
    id: "turn",
    target: '[data-phone-coach="turn"]',
    title: "Look around the booth",
    body: "Drag the booth or hold the arrows to turn between the window and kitchen.",
  },
  {
    id: "register",
    target: '[data-phone-coach="register"]',
    title: "Open the register",
    body: "Tap Register to ring up orders and bump tickets before they turn red.",
  },
  {
    id: "wipe",
    target: '[data-phone-coach="wipe"]',
    title: "Keep moving",
    body: "Tap Wipe between cars so the manager never catches you standing still.",
  },
];

/**
 * Dedicated phone view for Patty's Drive-Thru (ADR 0062).
 * Supports both portrait and landscape orientations: in 3D mode the booth
 * fills the stage with thumb docks and a BottomSheet register; in flat mode
 * tickets and register switch via large thumb-reach tabs.
 */
export function PhoneView() {
  const { session, reducedMotion, boundaryRef } = usePattyCabinetSession();
  const webgl = useWebglSupport();
  const [viewChoice, setViewChoice] = useState<ViewChoice>("auto");
  const [contextLost, setContextLost] = useState(false);
  const [flatPane, setFlatPane] = useState<"tickets" | "register">("tickets");

  const autoView = webgl && !reducedMotion ? "3d" : "flat";
  const wanted = viewChoice === "auto" ? autoView : viewChoice;
  const view = wanted === "3d" && webgl && !contextLost ? "3d" : "flat";

  const drag = useRef({ yaw: 0, pitch: 0 });
  const pointer = useRef<{
    id: number;
    x: number;
    y: number;
    dragging: boolean;
  } | null>(null);

  const {
    announcement,
    backToIntro,
    clockIn,
    clockInCustom,
    closeRegister,
    endedLog,
    endedShift,
    facing,
    handleTurn,
    heldKeys,
    longerDilemmas,
    nextWeekDay,
    openRegister,
    paused,
    phase,
    previousBest,
    previousWeekBest,
    registerOpen,
    savedWeek,
    setLongerChoice,
    setPaused,
    startWeek,
    store,
    toggleRegister,
    userPaused,
    week,
    yells,
  } = session;

  const timeLeft = useBooth(store, (s) =>
    Math.ceil(Math.max(0, s.shift.config.durationSec - s.shift.time))
  );
  const sos = useBooth(store, (s) => Math.round(s.shift.meters.sos));
  const dignity = useBooth(store, (s) => Math.round(s.shift.meters.dignity));
  const idle = useBooth(store, (s) => Math.round(s.shift.meters.idle));
  const canWipe = useBooth(store, (s) => s.shift.time >= s.shift.wipeReadyAt);
  const ticketCount = useBooth(store, (s) => getKdsTickets(s.shift).length);

  const {
    active: tutorialActive,
    stepId: tutorialStep,
    signal: tutorialSignal,
  } = useCabinetTutorial();
  const practiceRef = useRef(false);
  useEffect(() => {
    if (tutorialActive && !practiceRef.current) {
      practiceRef.current = true;
      setPaused(false);
      store.getState().clockInPractice(PATTY_TUTORIAL_SHIFT);
    } else if (!tutorialActive && practiceRef.current) {
      practiceRef.current = false;
      backToIntro();
    }
  }, [tutorialActive, store, setPaused, backToIntro]);

  useEffect(() => {
    if (tutorialStep === "dilemma") {
      store.getState().offerDilemma(PATTY_TUTORIAL_DILEMMA);
    }
  }, [tutorialStep, store]);

  useEffect(() => {
    const S = PATTY_TUTORIAL_SIGNALS;
    const offEvents = store.getState().onEvents((events) => {
      for (const event of events) {
        if (event.type === "item-rung") tutorialSignal(S.ring);
        else if (event.type === "bumped") tutorialSignal(S.bump);
        else if (event.type === "wiped") tutorialSignal(S.wipe);
        else if (event.type === "dilemma-resolved" && !event.timedOut) {
          tutorialSignal(S.answer);
        }
      }
    });
    const offOrder = store.subscribe((state, previous) => {
      const picked = state.shift.pos.activeOrderId;
      if (picked !== null && picked !== previous.shift.pos.activeOrderId) {
        tutorialSignal(S.order);
      }
    });
    return () => {
      offEvents();
      offOrder();
    };
  }, [store, tutorialSignal]);

  useAnimationFrame(
    (deltaMs) => {
      const dt = deltaMs / 1000;
      const state = store.getState();
      if (!(practiceRef.current && state.shift.nextOrderId > 1)) {
        state.tick(dt);
      }
      let left = 0;
      let right = 0;
      for (const key of heldKeys.current) {
        if (LEFT_KEYS.has(key)) left = 1;
        if (RIGHT_KEYS.has(key)) right = 1;
      }
      const turn = left - right;
      const { yaw, pitch } = drag.current;
      drag.current = { yaw: 0, pitch: 0 };
      if (turn !== 0 || yaw !== 0) tutorialSignal(PATTY_TUTORIAL_SIGNALS.turn);
      state.moveHead({ turn, dragYaw: yaw, dragPitch: pitch }, dt);
    },
    { isActive: phase === "shift" && !paused }
  );

  useEffect(() => {
    const engine = getSoundEngine();
    const unsubscribe = store
      .getState()
      .onEvents((events) => playShiftEvents(events, engine, true));
    return () => {
      unsubscribe();
      engine.stopAll();
    };
  }, [store]);

  const handleContextLost = useCallback(() => {
    setContextLost(true);
    store.getState().setRegisterOpen(false);
  }, [store]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    pointer.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      dragging: false,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const press = pointer.current;
    if (!press || press.id !== event.pointerId) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!press.dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    if (!press.dragging) {
      press.dragging = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      if (store.getState().registerOpen) closeRegister();
    }
    drag.current = {
      yaw: drag.current.yaw - dx * DRAG_RADIANS_PER_PX,
      pitch: drag.current.pitch - dy * DRAG_RADIANS_PER_PX,
    };
    press.x = event.clientX;
    press.y = event.clientY;
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pointer.current?.id === event.pointerId) pointer.current = null;
  };

  const onAction = useCallback(
    (input: ActionInput<PattyActionName>) => {
      const down = input.phase === "down";
      switch (input.action) {
        case "turn-left":
          handleTurn("left", down);
          break;
        case "turn-right":
          handleTurn("right", down);
          break;
        case "register":
          if (down) toggleRegister();
          break;
        case "wipe":
          if (down) store.getState().act({ type: "wipe" });
          break;
        case "pause":
          if (down) setPaused(true);
          break;
      }
    },
    [handleTurn, toggleRegister, store, setPaused]
  );

  const hudChips: readonly PhoneHudChip[] = [
    {
      id: "time",
      label: "Time",
      value: formatClock(timeLeft),
      accent: true,
      announce: false,
      testId: "pdt-phone-clock",
    },
    { id: "sos", label: "Speed", value: sos, testId: "pdt-phone-sos" },
  ];

  const hud =
    phase === "shift" ? (
      <PhoneHud
        chips={hudChips}
        label="Shift status"
        action={
          <button
            type="button"
            aria-label="Pause shift and view meters"
            onClick={() => setPaused(true)}
            className="flex min-h-11 min-w-11 items-center justify-center border-l border-white/10 text-zinc-200"
          >
            <IconPlayerPause className="h-4 w-4" aria-hidden="true" />
          </button>
        }
      />
    ) : undefined;

  let content: React.ReactNode;
  if (phase === "intro") {
    content = (
      <div className="h-full w-full overflow-y-auto px-3 pb-4 pt-14">
        <DiaryIntroPage
          onClockIn={clockIn}
          onClockInCustom={clockInCustom}
          onStartWeek={() => startWeek()}
          onResumeWeek={startWeek}
          savedWeek={savedWeek}
          longerDilemmas={longerDilemmas}
          onLongerDilemmasChange={setLongerChoice}
        />
      </div>
    );
  } else if (phase === "ended" && endedShift && week) {
    content = (
      <div className="h-full w-full overflow-y-auto px-3 pb-4 pt-14">
        {isWeekOver(week) ? (
          <WeekSummaryPage
            week={week}
            shift={endedShift}
            log={endedLog ?? []}
            onNewWeek={() => startWeek()}
            onBackToIntro={backToIntro}
            previousBest={previousWeekBest}
          />
        ) : (
          <WeekDayEndPage
            shift={endedShift}
            log={endedLog ?? []}
            week={week}
            onNextDay={nextWeekDay}
            onStop={backToIntro}
          />
        )}
      </div>
    );
  } else if (phase === "ended" && endedShift) {
    content = (
      <div className="h-full w-full overflow-y-auto px-3 pb-4 pt-14">
        <ShiftEndPage
          shift={endedShift}
          log={endedLog ?? []}
          onClockIn={() => clockIn()}
          previousBest={previousBest}
        />
      </div>
    );
  } else if (view === "3d") {
    content = (
      <div
        className="relative flex h-full w-full flex-col overflow-hidden"
        aria-describedby="pdt-phone-booth-desc"
      >
        <p id="pdt-phone-booth-desc" className="sr-only">
          {BOOTH_DESCRIPTION}
        </p>
        <div
          className="relative min-h-0 flex-1 cursor-grab touch-none active:cursor-grabbing"
          data-testid="pdt-stage"
          data-facing={facing}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          <BoothScene
            store={store}
            onOpenRegister={openRegister}
            onContextLost={handleContextLost}
          />
          {!registerOpen ? (
            <div className="pointer-events-none absolute inset-x-0 top-2 z-20 px-2">
              <DilemmaPrompt store={store} className="mx-auto max-w-md" />
            </div>
          ) : null}
          <div className="pointer-events-none absolute inset-x-0 bottom-2 z-20 px-2">
            <ShiftCaption store={store} className="text-center" />
          </div>
          {yells > 0 ? (
            <div key={yells} aria-hidden="true" className="pdt-yell-vignette" />
          ) : null}
        </div>
      </div>
    );
  } else {
    content = (
      <div className="flex h-full w-full flex-col gap-2 overflow-hidden p-3">
        <DilemmaPrompt store={store} />
        <ShiftCaption store={store} />
        <div
          role="tablist"
          aria-label="Drive-thru stations"
          className="grid shrink-0 grid-cols-2 gap-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={flatPane === "tickets"}
            onClick={() => setFlatPane("tickets")}
            className={`min-h-11 rounded border px-3 font-mono text-xs font-bold uppercase ${
              flatPane === "tickets"
                ? "border-amber-400 bg-amber-400/20 text-amber-200"
                : "border-[var(--pdt-hud-rule)] bg-[var(--pdt-hud-button)] text-[var(--pdt-hud-text)]"
            }`}
          >
            Tickets ({ticketCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={flatPane === "register"}
            onClick={() => setFlatPane("register")}
            className={`min-h-11 rounded border px-3 font-mono text-xs font-bold uppercase ${
              flatPane === "register"
                ? "border-amber-400 bg-amber-400/20 text-amber-200"
                : "border-[var(--pdt-hud-rule)] bg-[var(--pdt-hud-button)] text-[var(--pdt-hud-text)]"
            }`}
          >
            Register
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-1">
          {flatPane === "tickets" ? (
            <KdsBoard store={store} />
          ) : (
            <Register store={store} />
          )}
        </div>
      </div>
    );
  }

  const moveDock =
    phase === "shift" && view === "3d" ? (
      <TouchControlsGate>
        <div
          data-phone-coach="turn"
          data-testid="pdt-phone-turn-dock"
          className="flex items-center gap-1.5"
        >
          <TouchButton
            label="Turn left"
            onPress={() => handleTurn("left", true)}
            onRelease={() => handleTurn("left", false)}
            className="flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-zinc-600 bg-zinc-900/90 text-zinc-100"
          >
            <IconChevronLeft className="h-5 w-5" aria-hidden="true" />
          </TouchButton>
          <TouchButton
            label="Turn right"
            onPress={() => handleTurn("right", true)}
            onRelease={() => handleTurn("right", false)}
            className="flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-zinc-600 bg-zinc-900/90 text-zinc-100"
          >
            <IconChevronRight className="h-5 w-5" aria-hidden="true" />
          </TouchButton>
        </div>
      </TouchControlsGate>
    ) : undefined;

  const actionDock =
    phase === "shift" ? (
      <TouchControlsGate>
        <div
          role="group"
          aria-label="Patty's Drive-Thru phone controls"
          data-testid="pdt-phone-dock"
          className="flex items-center gap-2"
        >
          <button
            type="button"
            data-phone-coach="wipe"
            data-tutorial-target="wipe"
            disabled={!canWipe}
            onClick={() => store.getState().act({ type: "wipe" })}
            className="inline-flex min-h-12 items-center gap-1.5 rounded-lg border border-zinc-600 bg-zinc-900/90 px-3 font-mono text-xs font-bold uppercase text-zinc-100 disabled:opacity-40"
          >
            <IconEraser className="h-4 w-4" aria-hidden="true" />
            <span>Wipe</span>
          </button>
          {view === "3d" ? (
            <button
              type="button"
              data-phone-coach="register"
              aria-pressed={registerOpen}
              onClick={toggleRegister}
              className="inline-flex min-h-12 items-center gap-1.5 rounded-lg border border-amber-400/70 bg-amber-400/20 px-3.5 font-mono text-xs font-bold uppercase text-amber-200"
            >
              <IconCashRegister className="h-4 w-4" aria-hidden="true" />
              <span>{registerOpen ? "Booth" : "Register"}</span>
            </button>
          ) : null}
        </div>
      </TouchControlsGate>
    ) : undefined;

  return (
    <ActionSinkProvider actions={PATTY_ACTIONS} onAction={onAction}>
      <div
        ref={boundaryRef}
        tabIndex={0}
        data-keyboard-boundary="true"
        data-pdt-cabinet=""
        data-pdt-view={view}
        data-testid="pdt-game"
        aria-label="Patty's Drive-Thru"
        className="pdt-root relative flex h-full w-full flex-col bg-[var(--pdt-stage)] text-[var(--pdt-hud-text)] focus:outline-none"
      >
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="sr-only"
        >
          {announcement}
        </div>

        <PhoneStage
          orientation="auto"
          className="min-h-0 flex-1 [--arcade-stage-edge:4px]"
          hud={hud}
          moveDock={moveDock}
          actionDock={actionDock}
        >
          {content}
        </PhoneStage>

        {phase === "shift" && view === "3d" ? (
          <CoachMarks
            gameId="patty-drive-thru"
            steps={PHONE_COACH_MARKS}
            active={!userPaused && !registerOpen}
          />
        ) : null}

        <BottomSheet
          open={phase === "shift" && view === "3d" && registerOpen}
          onClose={closeRegister}
          title="Drive-thru register"
          pausesPlay={false}
        >
          <div className="flex flex-col gap-2">
            <ShiftCaption store={store} />
            <DilemmaPrompt store={store} />
            <Register
              store={store}
              onLeave={closeRegister}
              className="w-full"
            />
          </div>
        </BottomSheet>

        <BottomSheet
          open={phase === "shift" && userPaused}
          onClose={() => setPaused(false)}
          title="Shift paused"
        >
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <div className="grid w-full grid-cols-3 gap-2 font-mono text-xs">
              <div className="rounded border border-zinc-700 bg-zinc-900/80 p-2">
                <p className="text-zinc-400">Speed</p>
                <p className="font-bold text-zinc-100">{sos}</p>
              </div>
              <div className="rounded border border-zinc-700 bg-zinc-900/80 p-2">
                <p className="text-zinc-400">Dignity</p>
                <p className="font-bold text-zinc-100">{dignity}</p>
              </div>
              <div className="rounded border border-zinc-700 bg-zinc-900/80 p-2">
                <p className="text-zinc-400">Idle</p>
                <p className="font-bold text-zinc-100">{idle}</p>
              </div>
            </div>
            <p className="font-mono text-xs text-zinc-300">
              The shift clock is stopped. Resume whenever you are ready.
            </p>
            <button
              type="button"
              onClick={() => setPaused(false)}
              className="min-h-12 w-full rounded border border-amber-400/70 bg-amber-400/20 px-4 font-mono text-xs font-bold uppercase text-amber-200"
            >
              Resume shift
            </button>
            {webgl ? (
              <button
                type="button"
                onClick={() => {
                  setViewChoice(view === "3d" ? "flat" : "3d");
                  setPaused(false);
                }}
                className="min-h-11 w-full rounded border border-zinc-700 bg-zinc-900 px-4 font-mono text-xs uppercase text-zinc-200"
              >
                {view === "3d" ? "Switch to flat view" : "Switch to 3D booth"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setPaused(false);
                backToIntro();
              }}
              className="min-h-11 w-full rounded border border-zinc-700 bg-zinc-900 px-4 font-mono text-xs uppercase text-zinc-300"
            >
              Back to diary
            </button>
          </div>
        </BottomSheet>
      </div>
    </ActionSinkProvider>
  );
}

export default PhoneView;
