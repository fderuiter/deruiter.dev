import { defineActions, type ActionName } from "@/lib/arcade";

/** Gamepad buttons in the standard mapping. */
const PAD = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  select: 8,
  start: 9,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const;

/** The left stick pushed up or down, read as a button. */
const STICK_UP = { index: 1, direction: -1 } as const;
const STICK_DOWN = { index: 1, direction: 1 } as const;
const STICK_LEFT = { index: 0, direction: -1 } as const;
const STICK_RIGHT = { index: 0, direction: 1 } as const;

/**
 * Everything the player can do in Working With Duck (#2356, #3431). The
 * keyboard, the gamepad, the touch dock and the visible scene controls all
 * perform these actions, and the cabinet's control list and the field
 * manual's control table are generated from them.
 *
 * Keys are physical positions (`KeyboardEvent.code`). Three scene contexts
 * separate conflicting bindings: in the `park` the up and down keys (and W)
 * steer Duck, in the `office` the arrows carry him and W asks for a high
 * five, and in the `bath` office-only carry and trick bindings stay
 * isolated. Holding Space, a steer key or an arrow repeats it; the toys,
 * treats, tricks, the package and pause act once per press.
 */
export const DUCK_ACTIONS = defineActions(
  {
    "toy-1": {
      kind: "press",
      keys: ["Digit1", "Numpad1"],
      label: "Tennis ball",
      gamepad: { buttons: [PAD.y] },
      gamepadLabel: "Y",
      group: "toys",
    },
    "toy-2": {
      kind: "press",
      keys: ["Digit2", "Numpad2"],
      label: "Kong",
      gamepad: { buttons: [PAD.rt] },
      gamepadLabel: "RT",
      group: "toys",
    },
    "toy-3": {
      kind: "press",
      keys: ["Digit3", "Numpad3"],
      label: "Squeaky toy",
      group: "toys",
    },
    treat: {
      kind: "press",
      keys: ["Digit4", "Numpad4"],
      label: "Treat",
      gamepad: { buttons: [PAD.b] },
      gamepadLabel: "B",
      group: "toys",
    },
    "trick-sit": {
      kind: "press",
      keys: ["KeyQ"],
      label: "Sit",
      gamepad: { buttons: [PAD.lt] },
      gamepadLabel: "LT",
      group: "tricks",
    },
    "trick-high-five": {
      kind: "press",
      keys: ["KeyW"],
      label: "High Five",
      context: "office",
      group: "tricks",
    },
    "trick-drop-it": {
      kind: "press",
      keys: ["KeyE"],
      label: "Drop It",
      gamepad: { buttons: [PAD.x] },
      gamepadLabel: "X",
      group: "tricks",
    },
    "trick-spin": {
      kind: "press",
      keys: ["KeyR"],
      label: "Spin",
      group: "tricks",
    },
    space: {
      kind: "press",
      keys: ["Space"],
      label: "Work Sprint",
      repeat: true,
      preventDefault: true,
      gamepad: { buttons: [PAD.a] },
      gamepadLabel: "A",
      group: "work",
    },
    "steer-up": {
      kind: "press",
      keys: ["ArrowUp", "KeyW"],
      keyLabel: "W / ↑",
      label: "Steer up",
      context: "park",
      repeat: true,
      preventDefault: true,
      gamepad: { buttons: [PAD.up], axes: [STICK_UP] },
      gamepadLabel: "D-pad ↑",
      group: "steer",
    },
    "steer-down": {
      kind: "press",
      keys: ["ArrowDown"],
      label: "Steer down",
      context: "park",
      repeat: true,
      preventDefault: true,
      gamepad: { buttons: [PAD.down], axes: [STICK_DOWN] },
      gamepadLabel: "D-pad ↓",
      group: "steer",
    },
    care: {
      kind: "press",
      keys: ["KeyC"],
      label: "Take care",
      context: "office",
      repeat: true,
      gamepad: { buttons: [PAD.rb] },
      gamepadLabel: "RB",
      group: "care",
    },
    nap: {
      kind: "press",
      keys: ["KeyN"],
      label: "Nap",
      context: "office",
      group: "care",
    },
    package: {
      kind: "press",
      keys: ["KeyD"],
      label: "Get the package",
      group: "door",
    },
    pause: {
      kind: "press",
      keys: ["KeyP"],
      label: "Pause",
      // The pause overlay focuses its Resume button, and P must still resume.
      onControls: true,
      gamepad: { buttons: [PAD.start] },
      gamepadLabel: "Start",
      group: "pause",
    },
    escape: {
      kind: "press",
      keys: ["Escape"],
      label: "Pause",
      onControls: true,
      // In fullscreen the cabinet takes Escape first, to leave fullscreen.
      yieldsToCabinet: true,
    },
    "drag-up": {
      kind: "press",
      keys: ["ArrowUp"],
      label: "Carry Duck up",
      context: "office",
      repeat: true,
      preventDefault: true,
      gamepad: { buttons: [PAD.up], axes: [STICK_UP] },
      group: "carry",
    },
    "drag-down": {
      kind: "press",
      keys: ["ArrowDown"],
      label: "Carry Duck down",
      context: "office",
      repeat: true,
      preventDefault: true,
      gamepad: { buttons: [PAD.down], axes: [STICK_DOWN] },
      group: "carry",
    },
    // Left and right carry in the office and do nothing in the park or bath,
    // where they are still kept from scrolling the page.
    "drag-left": {
      kind: "press",
      keys: ["ArrowLeft"],
      label: "Carry Duck left",
      repeat: true,
      preventDefault: true,
      gamepad: { buttons: [PAD.left], axes: [STICK_LEFT] },
      group: "carry",
    },
    "drag-right": {
      kind: "press",
      keys: ["ArrowRight"],
      label: "Carry Duck right",
      repeat: true,
      preventDefault: true,
      gamepad: { buttons: [PAD.right], axes: [STICK_RIGHT] },
      group: "carry",
    },
    drop: {
      kind: "press",
      keys: ["Enter", "NumpadEnter"],
      label: "Drop Duck",
      gamepad: { buttons: [PAD.lb] },
      gamepadLabel: "LB",
      group: "carry",
    },
    "enter-park": {
      kind: "press",
      keys: ["KeyG"],
      gamepad: { buttons: [PAD.select] },
      gamepadLabel: "Select",
      label: "Dog Park",
      touchLabel: "Tap Dog Park",
      context: "office",
      group: "park",
    },
    "park-whistle": {
      kind: "press",
      keys: ["KeyT"],
      gamepad: { buttons: [PAD.rb] },
      gamepadLabel: "RB",
      label: "Whistle",
      touchLabel: "Tap Whistle",
      context: "park",
      group: "park",
    },
    "exit-park": {
      kind: "press",
      keys: ["KeyG"],
      gamepad: { buttons: [PAD.select] },
      gamepadLabel: "Select",
      label: "Return to Office",
      touchLabel: "Tap Return to Office",
      context: "park",
      group: "park",
    },
    "enter-bath": {
      kind: "press",
      keys: ["KeyB"],
      label: "Bathtub",
      touchLabel: "Tap Bathtub",
      context: "office",
      group: "bath",
    },
    "bath-rinse": {
      kind: "press",
      keys: ["KeyV"],
      gamepad: { buttons: [PAD.rb] },
      gamepadLabel: "RB",
      label: "Rinse Spray",
      touchLabel: "Tap Rinse Spray",
      context: "bath",
      group: "bath",
    },
    "exit-bath": {
      kind: "press",
      keys: ["KeyB"],
      gamepad: { buttons: [PAD.select] },
      gamepadLabel: "Select",
      label: "Finish Bath",
      touchLabel: "Tap Finish Bath",
      context: "bath",
      group: "bath",
    },
  },
  {
    groups: {
      toys: { label: "Toss Toys / Trade Treats", keyLabel: "1-3 / 4" },
      work: { label: "Work Sprint (Park: Throw, Jump / Bath: Scrub)" },
      steer: { label: "Steer in the Park", keyLabel: "W / ↑ ↓" },
      care: { label: "Belly Rub, Mop, Refill / Nap", keyLabel: "C / N" },
      bath: { label: "Bathtub In & Out / Rinse", keyLabel: "B / V" },
      park: { label: "Dog Park In & Out / Whistle", keyLabel: "G / T" },
    },
  }
);

/** An action of Working With Duck. */
export type DuckActionName = ActionName<typeof DUCK_ACTIONS>;

/** The groups the cabinet's control list shows, in order. */
export const DUCK_CABINET_GROUPS = [
  "toys",
  "work",
  "steer",
  "tricks",
  "care",
  "park",
  "bath",
  "door",
  "pause",
] as const;

/**
 * The input context of a game state: `bath` isolates the bathtub from office
 * bindings, `park` steers in the dog park, and `office` carries Duck and takes
 * tricks.
 *
 * @param state - Whether Duck is in the dog park or bathtub.
 * @returns `office`, `park`, or `bath`.
 */
export function duckInputContext(state: {
  inDogPark: boolean;
  inBathtub: boolean;
}): "office" | "park" | "bath" {
  if (state.inBathtub) return "bath";
  if (state.inDogPark) return "park";
  return "office";
}
