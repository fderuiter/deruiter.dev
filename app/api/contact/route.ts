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
  getSecondsUntilNextUtcDay,
} from "@/lib/services";
import {
  createApiHandler,
  openApiRef,
  zodIssueDetails,
} from "@/lib/route-wrapper";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export const POST = createApiHandler(
  async (req: NextRequest, { data }) => {
    try {
      const connectionHash = await getConnectionHashFromRequest(req);

      // 1. Distributed Connection-Hash Rate Limiting (5 attempts per 10 minutes)
      const rateLimitCheck = await checkDistributedRateLimit({
        namespace: "ratelimit:contact",
        identifier: connectionHash,
        maxAttempts: 5,
        windowMs: 600_000,
      });
      if (rateLimitCheck.status === "unavailable") {
        return NextResponse.json(
          {
            error:
              "Rate limiting service is temporarily unavailable. Please try again later.",
          },
          {
            status: 503,
            headers: rateLimitCheck.headers,
          }
        );
      }
      if (rateLimitCheck.status === "rate_limited") {
        return NextResponse.json(
          {
            error:
              "Too many contact submission attempts. Please try again later.",
          },
          {
            status: 429,
            headers: rateLimitCheck.headers,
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

      // 3. Dispatch Inbound Inquiry and Confirmation
      const result = await new SendContactInquiryHandler().execute({
        submission: data,
        connectionHash,
      });

      if (!result.success) {
        if (result.error.code === "EMAIL_QUOTA_EXCEEDED") {
          const details = result.error.details as
            { retryAfterSeconds?: number } | undefined;
          const retryAfter =
            typeof details?.retryAfterSeconds === "number" &&
            details.retryAfterSeconds > 0
              ? details.retryAfterSeconds
              : getSecondsUntilNextUtcDay();
          return NextResponse.json(
            {
              error:
                "Email delivery is temporarily at daily capacity. Please try again later.",
            },
            {
              status: 503,
              headers: {
                "Retry-After": String(retryAfter),
              },
            }
          );
        }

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
        "Validates, moderates, rate-limits, and dispatches inbound contact inquiries with honeypot anti-spam checks.",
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
        503: {
          description:
            "Rate limiting service unavailable or daily email quota exceeded",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
