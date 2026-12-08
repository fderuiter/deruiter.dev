import { NextRequest, NextResponse } from "next/server";
import {
  ContactPostResponseSchema,
  ContactRejectionResponseSchema,
  ContactSubmissionSchema,
  ErrorResponseSchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import {
  SendContactInquiryHandler,
  getConnectionHashFromRequest,
} from "@/lib/services";
import {
  createApiHandler,
  openApiRef,
  zodIssueDetails,
} from "@/lib/route-wrapper";
import { checkSubmissionAttemptRateLimit } from "@/lib/moderation";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * Minimum duration in milliseconds required between form mount and submission.
 * Human users take > 2000ms to complete fields; bots submit instantaneously.
 */
const MIN_SUBMISSION_DURATION_MS = 2000;

export const POST = createApiHandler(
  async (req: NextRequest, { data }) => {
    try {
      const connectionHash = await getConnectionHashFromRequest(req);

      // 1. Anonymous Connection-Hash Rate Limiting (5 attempts per 10 minutes)
      const rateLimitCheck = checkSubmissionAttemptRateLimit(
        connectionHash,
        5,
        600000
      );
      if (rateLimitCheck.isRateLimited) {
        return NextResponse.json(
          {
            error:
              "Too many contact submission attempts. Please try again later.",
          },
          {
            status: 429,
            headers: {
              "Retry-After": "600",
              "X-RateLimit-Limit": "5",
              "X-RateLimit-Remaining": "0",
            },
          }
        );
      }

      // 2. Invisible Honeypot Trap Check
      // Reject explicitly with HTTP 422 instead of silently dropping behind a fake 201
      if (data._gotcha && data._gotcha.trim().length > 0) {
        return NextResponse.json(
          {
            error:
              "Your submission was flagged by our spam filter. Please clear any autofilled hidden fields and try again.",
            reason: "honeypot_triggered" as const,
          },
          { status: 422 }
        );
      }

      // 3. Client-Measured Elapsed Duration Gate
      // Compares client-measured elapsed time to avoid false positives from client/server clock skew
      if (
        typeof data._elapsedMs === "number" &&
        data._elapsedMs < MIN_SUBMISSION_DURATION_MS
      ) {
        return NextResponse.json(
          {
            error:
              "That was submitted a bit too quickly. Please wait a couple of seconds and try again.",
            reason: "submitted_too_fast" as const,
          },
          { status: 422 }
        );
      }

      // 4. Dispatch Inbound Inquiry and Confirmation
      const result = await new SendContactInquiryHandler().execute({
        submission: data,
        connectionHash,
      });

      if (!result.success) {
        return NextResponse.json(
          {
            // An unknown-eligibility failure (#3806) is internal detail; the
            // visitor gets the plain fallback.
            error:
              (result.error.code !== "RECIPIENT_ELIGIBILITY_UNKNOWN" &&
                result.error.message) ||
              "Unable to deliver message at this time. Please reach out directly via email.",
          },
          { status: 500 }
        );
      }

      return NextResponse.json(
        {
          success: true,
          message: "Your message has been received! I'll be in touch soon.",
          messageId: result.data.adminDelivery.id,
          simulated: result.data.adminDelivery.simulated,
        },
        { status: 201 }
      );
    } catch (err) {
      logger.error("Failed to process contact submission:", err);
      return NextResponse.json(
        { error: "Internal server error processing contact submission" },
        { status: 500 }
      );
    }
  },
  {
    auth: "public",
    schema: ContactSubmissionSchema,
    type: "body",
    customJsonError: "Invalid JSON body payload",
    customValidationError: (err) => {
      const issues = (
        err as {
          issues: Array<{ path: Array<string | number>; message: string }>;
        }
      ).issues;
      const isToneViolation = issues.some(
        (i) =>
          i.message.toLowerCase().includes("tone") ||
          i.message.toLowerCase().includes("constructive") ||
          i.message.toLowerCase().includes("profanity")
      );
      return {
        error: isToneViolation
          ? "Submission rejected: Content violates community tone standards."
          : "Validation failed",
        details: zodIssueDetails(err),
      };
    },
    openApi: {
      summary: "Submit visitor contact inquiry",
      description:
        "Validates, moderates, rate-limits, and dispatches inbound contact inquiries with honeypot and timing anti-spam checks.",
      requestBody: {
        schemaRef: "ContactSubmission",
      },
      responses: {
        201: {
          description: "Contact inquiry accepted",
          schema: openApiRef("ContactPostResponse", ContactPostResponseSchema),
        },
        400: {
          description: "Invalid JSON or moderated contact payload",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        422: {
          description: "Submission rejected by anti-spam check",
          schema: openApiRef(
            "ContactRejectionResponse",
            ContactRejectionResponseSchema
          ),
        },
        429: {
          description: "Too many contact submission attempts",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Unable to deliver contact inquiry",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
