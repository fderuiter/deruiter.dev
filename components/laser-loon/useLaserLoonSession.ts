"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useSyncExternalStore,
  useCallback,
  useMemo,
} from "react";
import { useAudio } from "@/components/providers/AudioProvider";
import {
  getAudioGainNode,
  getSoundEngine,
  notifyAudioPlaybackStarted,
} from "@/lib/audio";
import { useAnimationFrame } from "@/hooks/useAnimationFrame";
import { useTelemetry } from "@/hooks/useTelemetry";
import { clamp, gameFont } from "@/lib/game-utils";
import { useSkipTitleScreen } from "@/components/arcade/CabinetSetupContext";
import {
  recordArcadeMilestone,
  recordArcadeScore,
} from "@/lib/arcade-achievements";
import { useGameFullscreen as useFullscreen } from "@/components/arcade/CabinetFullscreen";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useAnnouncer } from "@/hooks/useAnnouncer";
import { useResponsiveCanvas } from "@/hooks/useResponsiveCanvas";
import { useCanvasResolution } from "@/hooks/useCanvasResolution";
import {
  applyCanvasScale,
  createFreshSeed,
  createRng,
  createStepClock,
  isRngState,
  isStepCount,
  readSeedFromUrl,
  stepChance,
  useActionInput,
  type ActionInput,
  type SessionRng,
  type StepClock,
} from "@/lib/arcade";
import {
  FloatingTextPool,
  HitStopClock,
  OffscreenSurfaceCache,
  ParticleEmitter,
} from "@/lib/arcade/polish";
import {
  arcadeDailyTag,
  parseArcadeDailyTag,
  readArcadeDailyParam,
} from "@/lib/arcade/daily";
import { recordArcadeDailyResult } from "@/lib/arcade/daily-store";
import {
  LASER_LOON_ACTIONS,
  nextLaserType,
  type LaserLoonActionName,
} from "@/components/laser-loon/actions";
import {
  drawActBackdrop,
  drawEnemySilhouette,
  drawLoon,
  drawStarPath,
} from "@/components/laser-loon/scene-art";
import {
  AUTOMATIC_REASONS,
  useCabinetPauseController,
  useCabinetRunActive,
} from "@/components/arcade/pause";
import { useCabinetTutorial } from "@/components/arcade/tutorial";
import { useArcadeFx } from "@/hooks/useArcadeFx";
import { safeGetRawItem, safeSetRawItem } from "@/lib/safe-storage";
import {
  LaserMode,
  LaserType,
  Target,
  IceBlock,
  Shockwave,
  PowerUp,
  PowerUpType,
  spawnTarget as engineSpawnTarget,
  spawnBossForAct,
  spawnPowerUp as engineSpawnPowerUp,
  updatePowerUps as engineUpdatePowerUps,
  createIceBlock as engineCreateIceBlock,
  updateIceBlocksAndCollisions,
  updateTargetsPosition,
  checkLaserRayHit,
  triggerUltimateTremolo,
  calculateNextComboAndMultiplier,
  classifyCampaignKill,
  updateShockwavesInPlace,
  WEAPONS,
  CAMPAIGN_ACTS,
  POWER_UP_CONFIGS,
  DEFAULT_CANVAS_WIDTH,
  DEFAULT_CANVAS_HEIGHT,
  COMBO_TIMEOUT_MS,
  LOON_MIN_X,
  LOON_MAX_X,
  LOON_MIN_Y,
  LOON_MAX_Y,
  LOON_MAX_HITS,
  resolveLoonCollision,
  updateBossAttack,
  getBossSignature,
  STARFLAKE_SHIELD_HALF_ARC,
  isBossTelegraphing,
  BOSS_MINION_SPAWN_RATE,
  getSurvivalWave,
  getActStars,
  LASER_LOON_TUTORIAL_SIGNALS as TUTORIAL,
  parseActBestRecord,
  mergeActBest,
  countActStars,
  LASER_LOON_STARS_KEY,
  type ActBestRecord,
  pickKeyboardAim,
  updateMinionFire,
  type CounterHitPoint,
} from "@/lib/laser-loon";

/** Shortest gap between counter callouts, so rapid fire cannot spam them. */
const COUNTER_CUE_INTERVAL_MS = 260;

const emptySubscribe = () => () => {};

const subscribeHighScore = (callback: () => void) => {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
};
// Campaign and arcade keep separate bests: a four-act total and a single
// survival run are different scales. Sandbox never saves a score (#2140).
// The campaign keeps the original key, which the arcade hub also reads.
const BEST_SCORE_KEYS: Partial<Record<LaserMode, string>> = {
  campaign: "laser_loon_high_score",
  arcade: "laser_loon_arcade_best",
};
const readBest = (key: string) => {
  try {
    return parseInt(safeGetRawItem(key) || "0", 10) || 0;
  } catch {
    return 0;
  }
};
// A string snapshot keeps useSyncExternalStore's comparison stable.
const getHighScoreSnapshot = () =>
  `${readBest("laser_loon_high_score")}|${readBest("laser_loon_arcade_best")}`;
const getHighScoreServerSnapshot = () => "0|0";
// Saved act stars, read as the raw string so the snapshot compares stably.
const getStarSnapshot = () => {
  try {
    return safeGetRawItem(LASER_LOON_STARS_KEY) || "";
  } catch {
    return "";
  }
};
const getStarServerSnapshot = () => "";
/** Stars a full campaign can earn: three per act. */
export const CAMPAIGN_STAR_TOTAL = CAMPAIGN_ACTS.length * 3;

/** Resolves a run seed from `?seed=` or `?daily=` query parameters. */
function resolveLoonUrlSeed(): string | null {
  if (typeof window === "undefined") return null;
  const fromSeed = readSeedFromUrl(window.location.search);
  if (fromSeed) return fromSeed;
  const dailyDate = readArcadeDailyParam(window.location.search);
  return dailyDate ? arcadeDailyTag(dailyDate, "laser-loon") : null;
}

/**
 * What the view knows about the device. A session never reads the viewport,
 * pointer or form factor itself (ADR 0062), so the view passes them in.
 */
interface LaserLoonSessionOptions {
  /**
   * True inside the immersive touch cabinet (a tablet after Launch). Desktop
   * and the windowed cabinet read false, so their markup is unchanged.
   */
  readonly touch: boolean;
  /** Key names read as taps while the last input was a finger or the Pencil. */
  readonly touchHint: boolean;
  /** The reduced-motion preference, for the backdrop animation. */
  readonly prefersReducedMotion?: boolean;
  /** Optional fixed run seed (defaults to URL `?seed=`/`?daily=` or a fresh seed). */
  readonly seed?: string;
  /** Optional saved Mulberry32 state for resuming a RunSnapshot. */
  readonly initialRngState?: number;
  /** Optional saved fixed-step count for resuming a RunSnapshot. */
  readonly initialStep?: number;
}

type ParticleGlowKey = readonly [string, string, number];

function colorWithAlpha(color: string, alpha: number): string {
  const safeAlpha = clamp(alpha, 0, 1);
  if (safeAlpha === 0) return "rgba(0, 0, 0, 0)";
  const hex = color.startsWith("#") ? color.slice(1) : "";
  if (hex.length === 6) {
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
    }
  } else if (hex.length === 3) {
    const r = Number.parseInt(hex[0] + hex[0], 16);
    const g = Number.parseInt(hex[1] + hex[1], 16);
    const b = Number.parseInt(hex[2] + hex[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
    }
  }
  return color;
}

const particleGlowCache = new OffscreenSurfaceCache<ParticleGlowKey>({
  maxEntries: 128,
  requireClip: false,
});

const powerUpGlowCache = new OffscreenSurfaceCache<string>({
  maxEntries: 16,
  requireClip: false,
});

const iceGlowCache = new OffscreenSurfaceCache<number>({
  maxEntries: 16,
  requireClip: false,
});

const auroraBeamGradientCache = new WeakMap<
  CanvasRenderingContext2D,
  CanvasGradient
>();

function getAuroraBeamGradient(ctx: CanvasRenderingContext2D): CanvasGradient {
  let grad = auroraBeamGradientCache.get(ctx);
  if (!grad) {
    grad = ctx.createLinearGradient(0, 0, 1, 0);
    grad.addColorStop(0, "#10b981");
    grad.addColorStop(0.33, "#06b6d4");
    grad.addColorStop(0.66, "#a855f7");
    grad.addColorStop(1, "#f43f5e");
    auroraBeamGradientCache.set(ctx, grad);
  }
  return grad;
}

/**
 * The Laser Loon session: campaign and mode, act progress, the run loop and
 * the input handlers, moved out of `LaserLoon.tsx` so the component is its
 * JSX (#3436). It returns everything the view reads or calls.
 */
export function useLaserLoonSession(options: LaserLoonSessionOptions) {
  const {
    touch,
    touchHint,
    prefersReducedMotion = false,
    seed: explicitSeed,
    initialRngState,
    initialStep,
  } = options;
  const [seed] = useState<string>(
    () => explicitSeed ?? resolveLoonUrlSeed() ?? createFreshSeed("loon")
  );
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const rawHighScore = useSyncExternalStore(
    subscribeHighScore,
    getHighScoreSnapshot,
    getHighScoreServerSnapshot
  );
  const [savedCampaignBest, savedArcadeBest] = rawHighScore
    .split("|")
    .map((n) => parseInt(n, 10) || 0);
  const rawStars = useSyncExternalStore(
    subscribeHighScore,
    getStarSnapshot,
    getStarServerSnapshot
  );
  // A same-tab write fires no storage event, so a clear updates this copy.
  const [savedStars, setSavedStars] = useState<ActBestRecord | null>(null);
  const actBests = useMemo(
    () => savedStars ?? parseActBestRecord(rawStars),
    [savedStars, rawStars]
  );
  // Each act's stars this run, for the campaign card's tally (#2143).
  const [runStars, setRunStars] = useState<ActBestRecord>({});
  const { playNote, playSuccess } = useAudio();
  const { recordEvent } = useTelemetry();

  // Game configuration & React state
  const [mode, setMode] = useState<LaserMode>("campaign");
  const [laserType, setLaserType] = useState<LaserType>("ruby-laser");
  const [gameState, setGameState] = useState<
    | "idle"
    | "playing"
    | "act-intro"
    | "act-victory"
    | "act-failed"
    | "gameover"
    | "campaign-victory"
  >("idle");
  const [currentActNum, setCurrentActNum] = useState(1);
  const [actKills, setActKills] = useState(0);
  // Every flag downed this run, in any mode, for the end-of-run card.
  const [runKills, setRunKills] = useState(0);
  const [hitsLeft, setHitsLeft] = useState(LOON_MAX_HITS);
  const [bossActive, setBossActive] = useState(false);
  const [bossHp, setBossHp] = useState(100);
  const [bossMaxHp, setBossMaxHp] = useState(100);
  const [bossName, setBossName] = useState("");
  const [score, setScore] = useState(0);
  // Bests reached this session, per mode, ahead of the storage snapshot.
  const [sessionBest, setSessionBest] = useState<
    Partial<Record<LaserMode, number>>
  >({});
  const loadedHighScore =
    mode === "campaign"
      ? savedCampaignBest
      : mode === "arcade"
        ? savedArcadeBest
        : 0;
  const effectiveHighScore = Math.max(sessionBest[mode] ?? 0, loadedHighScore);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  // The best score before this run, for the result card's best-score line.
  const [runStartBest, setRunStartBest] = useState(0);
  const [actResult, setActResult] = useState<{
    actScore: number;
    seconds: number;
    stars: 1 | 2 | 3;
    newStars: boolean;
    newTime: boolean;
  } | null>(null);
  const [multiplier, setMultiplier] = useState(1);
  // Arcade Survival's clock counts up: seconds survived, in game time.
  const [survivalSecs, setSurvivalSecs] = useState(0);
  const [ultimateMeter, setUltimateMeter] = useState(0);
  const [activePowerUpType, setActivePowerUpType] =
    useState<PowerUpType | null>(null);
  const [activePowerUpTimeMs, setActivePowerUpTimeMs] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const [screenShakePreference, setScreenShakeEnabled] =
    useState<boolean>(true);
  const [hitStopClock] = useState(() => new HitStopClock());
  const fx = useArcadeFx({ enabled: screenShakePreference, hitStopClock });
  const calmMotion = fx.calmMotion || prefersReducedMotion;
  const calmMotionRef = useRef(calmMotion);
  useEffect(() => {
    calmMotionRef.current = calmMotion;
  }, [calmMotion]);
  const screenShakeEnabled = screenShakePreference && !calmMotion;
  const { stageRef: fxStageRef, flashRef: fxFlashRef } = fx;
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [gravity, setGravity] = useState<number>(0.15); // for sandbox mode
  const [showMuseum, setShowMuseum] = useState(false);
  const [selectedFlagIndex, setSelectedFlagIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isManualOpen, setIsManualOpen] = useState(false);
  // The touch cabinet keeps its modes and switches in a menu sheet (#2081).
  const [showMenu, setShowMenu] = useState(false);
  // The cabinet's guided tutorial (#2972) runs in the Sandbox and hears what
  // the player does through these signals.
  const tutorial = useCabinetTutorial();
  const tutorialSignal = tutorial.signal;
  const keyTag = (key: string) => (touchHint ? "" : ` [${key}]`);
  // The simulation also stops behind the Flag Museum, the Field Manual and the
  // menu sheet, so reading them never costs a run.
  const isHalted = isPaused || showMuseum || isManualOpen || showMenu;
  const survivalWave = getSurvivalWave(survivalSecs);

  const { announce } = useAnnouncer();
  const isInitialPauseRef = useRef(true);

  const togglePause = useCallback(() => {
    setIsPaused((prev) => !prev);
  }, []);

  useEffect(() => {
    if (isInitialPauseRef.current) {
      isInitialPauseRef.current = false;
      return;
    }
    announce(isPaused ? "Game paused." : "Game resumed.", "assertive");
  }, [isPaused, announce]);

  const museumTrapRef = useFocusTrap<HTMLDivElement>(showMuseum, {
    onEscape: () => setShowMuseum(false),
    onKeyDown: (event) => {
      if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        setShowMuseum(false);
      }
    },
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { toGameCoordinates } = useResponsiveCanvas({
    canvasRef,
    internalWidth: DEFAULT_CANVAS_WIDTH,
    internalHeight: DEFAULT_CANVAS_HEIGHT,
    maxDpr: 2.0,
  });
  // Sharp on HiDPI screens; drawing stays in the 768x420 logical space.
  const canvasScaleRef = useCanvasResolution({
    canvasRef,
    logicalWidth: DEFAULT_CANVAS_WIDTH,
    logicalHeight: DEFAULT_CANVAS_HEIGHT,
    active: isMounted,
  });
  const { isFullscreen, toggleFullscreen } = useFullscreen(containerRef);

  const laserTypeRef = useRef<LaserType>(laserType);
  useEffect(() => {
    laserTypeRef.current = laserType;
  }, [laserType]);

  const selectLaserType = useCallback(
    (type: LaserType) => {
      laserTypeRef.current = type;
      setLaserType(type);
      tutorialSignal(TUTORIAL.optic);
      const weaponName = WEAPONS[type]?.name || type;
      announce(`Weapon selected: ${weaponName}`, "polite");
    },
    [announce, tutorialSignal]
  );

  // Mutable Game Physics & Animation Refs
  const targetsRef = useRef<Target[]>([]);
  const iceBlocksRef = useRef<IceBlock[]>([]);
  const powerUpsRef = useRef<PowerUp[]>([]);
  const [initialStreams] = useState(() => {
    const gameplay = createRng(seed);
    if (isRngState(initialRngState)) {
      gameplay.setState(initialRngState);
    }
    const cosmetic = createRng(`${seed}:cosmetic`);
    const clock = createStepClock({
      step: isStepCount(initialStep) ? initialStep : 0,
    });
    const particles = new ParticleEmitter({
      capacity: 120,
      maxCapacity: 360,
      overflowPolicy: "fifo",
      rng: cosmetic,
    });
    const floatingTexts = new FloatingTextPool({
      capacity: 32,
      overflowPolicy: "fifo",
    });
    return { gameplay, cosmetic, clock, particles, floatingTexts };
  });
  const sessionRngRef = useRef<SessionRng>(initialStreams.gameplay);
  const cosmeticRngRef = useRef<SessionRng>(initialStreams.cosmetic);
  const stepClockRef = useRef<StepClock>(initialStreams.clock);
  const particleEmitterRef = useRef<ParticleEmitter>(initialStreams.particles);
  const floatingTextPoolRef = useRef<FloatingTextPool>(
    initialStreams.floatingTexts
  );
  const getRngState = useCallback(() => sessionRngRef.current.getState(), []);
  const restoreRngState = useCallback((state: number | undefined) => {
    if (isRngState(state)) {
      sessionRngRef.current.setState(state);
    }
  }, []);
  const getStep = useCallback(() => stepClockRef.current.getStep(), []);
  const restoreStep = useCallback((step: number | undefined) => {
    if (isStepCount(step)) {
      stepClockRef.current.setStep(step);
    }
  }, []);
  const clearParticles = useCallback(() => {
    particleEmitterRef.current.clear();
  }, []);
  const shockwavesRef = useRef<Shockwave[]>([]);
  const loonPosRef = useRef({ x: 120, y: 180, targetX: 120, targetY: 180 });
  const aimPosRef = useRef({ x: 420, y: 180 });
  const isFiringRef = useRef(false);
  const isDraggingLoonRef = useRef(false);
  const nextTargetIdRef = useRef(1);
  const nextIceIdRef = useRef(1);
  const nextPowerUpIdRef = useRef(1);
  const nextShockwaveIdRef = useRef(1);
  const lastFireTimeRef = useRef(0);
  const lastComboTimeRef = useRef(-COMBO_TIMEOUT_MS);
  const comboRef = useRef(0);
  const lastBossHpRef = useRef(0);
  const bossHitFlashUntilRef = useRef(0);
  const actKillsRef = useRef(0);
  const runKillsRef = useRef(0);
  // Unpaused play this act, for its par star (#1940).
  const actPlayMsRef = useRef(0);
  // Arcade Survival's game-time clock, and its last whole second shown.
  const survivalMsRef = useRef(0);
  const survivalSecsRef = useRef(0);
  // Simulation clock for combat timers (power-ups, invulnerability, combos)
  // so pausing, overlays, and tab switches freeze them cleanly.
  const simClockMsRef = useRef(0);
  const lastPowerUpHudBucketRef = useRef(0);
  const actStartScoreRef = useRef(0);
  // Keyboard shots aim for the player until the pointer moves again (#1940).
  const keyboardAimRef = useRef(false);
  const hitsLeftRef = useRef(LOON_MAX_HITS);
  const invulnerableUntilRef = useRef(0);
  const bossSpawnedRef = useRef(false);
  const activePowerUpRef = useRef<{
    type: PowerUpType;
    expiresAt: number;
  } | null>(null);
  const ultimateMeterRef = useRef(0);

  // The touch cabinet's pause service stops the game when the tab is hidden,
  // the app is backgrounded or the window blurs (#2081, #2357). A run in
  // progress pauses and a held Fire lets go; resuming is the player's choice.
  // With no run to pause, the cabinet is released at once. The cabinet's
  // own user pause (phone or browser Back, #2545) pauses a run in progress
  // too; with no run it is left to the cabinet, which exits on the next Back.
  const pauseService = useCabinetPauseController();
  useEffect(
    () =>
      pauseService.onPause((reason) => {
        if (reason === "user") {
          if (gameState !== "playing") return;
          isFiringRef.current = false;
          setIsPaused(true);
          return;
        }
        if (!AUTOMATIC_REASONS.has(reason)) return;
        isFiringRef.current = false;
        if (gameState === "playing") setIsPaused(true);
        else if (reason !== "setup") pauseService.resume();
      }),
    [gameState, pauseService]
  );
  // The game's own pause menu stays; the cabinet mirrors it, so P, Resume
  // and an automatic pause all agree on whether the run is paused.
  useEffect(() => {
    if (isPaused) pauseService.pause("user");
    else pauseService.resume();
  }, [isPaused, pauseService]);
  // The screen stays awake while the run plays.
  useCabinetRunActive(gameState === "playing" && !isHalted);

  // The touch cabinet's overlays (story, pause, results, menu) start under the
  // status strip, so Menu and Pause stay in reach on every screen. The strip's
  // height changes as it wraps, so it is measured rather than assumed.
  useEffect(() => {
    if (!touch || !isMounted) return;
    const playfield = containerRef.current;
    const hud = playfield?.querySelector<HTMLElement>(".arcade-hud");
    if (!playfield || !hud) return;
    const apply = () =>
      playfield.style.setProperty("--ll-hud-h", `${hud.offsetHeight}px`);
    apply();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(apply);
    observer.observe(hud);
    return () => observer.disconnect();
  }, [touch, isMounted]);

  const currentAct =
    CAMPAIGN_ACTS.find((a) => a.actNumber === currentActNum) ||
    CAMPAIGN_ACTS[0];

  // Synthesized Loon Tremolo / Cry using Web Audio API FM Oscillators
  const playSynthesizedLoonTremolo = useCallback(() => {
    if (!soundEnabled) return;
    try {
      const engine = getSoundEngine();
      if (!engine.isSoundAllowed()) return;
      const masterVol = engine.getVolume() * engine.getChannelVolume("sfx");
      if (masterVol <= 0) return;
      const ctx = engine.getAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = engine.trackSource(ctx.createOscillator());
      const gain = ctx.createGain();
      const lfo = engine.trackSource(ctx.createOscillator());
      const lfoGain = ctx.createGain();

      // Authentic loon yodel / tremolo FM synthesis
      osc.type = "sine";
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(1150, now + 0.35);
      osc.frequency.exponentialRampToValueAtTime(740, now + 0.9);
      osc.frequency.exponentialRampToValueAtTime(980, now + 1.4);
      osc.frequency.exponentialRampToValueAtTime(520, now + 2.0);

      // Vibrato LFO for haunting lake tremolo
      lfo.frequency.setValueAtTime(6.5, now);
      lfoGain.gain.setValueAtTime(35, now);
      lfo.connect(osc.frequency);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.35 * masterVol, now + 0.2);
      gain.gain.exponentialRampToValueAtTime(0.28 * masterVol, now + 1.2);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.2);

      osc.connect(gain);
      gain.connect(getAudioGainNode("sound", ctx) ?? ctx.destination);

      lfo.start(now);
      osc.start(now);
      lfo.stop(now + 2.2);
      osc.stop(now + 2.2);
      notifyAudioPlaybackStarted();
    } catch {}
  }, [soundEnabled]);

  // Audio synthesis helpers (oscillator + filtered noise foley via SoundEngine)
  const playLaserSound = useCallback(
    (type: LaserType) => {
      if (!soundEnabled) return;
      try {
        const engine = getSoundEngine();
        if (type === "ruby-laser") {
          playNote(740, 0.05);
          setTimeout(() => playNote(440, 0.04), 25);
          engine.playNoise({
            duration: 0.055,
            volume: 0.14,
            filterType: "bandpass",
            filterFrequency: 2400,
            filterQ: 2.2,
          });
        } else if (type === "cyan-pulse") {
          playNote(880, 0.03);
          setTimeout(() => playNote(587.33, 0.03), 15);
          engine.playNoise({
            duration: 0.04,
            volume: 0.12,
            filterType: "highpass",
            filterFrequency: 3200,
            filterQ: 1.5,
          });
        } else if (type === "aurora-wave") {
          playNote(523.25, 0.05);
          playNote(659.25, 0.05);
          playNote(783.99, 0.05);
          engine.playNoise({
            duration: 0.08,
            volume: 0.11,
            filterType: "bandpass",
            filterFrequency: 1800,
            filterQ: 3.0,
          });
        } else if (type === "ice-cannon") {
          playNote(330, 0.08);
          setTimeout(() => playNote(660, 0.06), 30);
          engine.playNoise({
            duration: 0.09,
            volume: 0.16,
            filterType: "bandpass",
            filterFrequency: 1100,
            filterQ: 1.4,
          });
        }
      } catch {}
    },
    [soundEnabled, playNote]
  );

  const playIceShatterSound = useCallback(() => {
    if (!soundEnabled) return;
    try {
      const engine = getSoundEngine();
      const freqs = [1046.5, 1318.5, 1567.98, 2093.0];
      freqs.forEach((f, idx) => {
        setTimeout(() => playNote(f, 0.05), idx * 22);
      });
      engine.playNoise({
        duration: 0.09,
        volume: 0.18,
        filterType: "highpass",
        filterFrequency: 3600,
        filterQ: 1.8,
      });
      engine.playNoise({
        duration: 0.07,
        delay: 0.035,
        volume: 0.13,
        filterType: "bandpass",
        filterFrequency: 2600,
        filterQ: 2.5,
      });
    } catch {}
  }, [soundEnabled, playNote]);

  const playExplodeSound = useCallback(
    (isBoss = false) => {
      if (!soundEnabled) return;
      try {
        const engine = getSoundEngine();
        if (isBoss) {
          playNote(110, 0.2);
          setTimeout(() => playNote(82.4, 0.25), 50);
          setTimeout(() => playNote(55, 0.3), 120);
          engine.playNoise({
            duration: 0.35,
            volume: 0.32,
            filterType: "lowpass",
            filterFrequency: 420,
            filterQ: 1.2,
          });
          engine.playNoise({
            duration: 0.18,
            delay: 0.05,
            volume: 0.2,
            filterType: "bandpass",
            filterFrequency: 700,
            filterQ: 1.0,
          });
        } else {
          playNote(220, 0.08);
          setTimeout(() => playNote(110, 0.1), 35);
          engine.playNoise({
            duration: 0.14,
            volume: 0.22,
            filterType: "lowpass",
            filterFrequency: 650,
            filterQ: 1.0,
          });
        }
      } catch {}
    },
    [soundEnabled, playNote]
  );

  const playPowerUpSound = useCallback(() => {
    if (!soundEnabled) return;
    try {
      const engine = getSoundEngine();
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        setTimeout(() => playNote(f, 0.06), idx * 35);
      });
      engine.playNoise({
        duration: 0.1,
        delay: 0.04,
        volume: 0.1,
        filterType: "highpass",
        filterFrequency: 4200,
        filterQ: 2.0,
      });
    } catch {}
  }, [soundEnabled, playNote]);

  const playLoonHitSound = useCallback(() => {
    if (!soundEnabled) return;
    try {
      const engine = getSoundEngine();
      [330, 247, 185].forEach((f, idx) => {
        setTimeout(() => playNote(f, 0.07), idx * 60);
      });
      engine.playNoise({
        duration: 0.16,
        volume: 0.25,
        filterType: "lowpass",
        filterFrequency: 520,
        filterQ: 1.4,
      });
    } catch {}
  }, [soundEnabled, playNote]);

  const playComboSound = useCallback(
    (comboCount: number) => {
      if (!soundEnabled) return;
      try {
        const baseFreq = Math.min(1200, 440 + comboCount * 50);
        playNote(baseFreq, 0.08);
        setTimeout(() => playNote(baseFreq * 1.25, 0.1), 50);
      } catch {}
    },
    [soundEnabled, playNote]
  );

  // A resisted hit sounds dull and low; a weakness crit pings bright.
  const playResistSound = useCallback(() => {
    if (!soundEnabled) return;
    try {
      playNote(130.81, 0.05);
    } catch {}
  }, [soundEnabled, playNote]);

  const playCritSound = useCallback(() => {
    if (!soundEnabled) return;
    try {
      playNote(1318.5, 0.04);
      setTimeout(() => playNote(1760, 0.05), 30);
    } catch {}
  }, [soundEnabled, playNote]);

  // Floating text helper (pooled, zero per-frame allocations)
  const addFloatingText = useCallback(
    (x: number, y: number, text: string, color: string) => {
      floatingTextPoolRef.current.spawn({
        text,
        x,
        y,
        color,
        vy: -84,
        life: 50 / 60,
        fontSize: 12,
      });
    },
    []
  );

  // Pooled particle helper (zero per-frame heap churn, respects reduced motion)
  const spawnExplosion = useCallback(
    (
      x: number,
      y: number,
      color: string,
      count = 20,
      isIce = false,
      isStar = false
    ) => {
      const effectiveCount = calmMotionRef.current
        ? clamp(Math.floor(count * 0.25), 1, 4)
        : count;
      particleEmitterRef.current.emit({
        x,
        y,
        count: effectiveCount,
        speedMin: 90,
        speedMax: isIce ? 420 : 360,
        lifeMin: isIce ? 0.37 : 0.33,
        lifeMax: isIce ? 1.11 : 0.83,
        sizeMin: isIce || isStar ? 4 : 3,
        sizeMax: isIce ? 14 : isStar ? 12 : 10,
        color: isIce
          ? ["#38bdf8", "#38bdf8", "#38bdf8", "#ffffff", "#ffffff"]
          : color,
        shape: isIce ? "crystal" : isStar ? "star" : "circle",
      });
    },
    []
  );

  // Weapon counter feedback (#2052): every countered hit sparks, a steel
  // glance when resisted and an amber star pop on a weakness crit. The
  // callout and sound are throttled so rapid fire reads, not spams.
  const lastCounterCueRef = useRef(0);
  const showCounterHits = useCallback(
    (points: CounterHitPoint[]) => {
      let cue: CounterHitPoint | undefined;
      for (const pt of points) {
        if (pt.counter === "weak") {
          tutorialSignal(TUTORIAL.crit);
          spawnExplosion(pt.x, pt.y, "#f59e0b", 8, false, true);
          if (!cue || cue.counter !== "weak") cue = pt;
        } else if (pt.counter === "resisted" || pt.counter === "blocked") {
          spawnExplosion(pt.x, pt.y, "#94a3b8", 3);
          if (!cue) cue = pt;
        }
      }
      if (!cue) return;
      const now = performance.now();
      if (now - lastCounterCueRef.current < COUNTER_CUE_INTERVAL_MS) return;
      lastCounterCueRef.current = now;
      if (cue.counter === "weak") {
        addFloatingText(cue.x, cue.y - 18, "CRIT!", "#f59e0b");
        playCritSound();
      } else if (cue.counter === "blocked") {
        addFloatingText(cue.x, cue.y - 18, "SHIELDED", "#94a3b8");
        playResistSound();
      } else {
        addFloatingText(cue.x, cue.y - 18, "RESISTED", "#94a3b8");
        playResistSound();
      }
    },
    [
      spawnExplosion,
      addFloatingText,
      playCritSound,
      playResistSound,
      tutorialSignal,
    ]
  );

  // Launch Ice Block
  const launchIceBlock = useCallback(
    (fromX: number, fromY: number, targetX: number, targetY: number) => {
      const { iceBlock, nextId } = engineCreateIceBlock(
        fromX,
        fromY,
        targetX,
        targetY,
        nextIceIdRef.current,
        undefined,
        sessionRngRef.current
      );
      nextIceIdRef.current = nextId;
      iceBlocksRef.current.push(iceBlock);
      spawnExplosion(fromX, fromY, "#38bdf8", 6, true);
    },
    [spawnExplosion]
  );

  // High score updater. Score and best are tracked in refs so the storage
  // write happens outside any setState updater (AGENTS.md §4), and the best
  // includes the saved score so a lower run never overwrites it.
  const scoreRef = useRef(0);
  const bestScoreRef = useRef<Partial<Record<LaserMode, number>>>({});
  const addScore = useCallback(
    (pts: number) => {
      const next = scoreRef.current + pts;
      scoreRef.current = next;
      setScore(next);
      const key = BEST_SCORE_KEYS[mode];
      if (!key) return;
      if (next > Math.max(bestScoreRef.current[mode] ?? 0, loadedHighScore)) {
        bestScoreRef.current = { ...bestScoreRef.current, [mode]: next };
        setSessionBest(bestScoreRef.current);
        safeSetRawItem(key, next.toString());
        // The arcade hub's one Laser Loon score is the campaign best.
        if (mode === "campaign") recordArcadeScore("laser-loon", next);
      }
    },
    [mode, loadedHighScore]
  );

  const addUltimateMeter = useCallback((amount: number) => {
    const nextVal = Math.min(100, ultimateMeterRef.current + amount);
    ultimateMeterRef.current = nextVal;
    setUltimateMeter(nextVal);
  }, []);

  // Spawner callback
  const spawnTarget = useCallback(
    (width: number, height: number, rosterAct?: number) => {
      const { updatedTargets, nextId } = engineSpawnTarget(
        targetsRef.current,
        nextTargetIdRef.current,
        width,
        height,
        undefined,
        rosterAct ?? currentActNum,
        sessionRngRef.current
      );
      targetsRef.current = updatedTargets;
      nextTargetIdRef.current = nextId;
    },
    [currentActNum]
  );

  // Spawn Boss
  const triggerBossEncounter = useCallback(
    (width: number, height: number) => {
      bossSpawnedRef.current = true;
      const { boss, nextId } = spawnBossForAct(
        currentActNum,
        nextTargetIdRef.current,
        width,
        height
      );
      nextTargetIdRef.current = nextId;
      targetsRef.current = [...targetsRef.current, boss];
      setBossActive(true);
      setBossHp(boss.hp);
      setBossMaxHp(boss.maxHp);
      setBossName(boss.label);
      addFloatingText(
        width * 0.5,
        80,
        `⚠️ BOSS: ${boss.label.toUpperCase()} ⚠️`,
        "#ef4444"
      );
      fx.shake(8);
      fx.haptic("warning");
    },
    [currentActNum, fx, addFloatingText]
  );

  // Spawn Power-Up
  const spawnRandomPowerUp = useCallback((width: number, height: number) => {
    const { updatedPowerUps, nextId } = engineSpawnPowerUp(
      powerUpsRef.current,
      nextPowerUpIdRef.current,
      width,
      height,
      undefined,
      sessionRngRef.current
    );
    powerUpsRef.current = updatedPowerUps;
    nextPowerUpIdRef.current = nextId;
  }, []);

  // Every weapon's kills go through these two handlers, so a kill counts
  // toward the act and a boss kill ends it whichever weapon landed it.
  const awardComboKill = useCallback(
    (t: Target, now: number): number => {
      const { nextCombo, nextMultiplier } = calculateNextComboAndMultiplier(
        comboRef.current,
        lastComboTimeRef.current,
        now
      );
      lastComboTimeRef.current = now;
      comboRef.current = nextCombo;
      setCombo(nextCombo);
      setMaxCombo((best) => Math.max(best, nextCombo));
      setMultiplier(nextMultiplier);

      const extraMul = activePowerUpRef.current?.type === "north-star" ? 3 : 0;
      const pts = t.points * (nextMultiplier + extraMul);
      addScore(pts);

      if (nextCombo > 1 && nextCombo % 3 === 0) {
        playComboSound(nextCombo);
        fx.haptic("tap");
        addFloatingText(t.x, t.y - 20, `${nextMultiplier}x COMBO!`, "#38bdf8");
      }
      return pts;
    },
    [addScore, playComboSound, addFloatingText, fx]
  );

  const recordCampaignKill = useCallback(
    (t: Target) => {
      tutorialSignal(TUTORIAL.kill);
      runKillsRef.current += 1;
      setRunKills(runKillsRef.current);
      if (mode !== "campaign") return;
      const outcome = classifyCampaignKill(t, currentActNum);
      if (outcome === "no-credit") return;
      if (outcome === "act-kill") {
        actKillsRef.current += 1;
        setActKills(actKillsRef.current);
        return;
      }
      // Defeated act boss!
      setBossActive(false);
      setBossHp(0);
      const act = CAMPAIGN_ACTS.find((a) => a.actNumber === currentActNum);
      const seconds = Math.round(actPlayMsRef.current / 1000);
      const stars = getActStars(
        seconds,
        act?.parSeconds ?? Infinity,
        LOON_MAX_HITS - hitsLeftRef.current
      );
      // Save the act's best stars and time (#2143).
      const merged = mergeActBest(actBests, currentActNum, stars, seconds);
      safeSetRawItem(LASER_LOON_STARS_KEY, JSON.stringify(merged.record));
      setSavedStars(merged.record);
      setRunStars((prev) => ({
        ...prev,
        [currentActNum]: { stars, bestSeconds: seconds },
      }));
      if (countActStars(merged.record) >= CAMPAIGN_STAR_TOTAL) {
        recordArcadeMilestone("laser-loon", "all_stars");
      }
      setActResult({
        actScore: Math.max(0, scoreRef.current - actStartScoreRef.current),
        seconds,
        stars,
        newStars: merged.newStars,
        newTime: merged.newTime,
      });
      if (hitsLeftRef.current >= LOON_MAX_HITS) {
        recordArcadeMilestone("laser-loon", "act_no_hit");
      }
      if (outcome === "campaign-victory") {
        recordArcadeMilestone("laser-loon", "campaign_cleared");
        setGameState("campaign-victory");
        playSuccess();
        fx.haptic("success");
        recordEvent("laser_loon_victory", "project_click").catch(() => {});
      } else {
        setGameState("act-victory");
        playSuccess();
        fx.haptic("success");
      }
    },
    [
      mode,
      currentActNum,
      actBests,
      playSuccess,
      recordEvent,
      tutorialSignal,
      fx,
    ]
  );

  // The render loop reads the latest handlers through a ref rather than
  // restarting whenever the act or mode changes.
  const killHandlersRef = useRef({
    awardComboKill,
    recordCampaignKill,
    showCounterHits,
  });
  useEffect(() => {
    killHandlersRef.current = {
      awardComboKill,
      recordCampaignKill,
      showCounterHits,
    };
  }, [awardComboKill, recordCampaignKill, showCounterHits]);

  // Trigger Ultimate Move
  const fireUltimateTremolo = useCallback(() => {
    if (isHalted || gameState !== "playing") return;
    if (ultimateMeterRef.current < 100 && mode !== "sandbox") return;
    tutorialSignal(TUTORIAL.ultimate);

    ultimateMeterRef.current = 0;
    setUltimateMeter(0);
    playSynthesizedLoonTremolo();
    fx.shake(14);
    fx.flash("#67e8f9");
    fx.haptic("heavy");

    const loon = loonPosRef.current;
    const w = DEFAULT_CANVAS_WIDTH;
    const h = DEFAULT_CANVAS_HEIGHT;

    const result = triggerUltimateTremolo(
      targetsRef.current,
      loon.x + 32,
      loon.y - 12,
      w,
      h,
      nextShockwaveIdRef.current
    );

    targetsRef.current = result.updatedTargets;
    shockwavesRef.current.push(result.newShockwave);
    nextShockwaveIdRef.current = result.nextShockwaveId;

    if (result.pointsEarned > 0) {
      addScore(result.pointsEarned);
    }

    result.killedTargets.forEach((t) => {
      spawnExplosion(t.x, t.y, "#38bdf8", 32, true);
      addFloatingText(
        t.x,
        t.y,
        `TREMOLO VAPORIZED! +${t.points * 3}`,
        "#38bdf8"
      );
      recordCampaignKill(t);
    });

    const survivingBoss = targetsRef.current.find((t) => t.isBoss);
    if (survivingBoss) setBossHp(survivingBoss.hp);

    addFloatingText(w * 0.5, 120, "THE HAUNTING LOON TREMOLO!", "#22d3ee");
  }, [
    fx,
    gameState,
    isHalted,
    mode,
    playSynthesizedLoonTremolo,
    addScore,
    spawnExplosion,
    addFloatingText,
    recordCampaignKill,
    tutorialSignal,
  ]);

  // Start campaign act
  const startAct = useCallback(
    (actNum: number) => {
      setCurrentActNum(actNum);
      setActKills(0);
      actKillsRef.current = 0;
      actPlayMsRef.current = 0;
      simClockMsRef.current = 0;
      lastComboTimeRef.current = -COMBO_TIMEOUT_MS;
      comboRef.current = 0;
      setCombo(0);
      setMultiplier(1);
      actStartScoreRef.current = scoreRef.current;
      setActResult(null);
      setHitsLeft(LOON_MAX_HITS);
      hitsLeftRef.current = LOON_MAX_HITS;
      invulnerableUntilRef.current = 0;
      activePowerUpRef.current = null;
      lastPowerUpHudBucketRef.current = 0;
      setActivePowerUpType(null);
      setActivePowerUpTimeMs(0);
      bossSpawnedRef.current = false;
      setBossActive(false);
      setIsPaused(false);
      setGameState("playing");
      targetsRef.current = [];
      iceBlocksRef.current = [];
      powerUpsRef.current = [];
      clearParticles();
      shockwavesRef.current = [];
      floatingTextPoolRef.current.clear();
      hitStopClock.reset();
      loonPosRef.current = { x: 120, y: 180, targetX: 120, targetY: 180 };
    },
    [clearParticles, hitStopClock]
  );

  // A retry starts from the score the act began with, so points scored in a
  // failed attempt never stack into the run total or the best (#2140).
  const retryAct = useCallback(() => {
    scoreRef.current = actStartScoreRef.current;
    setScore(actStartScoreRef.current);
    comboRef.current = 0;
    setCombo(0);
    setMultiplier(1);
    startAct(currentActNum);
  }, [startAct, currentActNum]);

  // The next act's intro starts its counter at zero, not at last act's kills.
  const advanceToNextAct = useCallback(() => {
    setActKills(0);
    actKillsRef.current = 0;
    setCurrentActNum((prev) => prev + 1);
    setGameState("act-intro");
  }, []);

  // Start game session
  const startGame = useCallback(() => {
    sessionRngRef.current = createRng(seed);
    cosmeticRngRef.current = createRng(`${seed}:cosmetic`);
    particleEmitterRef.current = new ParticleEmitter({
      capacity: 120,
      maxCapacity: 360,
      overflowPolicy: "fifo",
      rng: cosmeticRngRef.current,
    });
    stepClockRef.current.setStep(0);
    hitStopClock.reset();
    setRunStartBest(Math.max(bestScoreRef.current[mode] ?? 0, loadedHighScore));
    scoreRef.current = 0;
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    comboRef.current = 0;
    lastComboTimeRef.current = -COMBO_TIMEOUT_MS;
    setMultiplier(1);
    setRunStars({});
    survivalMsRef.current = 0;
    survivalSecsRef.current = 0;
    simClockMsRef.current = 0;
    setSurvivalSecs(0);
    setRunKills(0);
    runKillsRef.current = 0;
    setHitsLeft(LOON_MAX_HITS);
    hitsLeftRef.current = LOON_MAX_HITS;
    invulnerableUntilRef.current = 0;
    setIsPaused(false);
    ultimateMeterRef.current = 0;
    setUltimateMeter(0);
    activePowerUpRef.current = null;
    lastPowerUpHudBucketRef.current = 0;
    setActivePowerUpType(null);
    setActivePowerUpTimeMs(0);

    if (mode === "campaign") {
      setGameState("act-intro");
      setCurrentActNum(1);
    } else {
      setGameState("playing");
      targetsRef.current = [];
      iceBlocksRef.current = [];
      powerUpsRef.current = [];
      clearParticles();
      shockwavesRef.current = [];
      floatingTextPoolRef.current.clear();
      loonPosRef.current = { x: 120, y: 180, targetX: 120, targetY: 180 };
    }

    recordEvent("laser_loon_start", "project_click").catch(() => {});
  }, [mode, recordEvent, loadedHighScore, clearParticles, hitStopClock, seed]);

  // One title screen per game (#1516): inside a cabinet, the attract screen
  // was the title, so Launch opens the campaign straight on the Act 1
  // newspaper intro. Modes, weapons and the Flag Museum stay in the options
  // disclosure (and M opens the museum); switching mode returns to the start
  // screen, which then works as a mode-change confirmation.
  const skipTitleScreen = useSkipTitleScreen();
  const autoStartedRef = useRef(false);
  useEffect(() => {
    if (!skipTitleScreen || autoStartedRef.current) return;
    autoStartedRef.current = true;
    if (gameState === "idle") startGame();
  }, [skipTitleScreen, gameState, startGame]);

  // Reset Game
  const resetGame = useCallback(() => {
    sessionRngRef.current = createRng(seed);
    cosmeticRngRef.current = createRng(`${seed}:cosmetic`);
    particleEmitterRef.current = new ParticleEmitter({
      capacity: 120,
      maxCapacity: 360,
      overflowPolicy: "fifo",
      rng: cosmeticRngRef.current,
    });
    stepClockRef.current.setStep(0);
    hitStopClock.reset();
    setGameState("idle");
    setIsPaused(false);
    scoreRef.current = 0;
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    comboRef.current = 0;
    lastComboTimeRef.current = -COMBO_TIMEOUT_MS;
    simClockMsRef.current = 0;
    invulnerableUntilRef.current = 0;
    setMultiplier(1);
    setBossActive(false);
    ultimateMeterRef.current = 0;
    setUltimateMeter(0);
    activePowerUpRef.current = null;
    lastPowerUpHudBucketRef.current = 0;
    setActivePowerUpType(null);
    setActivePowerUpTimeMs(0);
    targetsRef.current = [];
    iceBlocksRef.current = [];
    powerUpsRef.current = [];
    clearParticles();
    shockwavesRef.current = [];
    floatingTextPoolRef.current.clear();
  }, [clearParticles, hitStopClock, seed]);

  // Screen reader announcements for major game transitions
  const lastGameStateRef = useRef<string | null>(null);
  const lastBossActiveRef = useRef(false);

  useEffect(() => {
    if (gameState !== lastGameStateRef.current) {
      if (gameState === "playing") {
        announce(
          `Game started. Active weapon is ${WEAPONS[laserType]?.name || laserType}.`,
          "assertive"
        );
      } else if (gameState === "gameover") {
        announce(`Game over. Final score is ${score}.`, "assertive");
      } else if (gameState === "act-victory") {
        announce(`Act ${currentActNum} completed successfully!`, "assertive");
      } else if (gameState === "act-failed") {
        announce(
          `The loon is out of hits. Act ${currentActNum} failed. Press Space to try the act again.`,
          "assertive"
        );
      } else if (gameState === "campaign-victory") {
        announce(
          "Campaign victory! You successfully completed all acts.",
          "assertive"
        );
      }
      if (
        (gameState === "gameover" ||
          gameState === "campaign-victory" ||
          gameState === "act-failed") &&
        score > 0
      ) {
        const dailyDate = parseArcadeDailyTag(seed, "laser-loon");
        if (dailyDate) {
          recordArcadeDailyResult("laser-loon", dailyDate, { score });
        }
      }
      lastGameStateRef.current = gameState;
    }
  }, [gameState, laserType, score, currentActNum, announce, seed]);

  useEffect(() => {
    if (bossActive && !lastBossActiveRef.current) {
      announce(`Warning: Boss ${bossName} has spawned!`, "assertive");
      lastBossActiveRef.current = true;
    } else if (!bossActive) {
      lastBossActiveRef.current = false;
    }
  }, [bossActive, bossName, announce]);

  // Weapon fire trigger
  const fireWeapon = useCallback(() => {
    if (isHalted) return;
    const now = performance.now();
    const hasHotdish = activePowerUpRef.current?.type === "hotdish";
    const weapon = WEAPONS[laserType] || WEAPONS["ruby-laser"];
    const fireInterval = hasHotdish ? 40 : weapon.fireIntervalMs;

    if (now - lastFireTimeRef.current < fireInterval) return;
    lastFireTimeRef.current = now;
    tutorialSignal(TUTORIAL.fire);

    playLaserSound(laserType);

    const loon = loonPosRef.current;
    const eyeX = loon.x + 32;
    const eyeY = loon.y - 12;
    const beakX = loon.x + 48;
    const beakY = loon.y - 8;
    if (keyboardAimRef.current) {
      aimPosRef.current = pickKeyboardAim(targetsRef.current, eyeX, eyeY);
    }
    const aim = aimPosRef.current;

    if (laserType === "ice-cannon") {
      launchIceBlock(beakX, beakY, aim.x, aim.y);
      return;
    }

    // Raycast hit check
    const hitResult = checkLaserRayHit(
      eyeX,
      eyeY,
      aim.x,
      aim.y,
      laserType,
      targetsRef.current,
      hasHotdish
    );
    targetsRef.current = hitResult.updatedTargets;

    if (hitResult.ultimateGained > 0) {
      addUltimateMeter(hitResult.ultimateGained);
    }

    hitResult.damagedPoints.forEach((pt) => {
      spawnExplosion(pt.x, pt.y, pt.color, 4);
    });
    showCounterHits(hitResult.damagedPoints);

    // Update active boss HP if present
    const activeBoss = targetsRef.current.find((t) => t.isBoss);
    if (activeBoss) {
      setBossHp(activeBoss.hp);
    }

    if (hitResult.killedTargets.length > 0) {
      const hasKilledBoss = hitResult.killedTargets.some((t) => t.isBoss);
      playExplodeSound(hasKilledBoss);
      fx.shake(hasKilledBoss ? 12 : 6);
      fx.haptic(hasKilledBoss ? "heavy" : "tap");
      if (hasKilledBoss) {
        fx.hitStop(140);
        fx.flash("#fef3c7");
      }

      hitResult.killedTargets.forEach((t) => {
        spawnExplosion(t.x, t.y, t.color, t.isBoss ? 50 : 24, false, t.isBoss);
        const pts = awardComboKill(t, simClockMsRef.current);
        addFloatingText(t.x, t.y, `+${pts}`, t.color);
        recordCampaignKill(t);
      });
    } else if (hitResult.hitAny) {
      fx.shake(2);
    }
  }, [
    fx,
    laserType,
    playLaserSound,
    playExplodeSound,
    spawnExplosion,
    addFloatingText,
    launchIceBlock,
    addUltimateMeter,
    awardComboKill,
    recordCampaignKill,
    showCounterHits,
    isHalted,
    tutorialSignal,
  ]);

  // A lost 2D context stops the loop until the browser restores it.
  const [isContextLost, setIsContextLost] = useState(false);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!isMounted || !canvas) return;
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setIsContextLost(true);
    };
    const handleContextRestored = () => setIsContextLost(false);
    canvas.addEventListener("contextlost", handleContextLost);
    canvas.addEventListener("contextrestored", handleContextRestored);
    return () => {
      canvas.removeEventListener("contextlost", handleContextLost);
      canvas.removeEventListener("contextrestored", handleContextRestored);
    };
  }, [isMounted]);

  const backdropTheme =
    mode === "campaign"
      ? (CAMPAIGN_ACTS.find((a) => a.actNumber === currentActNum)
          ?.backgroundTheme ?? "lake")
      : mode === "arcade"
        ? (CAMPAIGN_ACTS[survivalWave.rosterAct - 1]?.backgroundTheme ?? "lake")
        : "lake";

  // Main Canvas Render & Physics Loop. Frame deltas are clamped to 32 ms, as
  // the hand-rolled loop did, and normalised to 60 fps steps.
  useAnimationFrame(
    (deltaMs) => {
      const ctx = canvasRef.current?.getContext("2d");
      if (!ctx) return;
      // Hit stop holds the last frame for a beat after a boss falls.
      if (hitStopClock.step(deltaMs / 1000)) return;
      // Advance simulation clock for combat timers so pausing, overlays, and
      // tab switches freeze power-ups, invulnerability, and combos cleanly.
      simClockMsRef.current += deltaMs;
      const simNow = simClockMsRef.current;

      if (activePowerUpRef.current) {
        const remaining = activePowerUpRef.current.expiresAt - simNow;
        if (remaining <= 0) {
          activePowerUpRef.current = null;
          lastPowerUpHudBucketRef.current = 0;
          setActivePowerUpType(null);
          setActivePowerUpTimeMs(0);
        } else {
          const bucket = Math.ceil(remaining / 100) * 100;
          if (bucket !== lastPowerUpHudBucketRef.current) {
            lastPowerUpHudBucketRef.current = bucket;
            setActivePowerUpTimeMs(remaining);
          }
        }
      }

      if (
        comboRef.current > 1 &&
        simNow - lastComboTimeRef.current >= COMBO_TIMEOUT_MS
      ) {
        comboRef.current = 0;
        setCombo(0);
        setMultiplier(1);
      }

      // The backdrop parallax and boss hit flash run on wall-clock time.
      const time = performance.now();
      const dt = deltaMs / 16.666;
      // Acts are timed in game time, so a pause or a slow frame never
      // counts against par (#1940).
      if (gameState === "playing" && mode === "campaign") {
        actPlayMsRef.current += deltaMs;
      }
      // Arcade Survival ramps on the same game clock (#2141).
      let wave = getSurvivalWave(survivalMsRef.current / 1000);
      if (gameState === "playing" && mode === "arcade") {
        survivalMsRef.current += deltaMs;
        const seconds = Math.floor(survivalMsRef.current / 1000);
        const next = getSurvivalWave(seconds);
        if (seconds !== survivalSecsRef.current) {
          survivalSecsRef.current = seconds;
          setSurvivalSecs(seconds);
        }
        if (next.wave !== wave.wave) {
          addFloatingText(
            DEFAULT_CANVAS_WIDTH * 0.5,
            80,
            `WAVE ${next.wave + 1}: ${next.label.toUpperCase()}`,
            "#f59e0b"
          );
          announce(
            `Wave ${next.wave + 1}: ${next.label}.${next.fireLevel > 0 ? " Enemies shoot back." : ""}`,
            "polite"
          );
        }
        wave = next;
      }

      const width = DEFAULT_CANVAS_WIDTH;
      const height = DEFAULT_CANVAS_HEIGHT;
      const scale = canvasScaleRef.current;
      applyCanvasScale(ctx, scale);

      ctx.save();

      // 1. Act backdrop: sky plus three parallax layers (#1597). Shake moves
      // the stage element (useArcadeFx), so the canvas never offsets.
      ctx.fillStyle = "#090d16";
      ctx.fillRect(0, 0, width, height);
      drawActBackdrop(ctx, backdropTheme, width, height, time, {
        scale,
        animate: !calmMotionRef.current,
      });

      // 2. Loon Position Smooth Lerp
      const loon = loonPosRef.current;
      if (!isDraggingLoonRef.current) {
        loon.x += (loon.targetX - loon.x) * 0.1 * dt;
        loon.y += (loon.targetY - loon.y) * 0.1 * dt;
      }

      // Continuous firing when mouse is held
      if (
        isFiringRef.current &&
        (gameState === "playing" || mode === "sandbox")
      ) {
        fireWeapon();
      }

      // 3. Spawning targets in playing mode (fixed-step rolls via createStepClock)
      if (gameState === "playing") {
        const spawnSteps = stepClockRef.current.advance(deltaMs / 1000);
        const stepDt = stepClockRef.current.dt;
        for (let stepIdx = 0; stepIdx < spawnSteps; stepIdx++) {
          if (mode === "campaign") {
            const act = CAMPAIGN_ACTS.find(
              (a) => a.actNumber === currentActNum
            );
            const reqKills = act ? act.requiredMinionKills : 8;

            if (actKillsRef.current >= reqKills && !bossSpawnedRef.current) {
              triggerBossEncounter(width, height);
            } else if (bossSpawnedRef.current) {
              // A thin trickle of minions keeps the boss fight busy.
              const boss = targetsRef.current.find((t) => t.isBoss);
              const minions = targetsRef.current.filter(
                (t) => !t.isBoss && !t.isProjectile
              ).length;
              const cap = (boss?.bossPhase ?? 1) >= 2 ? 3 : 2;
              if (
                boss &&
                minions < cap &&
                sessionRngRef.current.chance(
                  stepChance(BOSS_MINION_SPAWN_RATE * 60, stepDt)
                )
              ) {
                spawnTarget(width, height);
              }
            } else if (
              !bossSpawnedRef.current &&
              targetsRef.current.length < 5 &&
              sessionRngRef.current.chance(stepChance(0.032 * 60, stepDt))
            ) {
              spawnTarget(width, height);
            }
          } else {
            // Arcade Survival ramps its crowd and rotates the act rosters;
            // sandbox keeps a steady crowd.
            const arcade = mode === "arcade";
            const maxTargets = arcade ? wave.maxTargets : 8;
            const chance = arcade ? wave.spawnChance : 0.035;
            if (
              targetsRef.current.filter((t) => !t.isProjectile).length <
                maxTargets &&
              sessionRngRef.current.chance(stepChance(chance * 60, stepDt))
            ) {
              spawnTarget(width, height, arcade ? wave.rosterAct : undefined);
            }
          }

          // Random power-up spawns (Hotdish, Pronto Pup, North Star)
          if (
            powerUpsRef.current.length < 2 &&
            sessionRngRef.current.chance(stepChance(0.005 * 60, stepDt))
          ) {
            spawnRandomPowerUp(width, height);
          }
        }
      }

      // 4. Update Power-Ups & Player Pickup Collisions
      const powerResult = engineUpdatePowerUps(
        powerUpsRef.current,
        dt,
        loon.x,
        loon.y,
        32
      );
      powerUpsRef.current = powerResult.remainingPowerUps;

      if (powerResult.collectedPowerUp) {
        const p = powerResult.collectedPowerUp;
        activePowerUpRef.current = {
          type: p.type,
          expiresAt: simNow + p.durationMs,
        };
        lastPowerUpHudBucketRef.current = Math.ceil(p.durationMs / 100) * 100;
        setActivePowerUpType(p.type);
        setActivePowerUpTimeMs(p.durationMs);
        playPowerUpSound();
        addFloatingText(loon.x, loon.y - 25, `POWER UP: ${p.label}!`, p.color);
        spawnExplosion(p.x, p.y, p.color, 20, false, true);
        addUltimateMeter(15);
      }

      // Enemy contact costs the loon a hit in campaign and survival play
      if (gameState === "playing" && mode !== "sandbox") {
        const contact = resolveLoonCollision({
          targets: targetsRef.current,
          loonX: loon.x,
          loonY: loon.y,
          hitsLeft: hitsLeftRef.current,
          invulnerableUntil: invulnerableUntilRef.current,
          now: simNow,
          shielded:
            activePowerUpRef.current?.type === "pronto-pup" &&
            activePowerUpRef.current.expiresAt > simNow,
        });
        targetsRef.current = contact.targets;

        if (contact.outcome === "blocked" && contact.contact) {
          fx.haptic("tap");
          spawnExplosion(contact.contact.x, contact.contact.y, "#eab308", 16);
          addFloatingText(loon.x, loon.y - 40, "SHIELD BLOCKED!", "#facc15");
        } else if (contact.outcome === "hit") {
          hitsLeftRef.current = contact.hitsLeft;
          invulnerableUntilRef.current = contact.invulnerableUntil;
          setHitsLeft(contact.hitsLeft);
          playLoonHitSound();
          fx.shake(10);
          fx.flash("#f43f5e");
          fx.haptic(contact.hitsLeft <= 0 ? "fail" : "heavy");
          if (contact.contact) {
            spawnExplosion(contact.contact.x, contact.contact.y, "#f43f5e", 18);
          }
          if (contact.hitsLeft <= 0) {
            isFiringRef.current = false;
            if (mode === "arcade") {
              setGameState("gameover");
              recordEvent("laser_loon_complete", "project_click").catch(
                () => {}
              );
            } else {
              setGameState("act-failed");
            }
          } else {
            addFloatingText(
              loon.x,
              loon.y - 40,
              `OUCH! ${contact.hitsLeft} ${contact.hitsLeft === 1 ? "HIT" : "HITS"} LEFT`,
              "#f43f5e"
            );
          }
        }
      }

      // Render Floating Power-Ups
      powerUpsRef.current.forEach((p) => {
        ctx.save();
        ctx.translate(p.x, p.y);
        const bob = Math.sin(p.pulsePhase) * 4;

        const powerUpStamp = powerUpGlowCache.getOrCreate(
          p.color,
          44,
          44,
          (g) => {
            const glow = g.createRadialGradient(22, 22, 2, 22, 22, 22);
            glow.addColorStop(0, colorWithAlpha(p.color, 0.6));
            glow.addColorStop(1, colorWithAlpha(p.color, 0));
            g.fillStyle = glow;
            g.beginPath();
            g.arc(22, 22, 22, 0, Math.PI * 2);
            g.fill();
          }
        );
        if (powerUpStamp) {
          ctx.drawImage(powerUpStamp, -22, bob - 22, 44, 44);
        } else {
          ctx.save();
          ctx.globalAlpha = 0.35;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(0, bob, 20, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.fillStyle = "#18181b";
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, bob, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 13px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const icon = POWER_UP_CONFIGS[p.type]?.iconText || "⭐";
        ctx.fillText(icon, 0, bob);

        ctx.restore();
      });

      // 5. Update & Render Ice Blocks and Collisions
      const iceResult = updateIceBlocksAndCollisions(
        iceBlocksRef.current,
        targetsRef.current,
        dt,
        mode,
        gravity,
        width,
        height
      );
      iceBlocksRef.current = iceResult.updatedIceBlocks;
      targetsRef.current = iceResult.updatedTargets;

      // Handle ice shatter events
      iceResult.shatteredBlocks.forEach((pt) => {
        playIceShatterSound();
        spawnExplosion(pt.x, pt.y, "#38bdf8", 18, true);
        fx.shake(4);
        fx.haptic("heavy");
      });

      iceResult.frozenTargets.forEach((t) => {
        addFloatingText(t.x, t.y, "CRYO-FROZEN!", "#38bdf8");
      });
      killHandlersRef.current.showCounterHits(iceResult.hitPoints);

      if (iceResult.killedTargets.length > 0) {
        addUltimateMeter(3);
      }

      // Mortar kills score and count like laser kills.
      iceResult.killedTargets.forEach((t) => {
        spawnExplosion(t.x, t.y, "#38bdf8", 28, true);
        const pts = killHandlersRef.current.awardComboKill(t, simNow);
        addFloatingText(t.x, t.y, `SHATTERED! +${pts}`, "#38bdf8");
        killHandlersRef.current.recordCampaignKill(t);
      });

      const frozenBoss = iceResult.frozenTargets.find((t) => t.isBoss);
      if (frozenBoss && frozenBoss.hp > 0) setBossHp(frozenBoss.hp);

      // Render Active Ice Blocks
      iceBlocksRef.current.forEach((block) => {
        ctx.save();
        ctx.translate(block.x, block.y);
        ctx.rotate(block.rotation);

        const s = block.size;
        const half = s / 2;

        const sizeBucket = Math.max(8, Math.round(s / 4) * 4);
        const iceStampDim = sizeBucket * 2;
        const iceStamp = iceGlowCache.getOrCreate(
          sizeBucket,
          iceStampDim,
          iceStampDim,
          (g) => {
            const iceGlow = g.createRadialGradient(
              sizeBucket,
              sizeBucket,
              2,
              sizeBucket,
              sizeBucket,
              sizeBucket
            );
            iceGlow.addColorStop(0, "rgba(56, 189, 248, 0.7)");
            iceGlow.addColorStop(0.6, "rgba(56, 189, 248, 0.2)");
            iceGlow.addColorStop(1, "rgba(56, 189, 248, 0)");
            g.fillStyle = iceGlow;
            g.beginPath();
            g.arc(sizeBucket, sizeBucket, sizeBucket, 0, Math.PI * 2);
            g.fill();
          }
        );
        if (iceStamp) {
          ctx.drawImage(iceStamp, -s, -s, s * 2, s * 2);
        } else {
          ctx.fillStyle = "rgba(56, 189, 248, 0.28)";
          ctx.beginPath();
          ctx.arc(0, 0, s * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = "rgba(186, 230, 253, 0.85)";
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-half, -half, s, s, 4);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-half + 3, -half + 3);
        ctx.lineTo(half - 6, -half + 3);
        ctx.moveTo(-half + 3, -half + 3);
        ctx.lineTo(-half + 3, half - 6);
        ctx.stroke();

        ctx.fillStyle = "#0284c7";
        ctx.font = "bold 11px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("❄️", 0, 0);

        ctx.restore();
      });

      // Boss volleys, telegraphed by a wind-up ring, can cost the loon a hit
      if (gameState === "playing" && mode === "campaign") {
        const attack = updateBossAttack(
          targetsRef.current,
          dt,
          loon.x,
          loon.y,
          currentActNum,
          nextTargetIdRef.current,
          sessionRngRef.current
        );
        targetsRef.current = attack.targets;
        nextTargetIdRef.current = attack.nextId;
        if (attack.enteredPhaseTwo) {
          const boss = attack.targets.find((t) => t.isBoss);
          if (boss) {
            addFloatingText(boss.x, boss.y - 70, "BOSS ENRAGED!", "#f59e0b");
          }
        }
        if (attack.fired) playLaserSound("ruby-laser");
      }

      // From Act 3, and from survival's second wave, minions shoot back
      // (#1940, #2141).
      if (gameState === "playing" && mode !== "sandbox") {
        const minionFire = updateMinionFire(
          targetsRef.current,
          dt,
          loon.x,
          loon.y,
          mode === "arcade" ? wave.fireLevel : currentActNum,
          nextTargetIdRef.current,
          sessionRngRef.current
        );
        targetsRef.current = minionFire.targets;
        nextTargetIdRef.current = minionFire.nextId;
        if (minionFire.fired > 0) playLaserSound("cyan-pulse");
      }

      // 6. Update & Render Targets / Enemies / Bosses
      targetsRef.current = updateTargetsPosition(
        targetsRef.current,
        dt,
        mode,
        gravity,
        height,
        width
      );

      targetsRef.current.forEach((t) => {
        ctx.save();
        const pulse = Math.sin(t.pulsePhase) * 3;
        // Shape-coded silhouette sized to the hit radius (#1597).
        drawEnemySilhouette(ctx, t, calmMotionRef.current);

        // A boss flashes white for a moment whenever it loses HP (#1598).
        if (t.isBoss) {
          if (t.hp < lastBossHpRef.current) {
            bossHitFlashUntilRef.current = time + 90;
          }
          lastBossHpRef.current = t.hp;
          if (time < bossHitFlashUntilRef.current) {
            ctx.save();
            ctx.globalAlpha = 0.3;
            ctx.fillStyle = "#ffffff";
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(t.x, t.y, t.radius * 0.9, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 0.8;
            ctx.stroke();
            ctx.restore();
          }
        }

        // Wind-up ring before a boss volley
        if (t.isBoss && isBossTelegraphing(t, currentActNum)) {
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.arc(t.x, t.y, t.radius + 26 + pulse, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // The Starflake's shield is a solid arc the beam cannot pass (#2144);
        // the other bosses keep their decorative orbiting nodes.
        if (t.isBoss && getBossSignature(t.type) === "burst") {
          const arcR = t.radius + 16;
          const a = t.shieldAngle ?? 0;
          ctx.strokeStyle = "#e0f2fe";
          ctx.lineWidth = 6;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.arc(
            t.x,
            t.y,
            arcR,
            a - STARFLAKE_SHIELD_HALF_ARC,
            a + STARFLAKE_SHIELD_HALF_ARC
          );
          ctx.stroke();
          ctx.lineCap = "butt";
        } else if (t.isBoss && t.shieldAngle !== undefined) {
          const numNodes = 6;
          for (let i = 0; i < numNodes; i++) {
            const nodeAngle = t.shieldAngle + (i * Math.PI * 2) / numNodes;
            const nodeX = t.x + Math.cos(nodeAngle) * (t.radius + 16);
            const nodeY = t.y + Math.sin(nodeAngle) * (t.radius + 16);

            ctx.fillStyle = t.color;
            ctx.beginPath();
            ctx.arc(nodeX, nodeY, 4.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Frozen ice box overlay
        if (t.frozenTimer > 0) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(
            t.x - t.radius - 2,
            t.y - t.radius - 2,
            (t.radius + 2) * 2,
            (t.radius + 2) * 2
          );
        }

        // Mini HP ring for multi-hit targets
        if (t.maxHp > 1) {
          ctx.strokeStyle = "#10b981";
          ctx.lineWidth = t.isBoss ? 4 : 3;
          ctx.beginPath();
          const hpPct = Math.max(0, t.hp / t.maxHp);
          ctx.arc(
            t.x,
            t.y,
            t.radius + (t.isBoss ? 6 : 3),
            -Math.PI / 2,
            -Math.PI / 2 + Math.PI * 2 * hpPct
          );
          ctx.stroke();
        }

        // Enemies read by shape alone; the boss's name is on the docked
        // plate above the arena (#1598).

        ctx.restore();
      });

      // 7. Render Shockwaves (Ultimate Haunting Loon Tremolo)
      updateShockwavesInPlace(shockwavesRef.current, dt);
      shockwavesRef.current.forEach((s) => {
        ctx.save();
        ctx.strokeStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx.globalAlpha = s.alpha * 0.28;
        ctx.lineWidth = 16;
        ctx.stroke();
        ctx.globalAlpha = s.alpha;
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.restore();
      });

      // 8. Laser Aim Reticle & Active Laser Beams
      const eyeX = loon.x + 32;
      const eyeY = loon.y - 12;
      const aim = aimPosRef.current;
      const hasHotdish = activePowerUpRef.current?.type === "hotdish";

      ctx.strokeStyle =
        laserType === "ice-cannon"
          ? "rgba(56, 189, 248, 0.4)"
          : "rgba(239, 68, 68, 0.4)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(eyeX, eyeY);
      ctx.lineTo(aim.x, aim.y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = hasHotdish
        ? "#f59e0b"
        : laserType === "ice-cannon"
          ? "#38bdf8"
          : "#ef4444";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(aim.x, aim.y, 8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(aim.x - 12, aim.y);
      ctx.lineTo(aim.x + 12, aim.y);
      ctx.moveTo(aim.x, aim.y - 12);
      ctx.lineTo(aim.x, aim.y + 12);
      ctx.stroke();

      if (isFiringRef.current && laserType !== "ice-cannon") {
        ctx.save();
        if (laserType === "ruby-laser") {
          // Iconic F277 Red Eye Laser (multi-pass glow without shadowBlur)
          ctx.beginPath();
          ctx.moveTo(eyeX, eyeY);
          ctx.lineTo(aim.x, aim.y);

          ctx.strokeStyle = "#f43f5e";
          ctx.globalAlpha = 0.28;
          ctx.lineWidth = hasHotdish ? 18 : 13;
          ctx.stroke();

          ctx.strokeStyle = "#ef4444";
          ctx.globalAlpha = 1;
          ctx.lineWidth = hasHotdish ? 7 : 4.5;
          ctx.stroke();

          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          ctx.stroke();
        } else if (laserType === "cyan-pulse") {
          ctx.beginPath();
          ctx.moveTo(eyeX, eyeY);
          ctx.lineTo(aim.x, aim.y);

          ctx.strokeStyle = "#06b6d4";
          ctx.globalAlpha = 0.28;
          ctx.lineWidth = hasHotdish ? 15 : 10;
          ctx.stroke();

          ctx.strokeStyle = "#22d3ee";
          ctx.globalAlpha = 1;
          ctx.lineWidth = hasHotdish ? 6 : 3.5;
          ctx.stroke();

          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else if (laserType === "aurora-wave") {
          // Aurora Borealis Multi-spectral Wave with cached unit-length gradient
          const dx = aim.x - eyeX;
          const dy = aim.y - eyeY;
          const beamLen = Math.hypot(dx, dy);
          if (beamLen > 0.001) {
            const grad = getAuroraBeamGradient(ctx);
            ctx.translate(eyeX, eyeY);
            ctx.rotate(Math.atan2(dy, dx));
            ctx.scale(beamLen, 1);

            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(1, 0);

            ctx.strokeStyle = "#34d399";
            ctx.globalAlpha = 0.28;
            ctx.lineWidth = hasHotdish ? 20 : 16;
            ctx.stroke();

            ctx.strokeStyle = grad;
            ctx.globalAlpha = 1;
            ctx.lineWidth = hasHotdish ? 10 : 7;
            ctx.stroke();

            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // 9. Render Canadian Laser Loon (Submission F277 Spec)
      ctx.save();
      ctx.translate(loon.x, loon.y);

      // Blink after a hit; hold a steady fade when motion is reduced
      const blinkMsLeft = invulnerableUntilRef.current - simNow;
      if (blinkMsLeft > 0) {
        ctx.globalAlpha = calmMotionRef.current
          ? 0.5
          : Math.floor(blinkMsLeft / 120) % 2 === 0
            ? 0.25
            : 0.9;
      }

      // Invulnerability shield bubble (Pronto Pup power-up)
      if (activePowerUpRef.current?.type === "pronto-pup") {
        ctx.save();
        ctx.beginPath();
        ctx.arc(10, 0, 52, 0, Math.PI * 2);
        ctx.strokeStyle = "#facc15";
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 11;
        ctx.stroke();
        ctx.strokeStyle = "#eab308";
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }

      const eyeGlowColor =
        laserType === "ruby-laser"
          ? "#ef4444"
          : laserType === "ice-cannon"
            ? "#38bdf8"
            : "#22d3ee";
      const recoil =
        lastFireTimeRef.current > 0
          ? clamp(1 - (time - lastFireTimeRef.current) / 110, 0, 1)
          : 0;
      // The loon, eye at (30, -10) where the laser leaves (#1597).
      drawLoon(ctx, eyeGlowColor, {
        timeMs: time,
        isFiring: isFiringRef.current && laserType !== "ice-cannon",
        recoil,
        reducedMotion: calmMotionRef.current,
      });

      ctx.restore();

      // 10. Update & Draw Pooled Particles (zero per-frame array allocations)
      const dtSec = deltaMs / 1000;
      particleEmitterRef.current.update(dtSec);
      particleEmitterRef.current.render(ctx, (renderCtx, p) => {
        const radius = p.size * 0.5;
        const alpha = Math.max(0, p.alpha);
        const shape =
          p.shape === "crystal" || p.shape === "star" ? p.shape : "circle";
        const radiusBucket = Math.max(1, Math.round(radius));
        const glowPad = shape === "crystal" ? 8 : 5;
        const stampHalf = radiusBucket + glowPad;
        const stampDim = stampHalf * 2;
        const stamp = particleGlowCache.getOrCreate(
          [shape, p.color, radiusBucket],
          stampDim,
          stampDim,
          (g) => {
            const grad = g.createRadialGradient(
              stampHalf,
              stampHalf,
              Math.max(1, radiusBucket * 0.3),
              stampHalf,
              stampHalf,
              stampHalf
            );
            grad.addColorStop(0, colorWithAlpha(p.color, 0.7));
            grad.addColorStop(0.55, colorWithAlpha(p.color, 0.25));
            grad.addColorStop(1, colorWithAlpha(p.color, 0));
            g.fillStyle = grad;
            g.fillRect(0, 0, stampDim, stampDim);

            g.save();
            g.translate(stampHalf, stampHalf);
            g.fillStyle = p.color;
            if (shape === "crystal") {
              g.fillRect(
                -radiusBucket,
                -radiusBucket,
                radiusBucket * 2,
                radiusBucket * 2
              );
            } else if (shape === "star") {
              drawStarPath(g, radiusBucket, 5, 0.45);
              g.fill();
            } else {
              g.beginPath();
              g.arc(0, 0, radiusBucket, 0, Math.PI * 2);
              g.fill();
            }
            g.restore();
          },
          2
        );

        renderCtx.save();
        renderCtx.globalAlpha = alpha;
        if (stamp) {
          const drawHalf = stampHalf * (radius / radiusBucket);
          const drawDim = drawHalf * 2;
          if (shape === "crystal" || shape === "star") {
            renderCtx.translate(p.x, p.y);
            renderCtx.rotate(p.rotation);
            renderCtx.drawImage(stamp, -drawHalf, -drawHalf, drawDim, drawDim);
          } else {
            renderCtx.drawImage(
              stamp,
              p.x - drawHalf,
              p.y - drawHalf,
              drawDim,
              drawDim
            );
          }
        } else {
          renderCtx.fillStyle = p.color;
          renderCtx.globalAlpha = alpha * 0.32;
          renderCtx.beginPath();
          renderCtx.arc(p.x, p.y, radius + glowPad * 0.5, 0, Math.PI * 2);
          renderCtx.fill();

          renderCtx.globalAlpha = alpha;
          if (shape === "crystal") {
            renderCtx.translate(p.x, p.y);
            renderCtx.rotate(p.rotation);
            renderCtx.fillRect(-radius, -radius, radius * 2, radius * 2);
          } else if (shape === "star") {
            renderCtx.translate(p.x, p.y);
            renderCtx.rotate(p.rotation);
            drawStarPath(renderCtx, radius, 5, 0.45);
            renderCtx.fill();
          } else {
            renderCtx.beginPath();
            renderCtx.arc(p.x, p.y, radius, 0, Math.PI * 2);
            renderCtx.fill();
          }
        }
        renderCtx.restore();
      });

      // 11. Update & Draw Pooled Floating Texts (zero per-frame array allocations)
      floatingTextPoolRef.current.update(dtSec);
      floatingTextPoolRef.current.render(ctx, (renderCtx, f) => {
        renderCtx.save();
        renderCtx.globalAlpha = Math.max(0, f.alpha);
        renderCtx.font = gameFont(f.fontSize, "bold");
        renderCtx.textAlign = "center";
        renderCtx.lineJoin = "round";
        renderCtx.lineWidth = 3;
        renderCtx.strokeStyle = "rgba(9, 9, 11, 0.78)";
        renderCtx.strokeText(f.text, f.x, f.y);
        renderCtx.fillStyle = f.color;
        renderCtx.fillText(f.text, f.x, f.y);
        renderCtx.restore();
      });

      ctx.restore();
    },
    {
      isActive: isMounted && !isHalted && !isContextLost,
      maxDeltaMs: 32,
    }
  );

  // Pointer / Mouse / Touch Controls
  const updatePointerAim = (clientX: number, clientY: number) => {
    const { x: mouseX, y: mouseY } = toGameCoordinates(clientX, clientY);

    keyboardAimRef.current = false;
    aimPosRef.current = { x: mouseX, y: mouseY };

    // A finger steers the loon on a touch cabinet, so it counts as flying.
    if (touch || isDraggingLoonRef.current) tutorialSignal(TUTORIAL.move);
    if (isDraggingLoonRef.current) {
      loonPosRef.current.x = mouseX;
      loonPosRef.current.y = mouseY;
      loonPosRef.current.targetX = mouseX;
      loonPosRef.current.targetY = mouseY;
    } else {
      loonPosRef.current.targetY = clamp(mouseY, LOON_MIN_Y, LOON_MAX_Y);
    }
  };

  const lastPointerTimeRef = useRef(0);
  // Touch cabinet: a finger or the Pencil on the arena only aims and steers.
  // Fire is its own key in the dock, so lifting the aiming finger never lets
  // go of a held Fire, and a tap to aim never shoots (#2081). A mouse or a
  // trackpad on the iPad still clicks to shoot, as on desktop.
  const aimPointersRef = useRef<Set<number>>(new Set());
  const lastTouchPointerTimeRef = useRef(0);
  const isAimOnly = (e: React.PointerEvent<HTMLCanvasElement>) =>
    touch && e.pointerType !== "mouse";
  // iOS follows a tap with compatibility mouse events for the same tap.
  const isCompatMouse = () =>
    touch && Date.now() - lastTouchPointerTimeRef.current < 800;

  const handleCanvasPointerDown = (
    e: React.PointerEvent<HTMLCanvasElement>
  ) => {
    lastPointerTimeRef.current = Date.now();
    const aimOnly = isAimOnly(e);
    if (aimOnly) {
      aimPointersRef.current.add(e.pointerId);
      lastTouchPointerTimeRef.current = Date.now();
    }
    if (!canvasRef.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignored for test environments without setPointerCapture mock
    }
    containerRef.current?.focus({ preventScroll: true });

    updatePointerAim(e.clientX, e.clientY);

    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = DEFAULT_CANVAS_WIDTH / (rect.width || 1);
    const scaleY = DEFAULT_CANVAS_HEIGHT / (rect.height || 1);
    const mouseX = (e.clientX - rect.left) * scaleX;
    const mouseY = (e.clientY - rect.top) * scaleY;

    const distToLoon = Math.hypot(
      mouseX - loonPosRef.current.x,
      mouseY - loonPosRef.current.y
    );
    if (mode === "sandbox" && distToLoon < 45) {
      isDraggingLoonRef.current = true;
    } else if (!aimOnly) {
      isFiringRef.current = true;
      fireWeapon();
    }
  };

  const handleCanvasPointerMove = (
    e: React.PointerEvent<HTMLCanvasElement>
  ) => {
    updatePointerAim(e.clientX, e.clientY);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignored
      }
    }
    if (isAimOnly(e)) {
      aimPointersRef.current.delete(e.pointerId);
      lastTouchPointerTimeRef.current = Date.now();
    } else {
      isFiringRef.current = false;
    }
    isDraggingLoonRef.current = false;
  };

  const handleCanvasPointerCancel = (
    e: React.PointerEvent<HTMLCanvasElement>
  ) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignored
      }
    }
    if (isAimOnly(e)) {
      aimPointersRef.current.delete(e.pointerId);
    } else {
      isFiringRef.current = false;
    }
    isDraggingLoonRef.current = false;
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (Date.now() - lastPointerTimeRef.current < 100 || isCompatMouse())
      return;
    updatePointerAim(e.clientX, e.clientY);
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (Date.now() - lastPointerTimeRef.current < 100 || isCompatMouse())
      return;
    if (!canvasRef.current) return;
    containerRef.current?.focus({ preventScroll: true });

    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = DEFAULT_CANVAS_WIDTH / (rect.width || 1);
    const scaleY = DEFAULT_CANVAS_HEIGHT / (rect.height || 1);
    const mouseX = (e.clientX - rect.left) * scaleX;
    const mouseY = (e.clientY - rect.top) * scaleY;

    const distToLoon = Math.hypot(
      mouseX - loonPosRef.current.x,
      mouseY - loonPosRef.current.y
    );
    if (mode === "sandbox" && distToLoon < 45) {
      isDraggingLoonRef.current = true;
    } else {
      isFiringRef.current = true;
      fireWeapon();
    }
  };

  const handleCanvasMouseUp = () => {
    if (Date.now() - lastPointerTimeRef.current < 100 || isCompatMouse())
      return;
    isFiringRef.current = false;
    isDraggingLoonRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (Date.now() - lastPointerTimeRef.current < 100) return;
    if (e.touches.length > 0) {
      updatePointerAim(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (Date.now() - lastPointerTimeRef.current < 100) return;
    if (e.touches.length > 0) {
      updatePointerAim(e.touches[0].clientX, e.touches[0].clientY);
      // The touch cabinet aims here; its Fire key shoots (#2081).
      if (!touch) {
        isFiringRef.current = true;
        fireWeapon();
      }
    }
  };

  const handleTouchEnd = () => {
    if (Date.now() - lastPointerTimeRef.current < 100) return;
    if (!touch) isFiringRef.current = false;
    isDraggingLoonRef.current = false;
  };

  const chooseMode = (next: LaserMode) => {
    setMode(next);
    if (next === "sandbox") setGameState("playing");
    else resetGame();
  };

  // The tutorial (#2972) flies in the Sandbox, where nothing hurts the loon
  // and the Tremolo is always full, and returns to the player's mode after.
  const modeBeforeTutorialRef = useRef<LaserMode | null>(null);
  useEffect(() => {
    const before = modeBeforeTutorialRef.current;
    if (tutorial.active === (before !== null)) return;
    resetGame();
    if (tutorial.active) {
      modeBeforeTutorialRef.current = mode;
      loonPosRef.current = { x: 120, y: 180, targetX: 120, targetY: 180 };
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setShowMenu(false);
      setMode("sandbox");
      setGameState("playing");
    } else {
      modeBeforeTutorialRef.current = null;
      setMode(before ?? "campaign");
      if (before === "sandbox") setGameState("playing");
    }
  }, [tutorial.active, mode, resetGame]);

  // Unified keyboard and touch action handler (#3445).
  const handleAction = useCallback(
    (input: ActionInput<LaserLoonActionName>) => {
      if (input.action === "fire" && input.phase === "up") {
        isFiringRef.current = false;
        return;
      }
      if (input.phase !== "down") return;
      if (showMenu || showMuseum || isManualOpen) return;

      if (input.action === "pause") {
        if (gameState === "playing" || isPaused) {
          togglePause();
        }
        return;
      }

      if (isPaused) {
        // Escape is left to the pause dialog's focus trap, which already
        // resumes on it; toggling here too would re-pause at once.
        if (input.action === "fire" && input.source === "keyboard") {
          togglePause();
        }
        return;
      }

      switch (input.action) {
        case "fire": {
          // The dock's Fire key: with a finger on the arena the beam goes where
          // that finger aims; with none it takes the same aim assist as Space.
          if (input.source === "touch") {
            if (gameState !== "playing" && mode !== "sandbox") return;
            if (aimPointersRef.current.size === 0) {
              keyboardAimRef.current = true;
            }
            isFiringRef.current = true;
            fireWeapon();
            return;
          }
          if (
            gameState === "idle" ||
            gameState === "gameover" ||
            gameState === "campaign-victory"
          ) {
            startGame();
          } else if (gameState === "act-failed") {
            retryAct();
          } else if (gameState === "act-intro") {
            startAct(currentActNum);
          } else if (gameState === "act-victory") {
            advanceToNextAct();
          } else {
            keyboardAimRef.current = true;
            isFiringRef.current = true;
            fireWeapon();
          }
          return;
        }
        case "tremolo":
          fireUltimateTremolo();
          return;
        case "museum":
          setShowMuseum(true);
          return;
        case "move-up": {
          tutorialSignal(TUTORIAL.move);
          const nextY = Math.max(LOON_MIN_Y, loonPosRef.current.targetY - 25);
          loonPosRef.current.targetY = nextY;
          announce(
            `Loon moved up. Horizontal position: ${Math.round(loonPosRef.current.targetX)}, vertical position: ${Math.round(nextY)}`,
            "polite"
          );
          return;
        }
        case "move-down": {
          tutorialSignal(TUTORIAL.move);
          const nextY = Math.min(LOON_MAX_Y, loonPosRef.current.targetY + 25);
          loonPosRef.current.targetY = nextY;
          announce(
            `Loon moved down. Horizontal position: ${Math.round(loonPosRef.current.targetX)}, vertical position: ${Math.round(nextY)}`,
            "polite"
          );
          return;
        }
        case "move-left": {
          tutorialSignal(TUTORIAL.move);
          const nextX = Math.max(LOON_MIN_X, loonPosRef.current.targetX - 25);
          loonPosRef.current.targetX = nextX;
          announce(
            `Loon moved left. Horizontal position: ${Math.round(nextX)}, vertical position: ${Math.round(loonPosRef.current.targetY)}`,
            "polite"
          );
          return;
        }
        case "move-right": {
          tutorialSignal(TUTORIAL.move);
          const nextX = Math.min(LOON_MAX_X, loonPosRef.current.targetX + 25);
          loonPosRef.current.targetX = nextX;
          announce(
            `Loon moved right. Horizontal position: ${Math.round(nextX)}, vertical position: ${Math.round(loonPosRef.current.targetY)}`,
            "polite"
          );
          return;
        }
        case "optic-1":
          selectLaserType("ruby-laser");
          return;
        case "optic-2":
          selectLaserType("cyan-pulse");
          return;
        case "optic-3":
          selectLaserType("aurora-wave");
          return;
        case "optic-4":
          selectLaserType("ice-cannon");
          return;
        case "optic-cycle":
          selectLaserType(nextLaserType(laserTypeRef.current));
          return;
        case "escape-pause":
          if (gameState === "playing") {
            setIsPaused(true);
          }
          return;
      }
    },
    [
      advanceToNextAct,
      announce,
      currentActNum,
      fireUltimateTremolo,
      fireWeapon,
      gameState,
      isManualOpen,
      isPaused,
      mode,
      retryAct,
      selectLaserType,
      showMenu,
      showMuseum,
      startAct,
      startGame,
      togglePause,
      tutorialSignal,
    ]
  );

  // Disabled while the touch menu sheet, Flag Museum, or Field Manual is open
  // so their own focus traps handle Escape cleanly without double-toggling
  // pause or triggering gameplay hotkeys behind the modal.
  useActionInput(LASER_LOON_ACTIONS, handleAction, {
    scopeRef: containerRef,
    enabled: !showMenu && !showMuseum && !isManualOpen,
  });

  return {
    isMounted,
    actBests,
    runStars,
    mode,
    laserType,
    gameState,
    currentActNum,
    actKills,
    runKills,
    hitsLeft,
    bossActive,
    bossHp,
    bossMaxHp,
    bossName,
    score,
    effectiveHighScore,
    combo,
    maxCombo,
    runStartBest,
    actResult,
    multiplier,
    survivalSecs,
    ultimateMeter,
    activePowerUpType,
    activePowerUpTimeMs,
    isFocused,
    setIsFocused,
    screenShakeEnabled,
    setScreenShakeEnabled,
    fxStageRef,
    fxFlashRef,
    soundEnabled,
    setSoundEnabled,
    gravity,
    setGravity,
    showMuseum,
    setShowMuseum,
    selectedFlagIndex,
    setSelectedFlagIndex,
    isPaused,
    setIsPaused,
    isHalted,
    setIsManualOpen,
    showMenu,
    setShowMenu,
    touch,
    keyTag,
    survivalWave,
    announce,
    togglePause,
    museumTrapRef,
    containerRef,
    canvasRef,
    isFullscreen,
    toggleFullscreen,
    selectLaserType,
    loonPosRef,
    aimPosRef,
    isFiringRef,
    currentAct,
    launchIceBlock,
    spawnTarget,
    triggerBossEncounter,
    fireUltimateTremolo,
    startAct,
    retryAct,
    advanceToNextAct,
    startGame,
    resetGame,
    fireWeapon,
    handleCanvasPointerDown,
    handleCanvasPointerMove,
    handleCanvasPointerUp,
    handleCanvasPointerCancel,
    handleCanvasMouseMove,
    handleCanvasMouseDown,
    handleCanvasMouseUp,
    handleTouchMove,
    handleTouchStart,
    handleTouchEnd,
    chooseMode,
    handleAction,
    seed,
    getRngState,
    restoreRngState,
    getStep,
    restoreStep,
  };
}
