import { clamp } from "@/lib/game-utils";
import {
  activeCodeBurst,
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
  type InventoryItem,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck-engine";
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
  readonly intent: "work" | "throw" | "jump" | "none";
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
}): DuckSpaceActionCopy {
  if (state.inDogPark) {
    if (state.parkAiming) {
      return {
        label: "Throw Ball",
        shortLabel: "Throw",
        intent: "throw",
      };
    }
    return {
      label: "Jump Hurdle",
      shortLabel: "Jump",
      intent: "jump",
    };
  }
  if (state.inBathtub) {
    return {
      label: "Work Sprint",
      shortLabel: "Work Sprint",
      intent: "none",
    };
  }
  return {
    label: "Focus Work Sprint",
    shortLabel: "Work Sprint",
    intent: "work",
  };
}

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
      const before = ctx.getState();
      const after = ctx.applyTransition((current) => {
        const { x, y } = keyboardToyTarget(current);
        return applySelectedItemAt(ctx.duckService, current, x, y);
      });
      if (after === before) {
        return {
          status: "blocked",
          reason: `Cannot use the ${TOY_LABEL[item]} right now.`,
        };
      }
      ctx.onToyUsed?.();
      const announcement = `Used the ${TOY_LABEL[item]} near Duck.`;
      ctx.announce?.(announcement);
      return { status: "applied", announcement };
    }
    ctx.applyTransition((current) => ({ ...current, selectedItem: item }));
    return { status: "applied" };
  }

  if (command === "treat") {
    const before = ctx.getState();
    const after = ctx.applyTransition((current) => {
      const res = ctx.duckService.dispatchCommand({
        type: "treat",
        state: current,
      });
      return res.success ? res.data.state : current;
    });
    if (after === before) {
      return {
        status: "blocked",
        reason: "Cannot give a treat right now.",
      };
    }
    return { status: "applied" };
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
    const before = ctx.getState();
    const after = ctx.applyTransition((current) => {
      const res = ctx.duckService.dispatchCommand({
        type: "trick",
        state: current,
        trick,
      });
      return res.success ? res.data.state : current;
    });
    if (after === before) {
      return {
        status: "blocked",
        reason: "Cannot perform that trick right now.",
      };
    }
    return { status: "applied" };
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
      steerParkDuck(current, current.parkState.duckY - 25)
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
      steerParkDuck(current, current.parkState.duckY + 25)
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
      return {
        status: "blocked",
        reason: "Work Sprint is not available in the bathtub.",
      };
    }
    const before = ctx.getState();
    const after = ctx.applyTransition((current) => activeCodeBurst(current));
    if (after === before) {
      return {
        status: "blocked",
        reason: "Work Sprint is only available while running in the office.",
      };
    }
    return { status: "applied" };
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
    const before = ctx.getState();
    const after = ctx.applyTransition((current) => enterBathtub(current));
    if (after === before) {
      return {
        status: "blocked",
        reason: "Cannot enter the bathtub right now.",
      };
    }
    return { status: "applied" };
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
