"use client";

import { useEffect, useEffectEvent } from "react";
import { GAMEPAD_INPUT_EVENT } from "@/lib/arcade";

/** What {@link useGamepadHotplug} calls. */
export interface UseGamepadHotplugOptions {
  /** Speaks a line in the page's live region. */
  readonly announce: (message: string) => void;
  /** Pauses the cabinet when the gamepad in use goes away. */
  readonly pause: () => void;
}

/**
 * Announces a gamepad that connects or disconnects while a cabinet is
 * launched, and pauses the run when the player was using it (#2370). A pad
 * that was only plugged in, or one put down for the keyboard, the mouse or
 * touch, is announced without a pause.
 *
 * @param launched - Whether the cabinet is launched.
 * @param options - The live region and the pause service.
 */
export function useGamepadHotplug(
  launched: boolean,
  { announce, pause }: UseGamepadHotplugOptions
): void {
  const connected = useEffectEvent(() => announce("Gamepad connected."));
  const disconnected = useEffectEvent((inUse: boolean) => {
    if (inUse) pause();
    announce(
      inUse
        ? "Gamepad disconnected. The game is paused."
        : "Gamepad disconnected."
    );
  });

  useEffect(() => {
    if (!launched) return;
    let inUse = false;
    // Other input is watched only while a pad is in use, so a cabinet played
    // with the keyboard or mouse adds no key or pointer listener here.
    const release = () => {
      if (!inUse) return;
      inUse = false;
      window.removeEventListener("pointerdown", release, { capture: true });
      window.removeEventListener("keydown", release, { capture: true });
    };
    const onGamepadInput = () => {
      if (inUse) return;
      inUse = true;
      window.addEventListener("pointerdown", release, { capture: true });
      window.addEventListener("keydown", release, { capture: true });
    };
    const onConnected = () => connected();
    const onDisconnected = () => {
      disconnected(inUse);
      release();
    };
    window.addEventListener(GAMEPAD_INPUT_EVENT, onGamepadInput);
    window.addEventListener("gamepadconnected", onConnected);
    window.addEventListener("gamepaddisconnected", onDisconnected);
    return () => {
      window.removeEventListener(GAMEPAD_INPUT_EVENT, onGamepadInput);
      release();
      window.removeEventListener("gamepadconnected", onConnected);
      window.removeEventListener("gamepaddisconnected", onDisconnected);
    };
  }, [launched]);
}
