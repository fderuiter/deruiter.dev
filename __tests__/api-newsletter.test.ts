// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { POST } from "@/app/api/newsletter/route";
import { NextRequest } from "next/server";
import { resetSubmissionAttemptRateLimit } from "@/lib/moderation";
import * as rateLimitModule from "@/lib/rate-limit";
import { SubscribeNewsletterHandler, createSuccess } from "@/lib/services";

describe("API: /api/newsletter Route Handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSubmissionAttemptRateLimit();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const createRequest = (
    body: unknown,
    headers: Record<string, string> = {}
  ) => {
    return new NextRequest("http://localhost:3000/api/newsletter", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.11",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  };

  it("should return 400 for invalid JSON body payload", async () => {
    const req = new NextRequest("http://localhost:3000/api/newsletter", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not-json-payload",
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe("Invalid JSON body payload");
  });

  it("should return 400 if email is missing or malformed", async () => {
    const req = createRequest({ email: "invalid-email-format" });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe("Validation failed");
    expect(data.details).toBeDefined();
  });

  it("should return 429 if rate limit is exceeded for the same connection hash", async () => {
    const validBody = {
      email: "subscriber@example.com",
      _clientTimestamp: Date.now() - 5000,
    };
    vi.spyOn(SubscribeNewsletterHandler.prototype, "execute").mockResolvedValue(
      createSuccess({
        confirmationSent: true,
      })
    );

    // 5 allowed attempts
    for (let i = 0; i < 5; i++) {
      const res = await POST(createRequest(validBody));
      expect(res.status).toBe(201);
    }

    // 6th attempt should be rate limited
    const limitedRes = await POST(createRequest(validBody));
    expect(limitedRes.status).toBe(429);
    const data = await limitedRes.json();
    expect(data.error).toContain("Too many subscription attempts");
  });

  it("should silently absorb honeypot submissions without dispatching email", async () => {
    const spy = vi.spyOn(SubscribeNewsletterHandler.prototype, "execute");

    const req = createRequest({
      email: "bot@spammer.com",
      _gotcha: "http://spam-link.com",
      _clientTimestamp: Date.now() - 10000,
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.simulated).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("should dispatch real handler for fast autofill submissions arriving under 2000ms", async () => {
    const spy = vi
      .spyOn(SubscribeNewsletterHandler.prototype, "execute")
      .mockResolvedValueOnce(
        createSuccess({
          confirmationSent: true,
          simulated: false,
        })
      );

    const req = createRequest({
      email: "fast.autofill@example.com",
      _clientTimestamp: Date.now() - 200,
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.simulated).toBe(false);
    expect(spy).toHaveBeenCalledWith({ email: "fast.autofill@example.com" });
  });

  it("should dispatch real handler when client clock is skewed into the future", async () => {
    const spy = vi
      .spyOn(SubscribeNewsletterHandler.prototype, "execute")
      .mockResolvedValueOnce(
        createSuccess({
          confirmationSent: true,
          simulated: false,
        })
      );

    const req = createRequest({
      email: "clock.skew@example.com",
      _clientTimestamp: Date.now() + 5 * 60 * 1000,
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.simulated).toBe(false);
    expect(spy).toHaveBeenCalledWith({ email: "clock.skew@example.com" });
  });

  it("should process valid subscription and return 201 with success message", async () => {
    const spy = vi
      .spyOn(SubscribeNewsletterHandler.prototype, "execute")
      .mockResolvedValueOnce(
        createSuccess({
          confirmationSent: true,
          simulated: true,
        })
      );

    const req = createRequest({
      email: "systems.architect@example.com",
      _clientTimestamp: Date.now() - 5000,
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    // Double opt-in (#841): the visitor is asked to confirm, and the address is
    // passed on alone.
    expect(data.message).toContain("confirm");
    expect(spy).toHaveBeenCalledWith({
      email: "systems.architect@example.com",
    });
  });

  it("returns 429 before req.json() when a rate-limited caller sends malformed JSON", async () => {
    vi.spyOn(
      rateLimitModule,
      "checkDistributedRateLimit"
    ).mockResolvedValueOnce({
      status: "rate_limited",
      limit: 5,
      remaining: 0,
      resetMs: Date.now() + 60_000,
      retryAfterSeconds: 60,
      headers: {
        "Retry-After": "60",
        "X-RateLimit-Limit": "5",
        "X-RateLimit-Remaining": "0",
      },
      source: "redis",
    });

    const req = new NextRequest("http://localhost:3000/api/newsletter", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.92",
      },
      body: "{not-valid-json",
    });
    const jsonSpy = vi.spyOn(req, "json");

    const res = await POST(req);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(jsonSpy).not.toHaveBeenCalled();
  });

  it("returns fail-closed 503 before req.json() on Redis outage with malformed JSON", async () => {
    vi.spyOn(
      rateLimitModule,
      "checkDistributedRateLimit"
    ).mockResolvedValueOnce({
      status: "unavailable",
      limit: 5,
      remaining: 0,
      resetMs: Date.now() + 60_000,
      retryAfterSeconds: 60,
      headers: { "Retry-After": "60" },
      source: "redis_error",
    });

    const req = new NextRequest("http://localhost:3000/api/newsletter", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.93" },
      body: "{not-valid-json",
    });
    const jsonSpy = vi.spyOn(req, "json");

    const res = await POST(req);
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(jsonSpy).not.toHaveBeenCalled();
  });
});
