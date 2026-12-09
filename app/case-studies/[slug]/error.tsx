"use client";

import { useEffect } from "react";
import { ErrorBoundaryCard } from "@/components/ErrorBoundaryCard";
import { useIsMounted } from "@/hooks/useIsMounted";
import { reportClientError } from "@/lib/client-sentry";
import { resolveBaseUrl } from "@/lib/domain";
import { logger } from "@/lib/logger";

export default function CaseStudyError({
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
    reportClientError(error);
    logger.error("Case study route error:", error, { skipTelemetry: true });
  }, [error]);

  return (
    <>
      <title>Case Study Unavailable</title>
      <meta name="robots" content="noindex, nofollow" />
      <link rel="canonical" href={canonicalUrl} />
      <ErrorBoundaryCard
        statusLabel="Content Unavailable"
        title="This case study couldn't be loaded."
        description="Something went wrong while loading this page. Try again, or head back to the case study list."
        onRetry={reset}
        actions={[
          { label: "Back to Case Studies", href: "/case-studies" },
          { label: "Back to Home", href: "/" },
        ]}
      />
    </>
  );
}
