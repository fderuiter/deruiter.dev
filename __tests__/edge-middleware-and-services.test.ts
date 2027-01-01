// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse, type NextFetchEvent } from "next/server";
import { fromPartial } from "@total-typescript/shoehorn";

// Mock database and upstash redis dependencies
vi.mock("@/lib/db", () => {
  return {
    prisma: {
      caseStudy: {
        findMany: vi.fn(),
        create: vi.fn(),
      },
      caseStudyFeedback: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
      },
      caseStudyReaction: {
        groupBy: vi.fn(),
        findMany: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
      },
      telemetryEvent: {
        createMany: vi.fn(),
        groupBy: vi.fn(),
      },
    },
  };
});

const {
  mockLpush,
  mockExpire,
  mockExec,
  mockRpop,
  mockLmove,
  mockLrem,
  mockLrange,
  mockDel,
} = vi.hoisted(() => ({
  mockLpush: vi.fn(),
  mockExpire: vi.fn(),
  mockExec: vi.fn(),
  mockRpop: vi.fn(),
  mockLmove: vi.fn(),
  mockLrem: vi.fn(),
  mockLrange: vi.fn().mockResolvedValue([]),
  mockDel: vi.fn(),
}));

vi.mock("@upstash/redis", () => {
  class MockRedis {
    pipeline() {
      return {
        lpush: mockLpush,
        expire: mockExpire,
        exec: mockExec,
        rpop: mockRpop,
        lmove: mockLmove,
        lrem: mockLrem,
      };
    }
    lrange = mockLrange;
    del = mockDel;
  }
  return { Redis: MockRedis };
});

vi.mock("@upstash/ratelimit", () => {
  return {
    Ratelimit: class {
      static slidingWindow = vi.fn();
      limit = vi.fn().mockResolvedValue({
        success: true,
        limit: 100,
        remaining: 99,
        reset: Date.now() + 60000,
      });
    },
  };
});

import { proxy } from "@/proxy";
import {
  CreateCaseStudyDraftHandler,
  CheckTelemetryRateLimitHandler,
  RecordTelemetryEventHandler,
  SyncBufferedEventsHandler,
} from "@/lib/services";
import {
  generateClientConnectionHash,
  getConnectionHashFromRequest,
  extractClientIp,
} from "@/lib/privacy";
import { checkRequestSubmissionRateLimit } from "@/lib/moderation-server";
import { resetSubmissionAttemptRateLimit } from "@/lib/moderation";
import { validateEnv } from "@/lib/env";
import { createApiHandler } from "@/lib/route-wrapper";
import { SECURITY_HEADERS } from "@/lib/security-headers";
import { prisma } from "@/lib/db";
import { z } from "zod";

describe("Next.js 16 Proxy & Modular Domain Services Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Proxy & Security Headers", () => {
    it("attaches all standard HTTP security headers to API responses", async () => {
      const req = new NextRequest("http://localhost/api/case-studies", {
        headers: { "x-forwarded-for": "203.0.113.195" },
      });

      const mockEvent = fromPartial<NextFetchEvent>({
        waitUntil: vi.fn(),
        passThroughOnException: vi.fn(),
      });

      const res = await proxy(req, mockEvent);

      expect(res).toBeDefined();
      Object.entries(SECURITY_HEADERS).forEach(([header, value]) => {
        if (header === "Content-Security-Policy") {
          expect(res?.headers.get(header)).toBeTruthy();
        } else {
          expect(res?.headers.get(header)).toBe(value);
        }
      });
      const csp = res?.headers.get("Content-Security-Policy");
      const scriptDirective = csp
        ?.split(";")
        .find((d) => d.trim().startsWith("script-src"));
      expect(scriptDirective).toContain("'self'");
      expect(scriptDirective).not.toContain("*");
      expect(scriptDirective).not.toContain("'unsafe-eval'");
    });

    it("generates privacy-preserving SHA-256 client token without leaking raw IP address", async () => {
      const rawIp = "198.51.100.42";
      const hash = await generateClientConnectionHash(rawIp);

      expect(hash).toHaveLength(64); // SHA-256 hex string length
      expect(hash).not.toContain(rawIp);
    });

    it("extracts client IP from the right-most trusted hop in x-forwarded-for", () => {
      const req = new NextRequest("http://localhost/api/test", {
        headers: { "x-forwarded-for": "203.0.113.9, 198.51.100.7" },
      });
      const ip = extractClientIp(req);
      expect(ip).toBe("198.51.100.7");
    });

    it("prefers x-vercel-forwarded-for over forged x-forwarded-for headers", () => {
      const req = new NextRequest("http://localhost/api/contact", {
        headers: {
          "x-vercel-forwarded-for": "198.51.100.7",
          "x-forwarded-for": "203.0.113.1, 198.51.100.7",
        },
      });
      expect(extractClientIp(req)).toBe("198.51.100.7");
    });

    it("selects the configured TRUSTED_PROXY_HOPS entry from right to left", () => {
      const previous = process.env.TRUSTED_PROXY_HOPS;
      try {
        process.env.TRUSTED_PROXY_HOPS = "2";
        const req = new NextRequest("http://localhost/api/contact", {
          headers: {
            "x-forwarded-for": "203.0.113.9, 198.51.100.7, 10.0.0.1",
          },
        });
        expect(extractClientIp(req)).toBe("198.51.100.7");

        // Fewer entries than configured hops clamps to the earliest valid entry
        const shortReq = new NextRequest("http://localhost/api/contact", {
          headers: { "x-forwarded-for": "198.51.100.7" },
        });
        expect(extractClientIp(shortReq)).toBe("198.51.100.7");
      } finally {
        if (previous === undefined) {
          delete process.env.TRUSTED_PROXY_HOPS;
        } else {
          process.env.TRUSTED_PROXY_HOPS = previous;
        }
      }
    });

    it("validates IPv4/IPv6 literals, strips brackets and ports, and rejects malformed or oversized values", () => {
      expect(
        extractClientIp(
          new Headers({ "x-forwarded-for": "not-an-ip, 198.51.100.7" })
        )
      ).toBe("198.51.100.7");
      expect(
        extractClientIp(
          new Headers({ "x-forwarded-for": "198.51.100.7:54321" })
        )
      ).toBe("198.51.100.7");
      expect(
        extractClientIp(new Headers({ "x-forwarded-for": "[2001:DB8::1]:443" }))
      ).toBe("2001:db8::1");
      expect(
        extractClientIp(
          new Headers({ "x-forwarded-for": "[::ffff:192.0.2.128]" })
        )
      ).toBe("::ffff:192.0.2.128");
      expect(
        extractClientIp(
          new Headers({
            "x-vercel-forwarded-for": "invalid-token",
            "x-forwarded-for": "999.999.999.999, 198.51.100.7:99999",
            "x-real-ip": "198.51.100.42:8080",
          })
        )
      ).toBe("198.51.100.42");
      expect(
        extractClientIp(
          new Headers({
            "x-forwarded-for": "a".repeat(120),
            "x-real-ip": "not-an-ip",
          })
        )
      ).toBe("127.0.0.1");
      expect(
        extractClientIp(
          new Headers({
            "x-forwarded-for": "01.02.03.04, 1:2:3:4:5:6:7::8, fe80::1%eth0",
          })
        )
      ).toBe("127.0.0.1");
    });

    it("validates TRUSTED_PROXY_HOPS in lib/env.ts with default 1", () => {
      expect(validateEnv({}).data.TRUSTED_PROXY_HOPS).toBe(1);
      expect(
        validateEnv({ TRUSTED_PROXY_HOPS: "" }).data.TRUSTED_PROXY_HOPS
      ).toBe(1);
      const valid = validateEnv({ TRUSTED_PROXY_HOPS: "2" });
      expect(valid.success).toBe(true);
      expect(valid.data.TRUSTED_PROXY_HOPS).toBe(2);

      expect(validateEnv({ TRUSTED_PROXY_HOPS: "0" }).success).toBe(false);
      expect(validateEnv({ TRUSTED_PROXY_HOPS: "-1" }).success).toBe(false);
      expect(validateEnv({ TRUSTED_PROXY_HOPS: "1.5" }).success).toBe(false);
      expect(validateEnv({ TRUSTED_PROXY_HOPS: "abc" }).success).toBe(false);
    });

    it("prevents spoofed leftmost x-forwarded-for values from rotating rate-limit buckets", async () => {
      resetSubmissionAttemptRateLimit();

      const hashes = await Promise.all(
        ["203.0.113.1", "203.0.113.2", "203.0.113.3"].map((spoofed) =>
          getConnectionHashFromRequest(
            new NextRequest("http://localhost/api/contact", {
              headers: {
                "x-forwarded-for": `${spoofed}, 198.51.100.7`,
              },
            })
          )
        )
      );
      expect(new Set(hashes).size).toBe(1);

      // In-memory submission limiter trips on the 6th attempt despite rotating leftmost XFF
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const res = checkRequestSubmissionRateLimit(
          new NextRequest("http://localhost/api/contact", {
            headers: {
              "x-forwarded-for": `203.0.113.${attempt}, 198.51.100.7`,
            },
          }),
          5,
          60_000
        );
        expect(res.isRateLimited).toBe(false);
      }
      const blocked = checkRequestSubmissionRateLimit(
        new NextRequest("http://localhost/api/contact", {
          headers: {
            "x-forwarded-for": "203.0.113.99, 198.51.100.7",
          },
        }),
        5,
        60_000
      );
      expect(blocked.isRateLimited).toBe(true);

      // Telemetry handler hashes the same client bucket across rotating leftmost XFF values
      const seenIdentifiers: string[] = [];
      const limiter = {
        limit: vi.fn(async (identifier: string) => {
          seenIdentifiers.push(identifier);
          return {
            success: false,
            limit: 100,
            remaining: 0,
            reset: Date.now() + 60_000,
          };
        }),
      };
      const telemetryHandler = new CheckTelemetryRateLimitHandler({
        getRateLimiter: () => limiter,
      });

      const firstTelemetry = await telemetryHandler.execute({
        request: new NextRequest("http://localhost/api/telemetry", {
          headers: { "x-forwarded-for": "203.0.113.10, 198.51.100.7" },
        }),
      });
      const secondTelemetry = await telemetryHandler.execute({
        request: new NextRequest("http://localhost/api/telemetry", {
          headers: { "x-forwarded-for": "203.0.113.11, 198.51.100.7" },
        }),
      });

      expect(firstTelemetry.success && firstTelemetry.data.limited).toBe(true);
      expect(secondTelemetry.success && secondTelemetry.data.limited).toBe(
        true
      );
      expect(seenIdentifiers).toHaveLength(2);
      expect(seenIdentifiers[0]).toBe(seenIdentifiers[1]);

      resetSubmissionAttemptRateLimit();
    });

    it("hashes only the client IP in the handler and ignores forged x-connection-hash and User-Agent headers (#3205)", async () => {
      const client = {
        "x-forwarded-for": "198.51.100.7",
        "user-agent": "probe/1.0",
      };
      const expected = await generateClientConnectionHash("198.51.100.7");
      const plain = new NextRequest("http://localhost/api/contact", {
        headers: client,
      });
      const forged = new NextRequest("http://localhost/api/contact", {
        headers: { ...client, "x-connection-hash": "attacker-chosen-bucket" },
      });
      const rotatedUa = new NextRequest("http://localhost/api/contact", {
        headers: { ...client, "user-agent": "probe/2.0-rotated" },
      });
      expect(await getConnectionHashFromRequest(plain)).toBe(expected);
      expect(await getConnectionHashFromRequest(forged)).toBe(expected);
      expect(await getConnectionHashFromRequest(rotatedUa)).toBe(expected);
      const other = new NextRequest("http://localhost/api/contact", {
        headers: { ...client, "x-forwarded-for": "198.51.100.8" },
      });
      expect(await getConnectionHashFromRequest(other)).not.toBe(expected);
    });
  });

  describe("CaseStudyService Domain Service", () => {
    it("sanitizes HTML content in submissions before database persistence", async () => {
      const input = {
        title: "XSS Defense Case",
        slug: "xss-defense-case",
        primary_language: "TypeScript",
        editorial_content: "Editorial body <script>alert(1)</script>",
        architectural_narrative:
          "<h3>Heading</h3><iframe src='evil.com'></iframe><p>Safe content</p>",
        tags: "security, xss",
      };

      const mockCreate = vi.mocked(prisma.caseStudy.create);
      mockCreate.mockImplementation(
        (args) =>
          Promise.resolve({
            id: "cuid-1",
            ...(args as { data: Record<string, unknown> }).data,
          }) as ReturnType<typeof prisma.caseStudy.create>
      );

      const submitResult = await new CreateCaseStudyDraftHandler().execute(
        input
      );
      expect(submitResult.success).toBe(true);

      expect(mockCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          editorial_content: expect.not.stringContaining("<script>"),
          architectural_narrative: expect.not.stringContaining("<iframe"),
        }),
      });
    });
  });

  describe("TelemetryService Domain Service", () => {
    it("buffers telemetry events to Redis list with 48h expiration", async () => {
      mockExec.mockResolvedValueOnce([1]);

      const recordResult = await new RecordTelemetryEventHandler().execute({
        projectSlug: "/dashboard",
        eventType: "page_view",
      });
      expect(recordResult.success).toBe(true);
      if (!recordResult.success) return;
      const { event, buffered } = recordResult.data;

      expect(buffered).toBe(true);
      expect(event.projectSlug).toBe("/dashboard");
      expect(mockLpush).toHaveBeenCalledWith(
        "telemetry_buffer",
        expect.objectContaining({
          projectSlug: "/dashboard",
          eventType: "page_view",
        })
      );
      expect(mockExpire).toHaveBeenCalledWith("telemetry_buffer", 172800);
    });

    it("synchronizes buffered telemetry events in batches and skips duplicates", async () => {
      const mockEvents = [
        {
          id: "e-1",
          projectSlug: "/p1",
          eventType: "page_view",
          createdAt: new Date(),
        },
        {
          id: "e-2",
          projectSlug: "/p2",
          eventType: "project_click",
          createdAt: new Date(),
        },
      ];
      mockExec.mockResolvedValueOnce(mockEvents);

      const mockCreateMany = vi.mocked(prisma.telemetryEvent.createMany);
      mockCreateMany.mockResolvedValueOnce({ count: 2 });

      const result = await new SyncBufferedEventsHandler().execute({
        batchSize: 10,
      });

      expect(result).toEqual({
        success: true,
        data: { processed: 2, inserted: 2 },
      });
      expect(mockCreateMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({ id: "e-1" }),
          expect.objectContaining({ id: "e-2" }),
        ]),
        skipDuplicates: true,
      });
    });
  });

  describe("Higher-Order API Route Wrapper", () => {
    it("validates request payload schema and formats 400 validation response", async () => {
      const DummySchema = z.object({
        name: z.string().min(3, "Name too short"),
      });

      const handler = createApiHandler(
        async (_req, { data }) => {
          return NextResponse.json({ success: true, name: data.name });
        },
        { schema: DummySchema, type: "body" }
      );

      const req = new NextRequest("http://localhost/api/test", {
        method: "POST",
        body: JSON.stringify({ name: "a" }),
      });

      const res = await handler(req);
      expect(res.status).toBe(400);

      const json = await res.json();
      expect(json.error).toBe("Validation failed");
      expect(json.details[0].message).toBe("Name too short");
    });

    it("catches unhandled handler exceptions and returns sanitized 500 error", async () => {
      const handler = createApiHandler(async () => {
        throw new Error("Secret DB credentials leaked at /var/app/db.ts");
      });

      const req = new NextRequest("http://localhost/api/test");
      const res = await handler(req);

      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.error).toBe("Internal server error");
      expect(JSON.stringify(json)).not.toContain("/var/app");
    });
  });
});
