import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ErrorResponseSchema,
  FeedbackPostResponseSchema,
  FeedbackSubmissionSchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import { SubmitCaseStudyFeedbackHandler } from "@/lib/services/case-study";
import { SendFeedbackNotificationHandler } from "@/lib/services/email";
import { getConnectionHashFromRequest } from "@/lib/services/privacy";
import {
  createApiHandler,
  openApiRef,
  serviceFailureResponse,
  zodIssueDetails,
} from "@/lib/route-wrapper";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * The offline queue sends one key per queued revision, so a replay of the
 * same request carries the same key (#3807).
 */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{1,128}$/;

const FEEDBACK_RATE_LIMIT_MAX_ATTEMPTS = 10;
const FEEDBACK_RATE_LIMIT_WINDOW_MS = 60_000;

export const POST = createApiHandler(
  async (req: NextRequest, { data, connectionHash, preParse }) => {
    try {
      const resolvedConnectionHash =
        connectionHash ?? (await getConnectionHashFromRequest(req));
      const operationKey = preParse?.operationKey;

      const result = await new SubmitCaseStudyFeedbackHandler().execute({
        caseStudySlug: data.caseStudySlug,
        takeaways: data.takeaways,
        comments: data.comments,
        connectionHash: resolvedConnectionHash,
        operationKey,
      });

      if (!result.success) {
        if (result.error.code === "CASE_STUDY_NOT_FOUND") {
          return NextResponse.json(
            { error: result.error.message },
            { status: 404 }
          );
        }
        if (result.error.code === "RATE_LIMITED") {
          return NextResponse.json(
            { error: result.error.message },
            { status: 429 }
          );
        }
        return serviceFailureResponse(result, {
          errorMessage:
            "Feedback storage is temporarily unavailable. Your feedback remains queued for retry.",
          logContext: "Case study feedback persistence failed:",
        });
      }

      // Post-response notification dispatch via Next.js after(), once per stored row
      if (!result.data.replayed) {
        const submittedAt = new Date();
        after(async () => {
          try {
            const notificationResult =
              await new SendFeedbackNotificationHandler().execute({
                caseStudySlug: data.caseStudySlug,
                takeaways: data.takeaways,
                comments: data.comments,
                connectionHash: resolvedConnectionHash,
                submittedAt,
              });
            if (!notificationResult.success) {
              logger.error(
                "Feedback notification email dispatch failed:",
                notificationResult.error
              );
            }
          } catch (err) {
            logger.error("Non-blocking feedback email dispatch error:", err);
          }
        });
      }

      return NextResponse.json(
        {
          success: true,
          message: result.data.message,
          feedback: result.data.feedback,
        },
        { status: 201 }
      );
    } catch (err) {
      logger.error("Failed to process feedback submission:", err);
      return NextResponse.json(
        { error: "Internal server error processing feedback submission" },
        { status: 500 }
      );
    }
  },
  {
    auth: "public",
    rateLimit: {
      namespace: "ratelimit:case-study-feedback",
      maxAttempts: FEEDBACK_RATE_LIMIT_MAX_ATTEMPTS,
      windowMs: FEEDBACK_RATE_LIMIT_WINDOW_MS,
    },
    preParse: (req: NextRequest) => {
      const rawKey = req.headers.get("idempotency-key");
      if (rawKey !== null && !IDEMPOTENCY_KEY.test(rawKey)) {
        return NextResponse.json(
          { error: "Invalid Idempotency-Key header" },
          { status: 400 }
        );
      }
      return { data: { operationKey: rawKey ?? undefined } };
    },
    schema: FeedbackSubmissionSchema,
    type: "body",
    customJsonError: "Invalid JSON body payload",
    customValidationError: (err) => {
      const issues = (
        err as {
          issues: Array<{ path: Array<string | number>; message: string }>;
        }
      ).issues;
      const isToneViolation = issues.some(
        (issue) =>
          issue.message.toLowerCase().includes("tone") ||
          issue.message.toLowerCase().includes("constructive") ||
          issue.message.toLowerCase().includes("profanity")
      );
      return {
        error: isToneViolation
          ? "Submission rejected: Content violates community tone standards."
          : "Validation failed",
        details: zodIssueDetails(err),
      };
    },
    openApi: {
      summary: "Submit learning feedback for a case study",
      description:
        "Persists moderated learning takeaways and comments for a published case study with optional idempotency replay support.",
      headers: {
        "Idempotency-Key": {
          description:
            "Optional offline-queue replay key deduplicating identical submissions",
          required: false,
          schema: z.string().regex(IDEMPOTENCY_KEY),
        },
      },
      requestBody: {
        schemaRef: "FeedbackSubmission",
      },
      responses: {
        201: {
          description: "Feedback submission recorded",
          schema: openApiRef(
            "FeedbackPostResponse",
            FeedbackPostResponseSchema
          ),
        },
        400: {
          description: "Invalid JSON, header, or moderated feedback payload",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        404: {
          description: "Published case study not found for the supplied slug",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        429: {
          description: "Too many submission attempts",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Internal server error",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        503: {
          description:
            "Feedback storage or rate limiting service temporarily unavailable",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
