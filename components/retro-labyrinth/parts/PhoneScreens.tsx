"use client";

import React, { useEffect, useId, useRef, useSyncExternalStore } from "react";
import {
  IconArrowRight,
  IconBolt,
  IconCheck,
  IconCpu,
  IconFileText,
  IconHeart,
  IconRefresh,
  IconShield,
  IconShoppingCart,
  IconSkull,
  IconSword,
  IconTerminal2,
  IconTrophy,
} from "@tabler/icons-react";
import { BottomSheet, ShowTipsAgain } from "@/components/arcade/mobile/ui";
import { ResultCard } from "@/components/arcade/ResultCard";
import { DeviceSettingsForm } from "@/components/arcade/CabinetSetupSheet";
import { KeyboardRegion } from "@/components/ui/KeyboardRegion";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useDeviceSettings } from "@/lib/arcade";
import {
  CLASS_UNLOCK_MILESTONES,
  CYBERDECK_CLASSES,
  FIRMWARE_MAX_TIER,
  FIRMWARE_UPGRADES,
  firmwareTierCost,
  isCyberdeckClassUnlocked,
  type RouteTier,
  type RunReward,
} from "@/lib/dungeon";
import { useLabyrinthSession } from "@/components/retro-labyrinth/RetroLabyrinthSession";
import type { LabyrinthStageParts } from "@/components/retro-labyrinth/parts/LabyrinthLayout";
import {
  formatRunTime,
  quickRunEndCardLine,
} from "@/components/retro-labyrinth/run-rules";

const TIER_LABELS: Record<RouteTier, string> = {
  opening: "Opening",
  middle: "Middle",
  rest: "Rest stop · Market",
  boss: "Boss",
};

const REWARD_KIND_LABELS: Record<RunReward["kind"], string> = {
  weapon: "Weapon",
  heal: "Heal",
  passive: "Passive",
};

const roomNumber = (step: number) => `R${String(step + 1).padStart(2, "0")}`;

function TierIcon({ tier }: { readonly tier: RouteTier }) {
  switch (tier) {
    case "rest":
      return (
        <IconShoppingCart
          className="h-4 w-4 shrink-0 text-amber-300"
          aria-hidden="true"
        />
      );
    case "boss":
      return (
        <IconSkull
          className="h-4 w-4 shrink-0 text-rose-400"
          aria-hidden="true"
        />
      );
    case "middle":
      return (
        <IconBolt
          className="h-4 w-4 shrink-0 text-cyan-300"
          aria-hidden="true"
        />
      );
    default:
      return (
        <IconShield
          className="h-4 w-4 shrink-0 text-emerald-400"
          aria-hidden="true"
        />
      );
  }
}

function RewardIcon({ kind }: { readonly kind: RunReward["kind"] }) {
  switch (kind) {
    case "weapon":
      return (
        <IconSword
          className="h-4 w-4 shrink-0 text-amber-300"
          aria-hidden="true"
        />
      );
    case "heal":
      return (
        <IconHeart
          className="h-4 w-4 shrink-0 text-emerald-400"
          aria-hidden="true"
        />
      );
    default:
      return (
        <IconCpu
          className="h-4 w-4 shrink-0 text-cyan-300"
          aria-hidden="true"
        />
      );
  }
}

function subscribeWindowWidth(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

function readWindowWidth(): number {
  return typeof window === "undefined" ? 852 : window.innerWidth;
}

function serverWindowWidth(): number {
  return 852;
}

/**
 * Full-stage phone Hex Terminal (#2380): 52px cells in a 5x5 grid with active
 * axis highlight, polite live region for results, Hardware Chip button, and
 * Finish anchored in the right thumb column.
 */
export function PhoneHexTerminal({
  onFinish,
}: {
  readonly onFinish: () => void;
}) {
  const { session } = useLabyrinthSession();
  const { view, intents } = session;
  const { hexPuzzle, hackingFeedback, bypassChips } = view;
  const titleId = useId();
  const finishRef = useRef<HTMLButtonElement>(null);
  const finished = !!(hexPuzzle?.solved || hexPuzzle?.failed);

  const dialogRef = useFocusTrap<HTMLDivElement>(!!hexPuzzle, {
    initialFocusRef: finishRef,
    onEscape: onFinish,
    preventScroll: true,
  });

  useEffect(() => {
    if (finished) {
      finishRef.current?.focus({ preventScroll: true });
    }
  }, [finished]);

  if (!hexPuzzle) return null;

  const cols = hexPuzzle.grid[0]?.length ?? hexPuzzle.grid.length;
  const resultSummary = hexPuzzle.solved
    ? `Decryption complete. ${hackingFeedback}`
    : hexPuzzle.failed
      ? `Decryption failed. ${hackingFeedback}`
      : hackingFeedback;

  return (
    <KeyboardRegion
      ref={dialogRef}
      role="dialog"
      tabIndex={undefined}
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="labyrinth-phone-hex-terminal"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onFinish();
        }
      }}
      className="absolute inset-0 z-40 flex items-stretch gap-2 overflow-hidden rounded-lg border border-zinc-700 bg-[#0d0e11] p-2 font-mono text-xs text-zinc-200"
    >
      {/* Left: 5x5 grid of 52px cells, centered vertically within <=320-393px */}
      <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-auto">
        <div
          className="grid gap-1"
          data-testid="labyrinth-hex-grid"
          style={{
            gridTemplateColumns: `repeat(${cols}, 52px)`,
          }}
        >
          {hexPuzzle.grid.map((row, rIdx) =>
            row.map((cell, cIdx) => {
              const isAxis =
                (hexPuzzle.activeAxis === "row" &&
                  rIdx === hexPuzzle.activeIndex) ||
                (hexPuzzle.activeAxis === "col" &&
                  cIdx === hexPuzzle.activeIndex);

              return (
                <button
                  key={`${rIdx}-${cIdx}`}
                  type="button"
                  onClick={() => intents.selectHex(rIdx, cIdx)}
                  disabled={
                    cell.selected || hexPuzzle.solved || hexPuzzle.failed
                  }
                  aria-label={`Hex ${cell.byte}, row ${rIdx + 1} column ${cIdx + 1}${isAxis ? ", active axis" : ""}${cell.selected ? ", used" : ""}`}
                  data-active-axis={isAxis ? "true" : undefined}
                  className={`flex h-[52px] w-[52px] min-h-[52px] min-w-[52px] items-center justify-center rounded-lg border text-sm font-bold touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                    cell.selected
                      ? "border-neutral-800 bg-neutral-900 text-neutral-500"
                      : isAxis
                        ? "border-amber-400 bg-amber-500/20 text-amber-100"
                        : "border-zinc-800 bg-zinc-900/70 text-zinc-400"
                  }`}
                >
                  {cell.byte}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right thumb column: target, buffer, live feedback, chip & Finish */}
      <div className="flex w-[clamp(140px,24vw,204px)] shrink-0 flex-col justify-between gap-1.5 border-l border-zinc-800 pl-2">
        <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto">
          <h2
            id={titleId}
            className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-amber-400"
          >
            <IconTerminal2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">HEX TERMINAL</span>
          </h2>

          <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-1.5">
            <div className="text-xs text-zinc-400">
              TARGET ·{" "}
              <span className="font-bold text-amber-300">
                +{hexPuzzle.rewardCrypto} CRYPTO
              </span>
            </div>
            <div className="mt-0.5 font-bold text-zinc-100">
              [{hexPuzzle.targetSequence.join(" ")}]
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-1.5">
            <div className="flex items-center justify-between gap-1 text-xs text-zinc-400">
              <span>
                BUF {hexPuzzle.currentInput.length}/{hexPuzzle.maxBufferSize}
              </span>
              <span className="font-bold text-amber-300">
                {hexPuzzle.activeAxis === "row"
                  ? `ROW ${hexPuzzle.activeIndex + 1}`
                  : `COL ${hexPuzzle.activeIndex + 1}`}
              </span>
            </div>
            <div className="mt-0.5 font-bold text-zinc-100">
              {hexPuzzle.currentInput.length > 0
                ? hexPuzzle.currentInput.join(" ")
                : "(EMPTY)"}
            </div>
          </div>

          <div
            role="status"
            aria-live="polite"
            data-testid="labyrinth-hex-status"
            className="min-w-0 break-words text-xs font-bold text-zinc-200"
          >
            {resultSummary}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={intents.spendBypassChip}
            disabled={bypassChips <= 0 || hexPuzzle.solved}
            className="flex min-h-11 w-full items-center justify-center rounded-lg border border-emerald-700 bg-emerald-950/80 px-2 text-xs font-bold text-emerald-200 touch-manipulation active:scale-[0.98] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            Hardware Chip ({bypassChips})
          </button>
          <button
            ref={finishRef}
            type="button"
            onClick={onFinish}
            data-testid="labyrinth-hex-finish"
            className={`flex min-h-12 w-full items-center justify-center rounded-lg px-2 text-xs font-bold touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              hexPuzzle.solved
                ? "bg-amber-500 text-zinc-950"
                : "border border-zinc-700 bg-zinc-800 text-zinc-100"
            }`}
          >
            {hexPuzzle.solved ? "Complete Decryption" : "Finish"}
          </button>
        </div>
      </div>
    </KeyboardRegion>
  );
}

/**
 * Full-stage phone Room Cleared + Route Choice screen (#2380): >= 64px route
 * cards with name, tier and reward icon, >= 64px reward tiles, skip prompt,
 * and Continue (Next Room / Play Again) anchored in the right thumb column.
 */
export function PhoneRoomClearedCard({
  parts,
}: {
  readonly parts: LabyrinthStageParts;
}) {
  const { session } = useLabyrinthSession();
  const { view, intents } = session;
  const {
    gameMode,
    movesCount,
    roomCrypto,
    score,
    route,
    rewardOffer,
    pendingReward,
    rewardPromptShown,
    rewardUnavailable,
    unlockNotice,
  } = view;

  const titleId = useId();
  const routeHeadingId = useId();
  const rewardHeadingId = useId();
  const continueRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useFocusTrap<HTMLDivElement>(true, {
    initialFocusRef: continueRef,
    preventScroll: true,
  });

  const showNextRoom = gameMode === "roguelike";
  const chosenRoom = route.options.find(
    (room) => room.libraryIndex === route.selected
  );
  const chosenReward =
    pendingReward !== null ? rewardOffer[pendingReward] : undefined;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="labyrinth-phone-room-cleared"
      className="absolute inset-0 z-30 flex items-stretch gap-2 overflow-hidden rounded-lg border border-zinc-700 bg-[#0d0e11] p-2 font-mono text-xs text-zinc-200"
    >
      {/* Left: scrollable stats, route choice (>=64px), and reward tiles (>=64px) */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain pr-1">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-1">
          <h2
            id={titleId}
            className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-emerald-400"
          >
            <IconTrophy className="h-4 w-4 shrink-0" aria-hidden="true" />
            MAINFRAME TIER BREACHED
          </h2>
          <p className="text-xs text-zinc-300">
            <span className="font-bold text-zinc-100">{movesCount}</span> moves
            · <span className="font-bold text-amber-400">+{roomCrypto}</span>{" "}
            crypto · Score{" "}
            <span className="font-bold text-zinc-100">{score}</span>
          </p>
        </div>

        {unlockNotice && (
          <p
            className="text-xs font-bold text-amber-300"
            data-testid="labyrinth-unlock-notice"
          >
            🔓 {unlockNotice}
          </p>
        )}

        {showNextRoom && (
          <div className="flex flex-wrap items-center gap-1 text-xs text-zinc-400">
            <span className="uppercase tracking-wider">
              Seed{" "}
              <span className="text-zinc-200" data-testid="labyrinth-run-seed">
                {route.seed}
              </span>
            </span>
            <ol
              aria-label="Route map"
              className="flex flex-wrap items-center gap-1"
            >
              {route.map.map((step) => {
                const names =
                  step.rooms.length > 0
                    ? step.rooms.map((r) => r.name).join(" / ")
                    : "?";
                const tone =
                  step.state === "current"
                    ? "border-emerald-500/50 text-emerald-300"
                    : step.state === "choice"
                      ? "border-amber-500/50 text-amber-200"
                      : "border-zinc-800 text-zinc-400";
                return (
                  <li
                    key={step.step}
                    className={`rounded border px-1.5 py-0.5 text-xs ${tone}`}
                  >
                    {roomNumber(step.step)} {names}
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {showNextRoom && route.options.length > 0 && (
          <div role="group" aria-labelledby={routeHeadingId}>
            <h3
              id={routeHeadingId}
              className="text-xs font-bold uppercase tracking-widest text-zinc-400"
            >
              {route.options.length > 1 ? "Choose the next room" : "Next room"}
            </h3>
            <div className="mt-1 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {route.options.map((room) => {
                const on = room.libraryIndex === route.selected;
                return (
                  <button
                    key={room.libraryIndex}
                    type="button"
                    aria-pressed={on}
                    onClick={() => intents.chooseRoute(room.libraryIndex)}
                    className={`flex min-h-16 min-w-0 flex-col items-start justify-between rounded-xl border p-2 text-left text-xs touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                      on
                        ? "border-amber-500/80 bg-amber-500/15 text-amber-100"
                        : "border-zinc-700 bg-[#13151a] text-zinc-200"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="min-w-0 break-words font-bold">
                        {room.name}
                      </span>
                      <TierIcon tier={room.tier} />
                    </div>
                    <span className="text-xs text-zinc-400">
                      {TIER_LABELS[room.tier]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {showNextRoom && rewardOffer.length > 0 && (
          <div
            role="group"
            aria-labelledby={rewardHeadingId}
            data-testid="labyrinth-reward-pick"
          >
            <h3
              id={rewardHeadingId}
              className="text-xs font-bold uppercase tracking-widest text-zinc-400"
            >
              Pick a reward
            </h3>
            <div className="mt-1 grid grid-cols-3 gap-1.5">
              {rewardOffer.map((reward, i) => {
                const on = pendingReward === i;
                const reason = rewardUnavailable?.[i] ?? null;
                return (
                  <button
                    key={`${reward.kind}-${reward.name}`}
                    type="button"
                    aria-pressed={on}
                    disabled={reason !== null && !on}
                    onClick={() => intents.pickReward(on ? null : i)}
                    className={`flex min-h-16 min-w-0 flex-col items-start justify-between rounded-xl border p-2 text-left text-xs touch-manipulation active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                      on
                        ? "border-amber-500/80 bg-amber-500/15 text-amber-100"
                        : "border-zinc-700 bg-[#13151a] text-zinc-200"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1 text-xs uppercase tracking-wider text-zinc-400">
                      <span>{REWARD_KIND_LABELS[reward.kind]}</span>
                      <RewardIcon kind={reward.kind} />
                    </div>
                    <span className="min-w-0 break-words font-bold">
                      {reward.name}
                    </span>
                    <span className="min-w-0 break-words text-xs text-zinc-400">
                      {reason ?? reward.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Right thumb column: pick summary, skip prompt, and Continue */}
      <div className="flex w-[clamp(140px,23vw,192px)] shrink-0 flex-col justify-between gap-2 border-l border-zinc-800 pl-2">
        <div className="flex flex-col gap-1.5">
          {showNextRoom && (
            <p
              className="min-w-0 break-words text-xs text-zinc-300"
              data-testid="labyrinth-next-pick"
            >
              Next: {chosenRoom ? chosenRoom.name : "the next room"} · Reward:{" "}
              {chosenReward ? chosenReward.name : "none"}
            </p>
          )}
          {showNextRoom && rewardPromptShown && pendingReward === null && (
            <p
              className="text-xs font-bold text-amber-300"
              data-testid="labyrinth-reward-prompt"
            >
              Pick a reward, or tap Next Room again to skip it.
            </p>
          )}
          <p className="text-xs text-zinc-400">{parts.hints.roomClear}</p>
        </div>

        {showNextRoom ? (
          <button
            ref={continueRef}
            type="button"
            onClick={() => {
              intents.continue();
              parts.refocus();
            }}
            className="inline-flex min-h-12 w-full items-center justify-center gap-1 rounded-xl bg-amber-500 px-3 text-xs font-bold text-zinc-950 touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <span>Next Room</span>
            <IconArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        ) : (
          <button
            ref={continueRef}
            type="button"
            onClick={() => {
              intents.retry();
              parts.refocus();
            }}
            className="inline-flex min-h-12 w-full items-center justify-center gap-1 rounded-xl bg-amber-500 px-3 text-xs font-bold text-zinc-950 touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <IconRefresh className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Play Again</span>
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Full-stage phone Run Complete screen (#2380) built on the shared ResultCard,
 * using an h2 title per ADR 0061 and thumb-zone New Run + Firmware Upgrades.
 */
export function PhoneRunCompleteCard({
  parts,
}: {
  readonly parts: LabyrinthStageParts;
}) {
  const { session } = useLabyrinthSession();
  const { view, intents } = session;
  const {
    gameMode,
    runMode,
    runLength,
    runMoves,
    runCrypto,
    runDamage,
    runTimeMs,
    runRoomNames,
    score,
    highScore,
    quickRunHighScore,
    unlockNotice,
  } = view;
  const isQuickRun = gameMode === "roguelike" && runMode === "quick";
  const bestForMode = isQuickRun ? quickRunHighScore : highScore;

  const totalMoves = runMoves.reduce((a, b) => a + b, 0);
  const formattedTime = runTimeMs === null ? null : formatRunTime(runTimeMs);
  const details = [
    { label: "Damage taken", value: runDamage, suffix: " HP" },
    ...(runTimeMs !== null
      ? [
          {
            label: "Run time",
            value: Math.round(runTimeMs / 1000),
            suffix: "s",
          },
        ]
      : []),
  ];

  return (
    <div
      className="arcade-labyrinth-phone-result"
      data-testid="labyrinth-phone-run-complete"
    >
      <ResultCard
        title="RUN COMPLETE"
        headingLevel={2}
        stamp="Cleared"
        verdict="win"
        message={
          <>
            All {runLength} rooms cleared.
            {formattedTime ? ` Time: ${formattedTime}.` : ""}
          </>
        }
        stats={[
          { label: "Score", value: score },
          { label: "Moves", value: totalMoves },
          { label: "Crypto", value: runCrypto },
        ]}
        score={score}
        previousBest={bestForMode}
        details={details}
        preventScroll
        primary={{
          label: "New Run",
          icon: <IconRefresh className="h-4 w-4 shrink-0" aria-hidden="true" />,
          onClick: () => {
            intents.newRun();
            parts.refocus();
          },
        }}
        secondary={
          gameMode === "roguelike"
            ? {
                label: "Firmware Upgrades",
                onClick: () => parts.openOverlay("firmware_bay"),
              }
            : undefined
        }
      >
        {isQuickRun && (
          <p
            className="mt-2 font-mono text-xs font-bold text-amber-300"
            data-testid="labyrinth-quick-run-score"
          >
            {quickRunEndCardLine(score, bestForMode)}
          </p>
        )}
        {unlockNotice && (
          <p
            className="mt-2 text-xs font-bold text-amber-300"
            data-testid="labyrinth-unlock-notice"
          >
            🔓 {unlockNotice}
          </p>
        )}
        <p
          className="mt-2 font-mono text-xs tabular-nums text-zinc-400"
          data-testid="labyrinth-run-rooms"
        >
          {runMoves
            .map((moves, i) => {
              const name = runRoomNames[i];
              return `${roomNumber(i)}${name ? ` ${name}` : ""} ${moves}`;
            })
            .join(" · ")}
        </p>
      </ResultCard>
    </div>
  );
}

/**
 * Full-stage phone Death Card (#2380): Retry (>=48px), New Run (>=48px), and
 * Firmware Upgrades anchored in the right thumb column.
 */
export function PhoneDeathCard({
  parts,
}: {
  readonly parts: LabyrinthStageParts;
}) {
  const { session } = useLabyrinthSession();
  const { view, intents } = session;
  const { lastHitBy } = view;
  const titleId = useId();
  const retryRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useFocusTrap<HTMLDivElement>(true, {
    initialFocusRef: retryRef,
    preventScroll: true,
  });

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="labyrinth-phone-death-card"
      className="absolute inset-0 z-30 flex items-stretch gap-3 overflow-hidden rounded-lg border border-rose-500/40 bg-[#0d0e11] p-3 font-mono text-xs text-zinc-200"
    >
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
        <h2
          id={titleId}
          className="text-base font-bold uppercase tracking-widest text-rose-400"
        >
          IP TRACE INTERCEPTED
        </h2>
        <p
          className="text-xs leading-relaxed text-zinc-300"
          data-testid="labyrinth-trace-cause"
        >
          {lastHitBy}
        </p>
        <p className="text-xs text-zinc-400">{parts.hints.retry}</p>
      </div>

      <div className="flex w-[clamp(148px,24vw,204px)] shrink-0 flex-col justify-center gap-2 border-l border-zinc-800 pl-3">
        <button
          ref={retryRef}
          type="button"
          onClick={() => {
            intents.retry();
            parts.refocus();
          }}
          className="flex min-h-12 w-full items-center justify-center rounded-xl border border-rose-500/60 bg-rose-950/70 px-3 text-xs font-bold uppercase tracking-wider text-rose-200 touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          RETRY BREACH
        </button>
        <button
          type="button"
          onClick={() => {
            intents.newRun();
            parts.refocus();
          }}
          className="flex min-h-12 w-full items-center justify-center rounded-xl bg-amber-500 px-3 text-xs font-bold uppercase tracking-wider text-zinc-950 touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
        >
          New Run
        </button>
        <button
          type="button"
          onClick={() => parts.openOverlay("firmware_bay")}
          className="flex min-h-11 w-full items-center justify-center rounded-xl border border-amber-700/60 bg-zinc-900 px-3 text-xs font-bold text-amber-300 touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          Firmware Upgrades
        </button>
      </div>
    </div>
  );
}

/**
 * Full-stage phone Pause Card (shown when paused outside the cabinet's own
 * pause overlay) with Resume in the right thumb column.
 */
export function PhonePauseCard({
  parts,
}: {
  readonly parts: LabyrinthStageParts;
}) {
  const { session } = useLabyrinthSession();
  const titleId = useId();

  return (
    <div
      aria-labelledby={titleId}
      data-testid="labyrinth-phone-pause-card"
      className="absolute inset-0 z-30 flex items-stretch gap-3 rounded-lg border border-zinc-700 bg-[#0d0e11]/95 p-3 font-mono text-xs text-zinc-200"
    >
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        <h2
          id={titleId}
          className="text-base font-bold uppercase tracking-widest text-zinc-100"
        >
          PAUSED
        </h2>
        <p className="text-xs text-zinc-400">{parts.hints.resume}</p>
      </div>
      <div className="flex w-[clamp(140px,24vw,196px)] shrink-0 flex-col justify-center border-l border-zinc-800 pl-3">
        <button
          type="button"
          onClick={() => {
            session.intents.resume();
            parts.refocus();
          }}
          className="flex min-h-11 w-full items-center justify-center rounded-xl bg-amber-500 px-3 text-xs font-bold text-zinc-950 touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
        >
          Resume
        </button>
      </div>
    </div>
  );
}

/** Full-stage phone Timesheet Card (Room 4 chest interrupt). */
export function PhoneTimesheetCard({
  onSubmitted,
}: {
  readonly onSubmitted: () => void;
}) {
  const { session } = useLabyrinthSession();
  const titleId = useId();
  const submitRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useFocusTrap<HTMLDivElement>(true, {
    initialFocusRef: submitRef,
    preventScroll: true,
  });

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="labyrinth-phone-timesheet"
      className="absolute inset-0 z-40 flex items-stretch gap-3 rounded-lg border border-amber-500/40 bg-[#0d0e11] p-3 font-mono text-xs text-zinc-200"
    >
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5">
        <h2
          id={titleId}
          className="flex items-center gap-1.5 text-sm font-bold uppercase tracking-wider text-amber-400"
        >
          <IconFileText className="h-4 w-4 shrink-0" aria-hidden="true" />
          BILLABLE HOURS INTERRUPT
        </h2>
        <p className="text-xs text-zinc-400">
          Opening this abandoned repo chest requires logging 0.25h of admin
          work.
        </p>
        <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-2 text-xs text-zinc-300">
          <div>
            CLIENT: <span className="text-zinc-100">Abandoned Repos LLC</span>
          </div>
          <div>
            TASK:{" "}
            <span className="text-amber-300">
              JIRA-404: Refactor Legacy Rust
            </span>
          </div>
          <div>
            HOURS:{" "}
            <span className="font-bold text-emerald-400">0.25 hrs (Admin)</span>
          </div>
        </div>
      </div>
      <div className="flex w-[clamp(148px,24vw,204px)] shrink-0 flex-col justify-center border-l border-zinc-800 pl-3">
        <button
          ref={submitRef}
          type="button"
          onClick={() => {
            session.intents.submitTimesheet();
            onSubmitted();
          }}
          className="inline-flex min-h-12 w-full items-center justify-center gap-1 rounded-xl bg-amber-500 px-3 text-xs font-bold text-zinc-950 touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
        >
          <IconCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Submit Timesheet</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Full-height BottomSheet for Cyberdeck Class Select (#2380): shows unlock
 * milestones, traps focus, and closes on Escape into paused state.
 */
export function PhoneClassSelectSheet({
  open,
  parts,
}: {
  readonly open: boolean;
  readonly parts: LabyrinthStageParts;
}) {
  const { profile, selectedClassId } = useLabyrinthSession().session.view;
  const selectedRef = useRef<HTMLButtonElement>(null);

  return (
    <BottomSheet
      open={open}
      onClose={parts.closeOverlay}
      title="Select Cyberdeck Class"
      initialSnap="full"
      pausesPlay={false}
      initialFocusRef={selectedRef}
      testId="labyrinth-class-select"
    >
      <div className="flex flex-col gap-3 font-mono text-xs">
        <div className="grid grid-cols-2 gap-2">
          {Object.values(CYBERDECK_CLASSES).map((cls) => {
            const locked = !isCyberdeckClassUnlocked(profile, cls.id);
            const unlock = CLASS_UNLOCK_MILESTONES[cls.id];
            const selected = selectedClassId === cls.id;
            return (
              <button
                key={cls.id}
                ref={selected ? selectedRef : undefined}
                type="button"
                onClick={() => parts.chooseClass(cls.id)}
                aria-disabled={locked || undefined}
                aria-pressed={selected}
                data-locked={locked ? "true" : undefined}
                className={`flex min-h-14 min-w-0 flex-col justify-between rounded-xl border p-2.5 text-left touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                  locked
                    ? "cursor-not-allowed border-dashed border-neutral-700 bg-neutral-950 text-neutral-400"
                    : selected
                      ? "border-amber-400 bg-amber-500/15 text-amber-100"
                      : "border-zinc-800 bg-zinc-900 text-zinc-300"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span
                    className={`min-w-0 break-words font-bold ${locked ? "text-neutral-300" : "text-white"}`}
                  >
                    {cls.icon} {cls.name}
                  </span>
                  <span className="shrink-0 text-amber-400">
                    {locked ? "🔒 Locked" : `${cls.baseRam}GB RAM`}
                  </span>
                </div>
                <div className="mt-1 min-w-0 break-words text-xs leading-snug text-zinc-400">
                  {locked && unlock
                    ? `Unlock: ${unlock.label}.`
                    : cls.passiveBonus}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800 pt-2">
          <button
            type="button"
            onClick={() => parts.openOverlay("firmware_bay")}
            className="min-h-11 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-bold text-amber-300 touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            Firmware Upgrades
          </button>
          <button
            type="button"
            onClick={parts.closeOverlay}
            className="min-h-11 w-[clamp(160px,24vw,220px)] rounded-xl bg-amber-500 px-3 text-xs font-bold text-zinc-950 touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
          >
            Confirm Loadout & Hack
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

/**
 * Full-height BottomSheet for Firmware Bay (#2380): shows banked crypto,
 * tiers with text + pips, and closes on Escape into paused/return state.
 */
export function PhoneFirmwareBaySheet({
  open,
  parts,
}: {
  readonly open: boolean;
  readonly parts: LabyrinthStageParts;
}) {
  const { view, intents } = useLabyrinthSession().session;
  const { profile } = view;
  const bankedCrypto = profile.totalCrypto;
  const firmware = profile.firmwareUpgrades;

  return (
    <BottomSheet
      open={open}
      onClose={parts.closeOverlay}
      title="Firmware Bay"
      initialSnap="full"
      pausesPlay={false}
      testId="labyrinth-firmware-bay"
    >
      <div className="flex flex-col gap-3 font-mono text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2">
          <p className="min-w-0 flex-1 text-xs text-zinc-400">
            Upgrades are permanent and apply from your next run.
          </p>
          <span
            data-testid="labyrinth-banked-crypto"
            className="shrink-0 font-bold text-amber-300"
          >
            🪙 {bankedCrypto} Crypto Banked
          </span>
        </div>

        <ul
          aria-label="Firmware upgrades"
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        >
          {FIRMWARE_UPGRADES.map((upgrade) => {
            const tier = firmware[upgrade.id];
            const cost = firmwareTierCost(firmware, upgrade.id);
            const maxed = cost === null;
            const affordable = !maxed && bankedCrypto >= cost;
            return (
              <li
                key={upgrade.id}
                className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 p-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true">{upgrade.icon}</span>
                  <div className="min-w-0">
                    <div className="font-bold text-zinc-100">
                      {upgrade.name}{" "}
                      <span className="text-zinc-300">
                        Tier {tier}/{FIRMWARE_MAX_TIER}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-zinc-400">
                      <span aria-hidden="true">
                        {"■".repeat(tier)}
                        {"□".repeat(FIRMWARE_MAX_TIER - tier)}
                      </span>
                      <span className="min-w-0 break-words">
                        {upgrade.perTier}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => intents.buyFirmware(upgrade.id)}
                  disabled={!affordable}
                  aria-label={
                    maxed
                      ? `${upgrade.name} is at its top tier`
                      : `Buy ${upgrade.name} tier ${tier + 1} for ${cost} crypto`
                  }
                  className="min-h-11 min-w-11 shrink-0 whitespace-nowrap rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-bold text-amber-300 touch-manipulation active:scale-[0.98] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  {maxed ? "Maxed" : `🪙 ${cost}`}
                </button>
              </li>
            );
          })}
        </ul>

        <div className="flex justify-end border-t border-zinc-800 pt-2">
          <button
            type="button"
            onClick={parts.closeOverlay}
            className="min-h-11 w-[clamp(160px,24vw,220px)] rounded-xl bg-zinc-800 px-3 text-xs font-bold text-zinc-200 touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            Close Firmware Bay
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

/**
 * Full-height BottomSheet for phone Options (#2380): combines game options,
 * ShowTipsAgain, and device settings via DeviceSettingsForm.
 */
export function PhoneOptionsSheet({
  parts,
  optionsButtonRef,
}: {
  readonly parts: LabyrinthStageParts;
  readonly optionsButtonRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const settings = useDeviceSettings();
  const width = useSyncExternalStore(
    subscribeWindowWidth,
    readWindowWidth,
    serverWindowWidth
  );

  return (
    <BottomSheet
      open={parts.optionsOpen}
      onClose={parts.onCloseOptions}
      title="Options"
      initialSnap="full"
      id="labyrinth-options-sheet"
      testId="labyrinth-options-sheet"
      returnFocusTo={optionsButtonRef}
    >
      <div className="flex flex-col gap-4 font-mono text-xs">
        {parts.optionsContent}
        <ShowTipsAgain gameId="retro-labyrinth" />
        <section
          aria-label="Device settings"
          className="flex flex-col gap-2 border-t border-zinc-800 pt-3"
        >
          <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Device settings
          </h3>
          <DeviceSettingsForm settings={settings} width={width} />
        </section>
      </div>
    </BottomSheet>
  );
}
