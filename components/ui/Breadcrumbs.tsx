"use client";

import React from "react";
import { IntentLink } from "@/components/ui/IntentLink";
import { IconChevronRight, IconHome } from "@tabler/icons-react";
import { useAudio } from "@/components/providers/AudioProvider";
import { getBreadcrumbTrail } from "@/lib/navigation";

interface BreadcrumbCrumb {
  label: string;
  href?: string;
}

interface BreadcrumbsProps {
  /**
   * The page's path. The trail is built from the site navigation
   * (`getBreadcrumbTrail`), so pages name their parents the same way.
   */
  path?: string;
  /** The page's own crumb, for pages the navigation does not list by name. */
  label?: string;
  /** An explicit trail, for views below page level. */
  items?: BreadcrumbCrumb[];
  className?: string;
}

export const Breadcrumbs: React.FC<BreadcrumbsProps> = ({
  path,
  label,
  items: explicitItems,
  className = "",
}) => {
  const { playHover } = useAudio();
  const items = explicitItems ?? (path ? getBreadcrumbTrail(path, label) : []);

  const isRootCrumb = (crumb: BreadcrumbCrumb) => {
    const labelLower = (crumb.label || "").trim().toLowerCase();
    const hrefTrim = (crumb.href || "").trim();
    return (
      labelLower === "home" ||
      (crumb.href !== undefined &&
        (hrefTrim === "/" ||
          hrefTrim === "https://deruiter.dev" ||
          hrefTrim === "http://localhost:3000"))
    );
  };

  const filteredItems = (items || []).filter((crumb) => !isRootCrumb(crumb));
  const allCrumbs: BreadcrumbCrumb[] = [
    { label: "Home", href: "/" },
    ...filteredItems,
  ];

  const handleHover = (e: React.MouseEvent<HTMLElement>) => {
    if (typeof window === "undefined") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pan = ((rect.left + rect.width / 2) / window.innerWidth) * 2 - 1;
    playHover(pan);
  };

  return (
    <nav
      aria-label="Breadcrumb"
      className={`flex items-center text-xs font-mono text-zinc-400 select-none ${className}`}
    >
      <ol className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        {allCrumbs.map((crumb, idx) => {
          const isLast = idx === allCrumbs.length - 1;
          const isFirst = idx === 0;

          return (
            <li
              key={`${crumb.label}-${idx}`}
              className="inline-flex items-center gap-1.5 sm:gap-2"
            >
              {idx > 0 && (
                <IconChevronRight
                  className="w-3 h-3 text-zinc-600 flex-shrink-0"
                  aria-hidden="true"
                />
              )}
              {isLast || !crumb.href ? (
                <span
                  className="font-bold text-neutral-200 truncate max-w-[200px] sm:max-w-xs"
                  aria-current={isLast ? "page" : undefined}
                >
                  {crumb.label}
                </span>
              ) : (
                <IntentLink
                  href={crumb.href}
                  onMouseEnter={handleHover}
                  className="hover:text-accent transition-colors duration-150 inline-flex items-center gap-1 min-h-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded px-0.5"
                >
                  {isFirst && <IconHome className="w-3.5 h-3.5" />}
                  <span>{crumb.label}</span>
                </IntentLink>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
