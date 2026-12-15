import React from "react";
import { IntentLink } from "@/components/ui/IntentLink";
import {
  IconBrandGithub,
  IconPlayerPlay,
  IconExternalLink,
  IconStar,
  IconGitCommit,
} from "@tabler/icons-react";
import type { GitHubStats } from "@/lib/github";
import { parseGitHubUrl } from "@/lib/github";

/**
 * The repository link's name starts with exactly what the link shows (repo,
 * stars, commits) so speech input users can say it (axe
 * label-content-name-mismatch), then spells the numbers out.
 */
function githubLinkName(
  repoDisplay: string | null | undefined,
  stats: GitHubStats | null | undefined
): string {
  const stars = typeof stats?.stars === "number" ? stats.stars : null;
  const commits =
    typeof stats?.commitsCount === "number" && stats.commitsCount > 0
      ? stats.commitsCount
      : null;
  const shown = [repoDisplay, stars, commits].filter((v) => v !== null);
  const spelled = [
    stars === null ? null : `${stars} stars`,
    commits === null ? null : `${commits} commits`,
  ].filter(Boolean);
  return `${shown.join(" ")}: view on GitHub${spelled.length ? `, ${spelled.join(", ")}` : ""}`;
}

type ExternalPlatformType = "github" | "kaggle" | "pypi" | "npm";

const KAGGLE_HOSTS = new Set(["kaggle.com", "www.kaggle.com"]);

const PLATFORM_TYPE_HOSTS: Record<ExternalPlatformType, Set<string>> = {
  github: new Set(["github.com", "www.github.com"]),
  pypi: new Set(["pypi.org", "www.pypi.org"]),
  npm: new Set(["npmjs.com", "www.npmjs.com"]),
  kaggle: KAGGLE_HOSTS,
};

function parseValidExternalPlatformUrl(
  rawUrl: string | null | undefined
): { url: URL; href: string } | null {
  if (typeof rawUrl !== "string") {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (trimmed === "") {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") {
    return null;
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return null;
  }

  return { url: parsed, href: trimmed };
}

interface CaseStudyHeroActionsProps {
  slug?: string;
  githubUrl?: string | null;
  externalPlatformUrl?: string | null;
  externalPlatformType?: ExternalPlatformType | null;
  interactiveUrl?: string | null;
  interactiveLabel?: string | null;
  primaryLanguage?: string | null;
  stats?: GitHubStats | null;
}

export function CaseStudyHeroActions({
  slug: _slug,
  githubUrl,
  externalPlatformUrl,
  externalPlatformType,
  interactiveUrl,
  interactiveLabel = "Launch Interactive Studio",
  stats,
}: CaseStudyHeroActionsProps) {
  const validatedGithub = parseValidExternalPlatformUrl(githubUrl);
  const parsed = validatedGithub ? parseGitHubUrl(validatedGithub.href) : null;
  const repoDisplay = parsed
    ? `${parsed.owner}/${parsed.repo}`
    : validatedGithub?.href;

  const validatedExternalPlatform =
    parseValidExternalPlatformUrl(externalPlatformUrl);
  const isKaggle =
    validatedExternalPlatform !== null &&
    KAGGLE_HOSTS.has(validatedExternalPlatform.url.hostname);
  const genericPlatformLabel =
    validatedExternalPlatform &&
    !isKaggle &&
    externalPlatformType != null &&
    externalPlatformType !== "kaggle" &&
    PLATFORM_TYPE_HOSTS[externalPlatformType]?.has(
      validatedExternalPlatform.url.hostname
    ) === true
      ? `View on ${externalPlatformType.toUpperCase()}`
      : "External Resource";

  return (
    <div className="flex flex-wrap items-center gap-3 my-6">
      {/* Primary Action: GitHub Repository */}
      {validatedGithub && (
        <a
          href={validatedGithub.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={githubLinkName(repoDisplay, stats)}
          className="inline-flex items-center gap-2.5 px-4 py-2 rounded-lg bg-zinc-900/90 hover:bg-zinc-800/90 border border-zinc-800 hover:border-zinc-700 text-zinc-100 text-sm font-medium transition-all shadow-sm group focus:outline-none focus:ring-2 focus:ring-accent/50 active:scale-[0.98]"
        >
          <IconBrandGithub className="w-4 h-4 text-accent transition-transform group-hover:scale-110" />
          <span className="font-mono text-xs md:text-sm font-semibold">
            {repoDisplay}
          </span>{" "}
          {stats && typeof stats.stars === "number" && (
            <span className="inline-flex items-center gap-1 ml-1.5 pl-2 border-l border-zinc-700 text-xs font-mono text-zinc-400">
              <IconStar className="w-3.5 h-3.5 text-amber-400 fill-amber-400/20" />
              <span>{stats.stars}</span>
            </span>
          )}{" "}
          {stats &&
            typeof stats.commitsCount === "number" &&
            stats.commitsCount > 0 && (
              <span className="hidden sm:inline-flex items-center gap-1 pl-1 text-xs font-mono text-muted">
                <IconGitCommit className="w-3.5 h-3.5 text-zinc-400" />
                <span>{stats.commitsCount}</span>
              </span>
            )}
        </a>
      )}

      {/* External Platform: Kaggle Notebook or Registry */}
      {validatedExternalPlatform && isKaggle && (
        <a
          href={validatedExternalPlatform.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-950/40 hover:bg-amber-900/50 border border-amber-500/30 hover:border-amber-400/50 text-amber-200 text-sm font-medium transition-all focus:outline-none focus:ring-2 focus:ring-amber-400/50 active:scale-[0.98]"
        >
          <span className="font-bold text-amber-400 font-mono text-xs">K</span>{" "}
          <span className="text-xs md:text-sm font-semibold">
            Explore on Kaggle
          </span>
          <IconExternalLink className="w-3.5 h-3.5 text-amber-400" />
        </a>
      )}

      {/* External Platform: Generic / Other */}
      {validatedExternalPlatform && !isKaggle && (
        <a
          href={validatedExternalPlatform.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-sm font-medium transition-all focus:outline-none focus:ring-2 focus:ring-zinc-400/50 active:scale-[0.98]"
        >
          <IconExternalLink className="w-4 h-4 text-zinc-400" />
          <span className="text-xs md:text-sm font-semibold">
            {genericPlatformLabel}
          </span>
        </a>
      )}

      {/* Interactive In-App Studio / Simulator Link */}
      {interactiveUrl && (
        <IntentLink
          href={interactiveUrl}
          aria-label={interactiveLabel || "Launch Interactive Studio"}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent/10 hover:bg-accent/20 border border-accent/40 hover:border-accent text-accent text-sm font-semibold transition-all focus:outline-none focus:ring-2 focus:ring-accent/60 active:scale-[0.98]"
        >
          <IconPlayerPlay className="w-4 h-4 text-accent fill-accent/20" />
          <span className="text-xs md:text-sm">
            {interactiveLabel || "Launch Interactive Studio"}
          </span>
        </IntentLink>
      )}
    </div>
  );
}
