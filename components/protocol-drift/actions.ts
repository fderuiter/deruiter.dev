"use client";

import { useCallback } from "react";
import {
  actionKeyCodes,
  codeForKeyEvent,
  defineActions,
  type ActionName,
} from "@/lib/arcade";
import { useCabinetPause } from "@/components/arcade/pause";
import { useProtocolDriftStore } from "./store";

/**
 * Semantic action map for Protocol Drift (#3171, ADR 0062). Shared across
 * desktop, tablet and future phone views so shortcuts and key hints derive
 * from a single source of truth.
 */
export const PROTOCOL_DRIFT_ACTIONS = defineActions({
  "toggle-pause": {
    kind: "press",
    keys: ["Space"],
    label: "Pause or run",
    preventDefault: true,
  },
  step: {
    kind: "press",
    keys: ["KeyN"],
    label: "Step one hour",
    preventDefault: true,
    onControls: true,
  },
  skip: {
    kind: "press",
    keys: ["KeyS"],
    label: "Skip to next event",
    preventDefault: true,
    onControls: true,
  },
  inspect: {
    kind: "press",
    keys: ["KeyI"],
    label: "Expand or dock inspector",
    preventDefault: true,
    onControls: true,
  },
  cancel: {
    kind: "press",
    keys: ["Escape"],
    label: "Cancel wire or dock inspector",
    preventDefault: true,
    onControls: true,
    yieldsToCabinet: true,
  },
});

/**
 * Keys reserved for future canvas navigation, wiring and speed shortcuts
 * (#3171). Declared here without bindings so no active action claims them.
 */
export const PROTOCOL_DRIFT_RESERVED_KEYS = Object.freeze([
  "Enter",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyW",
  "Tab",
  "Delete",
  "KeyF",
  "Digit1",
  "Digit2",
  "Digit5",
] as const);

/** One named action of {@link PROTOCOL_DRIFT_ACTIONS}. */
type ProtocolDriftActionName = ActionName<typeof PROTOCOL_DRIFT_ACTIONS>;

/** Targets that own every key: text entry and open dialogs. */
const TEXT_ENTRY =
  "input, select, textarea, [contenteditable='true'], [role='dialog']";
/** Targets that own Space and Enter but have no use for letter keys. */
const INTERACTIVE = `button, a, summary, ${TEXT_ENTRY}`;
/** The clock controls, where Space should keep meaning pause or run. */
const CLOCK_GROUP = "[role='group'][aria-label='Clock']";

const CODE_TO_ACTION: ReadonlyMap<string, ProtocolDriftActionName> = new Map(
  PROTOCOL_DRIFT_ACTIONS.names.flatMap((name) =>
    actionKeyCodes(PROTOCOL_DRIFT_ACTIONS.actions[name]).map(
      (code) => [code, name] as const
    )
  )
);

/**
 * Resolves a keyboard event to its semantic Protocol Drift action, preserving
 * text-field, open-dialog, interactive-control and clock-group exclusions.
 */
export function resolveProtocolDriftAction(
  event: Pick<
    React.KeyboardEvent,
    "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "target"
  >,
  fsmState: string | undefined
): ProtocolDriftActionName | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const code = codeForKeyEvent({
    key: event.key,
    code: event.code ?? "",
  });
  const action = CODE_TO_ACTION.get(code);
  if (!action) return null;

  const target = event.target as HTMLElement | null;
  if (action === "cancel") {
    if (target?.closest("[role='dialog']")) return null;
    return "cancel";
  }

  if (target?.closest(TEXT_ENTRY)) return null;
  if (!fsmState || fsmState === "BRIEF") return null;

  if (
    action === "toggle-pause" &&
    target?.closest(INTERACTIVE) &&
    !target.closest(CLOCK_GROUP)
  ) {
    return null;
  }

  return action;
}

/**
 * Keyboard handler for Protocol Drift views driven by
 * {@link PROTOCOL_DRIFT_ACTIONS}. Space pauses or runs, N steps one hour, S
 * skips to the next event (#2170), I expands or docks the inspector, and
 * Escape cancels a started wire or docks the inspector.
 */
export function useProtocolDriftActions(): (
  event: React.KeyboardEvent
) => void {
  const { resume: resumeCabinetPause } = useCabinetPause();
  return useCallback(
    (event: React.KeyboardEvent) => {
      const store = useProtocolDriftStore.getState();
      const fsm = store.snapshot?.fsmState;
      const action = resolveProtocolDriftAction(event, fsm);
      if (!action) return;

      switch (action) {
        case "cancel":
          // A started wire is cancelled first, so Escape never closes the
          // cabinet mid-wire on the touch cabinet (#2045).
          if (store.wireFrom) {
            event.preventDefault();
            event.stopPropagation();
            store.setWireFrom(null);
            store.notify("info", "Wiring cancelled.");
            return;
          }
          if (store.inspectorExpanded) {
            event.preventDefault();
            event.stopPropagation();
            store.setInspectorExpanded(false);
          }
          return;
        case "toggle-pause":
          event.preventDefault();
          if (fsm !== "RUNNING") resumeCabinetPause();
          void store.togglePause();
          return;
        case "step":
          event.preventDefault();
          void store.step();
          return;
        case "skip":
          event.preventDefault();
          void store.skipToNextEvent();
          return;
        case "inspect":
          event.preventDefault();
          store.setInspectorExpanded(!store.inspectorExpanded);
          return;
      }
    },
    [resumeCabinetPause]
  );
}
