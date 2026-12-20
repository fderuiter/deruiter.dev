"use client";

import React from "react";

type StatusRegionVariant = "status" | "alert";

interface StatusRegionProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "role"
> {
  /** Live-region semantics: polite `status` or assertive `alert`. */
  variant?: StatusRegionVariant;
  /** Optional override for `aria-live`. Defaults to `"polite"` for status and `"assertive"` for alert. */
  live?: "polite" | "assertive" | "off";
  /** Whether assistive technology announces the full region on change. Defaults to `true`. */
  atomic?: boolean;
  /** Keep the live region visually hidden (`sr-only`) even when populated. */
  visuallyHidden?: boolean;
  /** Optional explicit active flag overriding content detection. */
  active?: boolean;
  children?: React.ReactNode;
}

function hasRenderableContent(children: React.ReactNode): boolean {
  if (
    children === null ||
    children === undefined ||
    children === false ||
    children === ""
  ) {
    return false;
  }
  if (Array.isArray(children)) {
    return children.some((child) => hasRenderableContent(child));
  }
  return true;
}

/**
 * Persistent live-region container that stays mounted in the DOM before text
 * updates occur so VoiceOver, NVDA, and JAWS reliably announce dynamic status
 * messages and alerts without shifting visual layout when empty.
 */
export function StatusRegion({
  variant = "status",
  live,
  atomic = true,
  visuallyHidden = false,
  active,
  className = "",
  children,
  ...rest
}: StatusRegionProps) {
  const isActive = active ?? hasRenderableContent(children);
  const resolvedLive = live ?? (variant === "alert" ? "assertive" : "polite");
  const resolvedClassName = visuallyHidden || !isActive ? "sr-only" : className;

  return (
    <div
      role={variant}
      aria-live={resolvedLive}
      aria-atomic={atomic}
      className={resolvedClassName}
      {...rest}
    >
      {isActive ? children : null}
    </div>
  );
}
