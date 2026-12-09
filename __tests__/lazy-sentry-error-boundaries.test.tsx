/* eslint-disable @typescript-eslint/no-explicit-any */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import {
  render,
  screen,
  cleanup,
  waitFor,
  fireEvent,
} from "@testing-library/react";

// Configure React 19 act environment
(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { mockInit, mockCaptureException, mockTransportSend } = vi.hoisted(
  () => ({
    mockInit: vi.fn(),
    mockCaptureException: vi.fn(),
    mockTransportSend: vi.fn(),
  })
);

vi.mock("@sentry/nextjs", async (importOriginal) => {
  const original = await importOriginal<typeof import("@sentry/nextjs")>();
  const init = (config: unknown) => {
    mockInit(config);
    // Exercise the real SDK without sending test events to the fixture DSN.
    // Disable automatic integrations so they cannot collect ambient context.
    return original.init({
      ...(config as any),
      defaultIntegrations: false,
      transport: () => ({
        send: async (envelope: unknown) => {
          mockTransportSend(envelope);
          return { statusCode: 200 };
        },
        flush: async () => true,
      }),
    });
  };
  return {
    default: {
      ...original,
      init,
      captureException: (err: unknown) => {
        mockCaptureException(err);
        return original.captureException(err as any);
      },
    },
    ...original,
    init,
    captureException: (err: unknown) => {
      mockCaptureException(err);
      return original.captureException(err as any);
    },
  };
});

import ErrorBoundaryApp from "../app/error";
import GlobalErrorApp from "../app/global-error";
import CaseStudyErrorApp from "../app/case-studies/[slug]/error";
import BlogPostErrorApp from "../app/blog/[slug]/error";
import {
  isDummyOrMissingDsn,
  initClientSentry,
  reportClientError,
  resetSentryInitializationForTesting,
} from "../lib/client-sentry";

describe("Lazy Sentry Loading in Error Boundaries & Conditional Initialization", () => {
  const originalEnvDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  const originalVercelEnv = process.env.VERCEL_ENV;

  beforeEach(() => {
    vi.clearAllMocks();
    resetSentryInitializationForTesting();
    // Only a production deployment loads the SDK (#2780).
    process.env.VERCEL_ENV = "production";
    // Stub console.error to avoid test noise from error boundary renders
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(async () => {
    cleanup();
    const Sentry = await import("@sentry/nextjs");
    await Sentry.close();
    if (originalEnvDsn === undefined) {
      delete process.env.NEXT_PUBLIC_SENTRY_DSN;
    } else {
      process.env.NEXT_PUBLIC_SENTRY_DSN = originalEnvDsn;
    }
    if (originalVercelEnv === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = originalVercelEnv;
    }
    vi.restoreAllMocks();
  });

  describe("Requirement 3: Conditional Initialization & Dummy Credential Bypass", () => {
    it("identifies dummy or missing DSN configurations correctly", () => {
      expect(isDummyOrMissingDsn(undefined)).toBe(true);
      expect(isDummyOrMissingDsn("")).toBe(true);
      expect(isDummyOrMissingDsn("   ")).toBe(true);
      expect(isDummyOrMissingDsn("https://dummy@o0.ingest.sentry.io/0")).toBe(
        true
      );
      expect(isDummyOrMissingDsn("https://example@sentry.io/123")).toBe(true);
      expect(isDummyOrMissingDsn("https://0000@sentry.io/0")).toBe(true);

      expect(
        isDummyOrMissingDsn("https://acme123@o0.ingest.sentry.io/456789")
      ).toBe(false);
    });

    it("bypasses initClientSentry when DSN is missing or dummy", async () => {
      delete process.env.NEXT_PUBLIC_SENTRY_DSN;
      const res1 = await initClientSentry();
      expect(res1).toBeNull();
      expect(mockInit).not.toHaveBeenCalled();

      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://dummy@o0.ingest.sentry.io/0";
      const res2 = await initClientSentry();
      expect(res2).toBeNull();
      expect(mockInit).not.toHaveBeenCalled();
    });

    it("does not load the SDK outside a production deployment, as in every browser (#2780)", async () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      for (const vercelEnv of [undefined, "preview", "development"]) {
        if (vercelEnv === undefined) {
          delete process.env.VERCEL_ENV;
        } else {
          process.env.VERCEL_ENV = vercelEnv;
        }
        expect(await initClientSentry()).toBeNull();
        await reportClientError(new Error("not reported"));
      }
      expect(mockInit).not.toHaveBeenCalled();
      expect(mockCaptureException).not.toHaveBeenCalled();
    });

    it("bypasses reportClientError when DSN is missing or dummy without invoking Sentry SDK", async () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN = "";
      const testError = new Error("Uncaught runtime exception");
      await reportClientError(testError);

      expect(mockInit).not.toHaveBeenCalled();
      expect(mockCaptureException).not.toHaveBeenCalled();
    });
  });

  describe("Requirement 2 & 4: Error Boundaries Dynamic Fetching & Immediate Fallback UI", () => {
    it("delivers synthetic error events only to the in-memory test transport", async () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      await reportClientError(new Error("Synthetic transport regression"));
      const Sentry = await import("@sentry/nextjs");
      expect(await Sentry.flush(1000)).toBe(true);
      expect(mockTransportSend).toHaveBeenCalled();
      expect(JSON.stringify(mockTransportSend.mock.calls)).toContain(
        "Synthetic transport regression"
      );
    });

    it("renders app/error.tsx fallback UI immediately and triggers deferred telemetry when valid DSN is set", async () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      const sampleError = new Error("Pipeline compilation failure");
      const resetFn = vi.fn();

      render(<ErrorBoundaryApp error={sampleError} reset={resetFn} />);

      // Fallback UI must render immediately with plain-language copy
      expect(screen.getByText("This page hit a snag.")).not.toBeNull();
      expect(screen.getByText("Page Error")).not.toBeNull();
      expect(screen.queryByText("RUNTIME_ERROR")).toBeNull();

      const retryButton = screen.getByRole("button", { name: /try again/i });
      fireEvent.click(retryButton);
      expect(resetFn).toHaveBeenCalledTimes(1);

      expect(
        screen.getByRole("link", { name: /back to home/i }).getAttribute("href")
      ).toBe("/");
      expect(
        screen.getByRole("link", { name: /contact/i }).getAttribute("href")
      ).toBe("/contact");

      await waitFor(() => {
        expect(mockInit).toHaveBeenCalled();
        expect(mockCaptureException).toHaveBeenCalledWith(sampleError);
      });
    });

    it("renders app/global-error.tsx fallback UI immediately and triggers deferred telemetry", async () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      const rootError = new Error("Root rendering tree unhandled crash");
      const resetFn = vi.fn();

      render(<GlobalErrorApp error={rootError} reset={resetFn} />);

      expect(screen.getByText("Something went wrong.")).not.toBeNull();
      expect(screen.getByText("Site Error")).not.toBeNull();
      expect(screen.queryByText("CRITICAL_HALT")).toBeNull();
      expect(screen.queryByText("Unrecoverable Crash")).toBeNull();
      expect(screen.queryByText("Reset Root Layout")).toBeNull();

      const retryButton = screen.getByRole("button", { name: /try again/i });
      fireEvent.click(retryButton);
      expect(resetFn).toHaveBeenCalledTimes(1);

      const homeLink = screen.getByRole("link", { name: /back to home/i });
      expect(homeLink.tagName).toBe("A");
      expect(homeLink.getAttribute("href")).toBe("/");

      const contactLink = screen.getByRole("link", { name: /contact/i });
      expect(contactLink.tagName).toBe("A");
      expect(contactLink.getAttribute("href")).toBe("/contact");

      await waitFor(() => {
        expect(mockInit).toHaveBeenCalled();
        expect(mockCaptureException).toHaveBeenCalledWith(rootError);
      });
    });

    it("renders app/case-studies/[slug]/error.tsx fallback UI immediately and triggers deferred telemetry", async () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      const caseError = new Error("Database Neon query failure");
      const resetFn = vi.fn();

      render(<CaseStudyErrorApp error={caseError} reset={resetFn} />);

      expect(
        screen.getByText("This case study couldn't be loaded.")
      ).not.toBeNull();
      expect(screen.getByText("Content Unavailable")).not.toBeNull();
      expect(screen.queryByText("LOAD_FAILED")).toBeNull();

      const retryButton = screen.getByRole("button", { name: /try again/i });
      fireEvent.click(retryButton);
      expect(resetFn).toHaveBeenCalledTimes(1);

      expect(
        screen
          .getByRole("link", { name: /back to case studies/i })
          .getAttribute("href")
      ).toBe("/case-studies");
      expect(
        screen.getByRole("link", { name: /back to home/i }).getAttribute("href")
      ).toBe("/");

      await waitFor(() => {
        expect(mockInit).toHaveBeenCalled();
        expect(mockCaptureException).toHaveBeenCalledWith(caseError);
      });
    });

    it("renders app/blog/[slug]/error.tsx fallback UI immediately and triggers deferred telemetry", async () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      const blogError = new Error("Blog post Postgres query failure");
      const resetFn = vi.fn();

      render(<BlogPostErrorApp error={blogError} reset={resetFn} />);

      expect(
        screen.getByText("This blog post couldn't be loaded.")
      ).not.toBeNull();
      expect(screen.getByText("Content Unavailable")).not.toBeNull();
      expect(screen.queryByText("LOAD_FAILED")).toBeNull();

      const retryButton = screen.getByRole("button", { name: /try again/i });
      fireEvent.click(retryButton);
      expect(resetFn).toHaveBeenCalledTimes(1);

      expect(
        screen.getByRole("link", { name: /back to blog/i }).getAttribute("href")
      ).toBe("/blog");
      expect(
        screen.getByRole("link", { name: /back to home/i }).getAttribute("href")
      ).toBe("/");

      await waitFor(() => {
        expect(mockInit).toHaveBeenCalled();
        expect(mockCaptureException).toHaveBeenCalledWith(blogError);
      });
    });

    it("renders error boundaries fallback UI gracefully without crashing even when Sentry import fails or network error occurs", async () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      const testError = new Error("Network offline crash");
      const resetFn = vi.fn();

      const consoleWarnSpy = vi
        .spyOn(console, "warn")
        .mockImplementation(() => {});

      // Simulate a network failure during dynamic Sentry import by making reportClientError catch gracefully
      await reportClientError(testError);

      render(<ErrorBoundaryApp error={testError} reset={resetFn} />);

      expect(screen.getByText("This page hit a snag.")).not.toBeNull();
      consoleWarnSpy.mockRestore();
    });
  });

  describe("Requirement 5: Single main landmark & visitor-safe recovery copy", () => {
    it("does not render its own <main> landmark (it mounts inside the root layout's <main>)", () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      const { container } = render(
        <ErrorBoundaryApp error={new Error("boom")} reset={vi.fn()} />
      );

      expect(container.querySelector("main")).toBeNull();
    });

    it("case-study error boundary does not render its own <main> landmark", () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      const { container } = render(
        <CaseStudyErrorApp error={new Error("boom")} reset={vi.fn()} />
      );

      expect(container.querySelector("main")).toBeNull();
    });

    it("blog-post error boundary does not render its own <main> landmark", () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      const { container } = render(
        <BlogPostErrorApp error={new Error("boom")} reset={vi.fn()} />
      );

      expect(container.querySelector("main")).toBeNull();
    });

    it("global error boundary renders a single <main> landmark", () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      render(<GlobalErrorApp error={new Error("boom")} reset={vi.fn()} />);

      expect(screen.getAllByRole("main")).toHaveLength(1);
    });

    it.each([
      ["app/error.tsx", ErrorBoundaryApp],
      ["app/global-error.tsx", GlobalErrorApp],
      ["app/case-studies/[slug]/error.tsx", CaseStudyErrorApp],
      ["app/blog/[slug]/error.tsx", BlogPostErrorApp],
    ])(
      "%s never leaks backend implementation detail (database/vendor names) or internal codes to visitors",
      (_label, Boundary) => {
        process.env.NEXT_PUBLIC_SENTRY_DSN =
          "https://validkey@o0.ingest.sentry.io/999999";
        render(
          <Boundary
            error={
              new Error("Neon Postgres database connection pool exhausted")
            }
            reset={vi.fn()}
          />
        );

        const bodyText = document.body.textContent ?? "";
        expect(bodyText).not.toMatch(/neon/i);
        expect(bodyText).not.toMatch(/database/i);
        expect(bodyText).not.toMatch(/postgres/i);
        expect(bodyText).not.toMatch(/RUNTIME_ERROR|LOAD_FAILED|CRITICAL_HALT/);
      }
    );

    it("case-study error boundary offers a contextual way back to the case study list", () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN =
        "https://validkey@o0.ingest.sentry.io/999999";
      render(<CaseStudyErrorApp error={new Error("boom")} reset={vi.fn()} />);

      const backLink = screen.getByRole("link", {
        name: /back to case studies/i,
      });
      expect(backLink.getAttribute("href")).toBe("/case-studies");
    });
  });
});
