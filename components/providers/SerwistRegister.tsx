"use client";

import { useEffect } from "react";
import { getClientEnv } from "@/lib/client-env";
import { logger } from "@/lib/logger";
import { createTrustedScriptURL } from "@/lib/trusted-types";

declare global {
  interface Window {
    serwist?: {
      register: () => Promise<void>;
    };
  }
}

/**
 * Serwist Service Worker Registration Component
 * Registers service worker silently on client mount without blocking global state or UI interactivity.
 */
export function SerwistRegister(): null {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const registerSW = async () => {
      try {
        if (window.serwist !== undefined) {
          await window.serwist.register();
        } else {
          await navigator.serviceWorker.register(
            createTrustedScriptURL("/sw.js") as unknown as string,
            { scope: "/" }
          );
        }
      } catch (err) {
        if (getClientEnv().NODE_ENV !== "production") {
          // logger.debug takes no error argument; log() routes err through
          // sanitizeError. Debug entries are never sent to Sentry.
          logger.log(
            "debug",
            "Service worker registration non-critical notice:",
            err
          );
        }
      }
    };

    void registerSW();
  }, []);

  return null;
}
