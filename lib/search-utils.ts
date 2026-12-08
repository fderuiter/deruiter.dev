import { clamp } from "@/lib/utils";

export interface SearchItem {
  id: string;
  title: string;
  subtitle: string;
  description?: string;
  badge?: string;
  techStack?: string[];
  tags?: string[];
}

/** Half-open character index range `[start, end)` within a matched string. */
export type MatchRange = readonly [start: number, end: number];

/** Highlight index ranges for rendered text fields of a search result. */
export interface FuzzySearchMatchRanges {
  title: MatchRange[];
  subtitle: MatchRange[];
}

/** Scored search result pairing an item with its ranking score and match ranges. */
export interface ScoredSearchResult<T extends SearchItem> {
  item: T;
  score: number;
  matches: FuzzySearchMatchRanges;
}

interface FieldMatch {
  score: number;
  ranges: MatchRange[];
}

const WORD_BOUNDARY_RE = /[^a-z0-9]/;

function isWordBoundary(text: string, index: number): boolean {
  if (index <= 0) return true;
  const prev = text[index - 1];
  const curr = text[index];
  if (WORD_BOUNDARY_RE.test(prev.toLowerCase())) return true;
  // Treat camelCase transitions as word boundaries as well.
  return prev >= "a" && prev <= "z" && curr >= "A" && curr <= "Z";
}

function mergeIndicesToRanges(indices: number[]): MatchRange[] {
  if (indices.length === 0) return [];
  const ranges: MatchRange[] = [];
  let start = indices[0];
  let end = indices[0] + 1;

  for (let i = 1; i < indices.length; i++) {
    const idx = indices[i];
    if (idx === end) {
      end = idx + 1;
    } else {
      ranges.push([start, end]);
      start = idx;
      end = idx + 1;
    }
  }
  ranges.push([start, end]);
  return ranges;
}

function findWordBoundarySubstring(
  text: string,
  textLower: string,
  queryLower: string
): number {
  let pos = textLower.indexOf(queryLower);
  while (pos !== -1) {
    if (isWordBoundary(text, pos)) {
      return pos;
    }
    pos = textLower.indexOf(queryLower, pos + 1);
  }
  return -1;
}

function findSubsequenceIndices(
  text: string,
  textLower: string,
  queryLower: string
): number[] | null {
  const qLen = queryLower.length;
  const tLen = textLower.length;
  if (qLen === 0 || qLen > tLen) return null;

  // Quick linear check to reject non-subsequences immediately.
  let qi = 0;
  for (let ti = 0; ti < tLen && qi < qLen; ti++) {
    if (textLower[ti] === queryLower[qi]) {
      qi++;
    }
  }
  if (qi < qLen) return null;

  // For long strings, fall back to a fast greedy pass.
  if (qLen > 64 || tLen > 256) {
    const greedy: number[] = [];
    let gq = 0;
    for (let ti = 0; ti < tLen && gq < qLen; ti++) {
      if (textLower[ti] === queryLower[gq]) {
        greedy.push(ti);
        gq++;
      }
    }
    return greedy;
  }

  // Dynamic programming to pick the highest-quality subsequence
  // (preferring word boundaries, consecutive runs, and compact spans).
  const NEG_INF = -1e9;
  const dp: number[][] = Array.from({ length: qLen }, () =>
    new Array<number>(tLen).fill(NEG_INF)
  );
  const parent: number[][] = Array.from({ length: qLen }, () =>
    new Array<number>(tLen).fill(-1)
  );

  for (let ti = 0; ti < tLen; ti++) {
    if (textLower[ti] === queryLower[0]) {
      dp[0][ti] = (isWordBoundary(text, ti) ? 30 : 0) - Math.min(ti, 40);
    }
  }

  for (let i = 1; i < qLen; i++) {
    let bestPrevScore = NEG_INF;
    let bestPrevIdx = -1;

    for (let ti = i; ti < tLen; ti++) {
      // Consider extending from the best previous position < ti.
      const prevCandidate = dp[i - 1][ti - 1];
      if (prevCandidate > bestPrevScore) {
        bestPrevScore = prevCandidate;
        bestPrevIdx = ti - 1;
      }

      if (textLower[ti] !== queryLower[i]) continue;

      const boundaryBonus = isWordBoundary(text, ti) ? 25 : 0;

      // Option A: consecutive match from ti - 1.
      let bestScore = NEG_INF;
      let bestFrom = -1;
      if (dp[i - 1][ti - 1] > NEG_INF) {
        bestScore = dp[i - 1][ti - 1] + 20 + boundaryBonus;
        bestFrom = ti - 1;
      }

      // Option B: non-consecutive match from bestPrevIdx with gap penalty.
      if (bestPrevIdx !== -1 && bestPrevIdx !== ti - 1) {
        const gap = ti - bestPrevIdx - 1;
        const nonConsecScore = bestPrevScore - gap * 2 + boundaryBonus;
        if (nonConsecScore > bestScore) {
          bestScore = nonConsecScore;
          bestFrom = bestPrevIdx;
        }
      }

      dp[i][ti] = bestScore;
      parent[i][ti] = bestFrom;
    }
  }

  let bestEndScore = NEG_INF;
  let bestEndIdx = -1;
  for (let ti = qLen - 1; ti < tLen; ti++) {
    if (dp[qLen - 1][ti] > bestEndScore) {
      bestEndScore = dp[qLen - 1][ti];
      bestEndIdx = ti;
    }
  }

  if (bestEndIdx === -1) return null;

  const indices = new Array<number>(qLen);
  let curr = bestEndIdx;
  for (let i = qLen - 1; i >= 0; i--) {
    indices[i] = curr;
    curr = parent[i][curr];
  }
  return indices;
}

function scoreFieldMatch(
  queryLower: string,
  rawText: unknown,
  allowSubsequence = true
): FieldMatch | null {
  if (typeof rawText !== "string" || !rawText) return null;
  const textLower = rawText.toLowerCase();
  if (!queryLower) return null;

  // Exact match (band: 1000)
  if (textLower === queryLower) {
    return { score: 1000, ranges: [[0, rawText.length]] };
  }

  // Prefix match (band: 800..899)
  if (textLower.startsWith(queryLower)) {
    const lengthPenalty = Math.min(textLower.length - queryLower.length, 99);
    return {
      score: 899 - lengthPenalty,
      ranges: [[0, queryLower.length]],
    };
  }

  // Word-boundary contiguous substring match (band: 650..749)
  const boundaryIdx = findWordBoundarySubstring(rawText, textLower, queryLower);
  if (boundaryIdx !== -1) {
    return {
      score: 749 - Math.min(boundaryIdx, 99),
      ranges: [[boundaryIdx, boundaryIdx + queryLower.length]],
    };
  }

  // Contiguous substring match (band: 500..599)
  const substrIdx = textLower.indexOf(queryLower);
  if (substrIdx !== -1) {
    return {
      score: 599 - Math.min(substrIdx, 99),
      ranges: [[substrIdx, substrIdx + queryLower.length]],
    };
  }

  if (!allowSubsequence) return null;

  // Ordered subsequence match (band: 100..449)
  const indices = findSubsequenceIndices(rawText, textLower, queryLower);
  if (!indices) return null;

  let boundaryCount = 0;
  let consecutiveCount = 0;
  let totalGap = 0;

  for (let i = 0; i < indices.length; i++) {
    if (isWordBoundary(rawText, indices[i])) {
      boundaryCount++;
    }
    if (i > 0) {
      const gap = indices[i] - indices[i - 1] - 1;
      if (gap === 0) {
        consecutiveCount++;
      } else {
        totalGap += gap;
      }
    }
  }

  const rawScore =
    250 +
    boundaryCount * 25 +
    consecutiveCount * 15 -
    totalGap * 3 -
    Math.min(indices[0], 40);
  const clampedScore = clamp(rawScore, 100, 449);

  return {
    score: clampedScore,
    ranges: mergeIndicesToRanges(indices),
  };
}

function scoreStringListField(queryLower: string, values: unknown): number {
  if (Array.isArray(values)) {
    let best = 0;
    for (const entry of values) {
      const m = scoreFieldMatch(queryLower, entry);
      if (m && m.score > best) {
        best = m.score;
      }
    }
    const joined = values
      .filter((v): v is string => typeof v === "string")
      .join(" ");
    const joinedMatch = scoreFieldMatch(queryLower, joined);
    if (joinedMatch && joinedMatch.score > best) {
      best = joinedMatch.score;
    }
    return best;
  }
  if (typeof values === "string") {
    return scoreFieldMatch(queryLower, values)?.score ?? 0;
  }
  return 0;
}

const FIELD_WEIGHTS = {
  title: 10,
  subtitle: 6,
  badge: 5,
  techStack: 4,
  tags: 4,
  description: 2,
} as const;

/**
 * Scores and ranks search items using fuzzy subsequence matching across
 * title, subtitle, badge, tech stack, tags, and description, returning
 * highlight ranges for title and subtitle.
 */
export function scoreFuzzySearch<T extends SearchItem>(
  query: string,
  items: T[]
): ScoredSearchResult<T>[] {
  if (!query) {
    return items.map((item) => ({
      item,
      score: 0,
      matches: { title: [], subtitle: [] },
    }));
  }

  const cleanQuery = query.toLowerCase().trim();
  if (!cleanQuery) {
    return items.map((item) => ({
      item,
      score: 0,
      matches: { title: [], subtitle: [] },
    }));
  }

  const scored: Array<ScoredSearchResult<T> & { originalIndex: number }> = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const titleMatch = scoreFieldMatch(cleanQuery, item.title);
    const subtitleMatch = scoreFieldMatch(cleanQuery, item.subtitle);
    const badgeMatch = scoreFieldMatch(cleanQuery, item.badge);
    const techStackScore = scoreStringListField(cleanQuery, item.techStack);
    const tagsScore = scoreStringListField(cleanQuery, item.tags);
    const descriptionMatch = scoreFieldMatch(
      cleanQuery,
      item.description,
      false
    );

    const weightedScores = [
      (titleMatch?.score ?? 0) * FIELD_WEIGHTS.title,
      (subtitleMatch?.score ?? 0) * FIELD_WEIGHTS.subtitle,
      (badgeMatch?.score ?? 0) * FIELD_WEIGHTS.badge,
      techStackScore * FIELD_WEIGHTS.techStack,
      tagsScore * FIELD_WEIGHTS.tags,
      (descriptionMatch?.score ?? 0) * FIELD_WEIGHTS.description,
    ];

    let bestWeighted = 0;
    let totalWeighted = 0;
    for (const s of weightedScores) {
      if (s > bestWeighted) bestWeighted = s;
      totalWeighted += s;
    }

    if (bestWeighted === 0) continue;

    const secondaryBonus = Math.round((totalWeighted - bestWeighted) * 0.05);

    scored.push({
      item,
      score: bestWeighted + secondaryBonus,
      matches: {
        title: titleMatch?.ranges ?? [],
        subtitle: subtitleMatch?.ranges ?? [],
      },
      originalIndex: i,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.originalIndex - b.originalIndex;
  });

  return scored.map(({ item, score, matches }) => ({ item, score, matches }));
}

export function filterFuzzySearch<T extends SearchItem>(
  query: string,
  items: T[]
): T[] {
  return scoreFuzzySearch(query, items).map((result) => result.item);
}

export interface CaseStudyItem {
  id: string;
  slug: string;
  title: string;
  primary_language: string;
  tags: string;
}

export function getLevenshteinDistance(a: string, b: string): number {
  const tmp = [];
  for (let i = 0; i <= a.length; i++) {
    tmp[i] = [i];
  }
  for (let j = 0; j <= b.length; j++) {
    tmp[0][j] = j;
  }
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      tmp[i][j] = Math.min(
        tmp[i - 1][j] + 1, // deletion
        tmp[i][j - 1] + 1, // insertion
        tmp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1) // substitution
      );
    }
  }
  return tmp[a.length][b.length];
}

export function getClosestMatches<
  T extends {
    id: string;
    slug: string;
    title: string;
    primary_language?: string;
    tags?: string;
  },
>(path: string, items: T[]): T[] {
  if (!path || items.length === 0) return items.slice(0, 3);

  // Clean the path (remove leading/trailing slashes, convert to lowercase)
  const cleanPath = path.toLowerCase().replace(/^\/+|\/+$/g, "");

  // Extract segments/tokens from the path
  const pathSegments = cleanPath.split("/").filter(Boolean);
  const lastSegment = pathSegments[pathSegments.length - 1] || "";

  // Tokenize the whole path for keyword matching (non-alphanumeric split)
  const pathTokens = cleanPath.split(/[^a-z0-9]+/).filter((t) => t.length > 1);

  const scored = items.map((item) => {
    let score = 0;
    const slugLower = (item.slug || "").toLowerCase();
    const titleLower = (item.title || "").toLowerCase();
    const langLower = (item.primary_language || "").toLowerCase();
    const tagsLower = (item.tags || "")
      .toLowerCase()
      .split(",")
      .map((t) => t.trim());

    // 1. Exact or close slug/title matches
    if (slugLower === cleanPath || slugLower === lastSegment) {
      score += 150;
    }
    if (titleLower === cleanPath || titleLower === lastSegment) {
      score += 130;
    }

    // 2. Substring matches
    if (cleanPath.includes(slugLower) || slugLower.includes(cleanPath)) {
      score += 60;
    } else if (
      lastSegment &&
      (lastSegment.includes(slugLower) || slugLower.includes(lastSegment))
    ) {
      score += 50;
    }

    if (cleanPath.includes(titleLower) || titleLower.includes(cleanPath)) {
      score += 50;
    } else if (
      lastSegment &&
      (lastSegment.includes(titleLower) || titleLower.includes(lastSegment))
    ) {
      score += 40;
    }

    // 3. Keyword/Token overlap
    pathTokens.forEach((token) => {
      if (slugLower.includes(token)) {
        score += 30;
      }
      if (titleLower.includes(token)) {
        score += 25;
      }
      if (langLower === token) {
        score += 20;
      }
      if (tagsLower.includes(token)) {
        score += 15;
      }
    });

    // 4. Typographical closeness (Levenshtein Distance)
    // We compute distance between the last path segment and the item slug
    if (lastSegment && slugLower) {
      const dist = getLevenshteinDistance(lastSegment, slugLower);
      const maxLength = Math.max(lastSegment.length, slugLower.length);
      if (dist <= 3) {
        score += (maxLength - dist) * 15;
      }
    }

    // Also distance between the last path segment and the title
    if (lastSegment && titleLower) {
      const dist = getLevenshteinDistance(lastSegment, titleLower);
      const maxLength = Math.max(lastSegment.length, titleLower.length);
      if (dist <= 3) {
        score += (maxLength - dist) * 10;
      }
    }

    return { item, score };
  });

  // Sort by score descending. If scores are equal, sort alphabetically by title
  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.item.title.localeCompare(b.item.title);
  });

  return scored.slice(0, 3).map((s) => s.item);
}

function normalizedCloseness(a: string, b: string): number {
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  const dist = getLevenshteinDistance(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

function tokenizeForFallback(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

/**
 * Finds up to `limit` closest fallback SearchItems using Levenshtein distance
 * when a query produces no fuzzy matches.
 */
export function getClosestSearchItems<T extends SearchItem>(
  query: string,
  items: T[],
  limit = 3
): T[] {
  if (items.length === 0 || limit <= 0) return [];
  const cleanQuery = (query || "").toLowerCase().trim();
  if (!cleanQuery) return items.slice(0, limit);

  const queryTokens = tokenizeForFallback(cleanQuery);

  const scored = items.map((item, originalIndex) => {
    const titleLower =
      typeof item.title === "string" ? item.title.toLowerCase() : "";
    const subtitleLower =
      typeof item.subtitle === "string" ? item.subtitle.toLowerCase() : "";
    const badgeLower =
      typeof item.badge === "string" ? item.badge.toLowerCase() : "";

    const titleTokens = tokenizeForFallback(titleLower);
    const subtitleTokens = tokenizeForFallback(subtitleLower);
    const techTokens = Array.isArray(item.techStack)
      ? item.techStack.flatMap((entry) =>
          typeof entry === "string" ? tokenizeForFallback(entry) : []
        )
      : [];
    const tagTokens = Array.isArray(item.tags)
      ? item.tags.flatMap((entry) =>
          typeof entry === "string" ? tokenizeForFallback(entry) : []
        )
      : typeof (item.tags as unknown) === "string"
        ? tokenizeForFallback(item.tags as unknown as string)
        : [];

    let bestScore = 0;

    // Whole-query closeness against full title and badge
    bestScore = Math.max(
      bestScore,
      normalizedCloseness(cleanQuery, titleLower) * 1.25,
      normalizedCloseness(cleanQuery, badgeLower) * 1.05
    );

    // Whole-query closeness against individual title/subtitle/metadata tokens
    for (const token of titleTokens) {
      bestScore = Math.max(
        bestScore,
        normalizedCloseness(cleanQuery, token) * 1.2
      );
    }
    for (const token of subtitleTokens) {
      bestScore = Math.max(
        bestScore,
        normalizedCloseness(cleanQuery, token) * 0.95
      );
    }
    for (const token of [...techTokens, ...tagTokens]) {
      bestScore = Math.max(
        bestScore,
        normalizedCloseness(cleanQuery, token) * 0.9
      );
    }

    // Multi-word query: average best per-token closeness against item tokens
    if (queryTokens.length > 1) {
      const allItemTokens = [
        ...titleTokens,
        ...subtitleTokens,
        ...techTokens,
        ...tagTokens,
      ];
      if (allItemTokens.length > 0) {
        let tokenSum = 0;
        for (const qToken of queryTokens) {
          let qBest = 0;
          for (const iToken of allItemTokens) {
            const sim = normalizedCloseness(qToken, iToken);
            if (sim > qBest) qBest = sim;
          }
          tokenSum += qBest;
        }
        bestScore = Math.max(bestScore, (tokenSum / queryTokens.length) * 1.1);
      }
    }

    return { item, score: bestScore, originalIndex };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.originalIndex - b.originalIndex;
  });

  return scored.slice(0, limit).map((entry) => entry.item);
}
