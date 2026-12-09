"use client";

import { useEffect } from "react";
import { ErrorBoundaryCard } from "@/components/ErrorBoundaryCard";
import { useIsMounted } from "@/hooks/useIsMounted";
import { reportClientError } from "@/lib/client-sentry";
import { resolveBaseUrl } from "@/lib/domain";
import { logger } from "@/lib/logger";

export default function BlogPostError({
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
    logger.error("Blog post route error:", error, { skipTelemetry: true });
  }, [error]);

  return (
    <>
      <title>Blog Post Unavailable</title>
      <meta name="robots" content="noindex, nofollow" />
      <link rel="canonical" href={canonicalUrl} />
      <ErrorBoundaryCard
        statusLabel="Content Unavailable"
        title="This blog post couldn't be loaded."
        description="Something went wrong while loading this page. Try again, or head back to the blog index."
        onRetry={reset}
        actions={[
          { label: "Back to Blog", href: "/blog" },
          { label: "Back to Home", href: "/" },
        ]}
      />
    </>
  );
}
