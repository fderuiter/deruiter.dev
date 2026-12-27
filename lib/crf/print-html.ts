import { createTrustedHTML } from "@/lib/trusted-types";

/** Default fallback delay before triggering print if iframe `load` does not fire. */
const DEFAULT_LOAD_FALLBACK_MS = 500;

/** Default safety timeout to remove the hidden iframe if `afterprint` does not fire. */
const DEFAULT_CLEANUP_TIMEOUT_MS = 60_000;

/** Options for {@link printAcrfHtml}. */
export interface PrintHtmlOptions {
  /** Milliseconds to wait before attempting print if the iframe `load` event has not fired. */
  loadFallbackMs?: number;
  /** Milliseconds to wait before removing the hidden iframe if `afterprint` never fires. */
  cleanupTimeoutMs?: number;
}

/** Outcome returned by {@link printAcrfHtml}. */
export type PrintHtmlResult = { ok: true } | { ok: false; error: string };

const DEFAULT_PRINT_ERROR =
  "Unable to open the browser print dialog. Download the aCRF HTML file to print it directly.";

/**
 * Renders generated aCRF HTML into a hidden same-origin iframe, triggers the
 * browser print dialog after load without calling `window.open` or
 * `document.write`, and removes the iframe cleanly after `afterprint` or a
 * safety timeout.
 */
export function printAcrfHtml(
  html: string,
  options: PrintHtmlOptions = {}
): Promise<PrintHtmlResult> {
  if (!html || !html.trim()) {
    return Promise.resolve({
      ok: false,
      error: "No aCRF HTML content is available to print.",
    });
  }

  if (typeof document === "undefined" || !document.body) {
    return Promise.resolve({
      ok: false,
      error: DEFAULT_PRINT_ERROR,
    });
  }

  const loadFallbackMs =
    options.loadFallbackMs !== undefined &&
    Number.isFinite(options.loadFallbackMs) &&
    options.loadFallbackMs >= 0
      ? options.loadFallbackMs
      : DEFAULT_LOAD_FALLBACK_MS;

  const cleanupTimeoutMs =
    options.cleanupTimeoutMs !== undefined &&
    Number.isFinite(options.cleanupTimeoutMs) &&
    options.cleanupTimeoutMs >= 0
      ? options.cleanupTimeoutMs
      : DEFAULT_CLEANUP_TIMEOUT_MS;

  return new Promise<PrintHtmlResult>((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.title = "aCRF print frame";
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";

    let settled = false;
    let cleanedUp = false;
    let loadFallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let cleanupTimer: ReturnType<typeof setTimeout> | null = null;
    let frameWindow: Window | null = null;

    const clearTimers = () => {
      if (loadFallbackTimer !== null) {
        clearTimeout(loadFallbackTimer);
        loadFallbackTimer = null;
      }
      if (cleanupTimer !== null) {
        clearTimeout(cleanupTimer);
        cleanupTimer = null;
      }
    };

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      clearTimers();
      iframe.removeEventListener("load", handleLoad);
      iframe.removeEventListener("error", handleError);
      if (
        frameWindow &&
        typeof frameWindow.removeEventListener === "function"
      ) {
        frameWindow.removeEventListener("afterprint", cleanup);
      }
      iframe.remove();
    };

    const finish = (result: PrintHtmlResult, immediateCleanup: boolean) => {
      if (settled) return;
      settled = true;
      if (loadFallbackTimer !== null) {
        clearTimeout(loadFallbackTimer);
        loadFallbackTimer = null;
      }
      if (immediateCleanup) {
        cleanup();
      }
      resolve(result);
    };

    const triggerPrint = () => {
      if (settled) return;
      try {
        frameWindow = iframe.contentWindow;
        if (!frameWindow || typeof frameWindow.print !== "function") {
          finish({ ok: false, error: DEFAULT_PRINT_ERROR }, true);
          return;
        }

        if (typeof frameWindow.addEventListener === "function") {
          frameWindow.addEventListener("afterprint", cleanup, { once: true });
        }
        cleanupTimer = setTimeout(cleanup, cleanupTimeoutMs);

        if (typeof frameWindow.focus === "function") {
          frameWindow.focus();
        }
        frameWindow.print();
        finish({ ok: true }, false);
      } catch {
        finish({ ok: false, error: DEFAULT_PRINT_ERROR }, true);
      }
    };

    const handleLoad = () => {
      triggerPrint();
    };

    const handleError = () => {
      finish({ ok: false, error: DEFAULT_PRINT_ERROR }, true);
    };

    iframe.addEventListener("load", handleLoad, { once: true });
    iframe.addEventListener("error", handleError, { once: true });

    try {
      document.body.appendChild(iframe);
      iframe.srcdoc = createTrustedHTML(html) as unknown as string;
    } catch {
      finish({ ok: false, error: DEFAULT_PRINT_ERROR }, true);
      return;
    }

    loadFallbackTimer = setTimeout(triggerPrint, loadFallbackMs);
  });
}
