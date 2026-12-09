"use client";

import { useEffect } from "react";
import { ErrorBoundaryCard } from "@/components/ErrorBoundaryCard";
import { useIsMounted } from "@/hooks/useIsMounted";
import { reportClientError } from "@/lib/client-sentry";
import { resolveBaseUrl } from "@/lib/domain";
import { logger } from "@/lib/logger";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isMounted = useIsMounted();
  const canonicalUrl =
    isMounted && typeof window !== "undefined"
      ? window.location.href
      : `${resolveBaseUrl()}/`;

  useEffect(() => {
    // Capture the error in external observability system
    reportClientError(error);
    logger.error("Layout compile error:", error, { skipTelemetry: true });
  }, [error]);

  return (
    <>
      <title>Something went wrong</title>
      <meta name="robots" content="noindex, nofollow" />
      <link rel="canonical" href={canonicalUrl} />
      <ErrorBoundaryCard
        statusLabel="Page Error"
        title="This page hit a snag."
        description="Something went wrong while loading this page. Try again, or head back to the home page. If it keeps happening, let me know."
        onRetry={reset}
        actions={[
          { label: "Back to Home", href: "/" },
          { label: "Contact", href: "/contact" },
        ]}
      />
    </>
  );
}
