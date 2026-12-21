"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  IconSend,
  IconCheck,
  IconAlertCircle,
  IconLoader2,
  IconMail,
  IconUser,
  IconMessageCode,
  IconTarget,
} from "@tabler/icons-react";
import {
  CONTACT_INTENTS,
  ContactIntent,
  type ContactResponse,
  ContactSubmissionSchema,
  toFieldErrors,
} from "@/lib/schemas";
import { logger } from "@/lib/logger";
import { apiClient } from "@/lib/api-client";
import { useAnnouncer } from "@/hooks/useAnnouncer";
import { useFormErrorFocus } from "@/hooks/useFormErrorFocus";
import { usePersistentState } from "@/hooks/usePersistentState";
import { safeRemoveItem } from "@/lib/safe-storage";

// The API still accepts every CONTACT_INTENTS value so older drafts and queued
// submissions validate, but the form no longer offers a hiring intent: the
// site is a peer engineering showcase (ADR 0047).
const RETIRED_INTENTS: readonly ContactIntent[] = ["recruiting"];
const SELECTABLE_INTENTS = CONTACT_INTENTS.filter(
  (item) => !RETIRED_INTENTS.includes(item)
);

interface ContactFormDraft {
  name: string;
  email: string;
  intent?: ContactIntent;
  subject?: string;
  message?: string;
}

export const CONTACT_FORM_DRAFT_KEY = "portfolio_contact_form_draft";

const EMPTY_DRAFT: ContactFormDraft = {
  name: "",
  email: "",
};

function hasNonBlankDraftValue(value: string | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function formatRetryAfter(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  let seconds: number;
  const numericValue = Number(trimmed);
  if (Number.isFinite(numericValue)) {
    seconds = Math.ceil(numericValue);
  } else {
    const parsedDate = Date.parse(trimmed);
    if (Number.isNaN(parsedDate)) return null;
    seconds = Math.ceil((parsedDate - Date.now()) / 1000);
  }

  if (seconds <= 0) return null;
  if (seconds < 60) {
    return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
  }
  if (seconds < 3600) {
    const minutes = Math.ceil(seconds / 60);
    return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }
  const hours = Math.ceil(seconds / 3600);
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

interface ContactFormProps {
  initialIntent?: ContactIntent;
  initialSubject?: string;
  initialMessage?: string;
  draftKey?: string;
  className?: string;
  onSuccess?: () => void;
}

export function ContactForm({
  initialIntent = "general",
  initialSubject = "",
  initialMessage = "",
  draftKey = CONTACT_FORM_DRAFT_KEY,
  className = "",
  onSuccess,
}: ContactFormProps) {
  const [draft, setDraft] = usePersistentState<ContactFormDraft>(
    draftKey,
    EMPTY_DRAFT
  );
  const [editedFields, setEditedFields] = useState<{
    draftKey: string;
    subject: boolean;
    message: boolean;
  }>({
    draftKey,
    subject: false,
    message: false,
  });

  const isSubjectEdited =
    editedFields.draftKey === draftKey && editedFields.subject;
  const isMessageEdited =
    editedFields.draftKey === draftKey && editedFields.message;

  const name = draft?.name ?? "";
  const email = draft?.email ?? "";
  const intent = hasNonBlankDraftValue(draft?.intent)
    ? draft.intent
    : initialIntent;
  const subject =
    isSubjectEdited && draft?.subject !== undefined
      ? draft.subject
      : hasNonBlankDraftValue(draft?.subject)
        ? draft.subject
        : initialSubject;
  const message =
    isMessageEdited && draft?.message !== undefined
      ? draft.message
      : hasNonBlankDraftValue(draft?.message)
        ? draft.message
        : initialMessage;

  const updateDraft = (patch: Partial<ContactFormDraft>) =>
    setDraft((prev) => ({
      ...(prev && typeof prev === "object" ? prev : EMPTY_DRAFT),
      ...patch,
    }));

  const setName = (val: string) => updateDraft({ name: val });
  const setEmail = (val: string) => updateDraft({ email: val });
  const setIntent = (val: ContactIntent) => updateDraft({ intent: val });
  const setSubject = (val: string) => {
    setEditedFields((prev) =>
      prev.draftKey === draftKey && prev.subject
        ? prev
        : {
            draftKey,
            subject: true,
            message: prev.draftKey === draftKey ? prev.message : false,
          }
    );
    updateDraft({ subject: val });
  };
  const setMessage = (val: string) => {
    setEditedFields((prev) =>
      prev.draftKey === draftKey && prev.message
        ? prev
        : {
            draftKey,
            subject: prev.draftKey === draftKey ? prev.subject : false,
            message: true,
          }
    );
    updateDraft({ message: val });
  };

  const [gotcha, setGotcha] = useState(""); // Honeypot field

  const [mountedAt, setMountedAt] = useState<number>(0);
  const [status, setStatus] = useState<
    "idle" | "submitting" | "success" | "error"
  >("idle");
  const [submittedName, setSubmittedName] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const mountedRef = useRef(false);
  const { announce } = useAnnouncer();
  const { requestErrorFocus } = useFormErrorFocus();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const subjectInputRef = useRef<HTMLInputElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      setMountedAt(Date.now());
    }
  }, []);

  const focusFirstInvalidField = (errors: Record<string, string>): boolean => {
    const firstInvalidRef = errors.name
      ? nameInputRef
      : errors.email
        ? emailInputRef
        : errors.subject
          ? subjectInputRef
          : errors.message
            ? messageInputRef
            : null;
    if (firstInvalidRef) {
      requestErrorFocus(firstInvalidRef);
      return true;
    }
    return false;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);

    const elapsedMs = mountedAt > 0 ? Math.max(0, Date.now() - mountedAt) : 0;

    // Validate against the same contract /api/contact enforces, so bounds,
    // email format and tone checks fail here instead of after a roundtrip.
    const parsed = ContactSubmissionSchema.safeParse({
      name,
      email,
      intent,
      subject,
      message,
      _gotcha: gotcha,
      _elapsedMs: elapsedMs,
    });
    if (!parsed.success) {
      const errors = toFieldErrors(parsed.error);
      setFieldErrors(errors);
      const errorEntries = Object.values(errors).filter(Boolean);
      const errorCount = errorEntries.length || parsed.error.issues.length;
      const firstIssue =
        errorEntries[0] ??
        parsed.error.issues[0]?.message ??
        "Please check the highlighted fields.";
      announce(
        `Form validation failed with ${errorCount} ${errorCount === 1 ? "error" : "errors"}. ${firstIssue}`,
        "assertive"
      );
      // Move focus to the first invalid field (in visual/DOM order) after React
      // commits aria-invalid and aria-describedby so keyboard and screen-reader
      // users are told a submission failed and where to fix it.
      if (!focusFirstInvalidField(errors)) {
        // An issue on a field with no input (none today) must still be
        // shown, or the submit would fail with no feedback at all.
        setStatus("error");
        setErrorMessage(parsed.error.issues[0]?.message ?? null);
      }
      return;
    }

    setFieldErrors({});
    setStatus("submitting");

    const res = await apiClient.post<ContactResponse>(
      "/api/contact",
      parsed.data
    );

    if (res.timedOut) {
      logger.error("Contact submission error: request timed out");
      setStatus("error");
      setErrorMessage(
        "The request timed out before the server responded. Your message draft is still saved—please try sending again."
      );
      return;
    }

    if (res.networkError) {
      logger.error("Contact submission error: network request failed");
      setStatus("error");
      setErrorMessage(
        "Network connection error. Please check your connection or email directly to fpderuiter@gmail.com."
      );
      return;
    }

    const responseSuccess = (res.data as { success?: unknown } | null)?.success;
    if (!res.ok || responseSuccess === false) {
      setStatus("error");
      if (res.details.length > 0) {
        const serverFieldErrors: Record<string, string> = {};
        for (const detail of res.details) {
          const field = detail.path.split(".")[0];
          if (field && !serverFieldErrors[field]) {
            serverFieldErrors[field] = detail.message;
          }
        }
        if (Object.keys(serverFieldErrors).length > 0) {
          setFieldErrors(serverFieldErrors);
          focusFirstInvalidField(serverFieldErrors);
        }
      }

      const baseError =
        res.error ||
        `Unable to send message (HTTP ${res.status}). Please try again later or email directly.`;
      const retryWait =
        res.status === 429
          ? formatRetryAfter(res.headers.get("Retry-After"))
          : null;
      setErrorMessage(
        retryWait ? `${baseError} Please retry in ${retryWait}.` : baseError
      );
      return;
    }

    const resolvedSubmittedName = parsed.data.name.trim();
    setSubmittedName(resolvedSubmittedName);
    setStatus("success");
    if (responseSuccess === true) {
      safeRemoveItem(draftKey);
      setEditedFields({ draftKey, subject: false, message: false });
    }
    // The success card replaces the form, so a live region on it would be
    // mounted with its text already present and skipped by most screen
    // readers. Announce through the persistent root regions instead.
    announce(
      `Message sent! Thanks for reaching out, ${resolvedSubmittedName || "friend"}. Your message is in my inbox. I’ll get back to you by email.`,
      "polite"
    );
    onSuccess?.();
  };

  const handleReset = () => {
    safeRemoveItem(draftKey);
    setEditedFields({ draftKey, subject: false, message: false });
    setSubmittedName("");
    setGotcha("");
    setStatus("idle");
    setErrorMessage(null);
    setFieldErrors({});
    setMountedAt(Date.now());
  };

  if (status === "success") {
    return (
      <div
        className={`p-6 sm:p-8 rounded-2xl bg-surface-1 border border-emerald-500/30 text-center flex flex-col items-center justify-center shadow-xl ${className}`}
        data-testid="contact-form-success"
      >
        <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mb-4">
          <IconCheck className="w-7 h-7" />
        </div>
        <h3 className="text-lg sm:text-xl font-mono font-bold text-white mb-2">
          Message sent!
        </h3>
        <p className="text-xs sm:text-sm text-zinc-300 font-sans max-w-md mb-6 leading-relaxed">
          Thanks for reaching out,{" "}
          <span className="font-bold text-white">
            {submittedName || "friend"}
          </span>
          . Your message is in my inbox. I’ll get back to you by email.
        </p>
        <button
          type="button"
          onClick={handleReset}
          className="px-5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-mono font-bold text-zinc-200 hover:text-white hover:border-amber-400/50 hover:bg-zinc-800 transition-all cursor-pointer active:scale-95"
        >
          Send Another Message &rarr;
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className={`p-6 sm:p-8 rounded-2xl bg-surface-1 border border-white/10 shadow-xl flex flex-col gap-5 ${className}`}
      aria-label="Direct contact inquiry form"
    >
      {/* Invisible Honeypot Trap for Bots */}
      <div
        className="sr-only opacity-0 absolute -left-[9999px] select-none"
        aria-hidden="true"
      >
        <label htmlFor="x_hp_check">Leave this blank</label>
        <input
          id="x_hp_check"
          type="text"
          name="x_hp_check"
          value={gotcha}
          onChange={(e) => setGotcha(e.target.value)}
          tabIndex={-1}
          autoComplete="new-password"
          data-1p-ignore=""
          data-lpignore="true"
          data-bwignore="true"
        />
      </div>

      {/* Error Banner */}
      {status === "error" && errorMessage && (
        <div
          className="p-4 rounded-xl bg-red-950/40 border border-red-500/30 text-red-300 text-xs font-mono flex items-start gap-3"
          role="alert"
        >
          <IconAlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <span className="font-bold block mb-0.5">
              Couldn’t send your message:
            </span>
            <span>{errorMessage}</span>
          </div>
        </div>
      )}

      {/* Top Row: Name & Email */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Name */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="contact_name"
            className="text-xs font-mono font-bold text-zinc-300 flex items-center gap-1.5"
          >
            <IconUser className="w-3.5 h-3.5 text-amber-400" />
            <span>
              Your Name <span className="text-amber-400">*</span>
            </span>
          </label>
          <input
            id="contact_name"
            name="name"
            type="text"
            autoComplete="name"
            required
            ref={nameInputRef}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (fieldErrors.name)
                setFieldErrors((prev) => ({ ...prev, name: "" }));
            }}
            placeholder="e.g. Ada Lovelace"
            aria-invalid={!!fieldErrors.name}
            aria-describedby={fieldErrors.name ? "name_error" : undefined}
            className={`w-full px-3.5 py-2.5 rounded-xl bg-background border text-xs pointer-coarse:text-base font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-1 transition-all ${
              fieldErrors.name
                ? "border-red-500/60 focus:border-red-500 focus:ring-red-500/30"
                : "border-white/10 focus:border-amber-400/60 focus:ring-amber-400/20"
            }`}
          />
          {fieldErrors.name && (
            <span
              id="name_error"
              className="text-[11px] font-mono text-red-400"
            >
              {fieldErrors.name}
            </span>
          )}
        </div>

        {/* Email */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="contact_email"
            className="text-xs font-mono font-bold text-zinc-300 flex items-center gap-1.5"
          >
            <IconMail className="w-3.5 h-3.5 text-amber-400" />
            <span>
              Email Address <span className="text-amber-400">*</span>
            </span>
          </label>
          <input
            id="contact_email"
            name="email"
            type="email"
            autoComplete="email"
            spellCheck={false}
            autoCapitalize="none"
            required
            ref={emailInputRef}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldErrors.email)
                setFieldErrors((prev) => ({ ...prev, email: "" }));
            }}
            placeholder="e.g. ada@example.com"
            aria-invalid={!!fieldErrors.email}
            aria-describedby={fieldErrors.email ? "email_error" : undefined}
            className={`w-full px-3.5 py-2.5 rounded-xl bg-background border text-xs pointer-coarse:text-base font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-1 transition-all ${
              fieldErrors.email
                ? "border-red-500/60 focus:border-red-500 focus:ring-red-500/30"
                : "border-white/10 focus:border-amber-400/60 focus:ring-amber-400/20"
            }`}
          />
          {fieldErrors.email && (
            <span
              id="email_error"
              className="text-[11px] font-mono text-red-400"
            >
              {fieldErrors.email}
            </span>
          )}
        </div>
      </div>

      {/* Intent Selector */}
      <div className="flex flex-col gap-1.5">
        <span
          id="contact_intent_label"
          className="text-xs font-mono font-bold text-zinc-300 flex items-center gap-1.5"
        >
          <IconTarget className="w-3.5 h-3.5 text-amber-400" />
          <span>What’s this about?</span>
        </span>
        <div
          role="radiogroup"
          aria-labelledby="contact_intent_label"
          className="flex flex-wrap gap-2"
        >
          {SELECTABLE_INTENTS.map((item, index) => {
            const isSelected = intent === item;
            // A saved draft can still hold a retired intent, which leaves no
            // radio checked. The first radio then takes the tab stop so the
            // group stays reachable from the keyboard.
            const isTabStop =
              isSelected ||
              (index === 0 && !SELECTABLE_INTENTS.includes(intent));
            return (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={isSelected}
                tabIndex={isTabStop ? 0 : -1}
                onKeyDown={(e) => {
                  const step =
                    e.key === "ArrowRight" || e.key === "ArrowDown"
                      ? 1
                      : e.key === "ArrowLeft" || e.key === "ArrowUp"
                        ? -1
                        : 0;
                  if (step === 0) return;
                  e.preventDefault();
                  const nextIndex =
                    (index + step + SELECTABLE_INTENTS.length) %
                    SELECTABLE_INTENTS.length;
                  setIntent(SELECTABLE_INTENTS[nextIndex]);
                  const radios =
                    e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                      '[role="radio"]'
                    );
                  radios?.[nextIndex]?.focus();
                }}
                onClick={() => setIntent(item)}
                className={`flex-1 min-w-[100px] px-3 py-2 rounded-xl text-xs font-mono font-bold uppercase tracking-wider transition-all border text-center cursor-pointer min-h-[40px] pointer-coarse:min-h-11 flex items-center justify-center ${
                  isSelected
                    ? "bg-amber-500/15 border-amber-400/60 text-amber-300"
                    : "bg-background border-white/10 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>
      </div>

      {/* Subject */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="contact_subject"
          className="text-xs font-mono font-bold text-zinc-300 flex items-center gap-1.5"
        >
          <IconMessageCode className="w-3.5 h-3.5 text-amber-400" />
          <span>
            Subject <span className="text-amber-400">*</span>
          </span>
        </label>
        <input
          id="contact_subject"
          name="subject"
          type="text"
          required
          ref={subjectInputRef}
          value={subject}
          onChange={(e) => {
            setSubject(e.target.value);
            if (fieldErrors.subject)
              setFieldErrors((prev) => ({ ...prev, subject: "" }));
          }}
          placeholder="e.g. A project I’d like your help with"
          aria-invalid={!!fieldErrors.subject}
          aria-describedby={fieldErrors.subject ? "subject_error" : undefined}
          className={`w-full px-3.5 py-2.5 rounded-xl bg-background border text-xs pointer-coarse:text-base font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-1 transition-all ${
            fieldErrors.subject
              ? "border-red-500/60 focus:border-red-500 focus:ring-red-500/30"
              : "border-white/10 focus:border-amber-400/60 focus:ring-amber-400/20"
          }`}
        />
        {fieldErrors.subject && (
          <span
            id="subject_error"
            className="text-[11px] font-mono text-red-400"
          >
            {fieldErrors.subject}
          </span>
        )}
      </div>

      {/* Message */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="contact_message"
          className="text-xs font-mono font-bold text-zinc-300 flex items-center justify-between"
        >
          <span className="flex items-center gap-1.5">
            <IconMessageCode className="w-3.5 h-3.5 text-amber-400" />
            <span>
              Message <span className="text-amber-400">*</span>
            </span>
          </span>
          <span className="text-[10px] font-normal text-zinc-400">
            {message.length} / 5000 chars
          </span>
        </label>
        <textarea
          id="contact_message"
          name="message"
          required
          rows={4}
          ref={messageInputRef}
          value={message}
          onChange={(e) => {
            setMessage(e.target.value);
            if (fieldErrors.message)
              setFieldErrors((prev) => ({ ...prev, message: "" }));
          }}
          placeholder="Write your note, idea, project outline, or question here..."
          aria-invalid={!!fieldErrors.message}
          aria-describedby={fieldErrors.message ? "message_error" : undefined}
          className={`w-full px-3.5 py-2.5 rounded-xl bg-background border text-xs pointer-coarse:text-base font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-1 transition-all resize-y min-h-[100px] leading-relaxed ${
            fieldErrors.message
              ? "border-red-500/60 focus:border-red-500 focus:ring-red-500/30"
              : "border-white/10 focus:border-amber-400/60 focus:ring-amber-400/20"
          }`}
        />
        {fieldErrors.message && (
          <span
            id="message_error"
            className="text-[11px] font-mono text-red-400"
          >
            {fieldErrors.message}
          </span>
        )}
      </div>

      {/* Submit Button */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2 border-t border-white/5">
        <span className="text-[11px] font-mono text-zinc-400 flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 motion-safe:animate-pulse" />
          <span>Please don’t include passwords or patient information.</span>
        </span>

        <button
          type="submit"
          disabled={status === "submitting"}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 pointer-coarse:min-h-11 rounded-xl bg-amber-400 text-zinc-950 font-mono font-bold text-xs hover:bg-amber-300 active:scale-95 disabled:opacity-50 disabled:pointer-events-none transition-all cursor-pointer"
        >
          {status === "submitting" ? (
            <>
              <IconLoader2 className="w-4 h-4 animate-spin" />
              <span>Sending...</span>
            </>
          ) : (
            <>
              <IconSend className="w-4 h-4" />
              <span>Send Message</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}
