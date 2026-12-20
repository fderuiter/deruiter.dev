"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  IconBulb,
  IconFlame,
  IconTarget,
  IconSearch,
  IconCheck,
  IconClock,
  IconMessageCode,
  IconSend,
  IconAlertCircle,
  IconLoader2,
} from "@tabler/icons-react";
import { isProductionEnvironment } from "@/lib/env";
import {
  useOfflineQueue,
  getOfflineQueuePersistence,
  loadOfflineQueue,
  type DeadLetterItem,
  type OfflineRequestInput,
} from "@/hooks/useOfflineQueue";
import { FeedbackSubmissionSchema } from "@/lib/schemas";
import { useFormErrorFocus } from "@/hooks/useFormErrorFocus";
import { logger } from "@/lib/logger";
import { apiClient } from "@/lib/api-client";
import { generateId } from "@/lib/utils";

interface CaseStudyFeedbackSectionProps {
  slug: string;
}

export const PREDEFINED_TAKEAWAYS = [
  "Architecture & System Design",
  "Error Handling & Resilience",
  "Testing Protocols & QA",
  "Performance Optimization",
  "Security & Privacy Practice",
  "Developer Experience (DX)",
] as const;

type ReactionType = "insightful" | "mind_blowing" | "actionable" | "thorough";

interface ReactionsResponse {
  counts?: Record<string, number>;
  userReactions?: string[];
}

interface FeedbackSubmitResponse {
  message?: string;
}

type FeedbackSubmissionState = "idle" | "queued" | "submitted";

interface ReactionConfig {
  type: ReactionType;
  label: string;
  icon: React.FC<{ className?: string }>;
}

const REACTIONS: ReactionConfig[] = [
  { type: "insightful", label: "Insightful", icon: IconBulb },
  { type: "mind_blowing", label: "Mind-Blowing", icon: IconFlame },
  { type: "actionable", label: "Actionable", icon: IconTarget },
  { type: "thorough", label: "Thorough", icon: IconSearch },
];

export function CaseStudyFeedbackSection({
  slug,
}: CaseStudyFeedbackSectionProps) {
  const { queue, enqueue, dlqQueue, persistence, isOnline } = useOfflineQueue();

  // Reactions state
  const [counts, setCounts] = useState<Record<string, number>>({
    insightful: 0,
    mind_blowing: 0,
    actionable: 0,
    thorough: 0,
  });
  const [userReactions, setUserReactions] = useState<string[]>([]);
  const [reactionLoading, setReactionLoading] = useState<string | null>(null);

  // Feedback form state
  const [selectedTakeaways, setSelectedTakeaways] = useState<string[]>([]);
  const [comments, setComments] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submissionState, setSubmissionState] =
    useState<FeedbackSubmissionState>("idle");
  const trackedFeedbackIdRef = useRef<string | null>(null);
  const commentsInputRef = useRef<HTMLTextAreaElement>(null);
  const { requestErrorFocus } = useFormErrorFocus();
  const commentsErrorId = `comments-error-${slug}`;

  // Listen for DLQ failure and durable sync events
  useEffect(() => {
    const handleDLQError = (e: Event) => {
      const customEvent = e as CustomEvent<DeadLetterItem>;
      const item = customEvent.detail;
      if (item && item.body && typeof item.body === "object") {
        const body = item.body as { caseStudySlug?: string };
        if (body.caseStudySlug === slug) {
          setErrorMsg(item.failureReason || "Queued request failed.");
          if (
            item.endpoint === "/api/case-studies/feedback" ||
            item.type === "feedback"
          ) {
            trackedFeedbackIdRef.current = null;
            setSubmissionState("idle");
            setSuccessMsg(null);
          }
        }
      }
    };

    const handleQueueSynced = (e: Event) => {
      const customEvent = e as CustomEvent<{
        id?: string;
        endpoint?: string;
        type?: string;
        body?: unknown;
      }>;
      const item = customEvent.detail;
      if (
        item &&
        (item.endpoint === "/api/case-studies/feedback" ||
          item.type === "feedback") &&
        item.body &&
        typeof item.body === "object"
      ) {
        const body = item.body as { caseStudySlug?: string };
        if (body.caseStudySlug === slug) {
          trackedFeedbackIdRef.current = null;
          setErrorMsg(null);
          setSubmissionState("submitted");
          setSuccessMsg("Thank you! Your learning feedback has been recorded.");
        }
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("portfolio-offline-queue-error", handleDLQError);
      window.addEventListener(
        "portfolio-offline-queue-synced",
        handleQueueSynced
      );
    }
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener(
          "portfolio-offline-queue-error",
          handleDLQError
        );
        window.removeEventListener(
          "portfolio-offline-queue-synced",
          handleQueueSynced
        );
      }
    };
  }, [slug]);

  // Sync with DLQ items in store on mount or update
  useEffect(() => {
    const item = dlqQueue.find((i) => {
      if (i.body && typeof i.body === "object") {
        const body = i.body as { caseStudySlug?: string };
        return body.caseStudySlug === slug;
      }
      return false;
    });

    if (item) {
      queueMicrotask(() => {
        setErrorMsg(item.failureReason || "Queued request failed.");
        if (
          item.endpoint === "/api/case-studies/feedback" ||
          item.type === "feedback"
        ) {
          trackedFeedbackIdRef.current = null;
          setSubmissionState("idle");
          setSuccessMsg(null);
        }
      });
    }
  }, [dlqQueue, slug]);

  // Promote queued state to submitted if another tab durably flushed our tracked item
  useEffect(() => {
    if (
      submissionState !== "queued" ||
      !isOnline ||
      !trackedFeedbackIdRef.current
    ) {
      return;
    }
    const trackedId = trackedFeedbackIdRef.current;
    const stillQueued = queue.some((item) => item.id === trackedId);
    if (stillQueued) {
      return;
    }
    const deadLettered = dlqQueue.some((item) => item.id === trackedId);
    if (!deadLettered) {
      trackedFeedbackIdRef.current = null;
      queueMicrotask(() => {
        setSubmissionState("submitted");
        setSuccessMsg("Thank you! Your learning feedback has been recorded.");
      });
    }
  }, [queue, dlqQueue, isOnline, submissionState]);

  // Initial fetch for reaction counts. Whether this visitor already sent
  // feedback comes from the local submit queue below, not from a GET that
  // would read the database on every case study view (#3199).
  useEffect(() => {
    let isMounted = true;

    async function loadReactionsAndStatus() {
      try {
        const rxRes = await apiClient.get<ReactionsResponse>(
          `/api/case-studies/reactions?slug=${encodeURIComponent(slug)}`
        );

        if (rxRes.data && isMounted) {
          if (rxRes.data.counts) {
            setCounts(rxRes.data.counts);
          }
          if (rxRes.data.userReactions) {
            setUserReactions(rxRes.data.userReactions);
          }
        }

        if (rxRes.networkError && !isProductionEnvironment()) {
          logger.error(
            "Failed to load case study reaction counts: network error"
          );
        }
      } finally {
        if (isMounted) {
          const pendingItems = await loadOfflineQueue();
          for (const item of pendingItems) {
            if (item.endpoint === "/api/case-studies/reactions" && item.body) {
              const body = item.body as {
                caseStudySlug?: string;
                reactionType?: string;
              };
              if (body.caseStudySlug === slug && body.reactionType) {
                setUserReactions((prev) =>
                  prev.includes(body.reactionType!)
                    ? prev
                    : [...prev, body.reactionType!]
                );
                setCounts((prev) => ({
                  ...prev,
                  [body.reactionType!]: (prev[body.reactionType!] || 0) + 1,
                }));
              }
            } else if (
              item.endpoint === "/api/case-studies/feedback" &&
              item.body
            ) {
              const body = item.body as { caseStudySlug?: string };
              if (body.caseStudySlug === slug) {
                trackedFeedbackIdRef.current = item.id;
                setSubmissionState("queued");
              }
            }
          }
        }
      }
    }

    loadReactionsAndStatus();

    return () => {
      isMounted = false;
    };
  }, [slug]);

  // Queue a write for background retry. The store commits asynchronously,
  // and only a durable queue survives a reload, so the message says which.
  const queueWrite = async (request: OfflineRequestInput) => {
    try {
      return await enqueue(request);
    } catch (error) {
      logger.warn("Could not queue the request for retry.", { error });
      return null;
    }
  };

  const queueReaction = async (type: ReactionType) => {
    await queueWrite({
      type: "reaction",
      endpoint: "/api/case-studies/reactions",
      body: { caseStudySlug: slug, reactionType: type },
    });
  };

  const queueFeedback = async (payload: unknown, idempotencyKey: string) => {
    const queuedEntry = await queueWrite({
      type: "feedback",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      endpoint: "/api/case-studies/feedback",
      body: payload,
    });
    if (!queuedEntry) {
      setErrorMsg("Your feedback could not be saved. Please try again.");
      setSubmissionState("idle");
      return;
    }
    trackedFeedbackIdRef.current = queuedEntry.id;
    setSubmissionState((prev) => (prev === "submitted" ? prev : "queued"));
    setSelectedTakeaways([]);
    setComments("");
  };

  // Handle Quick Reaction click
  const handleReactionClick = async (type: ReactionType) => {
    if (reactionLoading) return;
    setReactionLoading(type);

    // Optimistic UI update
    const alreadyReacted = userReactions.includes(type);

    if (!alreadyReacted) {
      setCounts((prev) => ({ ...prev, [type]: (prev[type] || 0) + 1 }));
      setUserReactions((prev) => [...prev, type]);
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      await queueReaction(type);
      setReactionLoading(null);
      return;
    }

    const res = await apiClient.post<ReactionsResponse>(
      "/api/case-studies/reactions",
      { caseStudySlug: slug, reactionType: type }
    );

    if (res.ok) {
      if (res.data?.counts) {
        setCounts(res.data.counts);
      }
      if (res.data?.userReactions) {
        setUserReactions(res.data.userReactions);
      }
    } else {
      await queueReaction(type);
    }
    setReactionLoading(null);
  };

  // Toggle takeaway selection
  const toggleTakeaway = (takeaway: string) => {
    setErrorMsg(null);
    setSelectedTakeaways((prev) =>
      prev.includes(takeaway)
        ? prev.filter((t) => t !== takeaway)
        : [...prev, takeaway]
    );
  };

  // Handle Feedback Submission
  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    // Validate against the same contract /api/case-studies/feedback
    // enforces, including its tone checks, before queueing or sending.
    const parsed = FeedbackSubmissionSchema.safeParse({
      caseStudySlug: slug,
      takeaways: selectedTakeaways,
      comments: comments.trim(),
    });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0].message);
      requestErrorFocus(commentsInputRef);
      return;
    }
    const payload = parsed.data;

    setSubmitting(true);

    // One key for the direct send and any queued retry of it, so a retry
    // of a send the server already stored returns that row (#3807).
    const idempotencyKey = generateId("feedback_", { timestamp: true });

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      await queueFeedback(payload, idempotencyKey);
      setSubmitting(false);
      return;
    }

    const res = await apiClient.post<FeedbackSubmitResponse>(
      "/api/case-studies/feedback",
      payload,
      { headers: { "Idempotency-Key": idempotencyKey } }
    );

    if (res.ok) {
      trackedFeedbackIdRef.current = null;
      setSubmissionState("submitted");
      setSuccessMsg(
        res.data?.message ||
          "Thank you! Your learning feedback has been recorded."
      );
      setSelectedTakeaways([]);
      setComments("");
    } else if (res.status >= 400 && res.status < 500) {
      const detailMsg =
        res.details[0]?.message || res.error || "Submission rejected.";
      setErrorMsg(detailMsg);
      setSubmissionState("idle");
      setSuccessMsg(null);
    } else {
      // Network failure or 5xx: queue for background retry.
      await queueFeedback(payload, idempotencyKey);
    }
    setSubmitting(false);
  };

  const isVolatileQueue =
    persistence === "volatile" || getOfflineQueuePersistence() === "volatile";
  const queuedStatusCopy = isVolatileQueue
    ? "Your feedback is saved in this tab and will send automatically once your connection returns. Keep this page open until then."
    : "Your feedback is saved on this device and will send automatically once your connection returns.";

  return (
    <section
      aria-label="Article feedback and reactions"
      className="mt-16 w-full border-t border-zinc-900 pt-10 pb-6 min-h-[480px] flex flex-col justify-between transition-all duration-200"
    >
      <div className="space-y-8">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-zinc-900/80 pb-4">
          <div>
            <h3 className="text-xl font-bold text-neutral-100 flex items-center gap-2">
              <IconMessageCode className="w-5 h-5 text-accent" />
              Learning Feedback & Article Reactions
            </h3>
            <p className="text-xs font-mono text-zinc-400 mt-1">
              Share a quick reaction or leave structured takeaways on this case
              study.
            </p>
          </div>
          <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest bg-zinc-900/80 px-2.5 py-1 rounded border border-zinc-800/60 self-start sm:self-center">
            No sign-in required
          </span>
        </div>

        {/* 1. Quick Reaction Badges Row */}
        <div className="space-y-3">
          <p className="text-xs font-mono text-zinc-400 uppercase tracking-wider">
            Quick Article Reactions
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {REACTIONS.map(({ type, label, icon: IconComponent }) => {
              const isReacted = userReactions.includes(type);
              const count = counts[type] || 0;
              const isLoading = reactionLoading === type;

              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => handleReactionClick(type)}
                  disabled={isLoading}
                  aria-pressed={isReacted}
                  aria-label={`React with ${label}: ${count} so far`}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 pointer-coarse:min-h-11 rounded-lg text-xs font-mono font-medium border transition-all duration-150 active:scale-95 ${
                    isReacted
                      ? "bg-accent/15 border-accent/40 text-accent shadow-sm shadow-accent/10"
                      : "bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-neutral-100 hover:bg-zinc-900"
                  }`}
                >
                  <IconComponent
                    className={`w-4 h-4 ${isReacted ? "text-accent" : "text-zinc-400"}`}
                  />
                  <span>{label}</span>{" "}
                  <span
                    className={`ml-1 px-1.5 py-0.5 rounded text-[11px] font-bold ${
                      isReacted
                        ? "bg-accent/20 text-accent"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Structured Learning Feedback Form */}
        <div className="space-y-4 pt-2">
          <p className="text-xs font-mono text-zinc-400 uppercase tracking-wider">
            Structured Learning Takeaways
          </p>

          {submissionState === "submitted" && successMsg ? (
            <div
              role="status"
              aria-live="polite"
              className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-800/40 text-emerald-300 text-sm flex items-start gap-3 my-2"
            >
              <IconCheck className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-bold font-sans text-emerald-200">
                  Feedback Submitted!
                </p>
                <p className="text-xs font-mono text-emerald-300/90 mt-1">
                  {successMsg}
                </p>
              </div>
            </div>
          ) : submissionState === "queued" ? (
            <div
              role="status"
              aria-live="polite"
              className="p-4 rounded-xl bg-amber-950/30 border border-amber-800/50 text-amber-200 text-sm flex items-start gap-3 my-2"
            >
              <IconClock className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-bold font-sans text-amber-200">
                  Queued locally
                </p>
                <p className="text-xs font-mono text-amber-200/90 mt-1">
                  {queuedStatusCopy}
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmitFeedback} className="space-y-5">
              {/* Pre-defined Takeaways Checkboxes / Pills */}
              <div className="flex flex-wrap gap-2">
                {PREDEFINED_TAKEAWAYS.map((takeaway) => {
                  const isSelected = selectedTakeaways.includes(takeaway);
                  return (
                    <button
                      key={takeaway}
                      type="button"
                      onClick={() => toggleTakeaway(takeaway)}
                      aria-pressed={isSelected}
                      className={`px-3 py-1.5 rounded-md text-xs font-mono transition-all duration-150 border active:scale-95 ${
                        isSelected
                          ? "bg-accent/20 border-accent/50 text-accent font-bold"
                          : "bg-zinc-900/60 border-zinc-800/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      }`}
                    >
                      {isSelected ? "✓ " : "+ "}
                      {takeaway}
                    </button>
                  );
                })}
              </div>

              {/* Comments Textarea */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor={`comments-${slug}`}
                    className="text-xs font-mono text-zinc-400"
                  >
                    Constructive Comments & Key Takeaways
                  </label>
                  <span className="text-[11px] font-mono text-zinc-400">
                    {comments.length} / 2000
                  </span>
                </div>
                <textarea
                  ref={commentsInputRef}
                  id={`comments-${slug}`}
                  rows={3}
                  value={comments}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setComments(e.target.value.slice(0, 2000));
                  }}
                  aria-invalid={Boolean(errorMsg)}
                  aria-describedby={errorMsg ? commentsErrorId : undefined}
                  placeholder="Describe key insights, questions, or actionable observations from reading this case study..."
                  className="w-full rounded-lg bg-zinc-900/80 border border-zinc-800 p-3 text-sm text-neutral-100 placeholder-zinc-600 focus:outline-none focus:border-accent/60 focus:ring-1 focus:ring-accent/30 transition-all font-sans leading-relaxed"
                />
              </div>

              {/* Error Message Display */}
              {errorMsg && (
                <div
                  id={commentsErrorId}
                  role="alert"
                  className="p-3 rounded-lg bg-red-950/40 border border-red-800/50 text-red-300 text-xs font-mono flex items-center gap-2"
                >
                  <IconAlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Submit Button */}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-accent text-zinc-950 font-mono text-xs font-bold hover:bg-amber-400 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 shadow-md shadow-accent/20"
                >
                  {submitting ? (
                    <>
                      <IconLoader2 className="w-4 h-4 animate-spin" />
                      Submitting...
                    </>
                  ) : (
                    <>
                      <IconSend className="w-4 h-4" />
                      Submit Learning Feedback
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
