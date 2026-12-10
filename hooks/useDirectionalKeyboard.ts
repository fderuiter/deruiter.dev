"use client";

import { useCallback } from "react";
import type React from "react";
import { useAnnouncer } from "@/components/providers/A11yProvider";

/**
 * Configuration options for the `useDirectionalKeyboard` hook.
 */
export interface DirectionalKeyboardOptions {
  /**
   * Callback invoked on directional arrow keys. Return a non-empty string to
   * announce the movement politely to screen readers.
   */
  readonly onStep: (
    dx: number,
    dy: number,
    event: React.KeyboardEvent
  ) => string | void;
  /**
   * Optional callback invoked on `Home` or `0` to reset the view or position.
   * Return a non-empty string to announce the reset politely.
   */
  readonly onReset?: (event: React.KeyboardEvent) => string | void;
  /**
   * Optional callback invoked on `Enter` or `Space` for a primary workspace
   * action. Return a non-empty string to announce the result politely.
   */
  readonly onPrimaryAction?: (event: React.KeyboardEvent) => string | void;
  /** Base step size passed to `onStep`. Defaults to 1. */
  readonly step?: number;
  /** Multiplier applied to `step` when `Shift` is held. Defaults to 5. */
  readonly shiftMultiplier?: number;
  /** Disables keyboard handling when true. */
  readonly disabled?: boolean;
  /**
   * When true, only handles arrow keys while `Shift` is held and does not
   * apply `shiftMultiplier`.
   */
  readonly requireShift?: boolean;
  /** Stops event propagation when a key is handled. Defaults to false. */
  readonly stopPropagation?: boolean;
}

/**
 * Return value of `useDirectionalKeyboard`.
 */
export interface DirectionalKeyboardResult {
  /** Keyboard event handler to attach to an interactive workspace container. */
  readonly onKeyDown: (event: React.KeyboardEvent) => void;
  /** Helper to emit a polite status announcement via `useAnnouncer`. */
  readonly announcePolite: (message: string) => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") {
    return true;
  }
  const role = target.getAttribute("role");
  return role === "textbox" || role === "combobox" || role === "spinbutton";
}

function isInteractiveDescendant(
  target: EventTarget | null,
  currentTarget: EventTarget | null
): boolean {
  if (target === currentTarget || !(target instanceof HTMLElement)) {
    return false;
  }
  const interactive = target.closest(
    'button, a[href], summary, [role="button"], [role="menuitem"], [role="option"]'
  );
  return interactive !== null && interactive !== currentTarget;
}

/**
 * Maps directional arrow keys, `Shift` step multipliers, `Home`/`0` reset,
 * and `Enter`/`Space` primary actions to workspace callbacks while ignoring
 * editable inputs and announcing polite screen reader updates.
 */
export function useDirectionalKeyboard({
  onStep,
  onReset,
  onPrimaryAction,
  step = 1,
  shiftMultiplier = 5,
  disabled = false,
  requireShift = false,
  stopPropagation = false,
}: DirectionalKeyboardOptions): DirectionalKeyboardResult {
  const { announce } = useAnnouncer();

  const announcePolite = useCallback(
    (message: string) => {
      if (message.trim().length > 0) {
        announce(message, "polite");
      }
    },
    [announce]
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (disabled) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;

      const { key, shiftKey } = event;

      if (
        key === "ArrowUp" ||
        key === "ArrowDown" ||
        key === "ArrowLeft" ||
        key === "ArrowRight"
      ) {
        if (requireShift && !shiftKey) return;
        const delta = !requireShift && shiftKey ? step * shiftMultiplier : step;
        const dx =
          key === "ArrowLeft" ? -delta : key === "ArrowRight" ? delta : 0;
        const dy = key === "ArrowUp" ? -delta : key === "ArrowDown" ? delta : 0;

        event.preventDefault();
        if (stopPropagation) event.stopPropagation();
        const message = onStep(dx, dy, event);
        if (typeof message === "string" && message.length > 0) {
          announcePolite(message);
        }
        return;
      }

      if ((key === "Home" || key === "0") && onReset) {
        event.preventDefault();
        if (stopPropagation) event.stopPropagation();
        const message = onReset(event);
        if (typeof message === "string" && message.length > 0) {
          announcePolite(message);
        }
        return;
      }

      if ((key === "Enter" || key === " ") && onPrimaryAction) {
        if (isInteractiveDescendant(event.target, event.currentTarget)) return;
        event.preventDefault();
        if (stopPropagation) event.stopPropagation();
        if (event.repeat) return;
        const message = onPrimaryAction(event);
        if (typeof message === "string" && message.length > 0) {
          announcePolite(message);
        }
      }
    },
    [
      disabled,
      requireShift,
      step,
      shiftMultiplier,
      stopPropagation,
      onStep,
      onReset,
      onPrimaryAction,
      announcePolite,
    ]
  );

  return { onKeyDown, announcePolite };
}
