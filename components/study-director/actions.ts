import {
  actionKeyCodes,
  codeForKeyEvent,
  controlsFromActions,
  defineActions,
  type CabinetControl,
} from "@/lib/arcade";
import type { Facing } from "@/lib/study-director-world";

/**
 * Study Director action map (#3446, ADR 0062). Declares both the walkable
 * office (`world` / `world-edc`) and classic desk (`desk`) keyboard bindings
 * so `PlayCabinet` controls and both session hooks read from one source of
 * truth.
 */
export const STUDY_DIRECTOR_ACTIONS = defineActions(
  {
    walk: {
      kind: "axis2d",
      keys: {
        up: ["KeyW", "ArrowUp"],
        down: ["KeyS", "ArrowDown"],
        left: ["KeyA", "ArrowLeft"],
        right: ["KeyD", "ArrowRight"],
      },
      keyLabel: "W A S D or ↑ ← ↓ →",
      label: "Walk",
      context: "world",
      repeat: true,
      preventDefault: true,
      group: "walk",
    },
    use: {
      kind: "press",
      keys: ["KeyE"],
      keyLabel: "E",
      label: "Use what you face, or talk",
      context: "world",
      preventDefault: true,
      group: "use",
    },
    "query-queue": {
      kind: "press",
      keys: ["KeyE"],
      keyLabel: "E at the EDC",
      label: "Work the query queue",
      context: "world-edc",
      preventDefault: true,
      group: "query-queue",
    },
    ask: {
      kind: "press",
      keys: ["KeyF"],
      keyLabel: "F",
      label: "Ask yourself how you are",
      context: "world",
      preventDefault: true,
      yieldsToCabinet: true,
      group: "ask",
    },
    "world-dismiss": {
      kind: "press",
      keys: ["Escape"],
      label: "Dismiss the last outcome",
      context: "world",
      preventDefault: true,
      yieldsToCabinet: true,
    },
    "option-1": {
      kind: "press",
      keys: ["Digit1", "Numpad1"],
      label: "Choose option 1",
      context: "desk",
      preventDefault: true,
      group: "desk-options",
    },
    "option-2": {
      kind: "press",
      keys: ["Digit2", "Numpad2"],
      label: "Choose option 2",
      context: "desk",
      preventDefault: true,
      group: "desk-options",
    },
    "option-3": {
      kind: "press",
      keys: ["Digit3", "Numpad3"],
      label: "Choose option 3",
      context: "desk",
      preventDefault: true,
      group: "desk-options",
    },
    "option-4": {
      kind: "press",
      keys: ["Digit4", "Numpad4"],
      label: "Choose option 4",
      context: "desk",
      preventDefault: true,
      group: "desk-options",
    },
    "option-5": {
      kind: "press",
      keys: ["Digit5", "Numpad5"],
      label: "Choose option 5",
      context: "desk",
      preventDefault: true,
      group: "desk-options",
    },
    "end-day": {
      kind: "press",
      keys: ["KeyE"],
      keyLabel: "Classic desk: E",
      label: "End the day",
      context: "desk",
      preventDefault: true,
      group: "desk-end-day",
    },
    "toggle-document": {
      kind: "press",
      keys: ["KeyD"],
      label: "Toggle documenting the decision",
      context: "desk",
      preventDefault: true,
    },
    "inbox-next": {
      kind: "press",
      keys: ["KeyJ", "ArrowDown"],
      label: "Next message",
      context: "desk",
      preventDefault: true,
    },
    "inbox-prev": {
      kind: "press",
      keys: ["KeyK", "ArrowUp"],
      label: "Previous message",
      context: "desk",
      preventDefault: true,
    },
    "skip-quiet-days": {
      kind: "press",
      keys: ["KeyN"],
      label: "Skip to the next message",
      context: "desk",
      preventDefault: true,
    },
    shortcuts: {
      kind: "press",
      keys: ["Slash"],
      keyLabel: "?",
      label: "Keyboard shortcuts",
      context: "desk",
      preventDefault: true,
    },
    "desk-dismiss": {
      kind: "press",
      keys: ["Escape"],
      label: "Dismiss the last outcome",
      context: "desk",
      preventDefault: true,
      yieldsToCabinet: true,
    },
  },
  {
    groups: {
      "desk-options": {
        keyLabel: "Classic desk: 1 - 5",
        label: "Choose an option",
      },
    },
  }
);

/**
 * PlayCabinet control rows generated from {@link STUDY_DIRECTOR_ACTIONS}.
 */
export const STUDY_DIRECTOR_CONTROLS: readonly CabinetControl[] =
  controlsFromActions(STUDY_DIRECTOR_ACTIONS);

type StudyDirectorDeskResolution =
  | { readonly action: "shortcuts" }
  | { readonly action: "desk-dismiss" }
  | { readonly action: "end-day" }
  | { readonly action: "skip-quiet-days" }
  | { readonly action: "toggle-document" }
  | { readonly action: "inbox-next"; readonly step: 1 }
  | { readonly action: "inbox-prev"; readonly step: -1 }
  | {
      readonly action:
        "option-1" | "option-2" | "option-3" | "option-4" | "option-5";
      readonly optionIndex: number;
    };

type StudyDirectorWorldResolution =
  | { readonly action: "walk"; readonly direction: Facing }
  | { readonly action: "use" }
  | { readonly action: "ask" }
  | { readonly action: "world-dismiss" };

const SHORTCUT_CODES = new Set(
  actionKeyCodes(STUDY_DIRECTOR_ACTIONS.actions.shortcuts)
);

const LETTER_CODE_RE = /^Key([A-Z])$/;

function letterForCode(code: string): string | null {
  const match = LETTER_CODE_RE.exec(code);
  return match ? match[1].toLowerCase() : null;
}

function letterForKeyEvent(
  event: Pick<KeyboardEvent, "code" | "key">
): string | null {
  if (event.key) {
    return /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : null;
  }
  return event.code ? letterForCode(event.code) : null;
}

const DESK_LETTER_MAP: ReadonlyMap<string, StudyDirectorDeskResolution> =
  (() => {
    const map = new Map<string, StudyDirectorDeskResolution>();
    const register = (
      name:
        | "end-day"
        | "skip-quiet-days"
        | "toggle-document"
        | "inbox-next"
        | "inbox-prev",
      resolution: StudyDirectorDeskResolution
    ) => {
      for (const code of actionKeyCodes(STUDY_DIRECTOR_ACTIONS.actions[name])) {
        const letter = letterForCode(code);
        if (letter) map.set(letter, resolution);
      }
    };
    register("end-day", { action: "end-day" });
    register("skip-quiet-days", { action: "skip-quiet-days" });
    register("toggle-document", { action: "toggle-document" });
    register("inbox-next", { action: "inbox-next", step: 1 });
    register("inbox-prev", { action: "inbox-prev", step: -1 });
    return map;
  })();

const DESK_OPTION_CODE_MAP: ReadonlyMap<string, StudyDirectorDeskResolution> =
  (() => {
    const map = new Map<string, StudyDirectorDeskResolution>();
    const register = (
      name: "option-1" | "option-2" | "option-3" | "option-4" | "option-5",
      optionIndex: number
    ) => {
      for (const code of actionKeyCodes(STUDY_DIRECTOR_ACTIONS.actions[name])) {
        map.set(code, { action: name, optionIndex });
      }
    };
    register("option-1", 0);
    register("option-2", 1);
    register("option-3", 2);
    register("option-4", 3);
    register("option-5", 4);
    return map;
  })();

const DESK_CODE_MAP: ReadonlyMap<string, StudyDirectorDeskResolution> = (() => {
  const map = new Map<string, StudyDirectorDeskResolution>();
  const register = (
    name: "desk-dismiss" | "inbox-next" | "inbox-prev",
    resolution: StudyDirectorDeskResolution
  ) => {
    for (const code of actionKeyCodes(STUDY_DIRECTOR_ACTIONS.actions[name])) {
      if (!letterForCode(code)) {
        map.set(code, resolution);
      }
    }
  };
  register("desk-dismiss", { action: "desk-dismiss" });
  register("inbox-next", { action: "inbox-next", step: 1 });
  register("inbox-prev", { action: "inbox-prev", step: -1 });
  return map;
})();

const WALK_CODE_TO_DIRECTION: ReadonlyMap<string, Facing> = (() => {
  const map = new Map<string, Facing>();
  const walkDef = STUDY_DIRECTOR_ACTIONS.actions.walk;
  if (walkDef.kind === "axis2d") {
    const directions: readonly Facing[] = ["up", "down", "left", "right"];
    for (const dir of directions) {
      for (const code of walkDef.keys[dir]) {
        map.set(code, dir);
      }
    }
  }
  return map;
})();

const WORLD_LETTER_MAP: ReadonlyMap<string, StudyDirectorWorldResolution> =
  (() => {
    const map = new Map<string, StudyDirectorWorldResolution>();
    const register = (
      name: "use" | "ask",
      resolution: StudyDirectorWorldResolution
    ) => {
      for (const code of actionKeyCodes(STUDY_DIRECTOR_ACTIONS.actions[name])) {
        const letter = letterForCode(code);
        if (letter) map.set(letter, resolution);
      }
    };
    register("use", { action: "use" });
    register("ask", { action: "ask" });
    return map;
  })();

const WORLD_CODE_MAP: ReadonlyMap<string, StudyDirectorWorldResolution> =
  (() => {
    const map = new Map<string, StudyDirectorWorldResolution>();
    for (const code of actionKeyCodes(
      STUDY_DIRECTOR_ACTIONS.actions["world-dismiss"]
    )) {
      map.set(code, { action: "world-dismiss" });
    }
    return map;
  })();

/**
 * Resolves a classic desk keyboard event through {@link STUDY_DIRECTOR_ACTIONS}.
 * Named letter shortcuts (`E`, `D`, `J`, `K`, `N`) match the typed letter so
 * non-QWERTY layouts keep their labels; option digits (`1`–`5`), arrows,
 * `Escape`, and Shift+`Slash` match by physical key code (with `codeForKeyEvent`
 * fallback for synthetic events), ignoring shifted symbols such as `!`.
 */
export function resolveStudyDirectorDeskEvent(
  event: Pick<KeyboardEvent, "code" | "key" | "shiftKey">
): StudyDirectorDeskResolution | null {
  const code = codeForKeyEvent(event);
  if (
    event.key === "?" ||
    (!event.key && SHORTCUT_CODES.has(code) && event.shiftKey)
  ) {
    return { action: "shortcuts" };
  }
  const letter = letterForKeyEvent(event);
  if (letter) {
    const byLetter = DESK_LETTER_MAP.get(letter);
    if (byLetter) return byLetter;
  }
  const option = DESK_OPTION_CODE_MAP.get(code);
  if (option) {
    if (event.shiftKey && !/^[1-5]$/.test(event.key)) {
      return null;
    }
    return option;
  }
  return DESK_CODE_MAP.get(code) ?? null;
}

/**
 * Resolves a walkable office keyboard event through {@link STUDY_DIRECTOR_ACTIONS}.
 * Named letter actions (`E` use, `F` ask) match the typed letter so non-QWERTY
 * layouts keep their labels, while walking (`WASD`/Arrows) and `Escape` match
 * by physical key position (with `codeForKeyEvent` fallback for synthetic events).
 */
export function resolveStudyDirectorWorldEvent(
  event: Pick<KeyboardEvent, "code" | "key">
): StudyDirectorWorldResolution | null {
  const letter = letterForKeyEvent(event);
  if (letter) {
    const byLetter = WORLD_LETTER_MAP.get(letter);
    if (byLetter) return byLetter;
  }
  const code = codeForKeyEvent(event);
  const direction = WALK_CODE_TO_DIRECTION.get(code);
  if (direction) {
    return { action: "walk", direction };
  }
  return WORLD_CODE_MAP.get(code) ?? null;
}
