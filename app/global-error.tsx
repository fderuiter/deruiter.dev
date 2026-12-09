"use client";

import "./globals.css";
import { useEffect } from "react";
import { useIsMounted } from "@/hooks/useIsMounted";
import { reportClientError } from "@/lib/client-sentry";
import { resolveBaseUrl } from "@/lib/domain";
import { logger } from "@/lib/logger";

export default function GlobalError({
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
    logger.error("Global uncaught crash boundary:", error, {
      skipTelemetry: true,
    });
  }, [error]);

  return (
    <html lang="en" data-theme="dark" className="h-full antialiased">
      <head>
        <title>Something went wrong</title>
        <meta name="robots" content="noindex, nofollow" />
        <link rel="canonical" href={canonicalUrl} />
      </head>
      <body
        className="min-h-full flex flex-col items-center justify-center bg-brand-dark text-foreground font-sans p-6 overflow-x-hidden"
        style={{ backgroundColor: "#0d0e11", color: "#f4f4f6" }}
      >
        <main
          id="main-content"
          tabIndex={-1}
          className="w-full max-w-md min-w-0 focus:outline-none"
        >
          <div
            className="w-full p-8 bg-surface-1 border border-neutral-800 rounded-3xl text-center shadow-2xl"
            style={{
              backgroundColor: "#13151a",
              borderColor: "rgba(255, 255, 255, 0.08)",
            }}
          >
            <span className="inline-block px-3 py-1 text-xs font-mono font-bold bg-red-950/20 border border-red-900/40 text-red-400 rounded-md mb-6">
              Site Error
            </span>

            <h1 className="type-heading text-neutral-100 mb-4">
              Something went wrong.
            </h1>

            <p className="text-sm text-neutral-400 leading-relaxed mb-8">
              An unexpected error interrupted this page. Try reloading, or
              return to the home page. If the problem keeps happening, please
              get in touch.
            </p>

            <div className="space-y-3">
              <button
                type="button"
                onClick={() => reset()}
                className="inline-flex items-center justify-center w-full px-6 py-3 text-sm font-bold bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 hover:border-accent/40 text-accent rounded-2xl transition-all duration-300 shadow-lg cursor-pointer active:scale-[0.98]"
              >
                Try Again
              </button>

              {/* Native anchors work even when the Next.js router state is broken. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                className="inline-flex items-center justify-center w-full px-6 py-3 text-sm font-bold bg-transparent border border-neutral-900 hover:border-neutral-800 text-neutral-400 hover:text-neutral-200 rounded-2xl transition-all duration-300 cursor-pointer active:scale-[0.98]"
              >
                Back to Home
              </a>

              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/contact"
                className="inline-flex items-center justify-center w-full px-6 py-3 text-sm font-bold bg-transparent border border-neutral-900 hover:border-neutral-800 text-neutral-400 hover:text-neutral-200 rounded-2xl transition-all duration-300 cursor-pointer active:scale-[0.98]"
              >
                Contact
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
