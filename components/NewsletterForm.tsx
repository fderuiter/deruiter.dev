"use client";

import React, { useState, useEffect, useId, useRef } from "react";
import {
  IconMail,
  IconSend,
  IconCheck,
  IconAlertCircle,
  IconLoader2,
} from "@tabler/icons-react";
import { useAudio } from "@/components/providers/AudioProvider";
import { useAnnouncer } from "@/hooks/useAnnouncer";
import { useFormErrorFocus } from "@/hooks/useFormErrorFocus";
import { apiClient } from "@/lib/api-client";

const NEWSLETTER_SUCCESS_MESSAGE = "Almost there: check your inbox to confirm.";

interface NewsletterFormProps {
  className?: string;
  variant?: "compact" | "card";
  headingLevel?: "h2" | "h3" | "h4";
  onSuccess?: () => void;
}

export function NewsletterForm({
  className = "",
  variant = "compact",
  headingLevel = "h3",
  onSuccess,
}: NewsletterFormProps) {
  const Heading = headingLevel;
  const [email, setEmail] = useState("");
  const [gotcha, setGotcha] = useState("");
  const [mountedAt, setMountedAt] = useState<number>(0);
  const [status, setStatus] = useState<
    "idle" | "submitting" | "success" | "error"
  >("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // True only when the email failed validation, so network and server
  // failures do not mark the input itself as invalid.
  const [emailInvalid, setEmailInvalid] = useState(false);
  const errorId = useId();
  const emailInputId = useId();
  const honeypotId = useId();

  const mountedRef = useRef(false);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const { playHover } = useAudio();
  const { announce } = useAnnouncer();
  const { requestErrorFocus, clearPendingFocus } = useFormErrorFocus();

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      setMountedAt(Date.now());
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    clearPendingFocus();
    setErrorMessage(null);
    setEmailInvalid(false);
    setStatus("submitting");

    let schemasModule: typeof import("@/lib/schemas");
    try {
      schemasModule = await import("@/lib/schemas");
    } catch {
      setStatus("error");
      setErrorMessage(
        "Network connection error. Please verify your connection and try again."
      );
      return;
    }

    const { NewsletterSubscriptionSchema, toFieldErrors } = schemasModule;

    // Validate against the same contract /api/newsletter enforces.
    const parsed = NewsletterSubscriptionSchema.safeParse({
      email,
      _gotcha: gotcha,
      _clientTimestamp: mountedAt || Date.now(),
    });
    if (!parsed.success) {
      // The alert below only renders in the "error" state, so the message
      // must be paired with it or it never reaches the reader (#1469).
      setStatus("error");
      setEmailInvalid(true);
      setErrorMessage(
        toFieldErrors(parsed.error).email ?? parsed.error.issues[0].message
      );
      requestErrorFocus(emailInputRef);
      return;
    }

    const res = await apiClient.post("/api/newsletter", parsed.data);

    if (res.timedOut) {
      setStatus("error");
      setErrorMessage(
        "The request timed out before the server responded. Your email is still entered—please try subscribing again."
      );
      return;
    }

    if (res.networkError) {
      setStatus("error");
      setErrorMessage(
        "Network connection error. Please verify your connection and try again."
      );
      return;
    }

    if (!res.ok) {
      setStatus("error");
      setErrorMessage(
        res.error ||
          `Subscription failed (HTTP ${res.status}). Please try again.`
      );
      return;
    }

    setStatus("success");
    setEmail("");
    // The confirmation banner replaces the form, so a live region on it
    // would be mounted with its text already present and skipped by most
    // screen readers. Announce through the persistent root regions instead.
    announce(NEWSLETTER_SUCCESS_MESSAGE, "polite");
    onSuccess?.();
  };

  return (
    <div
      className={
        variant === "card"
          ? `p-5 sm:p-6 bg-[#13151a]/90 border border-white/10 rounded-2xl shadow-xl ${className}`
          : `w-full ${className}`
      }
    >
      {variant === "card" && (
        <div className="mb-4">
          <div className="flex items-center gap-2 mb-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-400 motion-safe:animate-pulse" />
            <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-amber-400">
              PROJECT NOTES / NEWSLETTER
            </span>
          </div>
          <Heading className="text-sm font-mono font-bold text-white mb-1">
            Notes from my projects
          </Heading>
          <p className="text-xs font-mono text-zinc-400 leading-relaxed">
            Occasional notes on what I’m building, what I’m learning, and the
            bugs that put up a good fight.
          </p>
        </div>
      )}

      {status === "success" ? (
        <div
          data-testid="newsletter-success"
          className="flex items-center gap-3 p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-300 text-xs font-mono animate-fade-in"
        >
          <IconCheck className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{NEWSLETTER_SUCCESS_MESSAGE}</span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-2">
          {/* Honeypot anti-spam trap */}
          <div className="hidden" aria-hidden="true">
            <label htmlFor={honeypotId}>Do not fill this out</label>
            <input
              type="text"
              id={honeypotId}
              name="_gotcha"
              value={gotcha}
              onChange={(e) => setGotcha(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
            />
          </div>

          <label
            htmlFor={emailInputId}
            className="block text-[11px] font-mono font-bold text-zinc-300"
          >
            Email address
          </label>
          <div className="flex flex-col sm:flex-row items-stretch gap-2">
            <div className="relative flex-1 min-w-0">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-zinc-500">
                <IconMail className="w-4 h-4" />
              </div>
              <input
                ref={emailInputRef}
                type="email"
                id={emailInputId}
                name="email"
                autoComplete="email"
                spellCheck={false}
                autoCapitalize="none"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailInvalid) setEmailInvalid(false);
                }}
                placeholder="your.email@domain.com"
                aria-invalid={emailInvalid}
                aria-describedby={emailInvalid ? errorId : undefined}
                disabled={status === "submitting"}
                className="w-full pl-9 pr-3 py-2 bg-zinc-950/80 border border-zinc-800 rounded-xl text-xs pointer-coarse:text-base font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-colors disabled:opacity-50"
              />
            </div>

            <button
              type="submit"
              disabled={status === "submitting"}
              onMouseEnter={() => playHover()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 pointer-coarse:min-h-11 bg-accent/10 hover:bg-accent/20 border border-accent/30 hover:border-accent/60 rounded-xl text-xs font-mono font-bold text-accent transition-all duration-200 active:scale-[0.98] disabled:opacity-50 cursor-pointer shrink-0"
            >
              {status === "submitting" ? (
                <>
                  <IconLoader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Joining...</span>
                </>
              ) : (
                <>
                  <IconSend className="w-3.5 h-3.5" />
                  <span>Subscribe</span>
                </>
              )}
            </button>
          </div>

          {status === "error" && errorMessage && (
            <div
              id={errorId}
              role="alert"
              className="flex items-center gap-2 pt-1 text-[11px] font-mono text-rose-400"
            >
              <IconAlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
