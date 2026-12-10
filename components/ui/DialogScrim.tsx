"use client";

import type { ComponentPropsWithoutRef } from "react";

interface DialogScrimProps extends Omit<
  ComponentPropsWithoutRef<"div">,
  "onClick"
> {
  onDismiss: () => void;
  dismissLabel?: string;
}

/**
 * Shared accessible backdrop scrim for bespoke modal overlays. Renders a
 * native button behind the dialog panel for pointer dismissal without adding
 * click handlers to non-interactive containers or extra Tab stops.
 */
export function DialogScrim({
  onDismiss,
  dismissLabel,
  className = "",
  children,
  ...props
}: DialogScrimProps) {
  return (
    <div className={className} {...props}>
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="dialog-scrim"
        data-dismiss-label={dismissLabel}
        onClick={onDismiss}
        className="fixed inset-0 z-0 cursor-default bg-transparent border-0 p-0"
      />
      <div className="relative z-10 flex w-full items-center justify-center pointer-events-none [&>*]:pointer-events-auto">
        {children}
      </div>
    </div>
  );
}
