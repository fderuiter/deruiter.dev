import { NextResponse } from "next/server";
import {
  ErrorResponseSchema,
  NewsletterResponseSchema,
  NewsletterSubscriptionSchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import { getSecondsUntilNextUtcDay } from "@/lib/services/email";
import { SubscribeNewsletterHandler } from "@/lib/services/newsletter";
import {
  createApiHandler,
  openApiRef,
  serviceFailureResponse,
} from "@/lib/route-wrapper";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export const POST = createApiHandler(
  async (_req, { data }) => {
    try {
      // 1. Invisible Honeypot Trap Check
      if (data._gotcha && data._gotcha.trim().length > 0) {
        return NextResponse.json(
          {
            success: true,
            message: "Check your inbox to confirm your subscription.",
            simulated: true,
          },
          { status: 201 }
        );
      }

      // 2. Record the signup as PENDING and send the double opt-in link.
      // The response is identical whether or not the address was already
      // subscribed, so the form cannot be used to probe the list.
      const result = await new SubscribeNewsletterHandler().execute({
        email: data.email,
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
                "Unable to register subscription at this time. Please try again later.",
            },
            {
              status: 503,
              headers: {
                "Retry-After": String(retryAfter),
              },
            }
          );
        }

        return serviceFailureResponse(result, {
          statusOverrides: {
            EMAIL_DELIVERY_FAILED: 503,
            EMAIL_QUOTA_EXCEEDED: 503,
            STORAGE_UNAVAILABLE: 503,
          },
          errorMessage:
            "Unable to register subscription at this time. Please try again later.",
          logContext: "Newsletter subscription failed:",
        });
      }

      return NextResponse.json(
        {
          success: true,
          message: "Check your inbox to confirm your subscription.",
          simulated: result.data.simulated,
        },
        { status: 201 }
      );
    } catch (err) {
      logger.error("Failed to process newsletter subscription:", err);
      return NextResponse.json(
        { error: "Internal server error processing newsletter subscription" },
        { status: 500 }
      );
    }
  },
  {
    auth: "public",
    rateLimit: {
      namespace: "ratelimit:newsletter",
      maxAttempts: 5,
      windowMs: 600_000,
      rateLimitedMessage:
        "Too many subscription attempts. Please try again later.",
    },
    schema: NewsletterSubscriptionSchema,
    type: "body",
    customJsonError: "Invalid JSON body payload",
    openApi: {
      summary: "Subscribe an email address to the Systems Dispatch newsletter",
      description:
        "Registers a pending subscriber and dispatches a double opt-in confirmation link.",
      requestBody: {
        schemaRef: "NewsletterSubmission",
      },
      responses: {
        201: {
          description: "Subscription request accepted",
          schema: openApiRef("NewsletterResponse", NewsletterResponseSchema),
        },
        400: {
          description: "Invalid JSON or email address",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        429: {
          description: "Too many subscription attempts",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Internal server error",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        503: {
          description: "Email delivery or subscriber storage unavailable",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
