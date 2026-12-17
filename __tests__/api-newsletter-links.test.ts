// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET as confirmGet } from "@/app/api/newsletter/confirm/route";
import {
  GET as unsubscribeGet,
  POST as unsubscribePost,
} from "@/app/api/newsletter/unsubscribe/route";
import { resetSubmissionAttemptRateLimit } from "@/lib/moderation";
import * as rateLimit from "@/lib/rate-limit";
import {
  ConfirmSubscriberHandler,
  UnsubscribeSubscriberHandler,
  createFailure,
  createSuccess,
} from "@/lib/services";

const TOKEN = "a-sufficiently-long-token-value";
const url = (path: string, token = TOKEN) =>
  `http://localhost:3000/api/newsletter/${path}?token=${token}`;

const makeGetRequest = (path: string, token = TOKEN, ip = "203.0.113.10") =>
  new NextRequest(url(path, token), {
    headers: { "x-forwarded-for": ip },
  });

const makeUnsubscribePostRequest = (token = TOKEN, ip = "203.0.113.10") =>
  new NextRequest(url("unsubscribe", token), {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-forwarded-for": ip,
    },
    body: "List-Unsubscribe=One-Click",
  });

describe("newsletter link routes (#841)", () => {
  beforeEach(() => {
    resetSubmissionAttemptRateLimit();
    rateLimit.resetDistributedRateLimiters();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("confirms a subscription and renders an uncached, unindexed page", async () => {
    const confirm = vi
      .spyOn(ConfirmSubscriberHandler.prototype, "execute")
      .mockResolvedValue(createSuccess({ outcome: "confirmed" }));

    const res = await confirmGet(new NextRequest(url("confirm")));

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(await res.text()).toContain("Subscription confirmed");
    expect(confirm).toHaveBeenCalledWith({ token: TOKEN });
  });

  it("answers 404 for an unknown confirmation token", async () => {
    vi.spyOn(ConfirmSubscriberHandler.prototype, "execute").mockResolvedValue(
      createFailure("INVALID_TOKEN", "Unknown confirmation token")
    );
    const res = await confirmGet(new NextRequest(url("confirm")));
    expect(res.status).toBe(404);
  });

  it("renders a branded HTML 503 page when confirmation storage is unavailable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(ConfirmSubscriberHandler.prototype, "execute").mockResolvedValue(
      createFailure("STORAGE_UNAVAILABLE", "Database unreachable", {
        recoverable: true,
        details: new Error("connection timeout"),
      })
    );

    const res = await confirmGet(new NextRequest(url("confirm")));
    expect(res.status).toBe(503);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const html = await res.text();
    expect(html).toContain("Confirmation temporarily unavailable");
    expect(html).toContain("has not been consumed");
  });

  it("rejects a malformed token before touching the service", async () => {
    const confirm = vi.spyOn(ConfirmSubscriberHandler.prototype, "execute");
    const res = await confirmGet(new NextRequest(url("confirm", "short")));
    expect(res.status).toBe(400);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("unsubscribes on a single GET, with no sign-in or second step", async () => {
    const unsubscribe = vi
      .spyOn(UnsubscribeSubscriberHandler.prototype, "execute")
      .mockResolvedValue(createSuccess({ outcome: "unsubscribed" }));

    const res = await unsubscribeGet(new NextRequest(url("unsubscribe")));

    expect(res.status).toBe(200);
    expect(await res.text()).toContain("unsubscribed");
    expect(unsubscribe).toHaveBeenCalledWith({ token: TOKEN });
  });

  it("renders a branded HTML 503 page on GET unsubscribe when storage fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(
      UnsubscribeSubscriberHandler.prototype,
      "execute"
    ).mockResolvedValue(
      createFailure("STORAGE_UNAVAILABLE", "Database unreachable", {
        recoverable: true,
        details: new Error("connection timeout"),
      })
    );

    const res = await unsubscribeGet(new NextRequest(url("unsubscribe")));
    expect(res.status).toBe(503);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(await res.text()).toContain("Unsubscribe temporarily unavailable");
  });

  it("accepts the RFC 8058 one-click POST from mail clients", async () => {
    const unsubscribe = vi
      .spyOn(UnsubscribeSubscriberHandler.prototype, "execute")
      .mockResolvedValue(createSuccess({ outcome: "unsubscribed" }));

    const res = await unsubscribePost(
      new NextRequest(url("unsubscribe"), {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ success: true });
    expect(unsubscribe).toHaveBeenCalledWith({ token: TOKEN });
  });

  it("returns HTTP 404 JSON with Cache-Control: no-store on RFC 8058 POST for an unknown token", async () => {
    vi.spyOn(
      UnsubscribeSubscriberHandler.prototype,
      "execute"
    ).mockResolvedValue(
      createFailure("INVALID_TOKEN", "Unknown unsubscribe token")
    );

    const res = await unsubscribePost(makeUnsubscribePostRequest());

    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "Unknown token" });
  });

  it("returns HTTP 503 JSON on RFC 8058 POST unsubscribe when storage fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(
      UnsubscribeSubscriberHandler.prototype,
      "execute"
    ).mockResolvedValue(
      createFailure("STORAGE_UNAVAILABLE", "Database unreachable", {
        recoverable: true,
        details: new Error("connection timeout"),
      })
    );

    const res = await unsubscribePost(
      new NextRequest(url("unsubscribe"), {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      })
    );

    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: "Unable to process unsubscribe request right now",
    });
  });

  it("hashes tokens with SHA-256 before passing them to checkDistributedRateLimit", async () => {
    const rateLimitSpy = vi.spyOn(rateLimit, "checkDistributedRateLimit");
    vi.spyOn(ConfirmSubscriberHandler.prototype, "execute").mockResolvedValue(
      createSuccess({ outcome: "confirmed" })
    );

    const rawToken = "secret-newsletter-confirm-token-123456";
    const res = await confirmGet(makeGetRequest("confirm", rawToken));

    expect(res.status).toBe(200);
    expect(rateLimitSpy).toHaveBeenCalledTimes(2);
    const [connectionCall, tokenCall] = rateLimitSpy.mock.calls;
    expect(connectionCall[0].namespace).toBe("ratelimit:newsletter:confirm");
    expect(tokenCall[0].namespace).toBe("ratelimit:newsletter:confirm:token");
    expect(tokenCall[0].identifier).toMatch(/^[a-f0-9]{64}$/);
    expect(tokenCall[0].identifier).not.toBe(rawToken);
    expect(tokenCall[0].identifier).not.toContain(rawToken);
  });

  it("throttles GET /api/newsletter/confirm by connection hash before touching the service", async () => {
    const confirm = vi
      .spyOn(ConfirmSubscriberHandler.prototype, "execute")
      .mockResolvedValue(createSuccess({ outcome: "confirmed" }));

    for (let i = 0; i < 20; i += 1) {
      const res = await confirmGet(
        makeGetRequest(
          "confirm",
          `confirm-conn-token-${String(i).padStart(4, "0")}`
        )
      );
      expect(res.status).toBe(200);
    }

    confirm.mockClear();
    const limited = await confirmGet(
      makeGetRequest("confirm", "confirm-conn-token-overflow")
    );

    expect(limited.status).toBe(429);
    expect(limited.headers.get("Content-Type")).toContain("text/html");
    expect(limited.headers.get("Cache-Control")).toBe("no-store");
    expect(limited.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect(limited.headers.get("X-RateLimit-Limit")).toBe("20");
    expect(limited.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(limited.headers.get("X-RateLimit-Reset")).toBeTruthy();
    expect(await limited.text()).toContain("Too many confirmation attempts");
    expect(confirm).not.toHaveBeenCalled();
  });

  it("throttles GET /api/newsletter/confirm by token hash across distinct IPs", async () => {
    const confirm = vi
      .spyOn(ConfirmSubscriberHandler.prototype, "execute")
      .mockResolvedValue(createSuccess({ outcome: "confirmed" }));

    for (let i = 0; i < 10; i += 1) {
      const res = await confirmGet(
        makeGetRequest("confirm", TOKEN, `198.51.100.${i + 1}`)
      );
      expect(res.status).toBe(200);
    }

    confirm.mockClear();
    const limited = await confirmGet(
      makeGetRequest("confirm", TOKEN, "198.51.100.99")
    );

    expect(limited.status).toBe(429);
    expect(limited.headers.get("Content-Type")).toContain("text/html");
    expect(limited.headers.get("Cache-Control")).toBe("no-store");
    expect(limited.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect(limited.headers.get("X-RateLimit-Limit")).toBe("10");
    expect(limited.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(limited.headers.get("X-RateLimit-Reset")).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("throttles GET /api/newsletter/unsubscribe by connection hash before touching the service", async () => {
    const unsubscribe = vi
      .spyOn(UnsubscribeSubscriberHandler.prototype, "execute")
      .mockResolvedValue(createSuccess({ outcome: "unsubscribed" }));

    for (let i = 0; i < 30; i += 1) {
      const res = await unsubscribeGet(
        makeGetRequest(
          "unsubscribe",
          `unsubscribe-conn-token-${String(i).padStart(4, "0")}`
        )
      );
      expect(res.status).toBe(200);
    }

    unsubscribe.mockClear();
    const limited = await unsubscribeGet(
      makeGetRequest("unsubscribe", "unsubscribe-conn-token-overflow")
    );

    expect(limited.status).toBe(429);
    expect(limited.headers.get("Content-Type")).toContain("text/html");
    expect(limited.headers.get("Cache-Control")).toBe("no-store");
    expect(limited.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect(limited.headers.get("X-RateLimit-Limit")).toBe("30");
    expect(limited.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(limited.headers.get("X-RateLimit-Reset")).toBeTruthy();
    expect(await limited.text()).toContain("Too many unsubscribe attempts");
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("throttles GET /api/newsletter/unsubscribe by token hash across distinct IPs", async () => {
    const unsubscribe = vi
      .spyOn(UnsubscribeSubscriberHandler.prototype, "execute")
      .mockResolvedValue(createSuccess({ outcome: "unsubscribed" }));

    for (let i = 0; i < 10; i += 1) {
      const res = await unsubscribeGet(
        makeGetRequest("unsubscribe", TOKEN, `198.51.100.${i + 1}`)
      );
      expect(res.status).toBe(200);
    }

    unsubscribe.mockClear();
    const limited = await unsubscribeGet(
      makeGetRequest("unsubscribe", TOKEN, "198.51.100.99")
    );

    expect(limited.status).toBe(429);
    expect(limited.headers.get("Content-Type")).toContain("text/html");
    expect(limited.headers.get("Cache-Control")).toBe("no-store");
    expect(limited.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect(limited.headers.get("X-RateLimit-Limit")).toBe("10");
    expect(limited.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(limited.headers.get("X-RateLimit-Reset")).toBeTruthy();
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("throttles POST /api/newsletter/unsubscribe by connection hash with JSON 429 and no-store", async () => {
    const unsubscribe = vi
      .spyOn(UnsubscribeSubscriberHandler.prototype, "execute")
      .mockResolvedValue(createSuccess({ outcome: "unsubscribed" }));

    for (let i = 0; i < 30; i += 1) {
      const res = await unsubscribePost(
        makeUnsubscribePostRequest(
          `post-unsub-conn-token-${String(i).padStart(4, "0")}`
        )
      );
      expect(res.status).toBe(200);
    }

    unsubscribe.mockClear();
    const limited = await unsubscribePost(
      makeUnsubscribePostRequest("post-unsub-conn-token-overflow")
    );

    expect(limited.status).toBe(429);
    expect(limited.headers.get("Cache-Control")).toBe("no-store");
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect(limited.headers.get("X-RateLimit-Limit")).toBe("30");
    expect(limited.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(limited.headers.get("X-RateLimit-Reset")).toBeTruthy();
    expect(await limited.json()).toEqual({
      error: "Too many unsubscribe attempts. Please try again later.",
    });
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("throttles POST /api/newsletter/unsubscribe by token hash across distinct IPs", async () => {
    const unsubscribe = vi
      .spyOn(UnsubscribeSubscriberHandler.prototype, "execute")
      .mockResolvedValue(createSuccess({ outcome: "unsubscribed" }));

    for (let i = 0; i < 10; i += 1) {
      const res = await unsubscribePost(
        makeUnsubscribePostRequest(TOKEN, `198.51.100.${i + 1}`)
      );
      expect(res.status).toBe(200);
    }

    unsubscribe.mockClear();
    const limited = await unsubscribePost(
      makeUnsubscribePostRequest(TOKEN, "198.51.100.99")
    );

    expect(limited.status).toBe(429);
    expect(limited.headers.get("Cache-Control")).toBe("no-store");
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect(limited.headers.get("X-RateLimit-Limit")).toBe("10");
    expect(limited.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(limited.headers.get("X-RateLimit-Reset")).toBeTruthy();
    expect(await limited.json()).toEqual({
      error: "Too many unsubscribe attempts. Please try again later.",
    });
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("fails closed with HTTP 503 across all three handlers when distributed rate limiting is unavailable", async () => {
    vi.spyOn(rateLimit, "checkDistributedRateLimit").mockResolvedValue({
      status: "unavailable",
      limit: 20,
      remaining: 0,
      resetMs: Date.now() + 60_000,
      retryAfterSeconds: 60,
      headers: {
        "Retry-After": "60",
      },
      source: "redis_error",
    });

    const confirm = vi.spyOn(ConfirmSubscriberHandler.prototype, "execute");
    const unsubscribe = vi.spyOn(
      UnsubscribeSubscriberHandler.prototype,
      "execute"
    );

    const confirmRes = await confirmGet(makeGetRequest("confirm"));
    expect(confirmRes.status).toBe(503);
    expect(confirmRes.headers.get("Content-Type")).toContain("text/html");
    expect(confirmRes.headers.get("Cache-Control")).toBe("no-store");
    expect(confirmRes.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(confirmRes.headers.get("Retry-After")).toBe("60");
    const confirmHtml = await confirmRes.text();
    expect(confirmHtml).toContain("Confirmation temporarily unavailable");
    expect(confirmHtml).toContain("has not been consumed");

    const unsubGetRes = await unsubscribeGet(makeGetRequest("unsubscribe"));
    expect(unsubGetRes.status).toBe(503);
    expect(unsubGetRes.headers.get("Content-Type")).toContain("text/html");
    expect(unsubGetRes.headers.get("Cache-Control")).toBe("no-store");
    expect(unsubGetRes.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(unsubGetRes.headers.get("Retry-After")).toBe("60");
    expect(await unsubGetRes.text()).toContain(
      "Unsubscribe temporarily unavailable"
    );

    const unsubPostRes = await unsubscribePost(makeUnsubscribePostRequest());
    expect(unsubPostRes.status).toBe(503);
    expect(unsubPostRes.headers.get("Cache-Control")).toBe("no-store");
    expect(unsubPostRes.headers.get("Retry-After")).toBe("60");
    expect(await unsubPostRes.json()).toEqual({
      error:
        "Rate limiting service is temporarily unavailable. Please try again later.",
    });

    expect(confirm).not.toHaveBeenCalled();
    expect(unsubscribe).not.toHaveBeenCalled();
  });
});
