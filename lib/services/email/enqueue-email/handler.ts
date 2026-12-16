import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { scheduleEmailRetry } from "@/lib/qstash-retry";
import { createFailure, createSuccess } from "../../service-result";
import {
  BASE_RETRY_DELAY_MS,
  DEFAULT_FROM_EMAIL,
  EMAIL_PRIORITY_HEADER,
  type OutboundEmailStatus,
  type RawEmailOptions,
} from "../shared";
import {
  EnqueueEmailInputSchema,
  type EnqueueEmailBatchResult,
  type EnqueueEmailInput,
  type EnqueueEmailResult,
  type EnqueueEmailSpec,
} from "./spec";

export interface OutboundEmailQueueCreateData {
  to: string;
  from: string;
  replyTo?: string;
  subject: string;
  html: string;
  text?: string;
  tags?: Array<{ name: string; value: string }>;
  headers?: Record<string, string>;
  attempts: number;
  status: OutboundEmailStatus;
  nextRetryAt: Date;
  lastError?: string;
}

export interface EnqueueEmailPrismaPort {
  outboundEmailQueue: {
    create(args: {
      data: OutboundEmailQueueCreateData;
    }): Promise<{ id: string }>;
    createManyAndReturn?(args: {
      data: OutboundEmailQueueCreateData[];
      select?: { id: true };
    }): Promise<Array<{ id: string }>>;
  };
}

export interface EnqueueEmailDeps {
  prisma?: EnqueueEmailPrismaPort;
  scheduleRetry?: typeof scheduleEmailRetry;
}

type ParsedEnqueueEmailInput = ReturnType<typeof EnqueueEmailInputSchema.parse>;

function buildBaseQueueRow(parsedData: ParsedEnqueueEmailInput) {
  const { options, fromAddress } = parsedData;
  const to = Array.isArray(options.to) ? options.to.join(", ") : options.to;
  const from =
    fromAddress || options.from || env.RESEND_FROM_EMAIL || DEFAULT_FROM_EMAIL;
  const headers = options.priority
    ? {
        ...(options.headers ?? {}),
        [EMAIL_PRIORITY_HEADER]: options.priority,
      }
    : (options.headers ?? undefined);

  return {
    to,
    from,
    replyTo: options.replyTo,
    subject: options.subject,
    html: options.html,
    text: options.text,
    tags: options.tags ?? undefined,
    headers,
  };
}

function buildPendingQueueRow(
  parsedData: ParsedEnqueueEmailInput,
  defaultNextRetryAt: Date
): OutboundEmailQueueCreateData {
  return {
    ...buildBaseQueueRow(parsedData),
    attempts: 0,
    status: "PENDING",
    nextRetryAt: parsedData.nextRetryAt ?? defaultNextRetryAt,
  };
}

export class EnqueueEmailHandler implements EnqueueEmailSpec {
  private readonly db: EnqueueEmailPrismaPort;
  private readonly scheduleRetryFn: typeof scheduleEmailRetry;

  constructor(deps?: EnqueueEmailDeps) {
    this.db = deps?.prisma ?? prisma;
    this.scheduleRetryFn = deps?.scheduleRetry ?? scheduleEmailRetry;
  }

  async execute(input: EnqueueEmailInput): Promise<EnqueueEmailResult> {
    const parsed = EnqueueEmailInputSchema.safeParse(input);
    if (!parsed.success) {
      return createFailure(
        "INVALID_INPUT",
        "Invalid outbound email queue payload",
        { recoverable: false, details: parsed.error }
      );
    }

    const { mode, errorReason, nextRetryAt } = parsed.data;

    try {
      if (mode === "retry") {
        const entry = await this.db.outboundEmailQueue.create({
          data: {
            ...buildBaseQueueRow(parsed.data),
            attempts: 1,
            status: "RETRYING",
            nextRetryAt:
              nextRetryAt ?? new Date(Date.now() + BASE_RETRY_DELAY_MS),
            lastError: errorReason || "Initial dispatch failed",
          },
        });
        if (!nextRetryAt) {
          await this.scheduleRetryFn(entry.id, 1);
        }
        return createSuccess({ queueId: entry.id });
      }

      const entry = await this.db.outboundEmailQueue.create({
        data: buildPendingQueueRow(parsed.data, new Date()),
      });
      return createSuccess({ queueId: entry.id });
    } catch (err) {
      logger.error("Failed to enqueue outbound email to database:", err);
      return createFailure(
        "ENQUEUE_FAILED",
        "Failed to persist email to outbound queue",
        { recoverable: true, details: err }
      );
    }
  }

  async enqueuePendingBatch(
    items: RawEmailOptions[],
    meta?: { fromAddress?: string; nextRetryAt?: Date }
  ): Promise<EnqueueEmailBatchResult> {
    if (items.length === 0) {
      return createSuccess({ queueIds: [] });
    }

    const now = new Date();
    const rows: OutboundEmailQueueCreateData[] = [];
    for (const options of items) {
      const parsed = EnqueueEmailInputSchema.safeParse({
        options,
        mode: "pending",
        fromAddress: meta?.fromAddress,
        nextRetryAt: meta?.nextRetryAt,
      });
      if (!parsed.success) {
        return createFailure(
          "INVALID_INPUT",
          "Invalid outbound email queue payload",
          { recoverable: false, details: parsed.error }
        );
      }
      rows.push(buildPendingQueueRow(parsed.data, now));
    }

    if (!this.db.outboundEmailQueue.createManyAndReturn) {
      return createFailure(
        "ENQUEUE_FAILED",
        "Batch email enqueue is not supported by this database client",
        { recoverable: false }
      );
    }

    try {
      const entries = await this.db.outboundEmailQueue.createManyAndReturn({
        data: rows,
        select: { id: true },
      });
      return createSuccess({ queueIds: entries.map((entry) => entry.id) });
    } catch (err) {
      logger.error("Failed to enqueue outbound email batch to database:", err);
      return createFailure(
        "ENQUEUE_FAILED",
        "Failed to persist email batch to outbound queue",
        { recoverable: true, details: err }
      );
    }
  }
}
