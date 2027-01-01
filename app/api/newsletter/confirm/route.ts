import { z } from "zod";
import {
  NewsletterTokenQuerySchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import { ConfirmSubscriberHandler } from "@/lib/services/newsletter";
import { createApiHandler, openApiRef } from "@/lib/route-wrapper";
import { logger } from "@/lib/logger";
import { newsletterLinkPage } from "../link-page";
import { checkNewsletterTokenRateLimit } from "../token-rate-limit";

export const dynamic = "force-dynamic";

/**
 * Double opt-in confirmation link (#841): moves a PENDING subscriber to
 * CONFIRMED. Only confirmed addresses ever receive a dispatch.
 */
export const GET = createApiHandler(
  async (req, { data }) => {
    const rateLimitCheck = await checkNewsletterTokenRateLimit(
      req,
      "confirm",
      data.token
    );
    if (rateLimitCheck.status === "unavailable") {
      return newsletterLinkPage(
        503,
        "Confirmation temporarily unavailable",
        "We could not verify your subscription right now. Your confirmation link has not been consumed. Please try opening it again in a few minutes.",
        rateLimitCheck.headers
      );
    }
    if (rateLimitCheck.status === "rate_limited") {
      return newsletterLinkPage(
        429,
        "Too many confirmation attempts",
        "We received too many requests for this confirmation link. Your link has not been consumed. Please wait a few minutes and try again.",
        rateLimitCheck.headers
      );
    }

    const result = await new ConfirmSubscriberHandler().execute({
      token: data.token,
    });
    if (result.success) {
      return newsletterLinkPage(
        200,
        "Subscription confirmed",
        "You're on the Systems Dispatch list. Every dispatch has a one-click unsubscribe link."
      );
    }
    if (result.error.code === "STORAGE_UNAVAILABLE") {
      logger.error(
        "Newsletter confirmation storage failure:",
        result.error.details ?? new Error(result.error.message)
      );
      return newsletterLinkPage(
        503,
        "Confirmation temporarily unavailable",
        "We could not verify your subscription right now. Your confirmation link has not been consumed — please try opening it again in a few minutes."
      );
    }
    return newsletterLinkPage(
      404,
      "Link not recognised",
      "This confirmation link is invalid or has already been replaced by a newer one. Subscribe again to get a fresh link."
    );
  },
  {
    auth: "public",
    schema: NewsletterTokenQuerySchema,
    type: "query",
    openApi: {
      summary: "Confirm a double opt-in newsletter subscription",
      description:
        "Transitions a pending newsletter subscriber to confirmed status using a single-use confirmation token.",
      responses: {
        200: {
          description: "HTML confirmation page",
          content: {
            "text/html": {
              schema: z.string(),
            },
          },
        },
        400: {
          description: "Malformed or missing token query parameter",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        404: {
          description: "Unrecognised or expired confirmation link HTML page",
          content: {
            "text/html": {
              schema: z.string(),
            },
          },
        },
        429: {
          description: "Rate-limited confirmation request HTML page",
          content: {
            "text/html": {
              schema: z.string(),
            },
          },
        },
        503: {
          description:
            "Temporary storage or rate-limit unavailability HTML page",
          content: {
            "text/html": {
              schema: z.string(),
            },
          },
        },
      },
    },
  }
);
