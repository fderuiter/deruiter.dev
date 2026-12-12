"use client";

import React, { useEffect, useRef } from "react";
import { triggerHaptic } from "@/lib/haptics";
import { touchActionInput, useActionSink } from "@/lib/arcade";

export interface TouchButtonProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  | "onPointerDown"
  | "onPointerUp"
  | "onPointerCancel"
  | "onKeyDown"
  | "onKeyUp"
  | "onBlur"
  | "onMouseDown"
> {
  /** Accessible name. Required: an icon-only control must still be named. */
  label: string;
  onPress?: () => void;
  onRelease?: () => void;
  /**
   * The action this control performs (#2356). The press sends it, phase
   * `down`, to the nearest `ActionSinkProvider`, and the release sends `up`,
   * so the session hears the action itself rather than a fake key.
   * `onPress` and `onRelease` still run alongside.
   */
  action?: string;
  /** Short vibration on press. Defaults to true. */
  haptic?: boolean;
  /** Vibration duration in milliseconds when haptic is enabled. Defaults to 10. */
  hapticDuration?: number;
}

/** The id the keyboard holds the button under, next to pointer ids. */
const KEYBOARD_HOLD = "keyboard";

function releaseCapture(target: HTMLButtonElement | null, pointerId: number) {
  if (target && typeof target.releasePointerCapture === "function") {
    try {
      if (target.hasPointerCapture?.(pointerId)) {
        target.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore capture release errors on detached or synthetic targets.
    }
  }
}

/**
 * A press-and-hold control for a touch cabinet. It keeps the set of pointers
 * holding it: the press starts when the first one lands and the release when
 * the last one lifts, so two fingers on one button count once. It captures the
 * pointer on press, so a finger that slides off still releases it. A tap does
 * not take focus, so holding one key while tapping another keeps both. Every
 * hold is released when the window blurs or the page hides. It is at least
 * 44px square and uses `touch-action: none` so a hold never turns into a pan
 * or a zoom. Enter and Space work from a keyboard too.
 */
export const TouchButton: React.FC<TouchButtonProps> = ({
  label,
  onPress,
  onRelease,
  action,
  haptic = true,
  hapticDuration = 10,
  disabled = false,
  className = "",
  style,
  children,
  ...rest
}) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const heldRef = useRef<Set<number | string>>(new Set());
  const sink = useActionSink();
  // Snapshot the active press intent when the first pointer/key lands so
  // changing `action` or `onRelease` under a held finger never fires or
  // releases a newly swapped contextual command (#3904).
  const pressedIntentRef = useRef<{
    action: string | undefined;
    onRelease: (() => void) | undefined;
    sink: ReturnType<typeof useActionSink>;
  } | null>(null);

  const flushPressedIntent = () => {
    const intent = pressedIntentRef.current;
    pressedIntentRef.current = null;
    if (!intent) return;
    if (intent.action && intent.sink) {
      intent.sink(touchActionInput(intent.action, "up"));
    }
    intent.onRelease?.();
  };

  // A button that leaves the screen while held must not leave the game
  // thinking the control is still down, and must release active captures.
  useEffect(() => {
    const held = heldRef.current;
    const button = buttonRef.current;
    return () => {
      for (const id of held) {
        if (typeof id === "number") {
          releaseCapture(button, id);
        }
      }
      if (held.size === 0) return;
      held.clear();
      flushPressedIntent();
    };
  }, []);

  const hold = (id: number | string) => {
    // A disabled control takes no press. Pointer events still reach a disabled
    // button in some engines, so the guard lives here, not only in the DOM.
    if (disabled) return;
    const held = heldRef.current;
    if (held.has(id)) return;
    const first = held.size === 0;
    held.add(id);
    if (first) {
      pressedIntentRef.current = { action, onRelease, sink };
      if (haptic) triggerHaptic(hapticDuration);
      if (action && sink) sink(touchActionInput(action, "down"));
      onPress?.();
    }
  };

  const letGo = (id: number | string) => {
    const held = heldRef.current;
    if (!held.delete(id)) return;
    if (held.size === 0) flushPressedIntent();
  };

  // Holds end when the page stops being the thing the player is using, not
  // when focus moves. A tap on another key must not release a held arrow.
  useEffect(() => {
    const release = () => {
      const held = heldRef.current;
      if (held.size === 0) return;
      const button = buttonRef.current;
      for (const id of held) {
        if (typeof id === "number") {
          releaseCapture(button, id);
        }
      }
      held.clear();
      flushPressedIntent();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") release();
    };
    window.addEventListener("blur", release);
    window.addEventListener("pagehide", release);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", release);
      window.removeEventListener("pagehide", release);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  return (
    <button
      ref={buttonRef}
      type="button"
      {...rest}
      disabled={disabled}
      aria-label={label}
      data-touch-button=""
      onPointerDown={(event) => {
        if (disabled) return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic events and old engines have no capture; the press still counts.
        }
        hold(event.pointerId);
      }}
      onPointerUp={(event) => {
        releaseCapture(event.currentTarget, event.pointerId);
        letGo(event.pointerId);
      }}
      onPointerCancel={(event) => {
        releaseCapture(event.currentTarget, event.pointerId);
        letGo(event.pointerId);
      }}
      onLostPointerCapture={(event) => letGo(event.pointerId)}
      // A tap must not move focus: a focus change from a mousedown would blur
      // the button a finger is still holding (see the window release below).
      onMouseDown={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if ((event.key === " " || event.key === "Enter") && !event.repeat) {
          event.preventDefault();
          hold(KEYBOARD_HOLD);
        }
      }}
      onKeyUp={(event) => {
        if (event.key === " " || event.key === "Enter") letGo(KEYBOARD_HOLD);
      }}
      className={`min-h-[44px] min-w-[44px] touch-none select-none motion-safe:active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:outline-none ${className}`}
      style={{
        WebkitTouchCallout: "none",
        ...style,
      }}
    >
      {children}
    </button>
  );
};
