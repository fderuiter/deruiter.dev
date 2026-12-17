import type { NextRequest } from "next/server";
import { getConnectionHashFromRequest } from "@/lib/privacy";
import {
  checkDistributedRateLimit,
  type DistributedRateLimitResult,
} from "@/lib/rate-limit";

type NewsletterTokenAction = "confirm" | "unsubscribe";

interface TokenRateLimitConfig {
  connectionNamespace: string;
  connectionMaxAttempts: number;
  tokenNamespace: string;
  tokenMaxAttempts: number;
  windowMs: number;
}

const NEWSLETTER_TOKEN_RATE_LIMITS: Record<
  NewsletterTokenAction,
  TokenRateLimitConfig
> = {
  confirm: {
    connectionNamespace: "ratelimit:newsletter:confirm",
    connectionMaxAttempts: 20,
    tokenNamespace: "ratelimit:newsletter:confirm:token",
    tokenMaxAttempts: 10,
    windowMs: 600_000,
  },
  unsubscribe: {
    connectionNamespace: "ratelimit:newsletter:unsubscribe",
    connectionMaxAttempts: 30,
    tokenNamespace: "ratelimit:newsletter:unsubscribe:token",
    tokenMaxAttempts: 10,
    windowMs: 600_000,
  },
};

async function hashNewsletterToken(token: string): Promise<string> {
  const encoded = new TextEncoder().encode(token);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Enforces dual sliding-window distributed rate limits on newsletter token routes:
 * first by anonymous client connection hash, then by SHA-256 digest of the token.
 * Raw IP addresses and raw subscriber tokens are never stored in Redis keys.
 */
export async function checkNewsletterTokenRateLimit(
  req: NextRequest,
  action: NewsletterTokenAction,
  token: string
): Promise<DistributedRateLimitResult> {
  const config = NEWSLETTER_TOKEN_RATE_LIMITS[action];
  const connectionHash = await getConnectionHashFromRequest(req);

  const connectionCheck = await checkDistributedRateLimit({
    namespace: config.connectionNamespace,
    identifier: connectionHash,
    maxAttempts: config.connectionMaxAttempts,
    windowMs: config.windowMs,
  });
  if (connectionCheck.status !== "allowed") {
    return connectionCheck;
  }

  const tokenHash = await hashNewsletterToken(token);
  return checkDistributedRateLimit({
    namespace: config.tokenNamespace,
    identifier: tokenHash,
    maxAttempts: config.tokenMaxAttempts,
    windowMs: config.windowMs,
  });
}
