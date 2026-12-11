import { Ratelimit } from "@upstash/ratelimit";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { checkSubmissionAttemptRateLimit } from "@/lib/moderation";
import { getScopedRedisKey, isRedisConfigured, redis } from "@/lib/redis";
import { RedisTimeoutError, withRedisTimeout } from "@/lib/redis-timeout";

/**
 * Default timeout budget in milliseconds for Upstash sliding-window rate-limit checks.
 */
export const DEFAULT_RATE_LIMIT_TIMEOUT_MS = 1500;

/**
 * Options for evaluating a distributed sliding-window rate limit.
 */
export interface DistributedRateLimitOptions {
  /** Endpoint-specific key namespace (for example `ratelimit:contact`). */
  namespace: string;
  /** Anonymous connection hash identifying the requesting client. */
  identifier: string;
  /** Maximum number of allowed requests inside the sliding window. */
  maxAttempts: number;
  /** Sliding window duration in milliseconds. */
  windowMs: number;
  /** Optional Upstash request timeout in milliseconds. */
  timeoutMs?: number;
}

/**
 * Outcome returned by {@link checkDistributedRateLimit}.
 */
export interface DistributedRateLimitResult {
  /** Evaluation state: allowed, rate limited (HTTP 429), or unavailable (HTTP 503). */
  status: "allowed" | "rate_limited" | "unavailable";
  /** Configured request limit for the active window. */
  limit: number;
  /** Remaining requests in the active window. */
  remaining: number;
  /** Unix epoch timestamp in milliseconds when the window resets. */
  resetMs: number;
  /** Recommended retry delay in seconds when blocked or unavailable. */
  retryAfterSeconds: number;
  /** Standard HTTP rate-limit headers ready to attach to the response. */
  headers: Record<string, string>;
  /** Backing store that evaluated the request. */
  source: "redis" | "memory" | "redis_error";
}

interface CachedLimiterEntry {
  limiter: Ratelimit;
  ephemeralCache: Map<string, number>;
}

const limiterCache = new Map<string, CachedLimiterEntry>();

function getOrCreateSlidingWindowLimiter(
  namespace: string,
  maxAttempts: number,
  windowSeconds: number
): Ratelimit {
  const scopedPrefix = getScopedRedisKey(namespace);
  const cacheKey = `${scopedPrefix}:${maxAttempts}:${windowSeconds}`;
  const existing = limiterCache.get(cacheKey);
  if (existing) {
    return existing.limiter;
  }

  const ephemeralCache = new Map<string, number>();
  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(maxAttempts, `${windowSeconds} s`),
    ephemeralCache,
    prefix: scopedPrefix,
  });

  limiterCache.set(cacheKey, { limiter, ephemeralCache });
  return limiter;
}

function evaluateMemoryFallback(
  namespace: string,
  identifier: string,
  maxAttempts: number,
  windowMs: number
): DistributedRateLimitResult {
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
  const check = checkSubmissionAttemptRateLimit(
    `${namespace}:${identifier}`,
    maxAttempts,
    windowMs
  );
  const resetMs = Date.now() + windowMs;
  const resetEpochSeconds = Math.ceil(resetMs / 1000);

  if (check.isRateLimited) {
    return {
      status: "rate_limited",
      limit: maxAttempts,
      remaining: 0,
      resetMs,
      retryAfterSeconds: windowSeconds,
      headers: {
        "Retry-After": String(windowSeconds),
        "X-RateLimit-Limit": String(maxAttempts),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(resetEpochSeconds),
      },
      source: "memory",
    };
  }

  return {
    status: "allowed",
    limit: maxAttempts,
    remaining: check.remaining,
    resetMs,
    retryAfterSeconds: 0,
    headers: {
      "X-RateLimit-Limit": String(maxAttempts),
      "X-RateLimit-Remaining": String(check.remaining),
      "X-RateLimit-Reset": String(resetEpochSeconds),
    },
    source: "memory",
  };
}

/**
 * Evaluates a per-endpoint Upstash Redis sliding-window rate limit with L1 ephemeral caching.
 *
 * Falls back to process-local memory rate limiting when Upstash Redis is not configured,
 * and fails closed with `status: "unavailable"` (HTTP 503) on production Redis errors.
 */
export async function checkDistributedRateLimit(
  options: DistributedRateLimitOptions
): Promise<DistributedRateLimitResult> {
  const {
    namespace,
    identifier,
    maxAttempts,
    windowMs,
    timeoutMs = DEFAULT_RATE_LIMIT_TIMEOUT_MS,
  } = options;

  if (!isRedisConfigured()) {
    return evaluateMemoryFallback(namespace, identifier, maxAttempts, windowMs);
  }

  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
  const limiter = getOrCreateSlidingWindowLimiter(
    namespace,
    maxAttempts,
    windowSeconds
  );

  try {
    const result = await withRedisTimeout(
      limiter.limit(identifier),
      timeoutMs,
      `Upstash rate limit timeout for ${namespace}`
    );

    const remaining = Math.max(0, result.remaining);
    const resetMs = result.reset;
    const resetEpochSeconds = Math.ceil(resetMs / 1000);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((resetMs - Date.now()) / 1000)
    );

    const headers: Record<string, string> = {
      "X-RateLimit-Limit": String(result.limit),
      "X-RateLimit-Remaining": String(remaining),
      "X-RateLimit-Reset": String(resetEpochSeconds),
    };

    if (!result.success) {
      headers["Retry-After"] = String(retryAfterSeconds);
      return {
        status: "rate_limited",
        limit: result.limit,
        remaining: 0,
        resetMs,
        retryAfterSeconds,
        headers,
        source: "redis",
      };
    }

    return {
      status: "allowed",
      limit: result.limit,
      remaining,
      resetMs,
      retryAfterSeconds: 0,
      headers,
      source: "redis",
    };
  } catch (err) {
    const currentEnv = getEnv();
    const isProduction =
      currentEnv.VERCEL_ENV === "production" ||
      currentEnv.NODE_ENV === "production";

    const logMessage = `Distributed rate limit Redis check failed for ${namespace}:`;
    if (err instanceof RedisTimeoutError) {
      logger.warn(logMessage, err, { skipTelemetry: true });
    } else {
      logger.error(logMessage, err);
    }

    if (isProduction) {
      const retryAfterSeconds = Math.min(60, windowSeconds);
      return {
        status: "unavailable",
        limit: maxAttempts,
        remaining: 0,
        resetMs: Date.now() + retryAfterSeconds * 1000,
        retryAfterSeconds,
        headers: {
          "Retry-After": String(retryAfterSeconds),
        },
        source: "redis_error",
      };
    }

    return evaluateMemoryFallback(namespace, identifier, maxAttempts, windowMs);
  }
}

/**
 * Clears cached Upstash Ratelimit instances and L1 ephemeral caches (for unit tests).
 */
export function resetDistributedRateLimiters(): void {
  for (const entry of limiterCache.values()) {
    entry.ephemeralCache.clear();
  }
  limiterCache.clear();
}
