import { failBuildOnDataSourceError } from "@/lib/build-integrity";
import { FALLBACK_CASE_STUDIES } from "@/lib/case-studies-data";
import { prisma } from "@/lib/db";
import { env, isBuildPhase } from "@/lib/env";
import { logger } from "@/lib/logger";
import { getScopedRedisKey, isRedisConfigured, redis } from "@/lib/redis";
import { withRedisTimeout } from "@/lib/redis-timeout";
import { createSuccess } from "@/lib/services/service-result";
import {
  mapCaseStudyListItemRecord,
  toCaseStudyListItem,
  type CaseStudyListItem,
  type RawCaseStudyListItemRecord,
} from "../shared";
import type {
  ListCaseStudyListItemsInput,
  ListCaseStudyListItemsResult,
  ListCaseStudyListItemsSpec,
} from "./spec";

export interface ListCaseStudyListItemsPrismaPort {
  $queryRaw<T = unknown>(
    query: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T>;
}

export interface ListCaseStudyListItemsDeps {
  db?: ListCaseStudyListItemsPrismaPort;
}

export class ListCaseStudyListItemsHandler implements ListCaseStudyListItemsSpec {
  private readonly db: ListCaseStudyListItemsPrismaPort;

  constructor(deps: ListCaseStudyListItemsDeps = {}) {
    this.db = deps.db ?? prisma;
  }

  async execute(
    _input?: ListCaseStudyListItemsInput
  ): Promise<ListCaseStudyListItemsResult> {
    const cacheKey = getScopedRedisKey("cs:published_list");

    try {
      const cached = !isRedisConfigured()
        ? null
        : await withRedisTimeout(
            redis.get<CaseStudyListItem[]>(cacheKey),
            1500,
            "Redis getCaseStudyListItems timeout"
          );

      if (Array.isArray(cached) && cached.length > 0) {
        return createSuccess(
          cached.map((item) => ({
            ...item,
            created_at: new Date(item.created_at),
            updated_at: new Date(item.updated_at),
          }))
        );
      }
    } catch {
      // Tolerated, fall through to DB query
    }

    let dbStudies: CaseStudyListItem[] = [];
    try {
      const records = await this.db.$queryRaw<RawCaseStudyListItemRecord[]>`
        SELECT
          id,
          slug,
          title,
          primary_language,
          github_url,
          published,
          simulated_telemetry,
          tags,
          editorial_content,
          hero_image_url,
          created_at,
          updated_at,
          COALESCE(CHAR_LENGTH(architectural_narrative), 0)::int AS narrative_length
        FROM "CaseStudy"
        WHERE published = true
        ORDER BY created_at ASC
      `;
      dbStudies = records.map((r) => mapCaseStudyListItemRecord(r));
    } catch (err) {
      if (env.VERCEL_ENV === "production" && !isBuildPhase()) {
        logger.warn(
          "ListCaseStudyListItemsHandler: Database query failed, using static fallbacks:",
          err
        );
      }
      failBuildOnDataSourceError(
        "CaseStudyService.listCaseStudyListItems",
        err
      );
      return createSuccess(FALLBACK_CASE_STUDIES.map(toCaseStudyListItem));
    }

    const seenSlugs = new Set(dbStudies.map((s) => s.slug));
    const merged: CaseStudyListItem[] = [...dbStudies];

    for (const fallback of FALLBACK_CASE_STUDIES) {
      if (!seenSlugs.has(fallback.slug)) {
        merged.push(toCaseStudyListItem(fallback));
        seenSlugs.add(fallback.slug);
      }
    }

    if (merged.length > 0 && isRedisConfigured()) {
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
