"use client";

import { useArcadeCalmMotion } from "@/hooks/useArcadeCalmMotion";
import { useIsMobileViewport } from "@/hooks/useIsMobileViewport";
import { resolveReducedEffectsPolicy } from "@/lib/arcade/polish";

/**
 * True when board motion should be skipped: the visitor prefers reduced
 * motion, cabinet `reducedEffects` is enabled, or the viewport is narrower
 * than 768px (AGENTS.md §16, §20). Split, settle and card-lift animations
 * read this and jump straight to their end state instead.
 */
export function useCalmMotion(): boolean {
  const calmMotion = useArcadeCalmMotion();
  const isMobile = useIsMobileViewport();
  const policy = resolveReducedEffectsPolicy({
    prefersReducedMotion: calmMotion,
    reducedEffects: calmMotion,
  });
  return policy.reduced || isMobile;
}
