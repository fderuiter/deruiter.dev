import crypto from "crypto";
import { Resend } from "resend";
import { z } from "zod";
import { env, getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { getScopedRedisKey } from "@/lib/redis";
import { RedisTimeoutError, withRedisTimeout } from "@/lib/redis-timeout";
import { type OutboundEmailStatus, type SuppressionReason } from "@/lib/db";
import type { ServiceResult } from "../service-result";

export type { OutboundEmailStatus, SuppressionReason };

export const EmailPrioritySchema = z.enum(["critical", "standard"]);
export type EmailPriority = z.infer<typeof EmailPrioritySchema>;

export interface RawEmailOptions {
  to: string | string[];
  from?: string;
  replyTo?: string;
  subject: string;
  html: string;
  text?: string;
  tags?: Array<{ name: string; value: string }>;
  headers?: Record<string, string>;
  skipQueue?: boolean;
  priority?: EmailPriority;
}

export interface EmailQueueEntryState {
  status: OutboundEmailStatus;
  attempts: number;
}

export const EmailRetryErrorCode = z.enum([
  "QUEUE_LEASE_FAILED",
  "QUEUE_UPDATE_FAILED",
  "QUEUE_STATE_READ_FAILED",
  "TRANSPORT_UNCONFIGURED",
]);
export type EmailRetryErrorCode = z.infer<typeof EmailRetryErrorCode>;

export interface EmailRetryCounts {
  processed: number;
  succeeded: number;
  failed: number;
  deferred: number;
  entryState?: EmailQueueEntryState | null;
}

export type RecipientEligibility =
  | { status: "eligible" }
  | { status: "suppressed"; reason: string }
  | { status: "unknown"; code: "SUPPRESSION_LOOKUP_FAILED" };

export const ELIGIBILITY_DEFERRED_REASON =
  "ELIGIBILITY_UNKNOWN: suppression lookup failed before send";

export type EmailRetryResult = ServiceResult<
  EmailRetryCounts,
  EmailRetryErrorCode
>;

export interface SvixVerifyParams {
  payload: string;
  svixId?: string | null;
  svixTimestamp?: string | null;
  svixSignature?: string | null;
  secret?: string;
}

export const DEFAULT_FROM_EMAIL =
  "Frederick de Ruiter <notifications@deruiter.dev>";
export const MAX_RETRY_ATTEMPTS = 5;
export const BASE_RETRY_DELAY_MS = 1000;
export const MAX_RETRY_DELAY_MS = 600000;
export const RETRY_LEASE_MS = 5 * 60 * 1000;
export const MAX_RETRY_BATCH_SIZE = 20;
export const EMAIL_RETRY_BATCH_SIZE = 15;
export const EMAIL_RETRY_CONCURRENCY = 5;
export const EMAIL_PROVIDER_TIMEOUT_MS = 8_000;
export const MIN_EMAIL_PROVIDER_TIMEOUT_MS = 100;

/**
 * Normalizes a caller-supplied email provider timeout to a safe minimum floor.
 */
export function normalizeEmailProviderTimeoutMs(timeoutMs?: number): number {
  if (timeoutMs === undefined || !Number.isFinite(timeoutMs)) {
    return EMAIL_PROVIDER_TIMEOUT_MS;
  }
  return Math.max(MIN_EMAIL_PROVIDER_TIMEOUT_MS, Math.floor(timeoutMs));
}

/**
 * Bounds a Resend provider promise with a timeout, suppressing late rejections
 * and clearing the timeout handle when the promise settles first.
 */
export async function withProviderTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T> {
  const effectiveTimeoutMs = normalizeEmailProviderTimeoutMs(timeoutMs);
  // Suppress late unhandled rejections if the provider settles after timeout.
  promise.catch(() => {});

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new Error(
              `Resend API request timeout after ${effectiveTimeoutMs}ms`
            )
          );
        }, effectiveTimeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
export const EMAIL_QUOTA_STANDARD_SOFT_CAP = 80;
export const EMAIL_QUOTA_CRITICAL_HARD_CAP = 95;
export const EMAIL_QUOTA_TTL_SECONDS = 26 * 60 * 60;
export const EMAIL_QUOTA_TIMEOUT_MS = 1500;
export const EMAIL_PRIORITY_HEADER = "X-Email-Priority";
export const EMAIL_QUOTA_DEFERRED_REASON =
  "EMAIL_QUOTA_EXCEEDED: daily outbound email quota cap reached";
export const EMAIL_QUOTA_UNAVAILABLE_REASON =
  "EMAIL_QUOTA_UNAVAILABLE: daily email quota check failed (Redis unavailable)";

export interface EmailQuotaRedisPort {
  pipeline(): {
    incr(key: string): unknown;
    expire(key: string, seconds: number): unknown;
    exec(): Promise<unknown[]>;
  };
  decr(key: string): Promise<number>;
}

export type DailyEmailQuotaReservation =
  | {
      status: "allowed";
      count: number;
      cap: number;
      quotaKey: string;
    }
  | {
      status: "exceeded";
      cap: number;
      retryAfterSeconds: number;
      nextUtcMidnight: Date;
      quotaKey: string;
    }
  | {
      status: "unavailable";
      cap: number;
      retryAfterSeconds: number;
      quotaKey: string;
    };

/**
 * Returns the daily outbound email cap for a given priority tier.
 */
export function getEmailQuotaCap(priority: EmailPriority): number {
  return priority === "critical"
    ? EMAIL_QUOTA_CRITICAL_HARD_CAP
    : EMAIL_QUOTA_STANDARD_SOFT_CAP;
}

/**
 * Returns the environment-scoped Upstash Redis UTC daily quota key (`email:quota:YYYY-MM-DD`).
 */
export function getUtcEmailQuotaKey(now: Date = new Date()): string {
  const utcDate = now.toISOString().slice(0, 10);
  return getScopedRedisKey(`email:quota:${utcDate}`);
}

/**
 * Returns the next UTC midnight boundary after `now`.
 */
export function getNextUtcMidnight(now: Date = new Date()): Date {
  return new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 1,
      0,
      0,
      0,
      0
    )
  );
}

/**
 * Returns the number of seconds remaining until the next UTC day boundary.
 */
export function getSecondsUntilNextUtcDay(now: Date = new Date()): number {
  const nextUtcMidnightMs = getNextUtcMidnight(now).getTime();
  return Math.max(1, Math.ceil((nextUtcMidnightMs - now.getTime()) / 1000));
}

/**
 * Extracts persisted email priority metadata from queued headers, defaulting to `"standard"`.
 */
export function extractQueuedPriority(
  headers?: Record<string, string>
): EmailPriority {
  if (!headers) return "standard";
  const parsed = EmailPrioritySchema.safeParse(headers[EMAIL_PRIORITY_HEADER]);
  return parsed.success ? parsed.data : "standard";
}

/**
 * Removes internal queue metadata headers before transmitting an email to Resend.
 */
export function stripInternalEmailHeaders(
  headers?: Record<string, string>
): Record<string, string> | undefined {
  if (!headers) return undefined;
  if (!(EMAIL_PRIORITY_HEADER in headers)) return headers;
  const remaining: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (key !== EMAIL_PRIORITY_HEADER) {
      remaining[key] = value;
    }
  }
  return Object.keys(remaining).length > 0 ? remaining : undefined;
}

/**
 * Atomically reserves one outbound email slot against the daily UTC Redis quota.
 * Rolls back via best-effort `DECR` when the priority tier's cap is exceeded so
 * rejected `standard` sends preserve `critical` headroom.
 */
export async function reserveDailyEmailQuota(params: {
  priority: EmailPriority;
  now: Date;
  redisClient: EmailQuotaRedisPort;
  timeoutMs: number;
  logContext: string;
}): Promise<DailyEmailQuotaReservation> {
  const { priority, now, redisClient, timeoutMs, logContext } = params;
  const cap = getEmailQuotaCap(priority);
  const quotaKey = getUtcEmailQuotaKey(now);
  const nextUtcMidnight = getNextUtcMidnight(now);
  const retryAfterSeconds = getSecondsUntilNextUtcDay(now);

  let quotaCount: number | null = null;
  try {
    const pipeline = redisClient.pipeline();
    pipeline.incr(quotaKey);
    pipeline.expire(quotaKey, EMAIL_QUOTA_TTL_SECONDS);
    const pipelineResults = await withRedisTimeout(
      pipeline.exec(),
      timeoutMs,
      "Email daily quota Redis pipeline timeout"
    );
    const parsedCount = Number(pipelineResults?.[0]);
    if (Number.isFinite(parsedCount)) {
      quotaCount = parsedCount;
    }
  } catch (quotaErr) {
    if (quotaErr instanceof RedisTimeoutError) {
      logger.warn(
        `${logContext}: Redis daily quota check timed out for ${quotaKey}:`,
        quotaErr,
        { skipTelemetry: true }
      );
    } else {
      logger.error(
        `${logContext}: Redis daily quota check failed for ${quotaKey}:`,
        quotaErr
      );
    }
  }

  if (quotaCount === null) {
    return {
      status: "unavailable",
      cap,
      retryAfterSeconds: 60,
      quotaKey,
    };
  }

  if (quotaCount > cap) {
    try {
      await withRedisTimeout(
        redisClient.decr(quotaKey),
        timeoutMs,
        "Email daily quota rollback timeout"
      );
    } catch {
      // Best-effort rollback so rejected standard sends preserve critical headroom.
    }

    return {
      status: "exceeded",
      cap,
      retryAfterSeconds,
      nextUtcMidnight,
      quotaKey,
    };
  }

  return {
    status: "allowed",
    count: quotaCount,
    cap,
    quotaKey,
  };
}

let resendClient: Resend | null = null;

export function resetResendClient(): void {
  resendClient = null;
}

export function getEffectiveResendApiKey(): string | undefined {
  const runtimeKey = getEnv().RESEND_API_KEY;
  if (runtimeKey !== undefined) {
    return runtimeKey;
  }
  return env.RESEND_API_KEY;
}

export interface ResendTransportPort {
  emails: {
    send(
      payload: {
        from: string;
        to: string | string[];
        replyTo?: string;
        subject: string;
        html: string;
        text?: string;
        tags?: Array<{ name: string; value: string }>;
        headers?: Record<string, string>;
      },
      options?: { idempotencyKey?: string }
    ): Promise<{
      data?: { id?: string } | null;
      error?: { message: string } | null;
    }>;
  };
}

export function getResendClient(): ResendTransportPort | null {
  if (resendClient) return resendClient as unknown as ResendTransportPort;
  const apiKey = getEffectiveResendApiKey();
  if (!apiKey || apiKey.trim() === "") return null;
  resendClient = new Resend(apiKey);
  return resendClient as unknown as ResendTransportPort;
}

export function shouldSimulateEmailDelivery(
  apiKey: string | undefined
): boolean {
  const currentEnv = getEnv();
  if (
    currentEnv.NODE_ENV === "development" ||
    currentEnv.VERCEL_ENV === "preview" ||
    currentEnv.VERCEL_ENV === "development"
  ) {
    return true;
  }

  if (
    currentEnv.VERCEL_ENV === "production" ||
    currentEnv.NODE_ENV === "production"
  ) {
    return false;
  }

  if (currentEnv.NODE_ENV === "test") {
    return !apiKey?.startsWith("re_test_");
  }

  return false;
}

export function getRetryDelayMs(queueId: string, attempt: number): number {
  const digest = crypto
    .createHash("sha256")
    .update(`${queueId}:${attempt}`)
    .digest();
  const jitterFactor = 0.75 + (digest.readUInt16BE(0) / 65535) * 0.5;
  const exponentialDelay = BASE_RETRY_DELAY_MS * Math.pow(2, attempt);
  return Math.min(
    MAX_RETRY_DELAY_MS,
    Math.round(exponentialDelay * jitterFactor)
  );
}

export function isRetryableEmailError(errorMessage: string): boolean {
  const lower = errorMessage.toLowerCase();
  return (
    lower.includes("429") ||
    lower.includes("rate_limit") ||
    lower.includes("rate limit") ||
    lower.includes("too many requests") ||
    lower.includes("timeout") ||
    lower.includes("network") ||
    lower.includes("econnreset") ||
    lower.includes("fetch failed") ||
    lower.includes("internal server error") ||
    lower.includes("500") ||
    lower.includes("502") ||
    lower.includes("503") ||
    lower.includes("504")
  );
}

export function parseQueuedTags(
  raw: unknown
): Array<{ name: string; value: string }> | undefined {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(value)) return undefined;
  const tags = value.filter(
    (t): t is { name: string; value: string } =>
      !!t &&
      typeof t === "object" &&
      typeof (t as { name?: unknown }).name === "string" &&
      typeof (t as { value?: unknown }).value === "string"
  );
  return tags.length > 0 ? tags : undefined;
}

export function parseQueuedHeaders(
  raw: unknown
): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw as Record<string, unknown>).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string"
  );
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/**
 * Verifies Svix cryptographic signature for incoming Resend deliverability webhooks.
 */
export function verifySvixSignature({
  payload,
  svixId,
  svixTimestamp,
  svixSignature,
  secret,
}: SvixVerifyParams): boolean {
  if (!svixId || !svixTimestamp || !svixSignature) {
    return false;
  }

  const effectiveSecret = secret || getEnv().RESEND_WEBHOOK_SECRET;
  if (!effectiveSecret || effectiveSecret.trim() === "") {
    return false;
  }

  const timestampNum = parseInt(svixTimestamp, 10);
  const nowSec = Math.floor(Date.now() / 1000);
  if (isNaN(timestampNum) || Math.abs(nowSec - timestampNum) > 300) {
    return false;
  }

  try {
    const rawSecret = effectiveSecret.startsWith("whsec_")
      ? effectiveSecret.substring(6)
      : effectiveSecret;
    const secretBuffer = Buffer.from(rawSecret, "base64");

    const toSign = `${svixId}.${svixTimestamp}.${payload}`;
    const expectedHmac = crypto
      .createHmac("sha256", secretBuffer)
      .update(toSign)
      .digest("base64");

    const signatures = svixSignature.split(" ");
    for (const versionedSig of signatures) {
      const [version, sig] = versionedSig.split(",");
      if (version === "v1" && sig) {
        const sigBuffer = Buffer.from(sig, "base64");
        const expectedBuffer = Buffer.from(expectedHmac, "base64");
        if (
          sigBuffer.length === expectedBuffer.length &&
          crypto.timingSafeEqual(sigBuffer, expectedBuffer)
        ) {
          return true;
        }
      }
    }
    return false;
  } catch (err) {
    logger.error("Failed to verify Svix signature:", err);
    return false;
  }
}
