import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { isRedisConfigured, redis } from "@/lib/redis";
import { RedisTimeoutError, withRedisTimeout } from "@/lib/redis-timeout";
import { generateId } from "@/lib/utils";
import { createFailure, createSuccess } from "../../service-result";
import {
  CheckRecipientEligibilityHandler,
  type CheckRecipientEligibilityPrismaPort,
} from "../check-recipient-eligibility/handler";
import type { CheckRecipientEligibilitySpec } from "../check-recipient-eligibility/spec";
import {
  EnqueueEmailHandler,
  type EnqueueEmailPrismaPort,
} from "../enqueue-email/handler";
import type { EnqueueEmailSpec } from "../enqueue-email/spec";
import {
  DEFAULT_FROM_EMAIL,
  ELIGIBILITY_DEFERRED_REASON,
  EMAIL_PROVIDER_TIMEOUT_MS,
  EMAIL_QUOTA_DEFERRED_REASON,
  EMAIL_QUOTA_TIMEOUT_MS,
  EMAIL_QUOTA_TTL_SECONDS,
  getEffectiveResendApiKey,
  getEmailQuotaCap,
  getResendClient,
  getSecondsUntilNextUtcDay,
  getUtcEmailQuotaKey,
  isRetryableEmailError,
  shouldSimulateEmailDelivery,
  type ResendTransportPort,
} from "../shared";
import {
  SendRawEmailInputSchema,
  type SendRawEmailInput,
  type SendRawEmailResult,
  type SendRawEmailSpec,
} from "./spec";

export interface EmailQuotaRedisPort {
  pipeline(): {
    incr(key: string): unknown;
    expire(key: string, seconds: number): unknown;
    exec(): Promise<unknown[]>;
  };
  decr(key: string): Promise<number>;
}

export interface SendRawEmailDeps {
  eligibilityHandler?: CheckRecipientEligibilitySpec;
  enqueueHandler?: EnqueueEmailSpec;
  prisma?: CheckRecipientEligibilityPrismaPort & EnqueueEmailPrismaPort;
  getClient?: () => ResendTransportPort | null;
  getApiKey?: () => string | undefined;
  timeoutMs?: number;
  redisClient?: EmailQuotaRedisPort;
  isRedisConfigured?: () => boolean;
  quotaTimeoutMs?: number;
  now?: () => Date;
}

async function withProviderTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T> {
  // Suppress late unhandled rejections if the provider settles after timeout.
  promise.catch(() => {});

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Resend API request timeout after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export class SendRawEmailHandler implements SendRawEmailSpec {
  private readonly eligibilityHandler: CheckRecipientEligibilitySpec;
  private readonly enqueueHandler: EnqueueEmailSpec;
  private readonly resolveClient: () => ResendTransportPort | null;
  private readonly resolveApiKey: () => string | undefined;
  private readonly timeoutMs: number;
  private readonly redisClient: EmailQuotaRedisPort;
  private readonly isRedisConfiguredFn: () => boolean;
  private readonly quotaTimeoutMs: number;
  private readonly nowFn: () => Date;

  constructor(deps?: SendRawEmailDeps) {
    this.eligibilityHandler =
      deps?.eligibilityHandler ??
      new CheckRecipientEligibilityHandler({ prisma: deps?.prisma });
    this.enqueueHandler =
      deps?.enqueueHandler ?? new EnqueueEmailHandler({ prisma: deps?.prisma });
    this.resolveClient = deps?.getClient ?? getResendClient;
    this.resolveApiKey = deps?.getApiKey ?? getEffectiveResendApiKey;
    this.timeoutMs = deps?.timeoutMs ?? EMAIL_PROVIDER_TIMEOUT_MS;
    this.redisClient =
      deps?.redisClient ?? (redis as unknown as EmailQuotaRedisPort);
    this.isRedisConfiguredFn = deps?.isRedisConfigured ?? isRedisConfigured;
    this.quotaTimeoutMs = deps?.quotaTimeoutMs ?? EMAIL_QUOTA_TIMEOUT_MS;
    this.nowFn = deps?.now ?? (() => new Date());
  }

  async execute(input: SendRawEmailInput): Promise<SendRawEmailResult> {
    const parsed = SendRawEmailInputSchema.safeParse(input);
    if (!parsed.success) {
      return createFailure("INVALID_INPUT", "Invalid outbound email payload", {
        recoverable: false,
        details: parsed.error,
      });
    }

    const options = parsed.data;
    const recipients = Array.isArray(options.to) ? options.to : [options.to];
    const fromAddress =
      options.from || env.RESEND_FROM_EMAIL || DEFAULT_FROM_EMAIL;

    try {
      const eligibilityResult = await this.eligibilityHandler.execute({
        recipients,
      });
      if (!eligibilityResult.success) {
        return createFailure("INVALID_INPUT", eligibilityResult.error.message, {
          recoverable: false,
        });
      }

      const eligibility = eligibilityResult.data;
      if (eligibility.status === "suppressed") {
        return createFailure(
          "RECIPIENT_SUPPRESSED",
          `A recipient is suppressed due to previous ${eligibility.reason || "rejection"}.`,
          { recoverable: false }
        );
      }

      if (eligibility.status === "unknown") {
        if (!options.skipQueue) {
          const queued = await this.enqueueHandler.execute({
            options,
            mode: "retry",
            fromAddress,
            errorReason: ELIGIBILITY_DEFERRED_REASON,
          });
          if (queued.success) {
            return createSuccess({
              id: queued.data.queueId,
              queued: true,
              deferred: true,
              queueId: queued.data.queueId,
            });
          }
        }
        return createFailure(
          "RECIPIENT_ELIGIBILITY_UNKNOWN",
          "Recipient eligibility is unknown (suppression lookup failed); message not sent or queued.",
          { recoverable: true }
        );
      }

      const apiKey = this.resolveApiKey();
      if (shouldSimulateEmailDelivery(apiKey)) {
        const simulatedId = generateId("sim_msg_");
        if (env.NODE_ENV === "development") {
          logger.info(
            `\x1b[36m[EmailService // Simulated Delivery]\x1b[0m\n  To: ${Array.isArray(options.to) ? options.to.join(", ") : options.to}\n  Subject: ${options.subject}\n  Simulated ID: ${simulatedId}`
          );
        }
        return createSuccess({ id: simulatedId, simulated: true });
      }

      const client = this.resolveClient();
      if (!client) {
        const errorMsg =
          "Production email transport is unconfigured (missing or blank RESEND_API_KEY)";
        logger.error(errorMsg);

        if (!options.skipQueue) {
          const queued = await this.enqueueHandler.execute({
            options,
            mode: "retry",
            fromAddress,
            errorReason: errorMsg,
          });
          return createFailure("TRANSPORT_UNCONFIGURED", errorMsg, {
            recoverable: true,
            details: {
              queued: queued.success,
              queueId: queued.success ? queued.data.queueId : undefined,
            },
          });
        }

        return createFailure("TRANSPORT_UNCONFIGURED", errorMsg, {
          recoverable: true,
        });
      }

      if (this.isRedisConfiguredFn()) {
        const priority = options.priority ?? "standard";
        const cap = getEmailQuotaCap(priority);
        const now = this.nowFn();
        const quotaKey = getUtcEmailQuotaKey(now);
        const retryAfterSeconds = getSecondsUntilNextUtcDay(now);

        let quotaCount: number | null = null;
        try {
          const pipeline = this.redisClient.pipeline();
          pipeline.incr(quotaKey);
          pipeline.expire(quotaKey, EMAIL_QUOTA_TTL_SECONDS);
          const pipelineResults = await withRedisTimeout(
            pipeline.exec(),
            this.quotaTimeoutMs,
            "Email daily quota Redis pipeline timeout"
          );
          const parsedCount = Number(pipelineResults?.[0]);
          if (Number.isFinite(parsedCount)) {
            quotaCount = parsedCount;
          }
        } catch (quotaErr) {
          if (quotaErr instanceof RedisTimeoutError) {
            logger.warn(
              `SendRawEmailHandler: Redis daily quota check timed out for ${quotaKey}:`,
              quotaErr,
              { skipTelemetry: true }
            );
          } else {
            logger.error(
              `SendRawEmailHandler: Redis daily quota check failed for ${quotaKey}:`,
              quotaErr
            );
          }
        }

        if (quotaCount === null) {
          if (!options.skipQueue) {
            const queued = await this.enqueueHandler.execute({
              options,
              mode: "retry",
              fromAddress,
              errorReason: "Daily email quota check failed (Redis unavailable)",
            });
            if (queued.success) {
              return createSuccess({
                id: queued.data.queueId,
                queued: true,
                deferred: true,
                queueId: queued.data.queueId,
              });
            }
          }
          return createFailure(
            "EMAIL_QUOTA_EXCEEDED",
            "Daily outbound email quota verification is temporarily unavailable.",
            {
              recoverable: true,
              details: {
                priority,
                cap,
                retryAfterSeconds: 60,
                reason: "quota_store_unavailable",
              },
            }
          );
        }

        if (quotaCount > cap) {
          try {
            await withRedisTimeout(
              this.redisClient.decr(quotaKey),
              this.quotaTimeoutMs,
              "Email daily quota rollback timeout"
            );
          } catch {
            // Best-effort rollback so rejected standard sends preserve critical headroom.
          }

          if (!options.skipQueue) {
            const queued = await this.enqueueHandler.execute({
              options,
              mode: "retry",
              fromAddress,
              errorReason: EMAIL_QUOTA_DEFERRED_REASON,
            });
            if (queued.success) {
              return createSuccess({
                id: queued.data.queueId,
                queued: true,
                deferred: true,
                queueId: queued.data.queueId,
              });
            }
          }

          return createFailure(
            "EMAIL_QUOTA_EXCEEDED",
            `Daily outbound email quota cap (${cap}) reached for ${priority} priority.`,
            {
              recoverable: true,
              details: {
                priority,
                cap,
                retryAfterSeconds,
              },
            }
          );
        }
      }

      try {
        const { data, error } = await withProviderTimeout(
          client.emails.send({
            from: fromAddress,
            to: options.to,
            replyTo: options.replyTo,
            subject: options.subject,
            html: options.html,
            text: options.text,
            tags: options.tags,
            headers: options.headers,
          }),
          this.timeoutMs
        );

        if (error) {
          logger.error(
            "Resend API error:",
            new Error(`Resend dispatch error: ${error.message}`)
          );

          if (isRetryableEmailError(error.message) && !options.skipQueue) {
            const queued = await this.enqueueHandler.execute({
              options,
              mode: "retry",
              fromAddress,
              errorReason: error.message,
            });
            if (queued.success) {
              return createSuccess({
                id: queued.data.queueId,
                queued: true,
                queueId: queued.data.queueId,
              });
            }
            return createFailure(
              "STORAGE_UNAVAILABLE",
              `${error.message} (retry could not be queued; message not delivered)`,
              { recoverable: true }
            );
          }

          return createFailure("PROVIDER_REJECTED", error.message, {
            recoverable: false,
          });
        }

        return createSuccess({
          id: data?.id || generateId("msg_"),
        });
      } catch (err) {
        logger.error("EmailService unhandled exception:", err);
        const errorMessage =
          err instanceof Error ? err.message : "Unknown error sending email";

        if (isRetryableEmailError(errorMessage) && !options.skipQueue) {
          const queued = await this.enqueueHandler.execute({
            options,
            mode: "retry",
            fromAddress,
            errorReason: errorMessage,
          });
          if (queued.success) {
            return createSuccess({
              id: queued.data.queueId,
              queued: true,
              queueId: queued.data.queueId,
            });
          }
          return createFailure(
            "STORAGE_UNAVAILABLE",
            `${errorMessage} (retry could not be queued; message not delivered)`,
            { recoverable: true, details: err }
          );
        }

        return createFailure("PROVIDER_REJECTED", errorMessage, {
          recoverable: false,
          details: err,
        });
      }
    } catch (error) {
      return createFailure(
        "STORAGE_UNAVAILABLE",
        "Unexpected outbound email dispatch failure",
        { recoverable: true, details: error }
      );
    }
  }
}
