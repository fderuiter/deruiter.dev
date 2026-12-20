"use client";

interface WorkbenchErrorBannerProps {
  /** Plain-language error message already formatted for display. */
  readonly message: string;
  /** Optional prefix rendered inside the alert before `message`. */
  readonly prefix?: string;
  /** Inline recovery handler that retries only the failed operation. */
  readonly onRetry?: () => void;
  /** Accessible label for the inline Retry button. */
  readonly retryLabel?: string;
  /** Optional wrapper classes for spacing or layout. */
  readonly className?: string;
}

/**
 * Shared accessible alert banner with an inline Retry action for clinical
 * workbenches. Keeps `role="alert"` strictly on the error message paragraph
 * and gives the Retry control a 48px minimum touch target (`min-h-12`).
 */
export function WorkbenchErrorBanner({
  message,
  prefix,
  onRetry,
  retryLabel = "Retry",
  className = "mb-6",
}: WorkbenchErrorBannerProps) {
  const fullText = prefix ? `${prefix}${message}` : message;

  return (
    <div
      className={`${className} flex min-w-0 flex-wrap items-center justify-between gap-3 border-l-2 border-red-500 pl-3`}
    >
      <p role="alert" className="min-w-0 text-sm text-red-200">
        {fullText}
      </p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-12 shrink-0 items-center justify-center border border-red-400/50 bg-[#13151a] px-3 text-sm text-red-100 hover:border-red-300 focus-visible:outline-2 focus-visible:outline-amber-400 active:scale-[0.98]"
        >
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}
