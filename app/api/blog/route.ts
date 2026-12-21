import { NextResponse } from "next/server";
import { getAllPublishedBlogPosts, getContentPillarLabel } from "@/lib/blog";
import { BlogPostSummarySchema, ErrorResponseSchema } from "@/lib/schemas";
import { createApiHandler, openApiRef } from "@/lib/route-wrapper";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export const GET = createApiHandler(
  async () => {
    try {
      const posts = await getAllPublishedBlogPosts();
      const summaries = posts.map((post) => ({
        slug: post.slug,
        title: post.title,
        dek: post.dek,
        pillar: post.pillar,
        pillarLabel: getContentPillarLabel(post.pillar),
        tags: post.tags,
        publishedAt: post.publishedAt.toISOString(),
        updatedAt: post.updatedAt.toISOString(),
        readingTimeMinutes: post.readingTimeMinutes,
        heroImageUrl: post.heroImageUrl,
      }));

      return NextResponse.json(summaries, {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        },
      });
    } catch (err) {
      logger.error("API Blog search data fetch failed:", err);
      return NextResponse.json(
        { error: "Failed to load blog posts" },
        { status: 500 }
      );
    }
  },
  {
    auth: "public",
    openApi: {
      summary: "Retrieve published blog post summaries",
      description:
        "Fetches a cached list of published blog post summaries including title, slug, dek, content pillar, tags, and reading time without full HTML bodies.",
      responses: {
        200: {
          description: "Successful retrieval of published blog post summaries",
          schema: {
            arrayOfRef: "BlogPostSummary",
            schema: BlogPostSummarySchema,
          },
        },
        500: {
          description: "Internal server error",
          schema: openApiRef("ErrorResponse", ErrorResponseSchema),
        },
      },
    },
  }
);
