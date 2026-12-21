// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/blog", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/blog")>("@/lib/blog");
  return {
    ...actual,
    getAllPublishedBlogPosts: vi.fn(),
  };
});

vi.mock("@/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import { GET } from "@/app/api/blog/route";
import { getAllPublishedBlogPosts } from "@/lib/blog";
import { BlogPostListResponseSchema } from "@/lib/schemas";

describe("GET /api/blog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns cached published blog post summaries without full HTML bodies", async () => {
    vi.mocked(getAllPublishedBlogPosts).mockResolvedValue([
      {
        slug: "clinical-trial-pipelines",
        title: "Clinical Trial Data Pipelines",
        dek: "Deterministic CDISC validation from protocol to submission.",
        pillar: "clinical-data-engineering",
        tags: ["cdisc", "odm", "sdtm"],
        publishedAt: new Date("2026-11-16T17:00:00.000Z"),
        updatedAt: new Date("2026-11-17T12:00:00.000Z"),
        readingTimeMinutes: 14,
        heroImageUrl: null,
      },
    ]);

    const req = new NextRequest("http://localhost:3000/api/blog", {
      method: "GET",
    });
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(
      "public, s-maxage=300, stale-while-revalidate=3600"
    );

    const payload = await res.json();
    const parsed = BlogPostListResponseSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    expect(payload).toHaveLength(1);
    expect(payload[0]).toEqual({
      slug: "clinical-trial-pipelines",
      title: "Clinical Trial Data Pipelines",
      dek: "Deterministic CDISC validation from protocol to submission.",
      pillar: "clinical-data-engineering",
      pillarLabel: "Clinical Data Engineering & CDISC Standards",
      tags: ["cdisc", "odm", "sdtm"],
      publishedAt: "2026-11-16T17:00:00.000Z",
      updatedAt: "2026-11-17T12:00:00.000Z",
      readingTimeMinutes: 14,
      heroImageUrl: null,
    });
    expect("body" in payload[0]).toBe(false);
  });

  it("returns 500 JSON when getAllPublishedBlogPosts throws", async () => {
    vi.mocked(getAllPublishedBlogPosts).mockRejectedValue(
      new Error("upstream outage")
    );

    const req = new NextRequest("http://localhost:3000/api/blog", {
      method: "GET",
    });
    const res = await GET(req);

    expect(res.status).toBe(500);
    const payload = await res.json();
    expect(payload).toEqual({ error: "Failed to load blog posts" });
  });
});
