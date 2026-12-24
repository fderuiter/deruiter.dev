import { prisma } from "@/lib/db";
import { clamp } from "@/lib/game-utils";
import { logger } from "@/lib/logger";
import { isRedisConfigured, redis } from "@/lib/redis";
import { createFailure, createSuccess } from "../../service-result";
import type { CheckRecipientEligibilitySpec } from "../check-recipient-eligibility/spec";
import {
  GetSuppressedEmailsHandler,
  type GetSuppressedEmailsPrismaPort,
} from "../get-suppressed-emails/handler";
import type { GetSuppressedEmailsSpec } from "../get-suppressed-emails/spec";
import {
  ELIGIBILITY_DEFERRED_REASON,
  EMAIL_QUOTA_DEFERRED_REASON,
  EMAIL_QUOTA_TIMEOUT_MS,
  EMAIL_QUOTA_UNAVAILABLE_REASON,
  EMAIL_RETRY_CONCURRENCY,
  extractQueuedPriority,
  getEffectiveResendApiKey,
  getResendClient,
  getRetryDelayMs,
  MAX_RETRY_ATTEMPTS,
  MAX_RETRY_BATCH_SIZE,
  normalizeEmailProviderTimeoutMs,
  parseQueuedHeaders,
  parseQueuedTags,
  reserveDailyEmailQuota,
  RETRY_LEASE_MS,
  shouldSimulateEmailDelivery,
  stripInternalEmailHeaders,
  withProviderTimeout,
  type EmailPriority,
  type EmailQueueEntryState,
  type EmailQuotaRedisPort,
  type OutboundEmailStatus,
  type RawEmailOptions,
  type RecipientEligibility,
  type ResendTransportPort,
} from "../shared";
import type {
  ProcessRetryQueueInput,
  ProcessRetryQueueResult,
  ProcessRetryQueueSpec,
} from "./spec";

export interface LeasedQueueRow {
  id: string;
  to: string;
  from: string;
  replyTo: string | null;
  subject: string;
  html: string;
  text: string | null;
  tags: unknown;
  headers?: unknown;
  attempts: number;
  status: OutboundEmailStatus;
  nextRetryAt: Date;
  lastError: string | null;
  dueAt: Date;
}

export interface ProcessRetryQueuePrismaPort extends GetSuppressedEmailsPrismaPort {
  $queryRaw<T = unknown>(
    query: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T>;
  outboundEmailQueue: {
    update(args: {
      where: { id: string };
      data: {
        status?: OutboundEmailStatus;
        attempts?: number;
        nextRetryAt?: Date;
        lastError?: string | null;
        updatedAt?: Date;
      };
    }): Promise<unknown>;
    findUnique(args: {
      where: { id: string };
      select: { status: true; attempts: true };
    }): Promise<EmailQueueEntryState | null>;
  };
}

export interface ProcessRetryQueueDeps {
  prisma?: ProcessRetryQueuePrismaPort;
  suppressedEmailsHandler?: GetSuppressedEmailsSpec;
  eligibilityHandler?: CheckRecipientEligibilitySpec;
  concurrency?: number;
  getClient?: () => ResendTransportPort | null;
  getApiKey?: () => string | undefined;
  redisClient?: EmailQuotaRedisPort;
  isRedisConfigured?: () => boolean;
  quotaTimeoutMs?: number;
  timeoutMs?: number;
}

interface PreparedQueueItem {
  item: LeasedQueueRow;
  rawOptions: RawEmailOptions;
  priority: EmailPriority;
  toRecipients: string[];
  normalizedRecipients: string[];
}

export class ProcessRetryQueueHandler implements ProcessRetryQueueSpec {
  private readonly db: ProcessRetryQueuePrismaPort;
  private readonly suppressedEmailsHandler: GetSuppressedEmailsSpec | null;
  private readonly eligibilityHandler: CheckRecipientEligibilitySpec | null;
  private readonly concurrency: number;
  private readonly resolveClient: () => ResendTransportPort | null;
  private readonly resolveApiKey: () => string | undefined;
  private readonly redisClient: EmailQuotaRedisPort;
  private readonly isRedisConfiguredFn: () => boolean;
  private readonly quotaTimeoutMs: number;
  private readonly timeoutMs: number;

  constructor(deps?: ProcessRetryQueueDeps) {
    this.db =
      deps?.prisma ?? (prisma as unknown as ProcessRetryQueuePrismaPort);
    this.suppressedEmailsHandler =
      deps?.suppressedEmailsHandler ??
      (deps?.eligibilityHandler
        ? null
        : new GetSuppressedEmailsHandler({ prisma: this.db }));
    this.eligibilityHandler = deps?.eligibilityHandler ?? null;
    this.concurrency = clamp(
      deps?.concurrency ?? EMAIL_RETRY_CONCURRENCY,
      1,
      MAX_RETRY_BATCH_SIZE
    );
    this.resolveClient = deps?.getClient ?? getResendClient;
    this.resolveApiKey = deps?.getApiKey ?? getEffectiveResendApiKey;
    this.redisClient =
      deps?.redisClient ?? (redis as unknown as EmailQuotaRedisPort);
    this.isRedisConfiguredFn = deps?.isRedisConfigured ?? isRedisConfigured;
    this.quotaTimeoutMs = deps?.quotaTimeoutMs ?? EMAIL_QUOTA_TIMEOUT_MS;
    this.timeoutMs = normalizeEmailProviderTimeoutMs(deps?.timeoutMs);
  }

  async execute(
    options?: ProcessRetryQueueInput
  ): Promise<ProcessRetryQueueResult> {
    const limit = clamp(
      options?.maxBatchSize || MAX_RETRY_BATCH_SIZE,
      1,
      MAX_RETRY_BATCH_SIZE
    );
    const now = options?.now || new Date();
    const leaseUntil = new Date(now.getTime() + RETRY_LEASE_MS);
    const targetedQueueId = options?.queueId || null;
    const providerTimeoutMs =
      options?.timeoutMs !== undefined
        ? normalizeEmailProviderTimeoutMs(options.timeoutMs)
        : this.timeoutMs;

    let items: LeasedQueueRow[];
    try {
      const rows = await this.db.$queryRaw<LeasedQueueRow[]>`
        WITH due AS (
          SELECT "id", "nextRetryAt" AS "dueAt"
          FROM "OutboundEmailQueue"
          WHERE "status" IN ('PENDING', 'RETRYING')
            AND "nextRetryAt" <= ${now}
            AND (${targetedQueueId}::text IS NULL OR "id" = ${targetedQueueId}::text)
          ORDER BY "nextRetryAt" ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "OutboundEmailQueue" AS q
        SET "nextRetryAt" = ${leaseUntil}, "updatedAt" = ${new Date()}
        FROM due
        WHERE q."id" = due."id"
        RETURNING q.*, due."dueAt"
      `;
      items = [...rows].sort(
        (a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()
      );
    } catch (err) {
      logger.error("Error reading OutboundEmailQueue:", err);
      return createFailure(
        "QUEUE_LEASE_FAILED",
        "Could not lease due rows from the outbound email queue",
        { details: err }
      );
    }

    const apiKey = this.resolveApiKey();
    const isSimulated = shouldSimulateEmailDelivery(apiKey);
    const client = this.resolveClient();

    if (!client && !isSimulated) {
      logger.error(
        "Outbound email retry aborted: production transport is unconfigured (missing or blank RESEND_API_KEY)"
      );
      return createFailure(
        "TRANSPORT_UNCONFIGURED",
        "Production email transport is unconfigured (missing or blank RESEND_API_KEY)",
        { details: { leased: items.length } }
      );
    }

    let succeeded = 0;
    let failed = 0;
    let deferred = 0;
    let trackedEntryState: EmailQueueEntryState | null | undefined = undefined;

    if (items.length > 0) {
      const preparedItems: PreparedQueueItem[] = items.map((item) => {
        const parsedHeaders = parseQueuedHeaders(item.headers);
        const priority = extractQueuedPriority(parsedHeaders);
        const rawOptions: RawEmailOptions = {
          to: item.to.includes(",")
            ? item.to.split(",").map((s) => s.trim())
            : item.to,
          from: item.from,
          replyTo: item.replyTo || undefined,
          subject: item.subject,
          html: item.html,
          text: item.text || undefined,
          tags: parseQueuedTags(item.tags),
          headers: stripInternalEmailHeaders(parsedHeaders),
          skipQueue: true,
          priority,
        };
        const toRecipients = Array.isArray(rawOptions.to)
          ? rawOptions.to
          : [rawOptions.to];
        const normalizedRecipients = toRecipients
          .map((recipient) => recipient.toLowerCase().trim())
          .filter(Boolean);
        return {
          item,
          rawOptions,
          priority,
          toRecipients,
          normalizedRecipients,
        };
      });

      const eligibilityByItem = new Map<string, RecipientEligibility>();

      if (this.suppressedEmailsHandler) {
        const uniqueRecipients = Array.from(
          new Set(preparedItems.flatMap((entry) => entry.normalizedRecipients))
        );
        let suppressedResult: Awaited<
          ReturnType<GetSuppressedEmailsSpec["execute"]>
        >;
        try {
          suppressedResult = await this.suppressedEmailsHandler.execute({
            emails: uniqueRecipients,
          });
        } catch (err) {
          suppressedResult = createFailure(
            "SUPPRESSION_LOOKUP_FAILED",
            "Failed to query email suppression list",
            { details: err }
          );
        }

        if (!suppressedResult.success) {
          logger.error(
            "Suppression lookup failed; deferring leased retry batch:",
            suppressedResult.error.details ?? suppressedResult.error.message
          );
          for (const { item } of preparedItems) {
            eligibilityByItem.set(item.id, {
              status: "unknown",
              code: "SUPPRESSION_LOOKUP_FAILED",
            });
          }
        } else {
          const suppressedSet = suppressedResult.data;
          for (const { item, normalizedRecipients } of preparedItems) {
            const isSuppressed = normalizedRecipients.some((email) =>
              suppressedSet.has(email)
            );
            eligibilityByItem.set(
              item.id,
              isSuppressed
                ? { status: "suppressed", reason: "SUPPRESSED" }
                : { status: "eligible" }
            );
          }
        }
      } else if (this.eligibilityHandler) {
        for (const { item, toRecipients } of preparedItems) {
          try {
            const eligibilityResult = await this.eligibilityHandler.execute({
              recipients: toRecipients,
            });
            eligibilityByItem.set(
              item.id,
              eligibilityResult.success
                ? eligibilityResult.data
                : {
                    status: "unknown",
                    code: "SUPPRESSION_LOOKUP_FAILED",
                  }
            );
          } catch {
            eligibilityByItem.set(item.id, {
              status: "unknown",
              code: "SUPPRESSION_LOOKUP_FAILED",
            });
          }
        }
      }

      const workerCount = Math.min(this.concurrency, preparedItems.length);
      let nextIndex = 0;
      let hasUpdateError = false;
      let updateError: unknown = null;

      const processItem = async ({
        item,
        rawOptions,
        priority,
      }: PreparedQueueItem): Promise<void> => {
        try {
          const eligibility = eligibilityByItem.get(item.id) ?? {
            status: "unknown" as const,
            code: "SUPPRESSION_LOOKUP_FAILED" as const,
          };

          if (eligibility.status === "unknown") {
            const delay = getRetryDelayMs(item.id, Math.max(1, item.attempts));
            await this.db.outboundEmailQueue.update({
              where: { id: item.id },
              data: {
                status: "RETRYING",
                nextRetryAt: new Date(now.getTime() + delay),
                lastError: ELIGIBILITY_DEFERRED_REASON,
              },
            });
            if (targetedQueueId && item.id === targetedQueueId) {
              trackedEntryState = {
                status: "RETRYING",
                attempts: item.attempts,
              };
            }
            deferred++;
            return;
          }

          if (eligibility.status === "suppressed") {
            await this.db.outboundEmailQueue.update({
              where: { id: item.id },
              data: {
                status: "FAILED",
                lastError: "Recipient is on suppression list",
              },
            });
            if (targetedQueueId && item.id === targetedQueueId) {
              trackedEntryState = {
                status: "FAILED",
                attempts: item.attempts,
              };
            }
            failed++;
            return;
          }

          if (isSimulated) {
            await this.db.outboundEmailQueue.update({
              where: { id: item.id },
              data: { status: "DELIVERED", updatedAt: new Date() },
            });
            if (targetedQueueId && item.id === targetedQueueId) {
              trackedEntryState = {
                status: "DELIVERED",
                attempts: item.attempts,
              };
            }
            succeeded++;
            return;
          }

          if (this.isRedisConfiguredFn()) {
            const quota = await reserveDailyEmailQuota({
              priority,
              now,
              redisClient: this.redisClient,
              timeoutMs: this.quotaTimeoutMs,
              logContext: "ProcessRetryQueueHandler",
            });

            if (quota.status === "exceeded") {
              await this.db.outboundEmailQueue.update({
                where: { id: item.id },
                data: {
                  status: "RETRYING",
                  nextRetryAt: quota.nextUtcMidnight,
                  lastError: EMAIL_QUOTA_DEFERRED_REASON,
                },
              });
              if (targetedQueueId && item.id === targetedQueueId) {
                trackedEntryState = {
                  status: "RETRYING",
                  attempts: item.attempts,
                };
              }
              deferred++;
              return;
            }

            if (quota.status === "unavailable") {
              const delay = getRetryDelayMs(
                item.id,
                Math.max(1, item.attempts)
              );
              await this.db.outboundEmailQueue.update({
                where: { id: item.id },
                data: {
                  status: "RETRYING",
                  nextRetryAt: new Date(now.getTime() + delay),
                  lastError: EMAIL_QUOTA_UNAVAILABLE_REASON,
                },
              });
              if (targetedQueueId && item.id === targetedQueueId) {
                trackedEntryState = {
                  status: "RETRYING",
                  attempts: item.attempts,
                };
              }
              deferred++;
              return;
            }
          }

          let sendError: string | null = null;
          try {
            const { error } = await withProviderTimeout(
              client!.emails.send(
                {
                  from: item.from,
                  to: rawOptions.to,
                  replyTo: item.replyTo || undefined,
                  subject: item.subject,
                  html: item.html,
                  text: item.text || undefined,
                  tags: rawOptions.tags,
                  headers: rawOptions.headers,
                },
                { idempotencyKey: `portfolio-email-${item.id}` }
              ),
              providerTimeoutMs
            );
            if (error) {
              sendError = error.message;
            }
          } catch (sendErr) {
            sendError =
              sendErr instanceof Error
                ? sendErr.message
                : "Network dispatch failure";
          }

          if (sendError !== null) {
            const nextAttempts = item.attempts + 1;
            const nextStatus: OutboundEmailStatus =
              nextAttempts >= MAX_RETRY_ATTEMPTS ? "FAILED" : "RETRYING";
            if (nextStatus === "FAILED") {
              await this.db.outboundEmailQueue.update({
                where: { id: item.id },
                data: {
                  status: "FAILED",
                  attempts: nextAttempts,
                  lastError: sendError,
                },
              });
            } else {
              const delay = getRetryDelayMs(item.id, nextAttempts);
              await this.db.outboundEmailQueue.update({
                where: { id: item.id },
                data: {
                  status: "RETRYING",
                  attempts: nextAttempts,
                  nextRetryAt: new Date(now.getTime() + delay),
                  lastError: sendError,
                },
              });
            }
            if (targetedQueueId && item.id === targetedQueueId) {
              trackedEntryState = {
                status: nextStatus,
                attempts: nextAttempts,
              };
            }
            failed++;
            return;
          }

          await this.db.outboundEmailQueue.update({
            where: { id: item.id },
            data: { status: "DELIVERED", updatedAt: new Date() },
          });
          if (targetedQueueId && item.id === targetedQueueId) {
            trackedEntryState = {
              status: "DELIVERED",
              attempts: item.attempts,
            };
          }
          succeeded++;
        } catch (err) {
          if (!hasUpdateError) {
            hasUpdateError = true;
            updateError = err;
          }
        }
      };

      const runWorker = async (): Promise<void> => {
        while (true) {
          if (hasUpdateError) return;
          const currentIndex = nextIndex++;
          if (currentIndex >= preparedItems.length) return;
          try {
            await processItem(preparedItems[currentIndex]);
          } catch (err) {
            if (!hasUpdateError) {
              hasUpdateError = true;
              updateError = err;
            }
            return;
          }
        }
      };

      try {
        await Promise.all(
          Array.from({ length: workerCount }, () => runWorker())
        );
      } catch (err) {
        if (!hasUpdateError) {
          hasUpdateError = true;
          updateError = err;
        }
      }

      if (hasUpdateError) {
        logger.error(
          "Error updating OutboundEmailQueue during retry:",
          updateError
        );
        return createFailure(
          "QUEUE_UPDATE_FAILED",
          "An outbound email queue row could not be updated during retry",
          {
            details: {
              error: updateError,
              succeeded,
              failed,
              deferred,
              leased: items.length,
            },
          }
        );
      }
    }

    if (targetedQueueId && trackedEntryState === undefined) {
      try {
        const row = await this.db.outboundEmailQueue.findUnique({
          where: { id: targetedQueueId },
          select: { status: true, attempts: true },
        });
        trackedEntryState = row ?? null;
      } catch (err) {
        logger.error("Failed to read outbound email queue entry:", err);
        return createFailure(
          "QUEUE_STATE_READ_FAILED",
          "Could not inspect outbound email queue entry state after retry",
          { recoverable: true, details: err }
        );
      }
    }

    return createSuccess({
      processed: items.length,
      succeeded,
      failed,
      deferred,
      ...(targetedQueueId ? { entryState: trackedEntryState ?? null } : {}),
    });
  }
}
