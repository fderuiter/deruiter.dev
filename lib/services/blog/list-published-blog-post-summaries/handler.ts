import { failBuildOnDataSourceError } from "@/lib/build-integrity";
import { prisma } from "@/lib/db";
import { env, isBuildPhase } from "@/lib/env";
import { FALLBACK_BLOG_POST_SUMMARIES } from "@/lib/fallback-blog-posts/summaries";
import { logger } from "@/lib/logger";
import { getScopedRedisKey, isRedisConfigured, redis } from "@/lib/redis";
import { withRedisTimeout } from "@/lib/redis-timeout";
import { createSuccess } from "@/lib/services/service-result";
import {
  compareBlogPostsNewestFirst,
  isValidBlogPostSummary,
  toValidBlogPostSummaries,
  type BlogPostSummaryRecord,
} from "../shared";
import type {
  ListPublishedBlogPostSummariesInput,
  ListPublishedBlogPostSummariesResult,
  ListPublishedBlogPostSummariesSpec,
} from "./spec";

export const BLOG_POST_SUMMARY_SELECT = {
  id: true,
  slug: true,
  title: true,
  dek: true,
  pillar: true,
  tags: true,
  published: true,
  reading_time_minutes: true,
  hero_image_url: true,
  created_at: true,
  updated_at: true,
} as const;

export interface ListPublishedBlogPostSummariesPrismaPort {
  findMany(args: {
    where: { published: true };
    select: {
      id: true;
      slug: true;
      title: true;
      dek: true;
      pillar: true;
      tags: true;
      published: true;
      reading_time_minutes: true;
      hero_image_url: true;
      created_at: true;
      updated_at: true;
    };
    orderBy: { created_at: "desc" };
  }): Promise<BlogPostSummaryRecord[]>;
}

export interface ListPublishedBlogPostSummariesDeps {
  blogPosts?: ListPublishedBlogPostSummariesPrismaPort;
}

export class ListPublishedBlogPostSummariesHandler implements ListPublishedBlogPostSummariesSpec {
  private readonly blogPosts: ListPublishedBlogPostSummariesPrismaPort;

  constructor(deps: ListPublishedBlogPostSummariesDeps = {}) {
    this.blogPosts = deps.blogPosts ?? prisma.blogPost;
  }

  async execute(
    _input?: ListPublishedBlogPostSummariesInput
  ): Promise<ListPublishedBlogPostSummariesResult> {
    const cacheKey = getScopedRedisKey("blog:all_published_summaries");

    try {
      if (isRedisConfigured()) {
        const cached = await withRedisTimeout(
          redis.get<unknown>(cacheKey),
          1500,
          "Redis getAllPublishedBlogPostSummaries timeout"
        );

        if (Array.isArray(cached)) {
          if (cached.length === 0) {
            return createSuccess([]);
          }
          const valid = toValidBlogPostSummaries(cached);
          if (valid.length > 0) {
            valid.sort(compareBlogPostsNewestFirst);
            return createSuccess(valid);
          }
        }
      }
    } catch {
      // Tolerated, fall through to DB query
    }

    const dbSummaries: BlogPostSummaryRecord[] = [];
    const dbSlugs = new Set<string>();

    try {
      const records = await this.blogPosts.findMany({
        where: { published: true },
        select: BLOG_POST_SUMMARY_SELECT,
        orderBy: { created_at: "desc" },
      });

      for (const r of records) {
        dbSlugs.add(r.slug);
        if (r.published) {
          const rawItem = {
            id: r.id,
            slug: r.slug,
            title: r.title,
            dek: r.dek,
            pillar: r.pillar,
            tags: r.tags,
            published: r.published,
            reading_time_minutes: r.reading_time_minutes,
            hero_image_url: r.hero_image_url,
            created_at: new Date(r.created_at),
            updated_at: new Date(r.updated_at),
          };
          dbSummaries.push(...toValidBlogPostSummaries([rawItem]));
        }
      }
    } catch (err) {
      if (env.VERCEL_ENV === "production" && !isBuildPhase()) {
        logger.warn(
          "ListPublishedBlogPostSummariesHandler: Database query failed, using static fallbacks:",
          err
        );
      }
      failBuildOnDataSourceError(
        "BlogPostService.getAllPublishedBlogPostSummaries",
        err
      );
      return createSuccess(
        toValidBlogPostSummaries(
          FALLBACK_BLOG_POST_SUMMARIES.filter((p) => p.published)
        ).sort(compareBlogPostsNewestFirst)
      );
    }

    const merged: BlogPostSummaryRecord[] = [...dbSummaries];

    for (const fallback of FALLBACK_BLOG_POST_SUMMARIES) {
      if (
        fallback.published &&
        !dbSlugs.has(fallback.slug) &&
        isValidBlogPostSummary(fallback)
      ) {
        merged.push(...toValidBlogPostSummaries([fallback]));
        dbSlugs.add(fallback.slug);
      }
    }

    merged.sort(compareBlogPostsNewestFirst);

    if (isRedisConfigured()) {
      try {
        await withRedisTimeout(
          redis.set(cacheKey, merged, { ex: 3600 }),
          1500,
          "Redis cache write timeout"
        );
      } catch {
        // Tolerated
      }
    }

    return createSuccess(merged);
  }
}
