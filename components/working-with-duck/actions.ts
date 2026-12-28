import { clamp } from "@/lib/game-utils";
import {
  activeCodeBurst,
  BATHTUB_SCENE_GEOMETRY,
  careForDuck,
  duckCareNeed,
  paceRub,
  putDuckToBed,
  scrubBathtub,
  type DuckCareNeed,
  BACK_DOOR_BOUNDS,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  enterBathtub,
  enterDogPark,
  exitBathtub,
  exitDogPark,
  getBathtubPhase,
  jumpParkHurdle,
  rinseBathtub,
  steerParkDuck,
  tapParkWhistle,
  throwParkBall,
  type BathtubPhase,
  type InventoryItem,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck/engine";
import type { useDuckService } from "@/hooks/useDuckService";
import type { DuckCommand } from "@/components/working-with-duck/touch-bridge";

/**
 * Result of dispatching a semantic Working With Duck command (#3431).
 *
 * `applied` means the command ran. `started` means the command only started
 * the cabinet's waiting Sprint 1 clock and did not run, so callers must not
 * announce the command's own effect. `blocked` means nothing changed.
 */
export interface DuckActionResult {
  readonly status: "applied" | "started" | "blocked";
  readonly reason?: string;
  readonly announcement?: string;
}

/** Scene-aware copy and semantic intent for the primary Space action. */
interface DuckSpaceActionCopy {
  readonly label: string;
  readonly shortLabel: string;
  readonly intent: "work" | "throw" | "jump" | "leave" | "scrub" | "rinse";
}

type DuckCommandService = ReturnType<typeof useDuckService>;

interface DuckCommandExecutionContext {
  readonly getState: () => WorkingWithDuckState;
  readonly applyTransition: (
    updater: (state: WorkingWithDuckState) => WorkingWithDuckState
  ) => WorkingWithDuckState;
  readonly duckService: DuckCommandService;
  readonly toggleManualPause: () => void;
  readonly startSprint: () => void;
  readonly skipTitleScreen: boolean;
  readonly onToyUsed?: () => void;
  readonly announce?: (message: string) => void;
}

/** Spoken when a control starts the cabinet's waiting Sprint 1 clock. */
const SPRINT_STARTED_ANNOUNCEMENT = "Sprint started.";

const TOY_BY_COMMAND = {
  "toy-1": "tennis-ball",
  "toy-2": "kong",
  "toy-3": "squeaky-toy",
} as const satisfies Record<string, InventoryItem>;

const TOY_LABEL: Record<
  (typeof TOY_BY_COMMAND)[keyof typeof TOY_BY_COMMAND],
  string
> = {
  "tennis-ball": "tennis ball",
  kong: "Kong",
  "squeaky-toy": "squeaky toy",
};

const TRICK_BY_COMMAND = {
  "trick-sit": "SIT",
  "trick-high-five": "HIGH_FIVE",
  "trick-drop-it": "DROP_IT",
  "trick-spin": "SPIN",
} as const;

/**
 * Resolves the scene-aware label and semantic intent for the `space` action
 * so keyboard, desktop, mobile, and touch dock surfaces stay in sync (#3431).
 */
export function resolveDuckSpaceLabel(state: {
  inDogPark: boolean;
  inBathtub: boolean;
  parkAiming: boolean;
  /** The fetch is over, so Space heads back to the office. */
  parkDone?: boolean;
  bathPhase?: BathtubPhase;
}): DuckSpaceActionCopy {
  if (state.inDogPark) {
    if (state.parkAiming) {
      return {
        label: "Throw Ball",
        shortLabel: "Throw",
        intent: "throw",
      };
    }
    if (state.parkDone) {
      return {
        label: "Return to Office",
        shortLabel: "Go back",
        intent: "leave",
      };
    }
    return {
      label: "Jump Hurdle",
      shortLabel: "Jump",
      intent: "jump",
    };
  }
  if (state.inBathtub) {
    if (state.bathPhase === "clean") {
      return { label: "Finish Bath", shortLabel: "Finish", intent: "leave" };
    }
    if (state.bathPhase === "rinse") {
      return { label: "Rinse Spray", shortLabel: "Rinse", intent: "rinse" };
    }
    return { label: "Scrub Duck", shortLabel: "Scrub", intent: "scrub" };
  }
  return {
    label: "Focus Work Sprint",
    shortLabel: "Work Sprint",
    intent: "work",
  };
}

/** Ticks a finished fetch stays up before Space leaves the park. */
const PARK_RESULT_TICKS = 30;

/** Whether the park trip is over and Space can take Duck home. */
export function isParkTripOver(state: WorkingWithDuckState): boolean {
  const { status, timer } = state.parkState;
  return (
    state.inDogPark &&
    (status === "success" || status === "muddy") &&
    timer >= PARK_RESULT_TICKS
  );
}

/**
 * Whether a transition did what was asked. The engine answers an action that
 * cannot work with a hint over Duck, which changes the state without doing
 * the action, so callers must not announce it as done.
 */
export function didDuckAct(
  before: WorkingWithDuckState,
  after: WorkingWithDuckState
): boolean {
  if (after === before) return false;
  return (Object.keys(after) as (keyof WorkingWithDuckState)[]).some(
    (key) =>
      key !== "floatingAlerts" &&
      key !== "nextAlertId" &&
      after[key] !== before[key]
  );
}

/** The spoken version of a hint: its words, without the leading emoji. */
function hintText(
  before: WorkingWithDuckState,
  after: WorkingWithDuckState
): string | null {
  if (after.floatingAlerts.length <= before.floatingAlerts.length) return null;
  const text = after.floatingAlerts.at(-1)?.text;
  return text ? text.replace(/^[^A-Za-z']+/, "") : null;
}

/** What each kind of care is called on its button and when announced. */
export const DUCK_CARE_COPY: Record<
  DuckCareNeed,
  { readonly label: string; readonly done: string }
> = {
  belly: { label: "Rub belly", done: "Rubbed Duck's belly." },
  mop: { label: "Mop up", done: "Mopping the puddle." },
  water: { label: "Refill water", done: "Refilled the water bowl." },
  food: { label: "Refill food", done: "Refilled the food bowl." },
};

/**
 * Uses the selected hotbar item at a point on the office floor: the canvas
 * click path, and the preset-target path when an already-selected toy is
 * triggered again.
 */
export function applySelectedItemAt(
  { dispatchCommand, interactHazard }: DuckCommandService,
  state: WorkingWithDuckState,
  x: number,
  y: number
): WorkingWithDuckState {
  if (state.selectedItem === "squeaky-toy") {
    const res = interactHazard({
      state,
      action: "distract_with_squeaky",
      x,
      y,
    });
    return res.success ? res.data.state : state;
  }
  if (state.selectedItem === "kong") {
    const res = interactHazard({
      state,
      action: "distract_with_kong",
      x,
      y,
    });
    return res.success ? res.data.state : state;
  }
  if (state.selectedItem === "tennis-ball") {
    const res = dispatchCommand({
      type: "throw_ball",
      state,
      targetX: x,
      targetY: y,
    });
    return res.success ? res.data.state : state;
  }
  if (state.selectedItem === "treat") {
    const res = dispatchCommand({ type: "treat", state });
    return res.success ? res.data.state : state;
  }
  return state;
}

/**
 * Claims the package waiting at the back door (#2259). Anything else leaves
 * the state unchanged so a click and a key press can never both pay.
 */
export function claimPackageDelivery(
  state: WorkingWithDuckState
): WorkingWithDuckState {
  if (state.activeSurpriseEvent?.type !== "amazon-delivery") return state;
  return {
    ...state,
    activeSurpriseEvent: null,
    totalScore: state.totalScore + 150,
    comboStreak: state.comboStreak + 1,
    soundCueQueue: [...state.soundCueQueue, "combo-fanfare"],
    floatingAlerts: [
      ...state.floatingAlerts,
      {
        id: state.nextAlertId,
        x: BACK_DOOR_BOUNDS.x,
        y: BACK_DOOR_BOUNDS.y + 30,
        text: "📦 Package Retrieved! (+150 pts)",
        color: "#f59e0b",
        alpha: 1,
        vy: -1.2,
      },
    ],
  };
}

/**
 * Where a toy used without a canvas pointer lands: the ball goes across the
 * room, other toys just past Duck toward the middle of the floor.
 */
function keyboardToyTarget(state: WorkingWithDuckState): {
  x: number;
  y: number;
} {
  const { x, y } = state.duck;
  if (state.selectedItem === "tennis-ball") {
    return {
      x: CANVAS_WIDTH - x,
      y: clamp(CANVAS_HEIGHT - y, 60, CANVAS_HEIGHT - 60),
    };
  }
  const towardCenter = x < CANVAS_WIDTH / 2 ? 80 : -80;
  return { x: clamp(x + towardCenter, 40, CANVAS_WIDTH - 40), y };
}

/**
 * Executes a semantic Working With Duck command across keyboard, gamepad,
 * touch dock, desktop, mobile, and accessible controls (#3431).
 */
export function executeDuckCommand(
  command: DuckCommand,
  ctx: DuckCommandExecutionContext
): DuckActionResult {
  const state = ctx.getState();

  // Runs a transition and reports whether it took. A hint is spoken too, so
  // a player who cannot see it over Duck still learns why nothing happened.
  const attempt = (
    updater: (state: WorkingWithDuckState) => WorkingWithDuckState,
    fallbackReason: string,
    announcement?: string
  ): DuckActionResult => {
    const before = ctx.getState();
    const after = ctx.applyTransition(updater);
    if (!didDuckAct(before, after)) {
      const hint = hintText(before, after);
      if (hint) ctx.announce?.(hint);
      return { status: "blocked", reason: hint ?? fallbackReason };
    }
    if (!announcement) return { status: "applied" };
    ctx.announce?.(announcement);
    return { status: "applied", announcement };
  };

  if (command === "pause") {
    if (state.status === "running" || state.status === "paused") {
      ctx.toggleManualPause();
      return { status: "applied" };
    }
    return {
      status: "blocked",
      reason: "Pause is only available during an active sprint.",
    };
  }

  if (command === "auto-pause") {
    if (state.status === "running") {
      ctx.toggleManualPause();
      return { status: "applied" };
    }
    return {
      status: "blocked",
      reason: "Auto-pause only applies while the sprint is running.",
    };
  }

  if (state.status === "paused") {
    return {
      status: "blocked",
      reason: "Sprint is paused.",
    };
  }

  // The cabinet's Sprint 1 waits for the player (#2160): the first control
  // starts the clock instead of running the command, so it reports `started`
  // and announces the start rather than the command's effect.
  if (
    ctx.skipTitleScreen &&
    state.status === "idle" &&
    state.mode === "campaign" &&
    state.currentLevel === 1
  ) {
    ctx.startSprint();
    const announcement = SPRINT_STARTED_ANNOUNCEMENT;
    ctx.announce?.(announcement);
    return { status: "started", announcement };
  }

  if (command === "toy-1" || command === "toy-2" || command === "toy-3") {
    if (state.inDogPark || state.inBathtub) {
      return {
        status: "blocked",
        reason: "Toys can only be used in the office.",
      };
    }
    const item = TOY_BY_COMMAND[command];
    if (state.selectedItem === item) {
      const result = attempt(
        (current) => {
          const { x, y } = keyboardToyTarget(current);
          return applySelectedItemAt(ctx.duckService, current, x, y);
        },
        `Cannot use the ${TOY_LABEL[item]} right now.`,
        `Used the ${TOY_LABEL[item]} near Duck.`
      );
      if (result.status === "applied") ctx.onToyUsed?.();
      return result;
    }
    ctx.applyTransition((current) => ({ ...current, selectedItem: item }));
    return { status: "applied" };
  }

  if (command === "treat") {
    if (state.inDogPark || state.inBathtub) {
      return {
        status: "blocked",
        reason: "Treats are for the office.",
      };
    }
    return attempt((current) => {
      const res = ctx.duckService.dispatchCommand({
        type: "treat",
        state: current,
      });
      return res.success ? res.data.state : current;
    }, "Cannot give a treat right now.");
  }

  if (command === "care") {
    const need = duckCareNeed(state);
    if (!need) {
      return { status: "blocked", reason: "Nothing needs doing right now." };
    }
    return attempt(
      (current) => careForDuck(current),
      "Cannot do that right now.",
      // A rub takes many strokes, so only its first is spoken.
      need === "belly" && state.bellyRubProgress > 0
        ? undefined
        : DUCK_CARE_COPY[need].done
    );
  }

  if (command === "nap") {
    return attempt(
      putDuckToBed,
      "Duck cannot nap right now.",
      "Duck settled down for a nap."
    );
  }

  if (
    command === "trick-sit" ||
    command === "trick-high-five" ||
    command === "trick-drop-it" ||
    command === "trick-spin"
  ) {
    if (state.inDogPark || state.inBathtub) {
      return {
        status: "blocked",
        reason: "Tricks can only be performed in the office.",
      };
    }
    const trick = TRICK_BY_COMMAND[command];
    return attempt((current) => {
      const res = ctx.duckService.dispatchCommand({
        type: "trick",
        state: current,
        trick,
      });
      return res.success ? res.data.state : current;
    }, "Cannot perform that trick right now.");
  }

  if (command === "package") {
    if (state.inDogPark || state.inBathtub) {
      return {
        status: "blocked",
        reason: "Packages can only be collected in the office.",
      };
    }
    if (state.activeSurpriseEvent?.type !== "amazon-delivery") {
      return {
        status: "blocked",
        reason: "No package is waiting at the back door.",
      };
    }
    const before = ctx.getState();
    const after = ctx.applyTransition(claimPackageDelivery);
    if (after === before) {
      return {
        status: "blocked",
        reason: "No package is waiting at the back door.",
      };
    }
    const announcement = "Package retrieved. Plus 150 points.";
    ctx.announce?.(announcement);
    return { status: "applied", announcement };
  }

  if (command === "steer-up") {
    if (!state.inDogPark) {
      return {
        status: "blocked",
        reason: "Steering is only available in the dog park.",
      };
    }
    const before = ctx.getState();
    const after = ctx.applyTransition((current) =>
      steerParkDuck(
        current,
        (current.parkState.steerY ?? current.parkState.duckY) - 45
      )
    );
    if (after === before) {
      return {
        status: "blocked",
        reason: "Duck can only be steered while retrieving in the dog park.",
      };
    }
    return { status: "applied" };
  }

  if (command === "steer-down") {
    if (!state.inDogPark) {
      return {
        status: "blocked",
        reason: "Steering is only available in the dog park.",
      };
    }
    const before = ctx.getState();
    const after = ctx.applyTransition((current) =>
      steerParkDuck(
        current,
        (current.parkState.steerY ?? current.parkState.duckY) + 45
      )
    );
    if (after === before) {
      return {
        status: "blocked",
        reason: "Duck can only be steered while retrieving in the dog park.",
      };
    }
    return { status: "applied" };
  }

  if (command === "space") {
    if (state.inDogPark) {
      if (state.parkState.status === "aim") {
        const before = ctx.getState();
        const after = ctx.applyTransition((current) =>
          throwParkBall(current, 11, 0)
        );
        if (after === before) {
          return {
            status: "blocked",
            reason: "Cannot throw the ball right now.",
          };
        }
        return { status: "applied" };
      }
      if (isParkTripOver(state)) return executeDuckCommand("exit-park", ctx);
      const before = ctx.getState();
      const after = ctx.applyTransition((current) => jumpParkHurdle(current));
      if (after === before) {
        return {
          status: "blocked",
          reason: "Cannot jump right now.",
        };
      }
      return { status: "applied" };
    }
    if (state.inBathtub) {
      const phase = getBathtubPhase(state.bathtubState);
      if (phase === "clean") return executeDuckCommand("exit-bath", ctx);
      if (phase === "rinse") return executeDuckCommand("bath-rinse", ctx);
      return attempt(
        (current) =>
          paceRub(current, (s) =>
            scrubBathtub(
              s,
              BATHTUB_SCENE_GEOMETRY.duck.x,
              BATHTUB_SCENE_GEOMETRY.duck.y
            )
          ),
        "Cannot scrub Duck right now."
      );
    }
    return attempt(
      (current) => activeCodeBurst(current),
      "Work Sprint is only available while running in the office."
    );
  }

  if (command === "enter-park") {
    if (state.inDogPark || state.inBathtub) {
      return {
        status: "blocked",
        reason: "Dog Park can only be entered from the office.",
      };
    }
    const after = ctx.applyTransition((current) => enterDogPark(current));
    if (!after.inDogPark) {
      return {
        status: "blocked",
        reason: "Dog Park is on cooldown.",
      };
    }
    return { status: "applied" };
  }

  if (command === "exit-park") {
    if (!state.inDogPark) {
      return {
        status: "blocked",
        reason: "Duck is not in the dog park.",
      };
    }
    const before = ctx.getState();
    const after = ctx.applyTransition((current) =>
      exitDogPark(current, current.parkState.status === "success")
    );
    if (after === before) {
      return {
        status: "blocked",
        reason: "Cannot leave the dog park right now.",
      };
    }
    return { status: "applied" };
  }

  if (command === "park-whistle") {
    if (!state.inDogPark) {
      return {
        status: "blocked",
        reason: "Whistle is only available in the dog park.",
      };
    }
    const before = ctx.getState();
    const after = ctx.applyTransition((current) => tapParkWhistle(current));
    if (after === before) {
      return {
        status: "blocked",
        reason: "Cannot blow the whistle right now.",
      };
    }
    return { status: "applied" };
  }

  if (command === "enter-bath") {
    if (state.inBathtub || state.inDogPark) {
      return {
        status: "blocked",
        reason: "Bathtub can only be entered from the office.",
      };
    }
    return attempt(
      (current) => enterBathtub(current),
      "Cannot enter the bathtub right now."
    );
  }

  if (command === "bath-rinse") {
    if (!state.inBathtub) {
      return {
        status: "blocked",
        reason: "Rinse is only available in the bathtub.",
      };
    }
    if (getBathtubPhase(state.bathtubState) !== "rinse") {
      return {
        status: "blocked",
        reason: "Scrub Duck to full lather before rinsing.",
      };
    }
    const before = ctx.getState();
    const after = ctx.applyTransition((current) => rinseBathtub(current));
    if (after === before) {
      return {
        status: "blocked",
        reason: "Cannot rinse Duck right now.",
      };
    }
    return { status: "applied" };
  }

  if (command === "exit-bath") {
    if (!state.inBathtub) {
      return {
        status: "blocked",
        reason: "Duck is not in the bathtub.",
      };
    }
    const before = ctx.getState();
    const after = ctx.applyTransition((current) => exitBathtub(current));
    if (after === before) {
      return {
        status: "blocked",
        reason: "Cannot finish the bath right now.",
      };
    }
    return { status: "applied" };
  }

  return {
    status: "blocked",
    reason: "Unknown command.",
  };
}
