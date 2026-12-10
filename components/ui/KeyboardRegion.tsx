"use client";

import type { ComponentPropsWithoutRef, Ref } from "react";

interface KeyboardRegionProps extends ComponentPropsWithoutRef<"div"> {
  ref?: Ref<HTMLDivElement>;
}

/**
 * Shared keyboard-focusable container for interactive stages, charts, dialogs,
 * and studio canvases that handle container-level keyboard or pointer events.
 */
export function KeyboardRegion({
  ref,
  role = "region",
  tabIndex = 0,
  children,
  ...props
}: KeyboardRegionProps) {
  return (
    <div ref={ref} role={role} tabIndex={tabIndex} {...props}>
      {children}
    </div>
  );
}
