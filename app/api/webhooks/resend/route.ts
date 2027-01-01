import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ErrorResponseSchema,
  ResendWebhookEventSchema,
  ResendWebhookResponseSchema,
} from "@/lib/schemas";
import {
  createApiHandler,
  openApiRef,
  serviceFailureResponse,
} from "@/lib/route-wrapper";
import {
  HandleResendWebhookHandler,
  verifySvixSignature,
} from "@/lib/services/email";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * Resend deliverability webhook receiver.
 * Validates Svix cryptographic signatures and manages bounce/complaint suppression lists.
 * The route is public; the Svix signature check below is its authentication.
 */
export const POST = createApiHandler(
  async (req) => {
    try {
      const svixId = req.headers.get("svix-id");
      const svixTimestamp = req.headers.get("svix-timestamp");
      const svixSignature = req.headers.get("svix-signature");

      if (!svixId || !svixTimestamp || !svixSignature) {
        return NextResponse.json(
          { error: "Missing required Svix webhook verification headers" },
          { status: 400 }
        );
      }

      const rawBody = await req.text();

      const isValid = verifySvixSignature({
        payload: rawBody,
        svixId,
        svixTimestamp,
        svixSignature,
      });

      if (!isValid) {
        return NextResponse.json(
          { error: "Invalid Svix webhook signature" },
          { status: 401 }
        );
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawBody);
      } catch {
        return NextResponse.json(
          { error: "Invalid JSON payload" },
          { status: 400 }
        );
      }

      const parseResult = ResendWebhookEventSchema.safeParse(parsedJson);
      if (!parseResult.success) {
        return NextResponse.json(
          {
            error: "Payload does not match Resend webhook schema",
            details: parseResult.error.issues,
          },
          { status: 422 }
        );
      }

      const result = await new HandleResendWebhookHandler().execute({
        event: parseResult.data,
      });

      if (!result.success) {
        // Durable processing (e.g. the suppression-list write) failed. Respond
        // with a retryable status so Resend/Svix redelivers the event instead
        // of treating a lost write as acknowledged.
        return serviceFailureResponse(result, {
          errorMessage: "Failed to durably process webhook event",
          logContext: "Resend webhook durable processing failed:",
        });
      }

      return NextResponse.json(
        {
          received: true,
          processedEvent: parseResult.data.type,
          suppressed: result.data.suppressed || false,
        },
        { status: 200 }
      );
    } catch (err) {
      logger.error("Unhandled error processing Resend webhook:", err);
      return NextResponse.json(
        { error: "Internal server error processing webhook" },
        { status: 500 }
      );
    }
  },
  {
    auth: "public",
    openApi: {
      summary: "Process a signed Resend email lifecycle webhook",
      description:
        "Verifies Svix cryptographic headers and updates outbound email delivery and bounce/complaint suppression state.",
      headers: {
        "svix-id": {
          description: "Unique Svix webhook message identifier",
          required: true,
          schema: z.string().min(1),
        },
        "svix-timestamp": {
          description: "Unix epoch timestamp of webhook dispatch",
          required: true,
          schema: z.string().min(1),
        },
        "svix-signature": {
          description: "Svix HMAC cryptographic signature list",
          required: true,
          schema: z.string().min(1),
        },
      },
      requestBody: {
        required: true,
        schema: openApiRef("ResendWebhookEvent", ResendWebhookEventSchema),
      },
      responses: {
        200: {
          description: "Resend webhook event processed",
          schema: openApiRef(
            "ResendWebhookResponse",
            ResendWebhookResponseSchema
          ),
        },
        400: {
          description: "Missing Svix headers or invalid JSON payload",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        401: {
          description: "Invalid Svix webhook signature",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        422: {
          description: "Payload failed Resend webhook schema validation",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        500: {
          description: "Internal server error processing webhook",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        503: {
          description: "Durable suppression storage temporarily unavailable",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
