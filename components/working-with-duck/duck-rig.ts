/**
 * Pure, stateless animation rig for Working With Duck across the Office,
 * Dog Park, and Bathtub scenes.
 *
 * All per-instance animation state lives in caller-owned plain objects
 * (`DuckAnimState`, `OfficeFloorEffectsState`, `BathAnimState`, bundled in
 * `DuckSceneRig`) so multiple Duck instances can render independently with
 * zero module-level mutable state.
 *
 * Cosmetic floor effects (zoomies dust puffs and muddy paw prints) use their
 * own seeded `createRng` stream from `lib/arcade/rng.ts`, completely separate
 * from gameplay `session.rng`.
 */
import { createRng, type RngSeed, type SessionRng } from "@/lib/arcade/rng";
import { clamp } from "@/lib/game-utils";
import type {
  BathtubPhase,
  DuckBehaviorState,
  DuckTrick,
} from "@/lib/working-with-duck-engine";

type DuckPose =
  "stand" | "run" | "sit" | "beg" | "sniff" | "nap" | "flop" | "dragged";

/** Per-instance animation state for one rendered Duck. */
export interface DuckAnimState {
  lastPose: DuckPose | null;
  poseChangedAt: number;
  facing: 1 | -1;
  /** Tick until which a bark-triggered mouth animation remains active. */
  barkUntilTick: number;
}

export function createDuckAnimState(): DuckAnimState {
  return {
    lastPose: null,
    poseChangedAt: 0,
    facing: 1,
    barkUntilTick: -1,
  };
}

interface LegOffset {
  /** Horizontal paw swing offset in logical pixels. */
  lean: number;
  /** Upward paw lift offset in logical pixels (>= 0). */
  lift: number;
}

export interface StrideRig {
  farBack: LegOffset;
  farFront: LegOffset;
  nearBack: LegOffset;
  nearFront: LegOffset;
  /** Vertical torso bob in logical pixels (<= 0 when lifting). */
  bob: number;
  /** Ear flap rotation offset in radians. */
  earFlap: number;
}

interface DuckFrameRig {
  pose: DuckPose;
  facing: 1 | -1;
  flip: number;
  sx: number;
  sy: number;
  wag: number;
  stride: StrideRig;
  hiccupJoltY: number;
  isBlinking: boolean;
  /** 0 when mouth is closed, 0..1 when barking. */
  barkOpen: number;
  /** 0 when not chewing, 0..1 jaw chomp amount. */
  chewOpen: number;
  /** Extra head pitch offset from chewing or barking. */
  headNod: number;
  /** Ground contact shadow scale multiplier (0.45..1) driven by jumpHeight. */
  shadowScale: number;
  /** Ground contact shadow opacity (0.1..0.3) driven by jumpHeight. */
  shadowAlpha: number;
}

interface FloorDustPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
}

interface MuddyPawPrint {
  x: number;
  y: number;
  angle: number;
  alpha: number;
}

export interface OfficeFloorEffectsState {
  rng: SessionRng;
  dustPuffs: FloorDustPuff[];
  pawPrints: MuddyPawPrint[];
  lastTick: number;
  lastPawX: number;
  lastPawY: number;
}

interface BathAnimState {
  lastScrubCount: number;
  scrubWiggleUntilTick: number;
  wasClean: boolean;
  shakeStartTick: number | null;
}

interface BathDripSample {
  x: number;
  y: number;
  alpha: number;
  stretch: number;
  splashProgress: number;
}

export interface BathRig {
  drips: BathDripSample[];
  wiggleAngle: number;
  wiggleX: number;
  shakeAngle: number;
  shakeX: number;
  /** 0 when not shaking off, 0..1 intensity during rinse shake-off cycle. */
  shakeSpray: number;
  shakeElapsed: number;
}

/** Caller-owned animation rig bundle for all three Working With Duck scenes. */
export interface DuckSceneRig {
  officeDuck: DuckAnimState;
  parkDuck: DuckAnimState;
  floorEffects: OfficeFloorEffectsState;
  bathAnim: BathAnimState;
}

const ZERO_LEG: LegOffset = { lean: 0, lift: 0 };
const IDLE_BLINK_PERIOD = 180;
const IDLE_BLINK_DURATION = 6;
const BARK_BURST_TICKS = 18;
const MAX_DUST_PUFFS = 24;
const MAX_PAW_PRINTS = 20;
const PAW_PRINT_SPACING = 18;
const BATH_DRIP_PERIOD = 42;
const BATH_SCRUB_WIGGLE_TICKS = 18;
const BATH_SHAKE_DURATION = 36;

export function createOfficeFloorEffectsState(
  seed: RngSeed = "duck-office-cosmetic-fx"
): OfficeFloorEffectsState {
  return {
    rng: createRng(seed),
    dustPuffs: [],
    pawPrints: [],
    lastTick: -1,
    lastPawX: Number.NaN,
    lastPawY: Number.NaN,
  };
}

export function createBathAnimState(): BathAnimState {
  return {
    lastScrubCount: 0,
    scrubWiggleUntilTick: -1,
    wasClean: false,
    shakeStartTick: null,
  };
}

export function createDuckSceneRig(
  seed: RngSeed = "duck-office-cosmetic-fx"
): DuckSceneRig {
  return {
    officeDuck: createDuckAnimState(),
    parkDuck: createDuckAnimState(),
    floorEffects: createOfficeFloorEffectsState(seed),
    bathAnim: createBathAnimState(),
  };
}

/** Maps engine behaviour state and active trick to a rendering pose. */
export function poseFor(
  state: DuckBehaviorState,
  trick: DuckTrick | null
): DuckPose {
  if (state === "DRAGGED") return "dragged";
  if (state === "THE_FLOP") return "flop";
  if (state === "NAP_TIME") return "nap";
  if (state === "PERFORMING_TRICK" || trick) {
    if (trick === "HIGH_FIVE") return "beg";
    if (trick === "SPIN") return "stand";
    return "sit";
  }
  if (state === "ZOOMIES" || state === "FETCHING_BALL") return "run";
  if (
    state === "SNIFFING_POTTY" ||
    state === "SNEAKY_CHEW" ||
    state === "DRINKING_WATER" ||
    state === "EATING_KIBBLE"
  ) {
    return "sniff";
  }
  return "stand";
}

/** Deterministic periodic blink for idle/awake states; suppressed in calm mode. */
export function isIdleBlinking(ticks: number, calm: boolean): boolean {
  if (calm) return false;
  const phase =
    ((Math.floor(ticks) % IDLE_BLINK_PERIOD) + IDLE_BLINK_PERIOD) %
    IDLE_BLINK_PERIOD;
  return phase >= IDLE_BLINK_PERIOD - IDLE_BLINK_DURATION;
}

function legFromPhase(phase: number, ampX: number, liftY: number): LegOffset {
  return {
    lean: Math.sin(phase) * ampX,
    lift: Math.max(0, -Math.cos(phase)) * liftY,
  };
}

/**
 * Computes a continuous 4-leg sinusoidal stride cycle for walking and running.
 * Under reduced motion (`calm`), stride bob, ear flap, and leg motion are
 * suppressed so poses remain steady and readable.
 */
export function computeStrideRig(
  pose: DuckPose,
  state: DuckBehaviorState,
  ticks: number,
  calm: boolean,
  speed?: number
): StrideRig {
  if (calm) {
    return {
      farBack: ZERO_LEG,
      farFront: ZERO_LEG,
      nearBack: ZERO_LEG,
      nearFront: ZERO_LEG,
      bob: 0,
      earFlap: 0,
    };
  }

  if (pose === "run") {
    const phase = ticks * 0.42;
    return {
      farBack: legFromPhase(phase + Math.PI * 0.85, 9.5, 3.2),
      farFront: legFromPhase(phase + Math.PI * 0.15, 9.5, 3.2),
      nearBack: legFromPhase(phase + Math.PI * 1.15, 9.5, 3.2),
      nearFront: legFromPhase(phase + Math.PI * 1.85, 9.5, 3.2),
      bob: -Math.abs(Math.sin(phase)) * 3,
      earFlap: -0.5 + Math.sin(ticks * 0.4) * 0.15,
    };
  }

  const isMovingState = state === "IDLE_ROAM" || state === "SNIFFING_POTTY";
  const hasVelocity = speed !== undefined ? speed > 0.05 : isMovingState;
  const walking = (pose === "stand" || pose === "sniff") && hasVelocity;

  if (walking) {
    const phase = ticks * 0.22;
    return {
      farBack: legFromPhase(phase + Math.PI * 0.15, 5.5, 1.8),
      farFront: legFromPhase(phase + Math.PI, 5.5, 1.8),
      nearBack: legFromPhase(phase + Math.PI * 1.15, 5.5, 1.8),
      nearFront: legFromPhase(phase, 5.5, 1.8),
      bob: -Math.abs(Math.sin(phase)) * 1.2,
      earFlap: Math.sin(phase) * 0.05,
    };
  }

  return {
    farBack: ZERO_LEG,
    farFront: ZERO_LEG,
    nearBack: ZERO_LEG,
    nearFront: ZERO_LEG,
    bob: 0,
    earFlap: 0,
  };
}

/**
 * Updates per-instance `animState` and derives all frame parameters for
 * `drawDuck`, including reduced-motion tail suppression, jump shadow scaling,
 * stride cycle, bark/chew jaw motion, hiccup jolt, and idle blink.
 */
export function computeDuckFrame(
  duck: {
    angle: number;
    state: DuckBehaviorState;
    vx?: number;
    vy?: number;
    tailWagAngle?: number;
  },
  options: {
    ticks: number;
    trick?: DuckTrick | null;
    trickProgress?: number;
    jumpHeight?: number;
    isBarking?: boolean;
    isHiccuping?: boolean;
  },
  animState: DuckAnimState,
  calm: boolean
): DuckFrameRig {
  const ticks = options.ticks;
  const trick = options.trick ?? null;
  const pose = poseFor(duck.state, trick);

  if (pose !== animState.lastPose) {
    animState.lastPose = pose;
    animState.poseChangedAt = ticks;
  }

  const cos = Math.cos(duck.angle);
  if (cos > 0.2) animState.facing = 1;
  else if (cos < -0.2) animState.facing = -1;

  if (options.isBarking) {
    animState.barkUntilTick = Math.max(
      animState.barkUntilTick,
      ticks + BARK_BURST_TICKS
    );
  } else if (ticks < animState.barkUntilTick - BARK_BURST_TICKS) {
    // Handle sprint reset where ticks rewind.
    animState.barkUntilTick = -1;
  }

  // Squash on a pose change, easing back over a fifth of a second.
  let sx = 1;
  let sy = 1;
  const since = ticks - animState.poseChangedAt;
  if (!calm && since >= 0 && since < 12) {
    const t = since / 12;
    const amount = Math.sin(t * Math.PI) * (1 - t) * 0.16;
    sx = 1 + amount;
    sy = 1 - amount;
  }

  const hiccuping = Boolean(options.isHiccuping);
  let hiccupJoltY = 0;
  if (hiccuping && !calm) {
    const pulse = Math.abs(Math.sin(ticks * 0.65));
    hiccupJoltY = -(3.5 + pulse * 3);
    sx *= 0.96;
    sy *= 1.06;
  }

  let flip: number = animState.facing;
  if (trick === "SPIN" && !calm) {
    const p = options.trickProgress ?? 0;
    flip = animState.facing * Math.cos(p * Math.PI * 4);
    if (Math.abs(flip) < 0.15) flip = flip < 0 ? -0.15 : 0.15;
  }

  // Always check `calm` before applying engine-populated `tailWagAngle`.
  const wag = calm ? 0 : (duck.tailWagAngle ?? Math.sin(ticks * 0.3) * 0.4);

  const speed =
    duck.vx !== undefined && duck.vy !== undefined
      ? Math.hypot(duck.vx, duck.vy)
      : undefined;
  const stride = computeStrideRig(pose, duck.state, ticks, calm, speed);

  const barkingNow =
    Boolean(options.isBarking) || ticks <= animState.barkUntilTick;
  const barkOpen = barkingNow
    ? calm
      ? 0.75
      : 0.45 + Math.abs(Math.sin(ticks * 0.6)) * 0.55
    : 0;

  const chewingNow =
    duck.state === "SNEAKY_CHEW" || duck.state === "EATING_KIBBLE";
  const chewOpen =
    chewingNow && !barkingNow
      ? calm
        ? 0.45
        : (Math.sin(ticks * 0.45) * 0.5 + 0.5) * 0.9 + 0.1
      : 0;

  const headNod = calm
    ? 0
    : barkOpen > 0
      ? -barkOpen * 0.14
      : chewOpen > 0
        ? Math.sin(ticks * 0.45) * 0.06
        : 0;

  const jumpHeight = Math.max(
    0,
    Number.isFinite(options.jumpHeight) ? (options.jumpHeight as number) : 0
  );
  const shadowScale = clamp(1 - jumpHeight / 120, 0.45, 1);
  const shadowAlpha = clamp(0.3 * (1 - jumpHeight / 160), 0.1, 0.3);

  return {
    pose,
    facing: animState.facing,
    flip,
    sx,
    sy,
    wag,
    stride,
    hiccupJoltY,
    isBlinking: isIdleBlinking(ticks, calm),
    barkOpen,
    chewOpen,
    headNod,
    shadowScale,
    shadowAlpha,
  };
}

/**
 * Advances the cosmetic office floor effects (zoomies dust puffs and fading
 * muddy paw prints) using the isolated cosmetic `createRng` stream.
 */
export function stepOfficeFloorEffects(
  effects: OfficeFloorEffectsState,
  duck: { x: number; y: number; angle: number; state: DuckBehaviorState },
  options: { ticks: number; isMuddy: boolean; calm: boolean }
): void {
  const { ticks, isMuddy, calm } = options;

  if (calm) {
    effects.dustPuffs.length = 0;
  }

  if (ticks === effects.lastTick) return;
  if (ticks < effects.lastTick) {
    effects.dustPuffs.length = 0;
    effects.pawPrints.length = 0;
    effects.lastPawX = Number.NaN;
    effects.lastPawY = Number.NaN;
  }
  effects.lastTick = ticks;

  // Decay active dust puffs.
  if (!calm && effects.dustPuffs.length > 0) {
    let write = 0;
    for (let i = 0; i < effects.dustPuffs.length; i++) {
      const puff = effects.dustPuffs[i];
      puff.x += puff.vx;
      puff.y += puff.vy;
      puff.radius += 0.25;
      puff.alpha -= 0.045;
      if (puff.alpha > 0.02) {
        effects.dustPuffs[write++] = puff;
      }
    }
    effects.dustPuffs.length = write;
  }

  // Decay active muddy paw prints.
  if (effects.pawPrints.length > 0) {
    let write = 0;
    for (let i = 0; i < effects.pawPrints.length; i++) {
      const print = effects.pawPrints[i];
      print.alpha -= 0.008;
      if (print.alpha > 0.02) {
        effects.pawPrints[write++] = print;
      }
    }
    effects.pawPrints.length = write;
  }

  // Spawn zoomies dust puffs behind Duck's feet when motion is allowed.
  if (
    !calm &&
    duck.state === "ZOOMIES" &&
    ticks % 3 === 0 &&
    effects.dustPuffs.length < MAX_DUST_PUFFS
  ) {
    const backX = -Math.cos(duck.angle);
    const backY = -Math.sin(duck.angle);
    effects.dustPuffs.push({
      x: duck.x + backX * 16 + effects.rng.range(-5, 5),
      y: duck.y + 18 + backY * 4 + effects.rng.range(-3, 3),
      vx: backX * effects.rng.range(0.4, 1.1) + effects.rng.range(-0.25, 0.25),
      vy: effects.rng.range(-0.45, -0.1),
      radius: effects.rng.range(4, 7.5),
      alpha: effects.rng.range(0.35, 0.6),
    });
  }

  // Spawn fading muddy paw prints as a muddy Duck moves across the floor.
  if (isMuddy && duck.state !== "DRAGGED" && duck.state !== "NAP_TIME") {
    const movedEnough =
      Number.isNaN(effects.lastPawX) ||
      Math.hypot(duck.x - effects.lastPawX, duck.y - effects.lastPawY) >=
        PAW_PRINT_SPACING;
    if (movedEnough) {
      if (effects.pawPrints.length >= MAX_PAW_PRINTS) {
        effects.pawPrints.shift();
      }
      effects.pawPrints.push({
        x: duck.x + effects.rng.range(-4, 4),
        y: duck.y + 20 + effects.rng.range(-2, 2),
        angle: duck.angle,
        alpha: 0.65,
      });
      effects.lastPawX = duck.x;
      effects.lastPawY = duck.y;
    }
  }
}

const BATH_DRIP_EMITTERS: ReadonlyArray<readonly [number, number, number]> = [
  [-24, 10, 0],
  [24, 10, 14],
  [0, 0, 27],
];

/**
 * Computes bathtub water drips, scrub wiggle, and rinse-completion shake-off.
 * Under reduced motion (`calm`), drips stay static and wiggle/shake are zeroed.
 */
export function computeBathRig(
  params: {
    ticks: number;
    calm: boolean;
    phase: BathtubPhase;
    lather: number;
    clean: boolean;
    scrubCount: number;
  },
  bathAnim: BathAnimState
): BathRig {
  const { ticks, calm, phase, lather, clean, scrubCount } = params;

  // Detect new scrub strokes for tactile wiggle bursts.
  if (scrubCount > bathAnim.lastScrubCount) {
    bathAnim.scrubWiggleUntilTick = ticks + BATH_SCRUB_WIGGLE_TICKS;
    bathAnim.lastScrubCount = scrubCount;
  } else if (scrubCount < bathAnim.lastScrubCount) {
    // Bath reset for a new wash.
    bathAnim.lastScrubCount = scrubCount;
    bathAnim.scrubWiggleUntilTick = -1;
  }

  // Detect transition to clean to start the rinse shake-off cycle.
  if (clean && !bathAnim.wasClean) {
    bathAnim.shakeStartTick = ticks;
  } else if (!clean) {
    bathAnim.shakeStartTick = null;
  }
  bathAnim.wasClean = clean;

  const drips: BathDripSample[] = BATH_DRIP_EMITTERS.map(
    ([originX, originY, offset]) => {
      if (calm) {
        return {
          x: originX,
          y: originY,
          alpha: 0.9,
          stretch: 1,
          splashProgress: 0,
        };
      }
      const cycle =
        (((ticks + offset) % BATH_DRIP_PERIOD) + BATH_DRIP_PERIOD) %
        BATH_DRIP_PERIOD;
      const progress = cycle / BATH_DRIP_PERIOD;
      const fall = progress * progress * 34;
      const fadeOut = progress > 0.78 ? 1 - (progress - 0.78) / 0.22 : 1;
      const splashProgress = progress > 0.82 ? (progress - 0.82) / 0.18 : 0;
      return {
        x: originX,
        y: originY + fall,
        alpha: clamp(0.9 * fadeOut, 0, 0.9),
        stretch: 1 + progress * 0.35,
        splashProgress,
      };
    }
  );

  if (calm) {
    return {
      drips,
      wiggleAngle: 0,
      wiggleX: 0,
      shakeAngle: 0,
      shakeX: 0,
      shakeSpray: 0,
      shakeElapsed: 0,
    };
  }

  // Scrub wiggle while lathering.
  const scrubBurstRemaining = Math.max(
    0,
    bathAnim.scrubWiggleUntilTick - ticks
  );
  const activelyLathering =
    (phase === "scrub" && lather > 0 && !clean) || scrubBurstRemaining > 0;
  const burstBoost =
    scrubBurstRemaining > 0
      ? 1 + (scrubBurstRemaining / BATH_SCRUB_WIGGLE_TICKS) * 0.6
      : 1;
  const wiggleWave = activelyLathering ? Math.sin(ticks * 0.55) : 0;
  const wiggleAngle = wiggleWave * 0.045 * burstBoost;
  const wiggleX = wiggleWave * 1.6 * burstBoost;

  // Shake-off cycle on rinse completion.
  let shakeAngle = 0;
  let shakeX = 0;
  let shakeSpray = 0;
  let shakeElapsed = 0;
  if (clean && bathAnim.shakeStartTick !== null) {
    const elapsed = ticks - bathAnim.shakeStartTick;
    if (elapsed >= 0 && elapsed < BATH_SHAKE_DURATION) {
      shakeElapsed = elapsed;
      const decay = 1 - elapsed / BATH_SHAKE_DURATION;
      const wave = Math.sin(elapsed * 1.35);
      shakeAngle = wave * 0.16 * decay;
      shakeX = wave * 4.5 * decay;
      shakeSpray = decay;
    }
  }

  return {
    drips,
    wiggleAngle,
    wiggleX,
    shakeAngle,
    shakeX,
    shakeSpray,
    shakeElapsed,
  };
}
