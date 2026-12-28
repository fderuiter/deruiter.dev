"use client";

import React, { useMemo, useRef } from "react";
import {
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconSearch,
  IconTag,
  IconX,
} from "@tabler/icons-react";
import { IntentLink } from "@/components/ui/IntentLink";
import { useStudioHashParams } from "@/hooks/useStudioHashParams";
import { CONTENT_PILLARS, type ContentPillar } from "@/lib/blog/types";
import { getContentPillarLabel } from "@/lib/blog/presets";
import { clamp } from "@/lib/utils";

export interface SerializedBlogPostSummary {
  slug: string;
  title: string;
  dek: string;
  pillar: ContentPillar;
  tags: string[];
  publishedAt: string;
  updatedAt: string;
  readingTimeMinutes: number | null;
  heroImageUrl: string | null;
}

interface BlogDispatchIndexProps {
  posts: SerializedBlogPostSummary[];
}

const PILLAR_PARAM = "pillar";
const TAG_PARAM = "tag";
const QUERY_PARAM = "q";
const PAGE_PARAM = "page";
const PAGE_SIZE = 12;

type PaginationItem = number | "ellipsis-start" | "ellipsis-end";

function buildPaginationItems(
  currentPage: number,
  totalPages: number
): PaginationItem[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const items: PaginationItem[] = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 2) {
    items.push("ellipsis-start");
  }
  for (let page = windowStart; page <= windowEnd; page += 1) {
    items.push(page);
  }
  if (windowEnd < totalPages - 1) {
    items.push("ellipsis-end");
  }
  items.push(totalPages);

  return items;
}

function formatUtcDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function BlogDispatchIndex({ posts }: BlogDispatchIndexProps) {
  const { getParam, setParam, setParams } = useStudioHashParams();
  const listTopRef = useRef<HTMLDivElement | null>(null);

  const { availablePillars, pillarCounts } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of posts) {
      if (post.pillar) {
        counts.set(post.pillar, (counts.get(post.pillar) ?? 0) + 1);
      }
    }

    const present = new Set(counts.keys());
    const ordered: string[] = [];
    for (const pillar of CONTENT_PILLARS) {
      if (present.has(pillar)) {
        ordered.push(pillar);
        present.delete(pillar);
      }
    }
    for (const extra of present) {
      ordered.push(extra);
    }

    return { availablePillars: ordered, pillarCounts: counts };
  }, [posts]);

  const requestedPillar = getParam(PILLAR_PARAM, "").trim();
  const selectedPillar = availablePillars.includes(requestedPillar)
    ? requestedPillar
    : "all";

  const selectedTag = getParam(TAG_PARAM, "").trim();
  const normalizedSelectedTag = selectedTag.toLowerCase();

  const searchQuery = getParam(QUERY_PARAM, "");
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const handlePillarSelect = (pillarId: string) => {
    setParams(
      {
        [PILLAR_PARAM]: pillarId === "all" ? null : pillarId,
        [PAGE_PARAM]: null,
      },
      { replace: true }
    );
  };

  const handleTagToggle = (tag: string) => {
    const isSameTag = tag.toLowerCase() === normalizedSelectedTag;
    setParams(
      {
        [TAG_PARAM]: isSameTag ? null : tag,
        [PAGE_PARAM]: null,
      },
      { replace: true }
    );
  };

  const handleClearTag = () => {
    setParams({ [TAG_PARAM]: null, [PAGE_PARAM]: null }, { replace: true });
  };

  const handleQueryChange = (value: string) => {
    setParams(
      {
        [QUERY_PARAM]: value.length > 0 ? value : null,
        [PAGE_PARAM]: null,
      },
      { replace: true }
    );
  };

  const handleClearQuery = () => {
    setParams({ [QUERY_PARAM]: null, [PAGE_PARAM]: null }, { replace: true });
  };

  const handleResetFilters = () => {
    setParams(
      {
        [PILLAR_PARAM]: null,
        [TAG_PARAM]: null,
        [QUERY_PARAM]: null,
        [PAGE_PARAM]: null,
      },
      { replace: true }
    );
  };

  const filteredPosts = useMemo(() => {
    return posts.filter((post) => {
      if (selectedPillar !== "all" && post.pillar !== selectedPillar) {
        return false;
      }
      if (
        normalizedSelectedTag &&
        !post.tags.some((tag) => tag.toLowerCase() === normalizedSelectedTag)
      ) {
        return false;
      }
      if (normalizedQuery) {
        const haystack = [post.title, post.dek, ...post.tags]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) {
          return false;
        }
      }
      return true;
    });
  }, [posts, selectedPillar, normalizedSelectedTag, normalizedQuery]);

  const hasActiveFilters =
    selectedPillar !== "all" ||
    Boolean(selectedTag) ||
    Boolean(normalizedQuery);

  const totalPages = Math.max(1, Math.ceil(filteredPosts.length / PAGE_SIZE));
  const rawPage = getParam(PAGE_PARAM, "").trim();
  const parsedPage = /^\d+$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
  const currentPage = clamp(parsedPage, 1, totalPages);

  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const paginatedPosts = useMemo(
    () => filteredPosts.slice(startIndex, startIndex + PAGE_SIZE),
    [filteredPosts, startIndex]
  );

  const rangeStart = filteredPosts.length === 0 ? 0 : startIndex + 1;
  const rangeEnd = startIndex + paginatedPosts.length;
  const rangeLabel =
    rangeStart === rangeEnd ? `${rangeStart}` : `${rangeStart}-${rangeEnd}`;

  const paginationItems = useMemo(
    () => buildPaginationItems(currentPage, totalPages),
    [currentPage, totalPages]
  );

  const handlePageChange = (nextPage: number) => {
    const clampedPage = clamp(nextPage, 1, totalPages);
    setParam(PAGE_PARAM, clampedPage <= 1 ? null : String(clampedPage), {
      replace: true,
    });
    if (typeof listTopRef.current?.scrollIntoView === "function") {
      const prefersReducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      listTopRef.current.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "start",
      });
    }
  };

  return (
    <div
      ref={listTopRef}
      className="w-full flex flex-col items-center scroll-mt-24"
    >
      {/* Filter Controls */}
      <div className="w-full mb-8 flex flex-col gap-3">
        {/* Keyword Search Input */}
        <div className="relative w-full">
          <IconSearch
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => handleQueryChange(e.target.value)}
            aria-label="Search dispatches by keyword"
            placeholder="Search dispatches by title, summary, or tag..."
            className="w-full min-h-11 rounded-2xl bg-zinc-900/40 border border-zinc-800/80 pl-10 pr-11 py-2.5 text-sm font-mono text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 [&::-webkit-search-cancel-button]:hidden"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={handleClearQuery}
              aria-label="Clear search query"
              className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <IconX className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Filter dispatches by topic pillar"
          className="flex flex-wrap items-center gap-2 p-2 rounded-2xl bg-zinc-900/40 border border-zinc-800/80"
        >
          <button
            type="button"
            onClick={() => handlePillarSelect("all")}
            aria-pressed={selectedPillar === "all"}
            className={`px-3.5 py-2 min-h-11 sm:min-h-[36px] rounded-xl text-xs font-mono font-semibold transition-colors active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 ${
              selectedPillar === "all"
                ? "bg-zinc-950 text-accent border border-accent/40"
                : "text-zinc-300 hover:text-white border border-transparent hover:border-zinc-700/80"
            }`}
          >
            All ({posts.length})
          </button>

          {availablePillars.map((pillarId) => {
            const isActive = selectedPillar === pillarId;
            const pillarCount = pillarCounts.get(pillarId) ?? 0;
            return (
              <button
                key={pillarId}
                type="button"
                onClick={() => handlePillarSelect(pillarId)}
                aria-pressed={isActive}
                className={`px-3.5 py-2 min-h-11 sm:min-h-[36px] rounded-xl text-xs font-mono font-medium transition-colors active:scale-[0.98] cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 ${
                  isActive
                    ? "bg-zinc-950 text-accent border border-accent/40"
                    : "text-zinc-300 hover:text-white border border-transparent hover:border-zinc-700/80"
                }`}
              >
                {getContentPillarLabel(pillarId)} ({pillarCount})
              </button>
            );
          })}
        </div>

        {/* Active Tag Filter & Status Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs font-mono text-zinc-400">
          <p aria-live="polite">
            {filteredPosts.length === 0 ? (
              <>
                Showing <span className="text-zinc-200 font-semibold">0</span>{" "}
                dispatches
                {hasActiveFilters ? ` (${posts.length} total)` : ""}
              </>
            ) : (
              <>
                Showing{" "}
                <span className="text-zinc-200 font-semibold">
                  {rangeLabel}
                </span>{" "}
                of{" "}
                <span className="text-zinc-200 font-semibold">
                  {filteredPosts.length}
                </span>{" "}
                {filteredPosts.length === 1 ? "dispatch" : "dispatches"}
                {hasActiveFilters ? ` (${posts.length} total)` : ""}
              </>
            )}
          </p>

          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-2">
              {selectedTag && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent/10 border border-accent/30 text-accent">
                  <IconTag className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>#{selectedTag}</span>
                  <button
                    type="button"
                    onClick={handleClearTag}
                    aria-label={`Clear tag filter ${selectedTag}`}
                    className="ml-0.5 inline-flex items-center justify-center min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11 rounded-full p-1 hover:bg-accent/20 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <IconX className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </span>
              )}

              <button
                type="button"
                onClick={handleResetFilters}
                className="px-2.5 py-1.5 min-h-11 sm:min-h-0 rounded-lg text-zinc-300 hover:text-accent hover:underline cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Clear all filters
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Filtered Empty State */}
      {filteredPosts.length === 0 ? (
        <div className="text-center p-8 sm:p-12 bg-zinc-900/20 border border-zinc-800/80 border-dashed rounded-2xl w-full">
          <p className="text-sm text-zinc-200 font-medium mb-2">
            No dispatches match the active filters.
          </p>
          <p className="text-xs text-zinc-400 font-mono mb-5">
            Try clearing the selected topic pillar or tag to view all published
            writing.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center justify-center px-4 py-2.5 min-h-11 rounded-xl bg-accent/15 border border-accent/40 text-accent text-xs font-mono font-semibold hover:bg-accent/25 transition-colors active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <>
          {/* Dispatch Grid */}
          <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-6">
            {paginatedPosts.map((post) => {
              const pillarLabel = getContentPillarLabel(post.pillar);
              const formattedDate = formatUtcDate(post.publishedAt);
              const hasReadingTime =
                typeof post.readingTimeMinutes === "number" &&
                post.readingTimeMinutes > 0;
              const visibleTags = post.tags.slice(0, 3);

              return (
                <article
                  key={post.slug}
                  className="flex flex-col justify-between p-6 bg-zinc-900/30 border border-zinc-800/80 rounded-2xl hover:border-accent/40 hover:bg-zinc-900/50 transition-colors min-w-0"
                >
                  <div className="min-w-0">
                    {/* Card Meta Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-medium bg-accent/10 text-accent border border-accent/25 max-w-full">
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                          aria-hidden="true"
                        />
                        <span className="truncate">{pillarLabel}</span>
                      </span>

                      <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400 shrink-0">
                        {formattedDate && (
                          <time dateTime={post.publishedAt}>
                            {formattedDate}
                          </time>
                        )}
                        {formattedDate && hasReadingTime && (
                          <span className="text-zinc-600" aria-hidden="true">
                            •
                          </span>
                        )}
                        {hasReadingTime && (
                          <span className="inline-flex items-center gap-1 text-zinc-300">
                            <IconClock
                              className="w-3.5 h-3.5 text-zinc-400"
                              aria-hidden="true"
                            />
                            {post.readingTimeMinutes} min read
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Title & Summary Link */}
                    <IntentLink
                      href={`/blog/${post.slug}`}
                      className="group/link block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
                    >
                      <h2 className="text-lg font-bold tracking-[-0.02em] text-neutral-100 group-hover/link:text-accent transition-colors mb-2 break-words">
                        {post.title}
                      </h2>
                      <p className="text-sm text-zinc-400 leading-relaxed break-words">
                        {post.dek}
                      </p>
                    </IntentLink>
                  </div>

                  {/* Topic Tags Footer */}
                  {visibleTags.length > 0 && (
                    <div
                      className="mt-5 pt-4 border-t border-zinc-800/70 flex flex-wrap items-center gap-2"
                      role="group"
                      aria-label={`Topics for ${post.title}`}
                    >
                      {visibleTags.map((tag) => {
                        const isTagActive =
                          tag.toLowerCase() === normalizedSelectedTag;
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => handleTagToggle(tag)}
                            aria-pressed={isTagActive}
                            className={`px-2.5 py-1.5 min-h-11 sm:min-h-0 rounded-md text-xs font-mono font-medium border transition-colors active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 ${
                              isTagActive
                                ? "bg-accent/15 border-accent/40 text-accent"
                                : "bg-zinc-900/70 border-zinc-800/90 text-zinc-300 hover:border-accent/40 hover:text-accent"
                            }`}
                          >
                            #{tag}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Numbered Pagination Controls */}
          {totalPages > 1 && (
            <nav
              aria-label="Pagination"
              className="w-full mt-10 flex flex-wrap items-center justify-center gap-2"
            >
              <button
                type="button"
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage <= 1}
                aria-label="Previous page"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-11 min-w-11 rounded-xl text-xs font-mono font-medium border border-zinc-800/80 bg-zinc-900/40 text-zinc-300 transition-colors hover:text-white hover:border-zinc-700/80 active:scale-[0.98] cursor-pointer disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
              >
                <IconChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>Previous</span>
              </button>

              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {paginationItems.map((item) => {
                  if (typeof item !== "number") {
                    return (
                      <span
                        key={item}
                        aria-hidden="true"
                        className="inline-flex items-center justify-center min-h-11 min-w-8 px-1 text-xs font-mono text-zinc-500 select-none"
                      >
                        ...
                      </span>
                    );
                  }

                  const isCurrent = item === currentPage;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => handlePageChange(item)}
                      aria-label={`Page ${item}`}
                      aria-current={isCurrent ? "page" : undefined}
                      className={`inline-flex items-center justify-center px-3 py-2 min-h-11 min-w-11 rounded-xl text-xs font-mono font-semibold transition-colors active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 ${
                        isCurrent
                          ? "bg-zinc-950 text-accent border border-accent/40"
                          : "bg-zinc-900/40 text-zinc-300 border border-zinc-800/80 hover:text-white hover:border-zinc-700/80"
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage >= totalPages}
                aria-label="Next page"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-11 min-w-11 rounded-xl text-xs font-mono font-medium border border-zinc-800/80 bg-zinc-900/40 text-zinc-300 transition-colors hover:text-white hover:border-zinc-700/80 active:scale-[0.98] cursor-pointer disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
              >
                <span>Next</span>
                <IconChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
