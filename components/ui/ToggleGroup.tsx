"use client";

import React from "react";
import { TooltipButton } from "@/components/ui/Tooltip";

type AccessibleGroupLabel =
  | {
      /** Accessible name for the toggle group. */
      "aria-label": string;
      "aria-labelledby"?: string;
    }
  | {
      "aria-label"?: string;
      /** ID reference to the element that names the toggle group. */
      "aria-labelledby": string;
    };

type ToggleGroupProps = Omit<
  React.ComponentPropsWithRef<"div">,
  "role" | "aria-label" | "aria-labelledby"
> &
  AccessibleGroupLabel;

/**
 * Semantic container for a cluster of related toggle buttons. Renders
 * `role="group"` and requires an accessible name via `aria-label` or
 * `aria-labelledby` at compile time.
 */
export function ToggleGroup(props: ToggleGroupProps) {
  return <div role="group" {...props} />;
}

type ToggleButtonProps = Omit<
  React.ComponentPropsWithRef<"button">,
  "type" | "aria-pressed"
> & {
  /** Programmatic pressed state exposed through `aria-pressed`. */
  readonly pressed: boolean;
  /** Optional hint shown on hover and focus via `TooltipButton`. */
  readonly tooltip?: string;
};

/**
 * Accessible toggle button that enforces an explicit boolean `pressed` state
 * mapped to `aria-pressed`, always renders `type="button"`, and optionally
 * delegates tooltip hints to `TooltipButton`.
 */
export function ToggleButton({
  pressed,
  tooltip,
  ...props
}: ToggleButtonProps) {
  return (
    <TooltipButton
      {...props}
      type="button"
      aria-pressed={pressed}
      tooltip={tooltip}
    />
  );
}
