"use client";

import React from "react";
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
} from "@tabler/icons-react";
import { TooltipButton } from "@/components/ui/Tooltip";

export interface DirectionalControlPadCenterAction {
  /** Accessible label for the center action button. */
  readonly label: string;
  /** Optional tooltip text; defaults to `label`. */
  readonly tooltip?: string;
  /** Click handler invoked when the center button is activated. */
  readonly onClick: () => void;
  /** Optional icon or visual content inside the center button. */
  readonly icon?: React.ReactNode;
  /** Disables the center action button when true. */
  readonly disabled?: boolean;
}

export interface DirectionalControlPadProps {
  /** Accessible group label describing what this pad controls. */
  readonly label: string;
  /** Handler invoked when the Up button is activated. */
  readonly onUp: () => void;
  /** Handler invoked when the Down button is activated. */
  readonly onDown: () => void;
  /** Handler invoked when the Left button is activated. */
  readonly onLeft: () => void;
  /** Handler invoked when the Right button is activated. */
  readonly onRight: () => void;
  /** Accessible label for the Up button. */
  readonly upLabel?: string;
  /** Accessible label for the Down button. */
  readonly downLabel?: string;
  /** Accessible label for the Left button. */
  readonly leftLabel?: string;
  /** Accessible label for the Right button. */
  readonly rightLabel?: string;
  /** Optional center action button such as Reset or Apply. */
  readonly centerAction?: DirectionalControlPadCenterAction;
  /** Disables all buttons on the pad when true. */
  readonly disabled?: boolean;
  /** Uses tighter desktop button sizing for dense studio overlays. */
  readonly compact?: boolean;
  /** Additional classes for the outer group container. */
  readonly className?: string;
  /** Additional classes applied to each directional and center button. */
  readonly buttonClassName?: string;
  /** Optional test identifier for the group container. */
  readonly "data-testid"?: string;
}

/**
 * Reusable single-pointer directional pad satisfying WCAG 2.2 SC 2.5.7
 * (Dragging Movements, Technique G219). Renders native click-activated buttons
 * on top of TooltipButton with coarse-pointer 44x44px targets and visible
 * keyboard focus rings.
 */
export const DirectionalControlPad: React.FC<DirectionalControlPadProps> = ({
  label,
  onUp,
  onDown,
  onLeft,
  onRight,
  upLabel = "Move up",
  downLabel = "Move down",
  leftLabel = "Move left",
  rightLabel = "Move right",
  centerAction,
  disabled = false,
  compact = false,
  className = "",
  buttonClassName = "",
  "data-testid": testId,
}) => {
  const buttonSizeClass = compact
    ? "h-7 w-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
    : "h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11";
  const iconSizeClass = compact ? "w-3.5 h-3.5" : "w-4 h-4";
  const baseButtonClass =
    `${buttonSizeClass} inline-flex items-center justify-center rounded-lg border border-zinc-700/80 bg-zinc-900/95 text-zinc-200 hover:bg-zinc-800 hover:text-white hover:border-zinc-600 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-1 focus-visible:ring-offset-zinc-950 ${buttonClassName}`.trim();

  const handleClick =
    (action: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      action();
    };

  return (
    <div
      role="group"
      aria-label={label}
      data-testid={testId}
      className={`inline-grid grid-cols-3 gap-1 rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1 shadow-lg ${className}`}
    >
      <span aria-hidden="true" />
      <TooltipButton
        type="button"
        disabled={disabled}
        onClick={handleClick(onUp)}
        aria-label={upLabel}
        tooltip={upLabel}
        className={baseButtonClass}
      >
        <IconArrowUp className={iconSizeClass} aria-hidden="true" />
      </TooltipButton>
      <span aria-hidden="true" />

      <TooltipButton
        type="button"
        disabled={disabled}
        onClick={handleClick(onLeft)}
        aria-label={leftLabel}
        tooltip={leftLabel}
        className={baseButtonClass}
      >
        <IconArrowLeft className={iconSizeClass} aria-hidden="true" />
      </TooltipButton>

      {centerAction ? (
        <TooltipButton
          type="button"
          disabled={disabled || centerAction.disabled}
          onClick={handleClick(centerAction.onClick)}
          aria-label={centerAction.label}
          tooltip={centerAction.tooltip ?? centerAction.label}
          className={`${baseButtonClass} text-brand-cyan`}
        >
          {centerAction.icon ?? (
            <span className="text-[10px] font-mono font-bold">●</span>
          )}
        </TooltipButton>
      ) : (
        <span aria-hidden="true" />
      )}

      <TooltipButton
        type="button"
        disabled={disabled}
        onClick={handleClick(onRight)}
        aria-label={rightLabel}
        tooltip={rightLabel}
        className={baseButtonClass}
      >
        <IconArrowRight className={iconSizeClass} aria-hidden="true" />
      </TooltipButton>

      <span aria-hidden="true" />
      <TooltipButton
        type="button"
        disabled={disabled}
        onClick={handleClick(onDown)}
        aria-label={downLabel}
        tooltip={downLabel}
        className={baseButtonClass}
      >
        <IconArrowDown className={iconSizeClass} aria-hidden="true" />
      </TooltipButton>
      <span aria-hidden="true" />
    </div>
  );
};
