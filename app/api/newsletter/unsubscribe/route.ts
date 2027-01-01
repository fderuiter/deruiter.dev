import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ErrorResponseSchema,
  NewsletterTokenQuerySchema,
  ValidationErrorSchema,
} from "@/lib/schemas";
import { UnsubscribeSubscriberHandler } from "@/lib/services/newsletter";
import {
  createApiHandler,
  openApiRef,
  serviceFailureResponse,
} from "@/lib/route-wrapper";
import { logger } from "@/lib/logger";
import { newsletterLinkPage } from "../link-page";
import { checkNewsletterTokenRateLimit } from "../token-rate-limit";

export const dynamic = "force-dynamic";

/**
 * One-click unsubscribe (#841). The link in every dispatch unsubscribes on a
 * single GET with no sign-in and no confirmation step.
 */
export const GET = createApiHandler(
  async (req, { data }) => {
    const rateLimitCheck = await checkNewsletterTokenRateLimit(
      req,
      "unsubscribe",
      data.token
    );
    if (rateLimitCheck.status === "unavailable") {
      return newsletterLinkPage(
        503,
        "Unsubscribe temporarily unavailable",
        "We could not update your subscription right now. Please try opening this link again in a few minutes.",
        rateLimitCheck.headers
      );
    }
    if (rateLimitCheck.status === "rate_limited") {
      return newsletterLinkPage(
        429,
        "Too many unsubscribe attempts",
        "We received too many requests for this unsubscribe link. Please wait a few minutes and try again.",
        rateLimitCheck.headers
      );
    }

    const result = await new UnsubscribeSubscriberHandler().execute({
      token: data.token,
    });
    if (result.success) {
      return newsletterLinkPage(
        200,
        "You're unsubscribed",
        "You won't receive any more Systems Dispatch emails. Nothing else is needed."
      );
    }
    if (result.error.code === "STORAGE_UNAVAILABLE") {
      logger.error(
        "Newsletter unsubscribe storage failure:",
        result.error.details ?? new Error(result.error.message)
      );
      return newsletterLinkPage(
        503,
        "Unsubscribe temporarily unavailable",
        "We could not update your subscription right now. Please try opening this link again in a few minutes."
      );
    }
    return newsletterLinkPage(
      404,
      "Link not recognised",
      "This unsubscribe link is invalid. If you keep receiving dispatches, reply to one and ask to be removed."
    );
  },
  {
    auth: "public",
    schema: NewsletterTokenQuerySchema,
    type: "query",
    openApi: {
      summary: "Unsubscribe via one-click browser GET link",
      description:
        "Unsubscribes a newsletter recipient via the tokenized link included in every dispatch.",
      responses: {
        200: {
          description: "HTML unsubscribe confirmation page",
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
          description: "Unrecognised unsubscribe link HTML page",
          content: {
            "text/html": {
              schema: z.string(),
            },
          },
        },
        429: {
          description: "Rate-limited unsubscribe request HTML page",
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

/**
 * RFC 8058 one-click unsubscribe, which mail clients POST to the
 * List-Unsubscribe URL (body `List-Unsubscribe=One-Click`).
 */
export const POST = createApiHandler(
  async (req, { data }) => {
    const rateLimitCheck = await checkNewsletterTokenRateLimit(
      req,
      "unsubscribe",
      data.token
    );
    if (rateLimitCheck.status === "unavailable") {
      return NextResponse.json(
        {
          error:
            "Rate limiting service is temporarily unavailable. Please try again later.",
        },
        {
          status: 503,
          headers: {
            ...rateLimitCheck.headers,
            "Cache-Control": "no-store",
          },
        }
      );
    }
    if (rateLimitCheck.status === "rate_limited") {
      return NextResponse.json(
        {
          error: "Too many unsubscribe attempts. Please try again later.",
        },
        {
          status: 429,
          headers: {
            ...rateLimitCheck.headers,
            "Cache-Control": "no-store",
          },
        }
      );
    }

    const result = await new UnsubscribeSubscriberHandler().execute({
      token: data.token,
    });
    if (!result.success) {
      if (result.error.code === "INVALID_TOKEN") {
        return NextResponse.json(
          { error: "Unknown token" },
          {
            status: 404,
            headers: { "Cache-Control": "no-store" },
          }
        );
      }
      const failureResponse = serviceFailureResponse(result, {
        errorMessage: "Unable to process unsubscribe request right now",
        logContext: "Newsletter RFC 8058 unsubscribe storage failure:",
      });
      failureResponse.headers.set("Cache-Control", "no-store");
      return failureResponse;
    }
    return NextResponse.json(
      { success: true },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  },
  {
    auth: "public",
    schema: NewsletterTokenQuerySchema,
    type: "query",
    openApi: {
      summary: "Unsubscribe via RFC 8058 one-click POST",
      description:
        "Processes automated mail-client List-Unsubscribe-Post requests keyed by the subscriber token.",
      requestBody: {
        required: false,
        description: "Optional RFC 8058 List-Unsubscribe=One-Click form body",
        content: {
          "application/x-www-form-urlencoded": {
            schema: z.object({
              "List-Unsubscribe": z.string().optional(),
            }),
          },
        },
      },
      responses: {
        200: {
          description: "Subscriber unsubscribed",
          schema: z.object({ success: z.literal(true) }),
        },
        400: {
          description: "Malformed or missing token query parameter",
          schema: openApiRef("ValidationError", ValidationErrorSchema),
        },
        404: {
          description: "Unknown unsubscribe token",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        429: {
          description: "Too many unsubscribe attempts",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Internal server error",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        503: {
          description:
            "Subscriber storage or rate-limiting service temporarily unavailable",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
