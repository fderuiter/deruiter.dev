/**
 * Server-only moderation rate-limiting helpers.
 * Depends on `@/lib/privacy` (which invokes Node's `require("crypto")`), so
 * this module must never be imported into client-reachable bundles.
 */

import {
  extractClientIp,
  generateClientConnectionHashSync,
  type RequestOrHeaders,
} from "@/lib/privacy";
import { checkSubmissionAttemptRateLimit } from "@/lib/moderation";

/**
 * Synchronously computes anonymous connection hash and checks submission rate limit.
 */
export function checkRequestSubmissionRateLimit(
  reqOrHeaders?: RequestOrHeaders,
  maxAttempts = 10,
  windowMs = 60000
): { isRateLimited: boolean; remaining: number; connectionHash: string } {
  const ip = extractClientIp(reqOrHeaders);
  const hash = generateClientConnectionHashSync(ip);
  const result = checkSubmissionAttemptRateLimit(hash, maxAttempts, windowMs);
  return { ...result, connectionHash: hash };
}
