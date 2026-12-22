"use client";

import { useCabinetSetup } from "@/components/arcade/CabinetSetupContext";
import { usePrefersReducedMotion } from "@/hooks/useMediaQuery";
import { useDeviceSettings } from "@/lib/arcade";

/**
 * Returns `true` when arcade visuals should use calm motion, either because
 * the hosting cabinet's `reducedEffects` device setting is enabled or because
 * the OS `prefers-reduced-motion: reduce` media query matches.
 *
 * Inside a `PlayCabinet`, reads `CabinetSetupContext.calmMotion`; outside a
 * cabinet (standalone pages or unit tests), falls back to
 * `deviceSettings.reducedEffects || prefersReducedMotion`.
 *
 * @returns Whether calm motion is active for the current arcade view.
 */
export function useArcadeCalmMotion(): boolean {
  const setup = useCabinetSetup();
  const { reducedEffects } = useDeviceSettings();
  const prefersReducedMotion = usePrefersReducedMotion();
  return setup?.calmMotion ?? (reducedEffects || prefersReducedMotion);
}
