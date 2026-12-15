/**
 * Pure, runtime-agnostic request IP extraction and SHA-256 connection hashing
 * primitives safe for Node, Edge, and client-shared utility graphs.
 * Never logs or persists raw IP addresses.
 */

import { getEnv } from "@/lib/env";

const DEFAULT_FALLBACK_IP = "127.0.0.1";
const MAX_IP_TOKEN_LENGTH = 64;
const MAX_FORWARDED_HEADER_LENGTH = 8192;

export type RequestOrHeaders =
  | Request
  | Headers
  | { headers: Headers | { get(name: string): string | null } }
  | Record<string, string | string[] | undefined>
  | null
  | undefined;

export interface PrivacyHashResult {
  hash: string;
}

/**
 * Safely extracts header value from request objects, Headers, or plain header maps.
 */
export function extractHeaderValue(
  reqOrHeaders: RequestOrHeaders,
  name: string
): string | null | undefined {
  if (!reqOrHeaders) return undefined;

  if (
    "headers" in reqOrHeaders &&
    reqOrHeaders.headers &&
    typeof reqOrHeaders.headers === "object" &&
    "get" in reqOrHeaders.headers &&
    typeof reqOrHeaders.headers.get === "function"
  ) {
    return reqOrHeaders.headers.get(name);
  }

  if ("get" in reqOrHeaders && typeof reqOrHeaders.get === "function") {
    return (reqOrHeaders as Headers).get(name);
  }

  if (typeof reqOrHeaders === "object") {
    const record = reqOrHeaders as Record<
      string,
      string | string[] | undefined
    >;
    const lower = name.toLowerCase();
    const val = record[lower] ?? record[name];
    if (Array.isArray(val)) return val.join(", ");
    return val;
  }

  return undefined;
}

function isValidPort(port: string): boolean {
  if (!/^\d{1,5}$/.test(port)) return false;
  if (port.length > 1 && port.startsWith("0")) return false;
  const num = Number(port);
  return Number.isInteger(num) && num >= 0 && num <= 65535;
}

function isValidIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return false;
    if (part.length > 1 && part.startsWith("0")) return false;
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return false;
  }
  return true;
}

function isValidIpv6Group(group: string): boolean {
  return /^[0-9a-fA-F]{1,4}$/.test(group);
}

function isValidIpv6(ip: string): boolean {
  if (!ip || ip.length > 45 || ip.includes(":::")) return false;
  if (!/^[0-9a-fA-F:.]+$/.test(ip)) return false;

  const doubleColonParts = ip.split("::");
  if (doubleColonParts.length > 2) return false;

  const hasCompression = doubleColonParts.length === 2;
  const leftRaw = doubleColonParts[0] ?? "";
  const rightRaw = hasCompression ? (doubleColonParts[1] ?? "") : "";

  if (leftRaw.includes(".")) {
    // Embedded IPv4 is only valid as the final segment when there is no `::` compression.
    if (hasCompression) return false;
  }

  const leftSegments = leftRaw === "" ? [] : leftRaw.split(":");
  const rightSegments = rightRaw === "" ? [] : rightRaw.split(":");

  if (
    leftSegments.some((seg) => seg === "") ||
    rightSegments.some((seg) => seg === "")
  ) {
    return false;
  }

  let groupCount = 0;

  const validateSegmentList = (
    segments: string[],
    allowTrailingIpv4: boolean
  ): boolean => {
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const isLast = i === segments.length - 1;
      if (allowTrailingIpv4 && isLast && seg.includes(".")) {
        if (!isValidIpv4(seg)) return false;
        groupCount += 2;
      } else {
        if (!isValidIpv6Group(seg)) return false;
        groupCount += 1;
      }
    }
    return true;
  };

  if (hasCompression) {
    if (!validateSegmentList(leftSegments, false)) return false;
    if (!validateSegmentList(rightSegments, true)) return false;
    return groupCount < 8;
  }

  if (!validateSegmentList(leftSegments, true)) return false;
  return groupCount === 8;
}

/**
 * Validates and normalizes a single candidate IPv4 or IPv6 literal,
 * stripping optional brackets and ports while rejecting malformed or oversized values.
 */
function normalizeValidIp(rawToken: string): string | null {
  const token = rawToken.trim();
  if (!token || token.length > MAX_IP_TOKEN_LENGTH) return null;

  // Bracketed IPv6 literal, optionally followed by `:port` (e.g. `[2001:db8::1]:443`).
  if (token.startsWith("[")) {
    const closingIdx = token.indexOf("]");
    if (closingIdx <= 1) return null;
    const host = token.slice(1, closingIdx);
    const remainder = token.slice(closingIdx + 1);
    if (remainder.length > 0) {
      if (!remainder.startsWith(":") || !isValidPort(remainder.slice(1))) {
        return null;
      }
    }
    return isValidIpv6(host) ? host.toLowerCase() : null;
  }

  // Plain IPv4 literal.
  if (isValidIpv4(token)) {
    return token;
  }

  // IPv4 literal with `:port` (single colon).
  const firstColon = token.indexOf(":");
  if (firstColon !== -1 && token.indexOf(":", firstColon + 1) === -1) {
    const host = token.slice(0, firstColon);
    const port = token.slice(firstColon + 1);
    if (isValidIpv4(host) && isValidPort(port)) {
      return host;
    }
    return null;
  }

  // Unbracketed IPv6 literal.
  if (isValidIpv6(token)) {
    return token.toLowerCase();
  }

  return null;
}

function getTrustedProxyHops(): number {
  const configured = getEnv().TRUSTED_PROXY_HOPS;
  if (
    typeof configured === "number" &&
    Number.isInteger(configured) &&
    configured >= 1
  ) {
    return configured;
  }
  return 1;
}

function extractValidIpFromForwardedHeader(
  rawHeader: string | null | undefined,
  trustedHops: number
): string | null {
  if (!rawHeader || rawHeader.length > MAX_FORWARDED_HEADER_LENGTH) {
    return null;
  }

  const validIps: string[] = [];
  for (const part of rawHeader.split(",")) {
    const normalized = normalizeValidIp(part);
    if (normalized) {
      validIps.push(normalized);
    }
  }

  if (validIps.length === 0) return null;

  const targetIndex = Math.max(0, validIps.length - trustedHops);
  return validIps[targetIndex] ?? null;
}

/**
 * Computes a privacy-preserving SHA-256 hash token from client IP / connection info
 * using standard Web Crypto APIs (crypto.subtle), safe for Edge and Node runtimes.
 * Never stores or logs plain-text IP addresses.
 */
export async function generateClientConnectionHash(
  ip: string
): Promise<string> {
  const normalizedIp = ip?.trim() || DEFAULT_FALLBACK_IP;
  const encoder = new TextEncoder();
  const data = encoder.encode(normalizedIp);
  const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Synchronous SHA-256 connection hash helper using native platform crypto,
 * preserving legacy synchronous signatures without custom JS crypto logic.
 */
export function generateClientConnectionHashSync(input: string): string {
  const normalized = input?.trim() || DEFAULT_FALLBACK_IP;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeCrypto = require("crypto");
  return nodeCrypto.createHash("sha256").update(normalized).digest("hex");
}

/**
 * Centralized primary proxy IP extraction routine.
 * Checks `x-vercel-forwarded-for` first, then parses `x-forwarded-for` from right
 * to left using `TRUSTED_PROXY_HOPS`, falls back to `x-real-ip`, and defaults to
 * `127.0.0.1` when no valid IPv4 or IPv6 literal is present.
 * Never logs or retains raw IP addresses.
 */
export function extractClientIp(reqOrHeaders?: RequestOrHeaders): string {
  if (!reqOrHeaders) return DEFAULT_FALLBACK_IP;

  const trustedHops = getTrustedProxyHops();

  const vercelForwardedFor = extractHeaderValue(
    reqOrHeaders,
    "x-vercel-forwarded-for"
  );
  const vercelIp = extractValidIpFromForwardedHeader(vercelForwardedFor, 1);
  if (vercelIp) return vercelIp;

  const rawXff = extractHeaderValue(reqOrHeaders, "x-forwarded-for");
  const xffIp = extractValidIpFromForwardedHeader(rawXff, trustedHops);
  if (xffIp) return xffIp;

  const realIp = extractHeaderValue(reqOrHeaders, "x-real-ip");
  if (realIp) {
    const normalizedRealIp = normalizeValidIp(realIp);
    if (normalizedRealIp) return normalizedRealIp;
  }

  return DEFAULT_FALLBACK_IP;
}

/**
 * Computes the anonymous SHA-256 connection hash for a request from client IP
 * without storing the raw address (#3205). Ignores the User-Agent header and
 * any inbound `x-connection-hash` header so clients cannot rotate or select
 * their own rate-limit bucket.
 */
export async function getConnectionHashFromRequest(
  reqOrHeaders?: RequestOrHeaders
): Promise<string> {
  const ip = extractClientIp(reqOrHeaders);
  return generateClientConnectionHash(ip);
}
