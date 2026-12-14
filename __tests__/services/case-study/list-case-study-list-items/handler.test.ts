// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FALLBACK_CASE_STUDIES } from "@/lib/case-studies-data";
import { getScopedRedisKey } from "@/lib/redis";

const { mockRedisGet, mockRedisSet, mockRedisConfigured } = vi.hoisted(() => ({
  mockRedisGet: vi.fn(),
  mockRedisSet: vi.fn(),
  mockRedisConfigured: { value: true },
}));

const { mockFailBuildOnDataSourceError } = vi.hoisted(() => ({
  mockFailBuildOnDataSourceError: vi.fn(),
}));

vi.mock("@/lib/redis", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/redis")>("@/lib/redis");
  return {
    ...actual,
    isRedisConfigured: () => mockRedisConfigured.value,
    redis: {
      get: mockRedisGet,
      set: mockRedisSet,
    },
  };
});

vi.mock("@/lib/build-integrity", () => ({
  failBuildOnDataSourceError: mockFailBuildOnDataSourceError,
}));

import {
  ListCaseStudyListItemsHandler,
  type CaseStudyListItem,
  type RawCaseStudyListItemRecord,
} from "@/lib/services";

const ALLOWED_KEYS = [
  "created_at",
  "editorial_content",
  "github_url",
  "hero_image_url",
  "id",
  "narrative_length",
  "primary_language",
  "published",
  "simulated_telemetry",
  "slug",
  "tags",
  "title",
  "updated_at",
];

const EXCLUDED_KEYS = [
  "architectural_narrative",
  "commands_json",
  "playback_json",
  "sections",
  "benchmarks",
  "external_platform_url",
  "external_platform_type",
  "interactive_url",
  "interactive_label",
];

const dbRow: RawCaseStudyListItemRecord = {
  id: "db-list-1",
  slug: "custom-projected-study",
  title: "Custom Projected Study",
  primary_language: "Rust",
  github_url: "https://github.com/fderuiter/custom-projected-study",
  published: true,
  simulated_telemetry: false,
  tags: "rust, sql, projection",
  editorial_content: "A concise editorial summary for list rendering.",
  hero_image_url: "https://example.com/hero.png",
  created_at: new Date("2026-02-01T00:00:00.000Z"),
  updated_at: new Date("2026-02-02T00:00:00.000Z"),
  narrative_length: 4321,
};

describe("ListCaseStudyListItemsHandler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRedisConfigured.value = true;
    mockRedisGet.mockResolvedValue(null);
    mockRedisSet.mockResolvedValue("OK");
  });

  it("returns hydrated Date instances on a Redis cache hit without querying Postgres", async () => {
    const cachedItem = {
      ...dbRow,
      created_at: "2026-02-01T00:00:00.000Z",
      updated_at: "2026-02-02T00:00:00.000Z",
    };
    mockRedisGet.mockResolvedValueOnce([cachedItem]);
    const queryRaw = vi.fn();

    const handler = new ListCaseStudyListItemsHandler({
      db: { $queryRaw: queryRaw },
    });
    const result = await handler.execute();

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(mockRedisGet).toHaveBeenCalledWith(
      getScopedRedisKey("cs:published_list")
    );
    expect(queryRaw).not.toHaveBeenCalled();
    expect(mockRedisSet).not.toHaveBeenCalled();
    expect(result.data).toHaveLength(1);
    expect(result.data[0].created_at).toBeInstanceOf(Date);
    expect(result.data[0].updated_at).toBeInstanceOf(Date);
    expect(result.data[0].created_at.toISOString()).toBe(
      "2026-02-01T00:00:00.000Z"
    );
    expect(result.data[0].narrative_length).toBe(4321);
  });

  it("queries Postgres with CHAR_LENGTH projection on Redis miss, deduplicates by slug, excludes detail fields, and caches with 3600s TTL", async () => {
    const duplicateFallback = FALLBACK_CASE_STUDIES[0];
    const duplicateDbRow: RawCaseStudyListItemRecord = {
      id: "db-override-id",
      slug: duplicateFallback.slug,
      title: `${duplicateFallback.title} (DB Override)`,
      primary_language: duplicateFallback.primary_language,
      github_url: null,
      published: true,
      simulated_telemetry: duplicateFallback.simulated_telemetry,
      tags: duplicateFallback.tags,
      editorial_content: duplicateFallback.editorial_content,
      hero_image_url: null,
      created_at: duplicateFallback.created_at,
      updated_at: duplicateFallback.updated_at,
      narrative_length: 9876,
    };

    const queryRaw = vi.fn().mockResolvedValueOnce([dbRow, duplicateDbRow]);
    const handler = new ListCaseStudyListItemsHandler({
      db: { $queryRaw: queryRaw },
    });
    const result = await handler.execute();

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(queryRaw).toHaveBeenCalledTimes(1);
    const sqlText = (queryRaw.mock.calls[0][0] as TemplateStringsArray).join(
      ""
    );
    expect(sqlText).toContain("CHAR_LENGTH(architectural_narrative)");
    expect(sqlText).toContain("::int AS narrative_length");
    expect(sqlText).not.toContain("commands_json");
    expect(sqlText).not.toContain("playback_json");

    // DB rows come first, followed by non-duplicate fallbacks in order
    expect(result.data).toHaveLength(FALLBACK_CASE_STUDIES.length + 1);
    expect(result.data[0].slug).toBe(dbRow.slug);
    expect(result.data[1].slug).toBe(duplicateFallback.slug);
    expect(result.data[1].title).toBe(
      `${duplicateFallback.title} (DB Override)`
    );
    expect(result.data[1].narrative_length).toBe(9876);
    expect(result.data[1].github_url).toBe(duplicateFallback.github_url);

    // Non-overridden fallbacks compute narrative_length from architectural_narrative.length
    const secondFallback = FALLBACK_CASE_STUDIES[1];
    const mappedFallback = result.data.find(
      (item) => item.slug === secondFallback.slug
    );
    expect(mappedFallback?.narrative_length).toBe(
      secondFallback.architectural_narrative.length
    );

    // Every returned item contains only the 13 projected keys and no excluded keys
    for (const item of result.data) {
      expect(Object.keys(item).sort()).toEqual(ALLOWED_KEYS);
      for (const excluded of EXCLUDED_KEYS) {
        expect(item).not.toHaveProperty(excluded);
      }
    }

    expect(mockRedisSet).toHaveBeenCalledWith(
      getScopedRedisKey("cs:published_list"),
      result.data,
      { ex: 3600 }
    );
  });

  it("falls through to Postgres when Redis read throws", async () => {
    mockRedisGet.mockRejectedValueOnce(new Error("Upstash unreachable"));
    const queryRaw = vi.fn().mockResolvedValueOnce([dbRow]);

    const handler = new ListCaseStudyListItemsHandler({
      db: { $queryRaw: queryRaw },
    });
    const result = await handler.execute();

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(result.data[0].slug).toBe(dbRow.slug);
  });

  it("returns projected fallback items without caching and calls failBuildOnDataSourceError when Postgres fails", async () => {
    const dbError = new Error("Neon connection refused");
    const queryRaw = vi.fn().mockRejectedValueOnce(dbError);

    const handler = new ListCaseStudyListItemsHandler({
      db: { $queryRaw: queryRaw },
    });
    const result = await handler.execute();

    expect(mockFailBuildOnDataSourceError).toHaveBeenCalledWith(
      "CaseStudyService.listCaseStudyListItems",
      dbError
    );
    expect(mockRedisSet).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.data.map((item: CaseStudyListItem) => item.slug)).toEqual(
      FALLBACK_CASE_STUDIES.map((study) => study.slug)
    );
    for (const item of result.data) {
      expect(Object.keys(item).sort()).toEqual(ALLOWED_KEYS);
      for (const excluded of EXCLUDED_KEYS) {
        expect(item).not.toHaveProperty(excluded);
      }
    }
  });
});
