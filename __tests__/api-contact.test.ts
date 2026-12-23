// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "@/app/api/contact/route";
import { NextRequest } from "next/server";
import { resetSubmissionAttemptRateLimit } from "@/lib/moderation";
import * as rateLimitModule from "@/lib/rate-limit";
import * as privacyModule from "@/lib/privacy";
import { SendContactInquiryHandler, createSuccess } from "@/lib/services";
import { prisma } from "@/lib/db";

describe("API: /api/contact Route Handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSubmissionAttemptRateLimit();
    // Recipients are known eligible; an unknown lookup defers mail (#3806).
    vi.spyOn(prisma.suppressionList, "findMany").mockResolvedValue([] as never);
  });

  const createRequest = (
    body: unknown,
    headers: Record<string, string> = {}
  ) => {
    return new NextRequest("http://localhost:3000/api/contact", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.10",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  };

  it("should return 400 for invalid JSON body payload", async () => {
    const req = new NextRequest("http://localhost:3000/api/contact", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not-json-string",
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe("Invalid JSON body payload");
  });

  it("should return 400 if validation fails on mandatory fields", async () => {
    const req = createRequest({
      name: "A", // too short
      email: "not-an-email",
      subject: "hi", // too short
      message: "short", // too short
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe("Validation failed");
    expect(data.details).toBeDefined();
    expect(data.details.length).toBeGreaterThanOrEqual(3);
  });

  it("should return 400 with tone error if message violates community guidelines", async () => {
    const req = createRequest({
      name: "Troll User",
      email: "troll@example.com",
      intent: "general",
      subject: "Terrible Website",
      message:
        "This site is a complete piece of shit garbage code waste of time.",
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("community tone standards");
  });

  it("should return 429 if rate limit is exceeded for the same connection hash", async () => {
    const validBody = {
      name: "John Doe",
      email: "john@example.com",
      intent: "consulting",
      subject: "Consulting Project Inquiry",
      message:
        "Hello, I would like to hire you for a clinical EDC consulting project.",
      _elapsedMs: 5000,
    };

    // 5 allowed attempts
    for (let i = 0; i < 5; i++) {
      const res = await POST(createRequest(validBody));
      expect(res.status).toBe(201);
    }

    // 6th attempt should be rate limited
    const limitedRes = await POST(createRequest(validBody));
    expect(limitedRes.status).toBe(429);
    const data = await limitedRes.json();
    expect(data.error).toContain("Too many contact submission attempts");

    // Rotating User-Agent from the same IP must remain rate limited
    for (let i = 1; i <= 3; i++) {
      const rotatedRes = await POST(
        createRequest(validBody, { "user-agent": `rate-limit-probe-${i}` })
      );
      expect(rotatedRes.status).toBe(429);
    }
  });

  it("should return 422 with reason code for honeypot submissions without dispatching email", async () => {
    const spy = vi.spyOn(SendContactInquiryHandler.prototype, "execute");

    const req = createRequest({
      name: "Bot Spammer",
      email: "bot@spammer.com",
      intent: "recruiting",
      subject: "Crypto Investment Opportunity",
      message: "Check out this amazing cryptocurrency opportunity right now.",
      _gotcha: "http://spam-link.com", // honeypot filled
      _elapsedMs: 10000,
    });

    const res = await POST(req);
    expect(res.status).toBe(422);
    const data = await res.json();
    expect(data.reason).toBe("honeypot_triggered");
    expect(typeof data.error).toBe("string");
    expect(data.error.length).toBeGreaterThan(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it("should dispatch real handler for fast autofill submissions arriving under 2000ms", async () => {
    const spy = vi
      .spyOn(SendContactInquiryHandler.prototype, "execute")
      .mockResolvedValueOnce(
        createSuccess({
          adminDelivery: {
            id: "msg_fast_autofill",
            simulated: false,
          },
          confirmationResult: createSuccess({
            id: "msg_fast_confirm",
          }),
        })
      );

    const req = createRequest({
      name: "Fast Autofill User",
      email: "fast@example.com",
      intent: "consulting",
      subject: "Quick Inquiry",
      message: "Autofilled and submitted 200ms after page mount.",
      _elapsedMs: 200,
      _clientTimestamp: Date.now() - 200,
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.messageId).toBe("msg_fast_autofill");
    expect(data.simulated).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("should dispatch real handler when client clock is skewed into the future", async () => {
    const spy = vi
      .spyOn(SendContactInquiryHandler.prototype, "execute")
      .mockResolvedValueOnce(
        createSuccess({
          adminDelivery: {
            id: "msg_clock_skew",
            simulated: false,
          },
          confirmationResult: createSuccess({
            id: "msg_skew_confirm",
          }),
        })
      );

    const req = createRequest({
      name: "Clock Skew User",
      email: "skew@example.com",
      intent: "general",
      subject: "Skewed Clock Inquiry",
      message: "Device clock is five minutes ahead of the server clock.",
      _clientTimestamp: Date.now() + 5 * 60 * 1000,
      _elapsedMs: 3500,
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.messageId).toBe("msg_clock_skew");
    expect(data.simulated).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("should process valid submission and return 201", async () => {
    const spy = vi
      .spyOn(SendContactInquiryHandler.prototype, "execute")
      .mockResolvedValueOnce(
        createSuccess({
          adminDelivery: {
            id: "msg_contact_success",
            simulated: true,
          },
          confirmationResult: createSuccess({
            id: "msg_confirm_success",
          }),
        })
      );

    const req = createRequest({
      name: "Grace Hopper",
      email: "grace@navy.mil",
      intent: "collaboration",
      subject: "Compiler & Proof Architecture",
      message:
        "Let us discuss the deductive logic AST engine and nanosecond verification.",
      _elapsedMs: 5000,
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.messageId).toBe("msg_contact_success");
    expect(spy).toHaveBeenCalled();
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

    const req = new NextRequest("http://localhost:3000/api/contact", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.90",
      },
      body: "{not-valid-json",
    });
    const jsonSpy = vi.spyOn(req, "json");

    const res = await POST(req);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(res.headers.get("X-RateLimit-Limit")).toBe("5");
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

    const req = new NextRequest("http://localhost:3000/api/contact", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.91" },
      body: "{not-valid-json",
    });
    const jsonSpy = vi.spyOn(req, "json");

    const res = await POST(req);
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(jsonSpy).not.toHaveBeenCalled();
  });

  it("hashes the client IP only once per request", async () => {
    const hashSpy = vi.spyOn(privacyModule, "getConnectionHashFromRequest");
    vi.spyOn(
      SendContactInquiryHandler.prototype,
      "execute"
    ).mockResolvedValueOnce(
      createSuccess({
        adminDelivery: { id: "msg_single_hash", simulated: true },
        confirmationResult: createSuccess({ id: "msg_confirm_single" }),
      })
    );

    const res = await POST(
      createRequest({
        name: "Alan Turing",
        email: "alan@bletchley.example",
        intent: "collaboration",
        subject: "Single Hash Verification",
        message: "Verifying that the connection hash is computed only once.",
        _elapsedMs: 5000,
      })
    );

    expect(res.status).toBe(201);
    expect(hashSpy).toHaveBeenCalledTimes(1);
  });
});
