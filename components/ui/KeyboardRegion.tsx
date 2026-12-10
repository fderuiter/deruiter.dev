"use client";

import type { ComponentPropsWithoutRef, Ref } from "react";

interface KeyboardRegionProps extends Omit<
  ComponentPropsWithoutRef<"div">,
  "ref"
> {
  ref?: Ref<HTMLElement>;
  as?: "div" | "section";
}

/**
 * Shared keyboard-focusable container for interactive stages, charts, dialogs,
 * and studio canvases that handle container-level keyboard or pointer events.
 */
export function KeyboardRegion({
  ref,
  as = "div",
  role,
  tabIndex,
  children,
  ...props
}: KeyboardRegionProps) {
  if (as === "section") {
    return (
      <section
        ref={ref as Ref<HTMLElement>}
        role={role}
        tabIndex={tabIndex}
        {...(props as ComponentPropsWithoutRef<"section">)}
      >
        {children}
      </section>
    );
  }
  return (
    <div
      ref={ref as Ref<HTMLDivElement>}
      role={role}
      tabIndex={tabIndex}
      {...props}
    >
      {children}
    </div>
  );
}
