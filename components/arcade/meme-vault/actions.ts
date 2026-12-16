import {
  actionKeyLabel,
  controlsFromActions,
  defineActions,
  type ActionName,
} from "@/lib/arcade";

/**
 * Unified input action map for the Meme Vault sampler (#3441, ADR 0062).
 *
 * Keyboard bindings in `MemeVaultClient`, pad `<kbd>` badges in `SamplerPads`,
 * missed-pad key labels in `useMemeVaultSession`, and the sampler control
 * legend all derive from this single source of truth.
 */
export const MEME_VAULT_ACTIONS = defineActions(
  {
    "pad.1": {
      kind: "press",
      keys: ["Digit1", "Numpad1"],
      label: "Play pad 1",
      preventDefault: true,
      group: "pads",
    },
    "pad.2": {
      kind: "press",
      keys: ["Digit2", "Numpad2"],
      label: "Play pad 2",
      preventDefault: true,
      group: "pads",
    },
    "pad.3": {
      kind: "press",
      keys: ["Digit3", "Numpad3"],
      label: "Play pad 3",
      preventDefault: true,
      group: "pads",
    },
    "pad.4": {
      kind: "press",
      keys: ["Digit4", "Numpad4"],
      label: "Play pad 4",
      preventDefault: true,
      group: "pads",
    },
    "pad.5": {
      kind: "press",
      keys: ["Digit5", "Numpad5"],
      label: "Play pad 5",
      preventDefault: true,
      group: "pads",
    },
    "pad.6": {
      kind: "press",
      keys: ["Digit6", "Numpad6"],
      label: "Play pad 6",
      preventDefault: true,
      group: "pads",
    },
    "pad.7": {
      kind: "press",
      keys: ["Digit7", "Numpad7"],
      label: "Play pad 7",
      preventDefault: true,
      group: "pads",
    },
    "pad.8": {
      kind: "press",
      keys: ["Digit8", "Numpad8"],
      label: "Play pad 8",
      preventDefault: true,
      group: "pads",
    },
    "echo.start": {
      kind: "press",
      keys: ["KeyE"],
      match: "key",
      label: "Start Echo",
      preventDefault: true,
      group: "echo",
    },
    "stop.all": {
      kind: "press",
      keys: ["Escape"],
      label: "Stop all",
      yieldsToCabinet: true,
      group: "stop",
    },
  },
  {
    groups: {
      pads: { keyLabel: "1–8", label: "Play pads" },
    },
  }
);

/** One named action of {@link MEME_VAULT_ACTIONS}. */
type MemeVaultActionName = ActionName<typeof MEME_VAULT_ACTIONS>;

const PAD_ACTIONS = [
  "pad.1",
  "pad.2",
  "pad.3",
  "pad.4",
  "pad.5",
  "pad.6",
  "pad.7",
  "pad.8",
] as const;

const PAD_INDEX_BY_ACTION: Readonly<
  Partial<Record<MemeVaultActionName, number>>
> = Object.fromEntries(PAD_ACTIONS.map((name, index) => [name, index]));

/** Generated control rows for the Meme Vault sampler legend. */
export const MEME_VAULT_CONTROLS = controlsFromActions(MEME_VAULT_ACTIONS);

/**
 * The key-cap label printed on a sampler pad (e.g. `"1"` for pad index 0),
 * derived from {@link MEME_VAULT_ACTIONS}.
 */
export function memeVaultPadKeyLabel(index: number): string {
  const action = PAD_ACTIONS[index];
  if (!action) return "";
  return actionKeyLabel(MEME_VAULT_ACTIONS.actions[action]);
}

/**
 * Maps a {@link MEME_VAULT_ACTIONS} pad action (`pad.1`..`pad.8`) to its
 * zero-based pad index, or `null` for non-pad actions.
 */
export function memeVaultPadIndexForAction(
  action: MemeVaultActionName
): number | null {
  return PAD_INDEX_BY_ACTION[action] ?? null;
}
