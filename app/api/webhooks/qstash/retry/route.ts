import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ErrorResponseSchema,
  QStashRetryPayloadSchema,
  QStashRetryResponseSchema,
} from "@/lib/schemas";
import {
  isQStashReceivingConfigured,
  scheduleEmailRetry,
  verifyQStashSignature,
} from "@/lib/qstash-retry";
import { ProcessRetryQueueHandler } from "@/lib/services/email";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { createApiHandler, openApiRef } from "@/lib/route-wrapper";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

const QSTASH_EMAIL_PROVIDER_TIMEOUT_MS = 6_000;

/**
 * QStash email-retry webhook (#715).
 *
 * Verifies the `Upstash-Signature` header against both signing keys, then runs
 * a targeted retry for one OutboundEmailQueue row. If the row is still
 * retrying afterwards, it schedules a bounded follow-up. Daily maintenance
 * retries durable rows when the webhook cannot publish another delivery.
 */
export const POST = createApiHandler(
  async (req) => {
    if (!isQStashReceivingConfigured()) {
      return NextResponse.json(
        { error: "QStash signature verification is not configured" },
        { status: 503 }
      );
    }

    const rawBody = await req.text();
    const valid = await verifyQStashSignature(
      req.headers.get("upstash-signature"),
      rawBody
    );
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid QStash signature" },
        { status: 401 }
      );
    }

    // The signing keys are shared with preview deployments (#622); only the
    // production deployment may act on deliveries.
    if (getEnv().VERCEL_ENV !== "production") {
      return NextResponse.json(
        { received: true, ignored: "non-production deployment" },
        { status: 202 }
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
    const parsed = QStashRetryPayloadSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Payload does not match QStash retry schema" },
        { status: 422 }
      );
    }
    const { queueId, followUps = 0 } = parsed.data;

    try {
      const retry = await new ProcessRetryQueueHandler().execute({
        queueId,
        maxBatchSize: 1,
        timeoutMs: QSTASH_EMAIL_PROVIDER_TIMEOUT_MS,
      });
      if (!retry.success) {
        if (retry.error.code === "QUEUE_STATE_READ_FAILED") {
          await scheduleEmailRetry(queueId, 1, followUps);
        }
        logger.error(
          `QStash email retry failed (${retry.error.code}):`,
          retry.error.details ?? new Error(retry.error.message)
        );
        return NextResponse.json(
          { error: "Failed to process email retry" },
          { status: 503 }
        );
      }
      const result = retry.data;

      let rescheduled = false;
      if (result.processed > 0 && result.succeeded === 0) {
        const state = result.entryState;
        if (state?.status === "RETRYING" || state?.status === "PENDING") {
          rescheduled = await scheduleEmailRetry(
            queueId,
            state.attempts,
            followUps
          );
        }
      }

      return NextResponse.json(
        {
          received: true,
          queueId,
          processed: result.processed,
          succeeded: result.succeeded,
          failed: result.failed,
          rescheduled,
        },
        { status: 200 }
      );
    } catch (err) {
      logger.error("QStash email retry failed:", err);
      return NextResponse.json(
        { error: "Failed to process email retry" },
        { status: 503 }
      );
    }
  },
  {
    auth: "public",
    openApi: {
      summary: "Process a signed Upstash QStash outbound email retry delivery",
      description:
        "Verifies the Upstash-Signature header against QStash signing keys and executes a targeted OutboundEmailQueue retry.",
      headers: {
        "Upstash-Signature": {
          description: "Signed Upstash QStash JWT signature header",
          required: true,
          schema: z.string().min(1),
        },
      },
      requestBody: {
        required: true,
        schema: openApiRef("QStashRetryPayload", QStashRetryPayloadSchema),
      },
      responses: {
        200: {
          description: "Queued email retry processed",
          schema: openApiRef("QStashRetryResponse", QStashRetryResponseSchema),
        },
        202: {
          description: "Delivery acknowledged and ignored outside production",
          schema: openApiRef("QStashRetryResponse", QStashRetryResponseSchema),
        },
        400: {
          description: "Invalid JSON payload",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        401: {
          description: "Invalid Upstash QStash signature",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        422: {
          description: "Payload failed QStash retry schema validation",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
        503: {
          description:
            "QStash verification unconfigured or retry processing failed",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
