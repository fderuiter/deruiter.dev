"use client";

import { IntentLink } from "@/components/ui/IntentLink";

interface ErrorBoundaryAction {
  label: string;
  href: string;
}

interface ErrorBoundaryCardProps {
  statusLabel: string;
  title: string;
  description: string;
  onRetry: () => void;
  retryLabel?: string;
  actions: ErrorBoundaryAction[];
}

export function ErrorBoundaryCard({
  statusLabel,
  title,
  description,
  onRetry,
  retryLabel = "Try Again",
  actions,
}: ErrorBoundaryCardProps) {
  return (
    <div className="min-h-dvh py-32 px-6 flex flex-col items-center justify-center overflow-x-hidden bg-brand-dark text-foreground">
      <div className="relative z-10 w-full max-w-md min-w-0 p-8 bg-surface-1 border border-neutral-900 rounded-3xl text-center shadow-2xl">
        <span className="inline-block px-3 py-1 text-xs font-mono font-bold bg-red-950/20 border border-red-900/40 text-red-400 rounded-md mb-6">
          {statusLabel}
        </span>

        <h1 className="type-heading text-neutral-100 mb-4">{title}</h1>

        <p className="text-sm text-neutral-400 leading-relaxed mb-8">
          {description}
        </p>

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => onRetry()}
            className="inline-flex items-center justify-center w-full px-6 py-3 text-sm font-bold bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 hover:border-accent/40 text-accent rounded-2xl transition-all duration-300 shadow-lg cursor-pointer active:scale-[0.98]"
          >
            {retryLabel}
          </button>

          {actions.map((action) => (
            <IntentLink
              key={action.href}
              href={action.href}
              className="inline-flex items-center justify-center w-full px-6 py-3 text-sm font-bold bg-transparent border border-neutral-900 hover:border-neutral-800 text-neutral-400 hover:text-neutral-200 rounded-2xl transition-all duration-300 cursor-pointer active:scale-[0.98]"
            >
              {action.label}
            </IntentLink>
          ))}
        </div>
      </div>
    </div>
  );
}
