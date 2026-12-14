import fs from "node:fs";
import path from "node:path";

const routeLastModifiedCache = new Map<string, Date>();

/**
 * Resolves the candidate source page file path on disk for a given static route path.
 * Next.js App Router convention maps routes to page files under the `app` directory.
 * e.g., '/' -> 'app/page.tsx', '/arcade' -> 'app/arcade/page.tsx'
 */
export function getRouteSourceFilePath(routePath: string): string {
  const cleanPath = routePath.replace(/^\/+|\/+$/g, "");
  const relativePath =
    cleanPath === "" ? "app/page.tsx" : `app/${cleanPath}/page.tsx`;
  return path.resolve(process.cwd(), relativePath);
}

/**
 * Inspects source file modification time (mtime) asynchronously for a static route path.
 * Resolved modification times are cached in memory per `primaryPath`. Unresolvable
 * routes fail open gracefully to the provided fallbackDate without caching misses.
 */
export async function getRouteLastModified(
  routePath: string,
  fallbackDate: Date = new Date()
): Promise<Date> {
  const primaryPath = getRouteSourceFilePath(routePath);
  const cached = routeLastModifiedCache.get(primaryPath);
  if (cached) {
    return cached;
  }

  const candidatePaths = [
    primaryPath,
    primaryPath.replace(/\.tsx$/, ".ts"),
    primaryPath.replace(/\.tsx$/, ".jsx"),
    primaryPath.replace(/\.tsx$/, ".js"),
  ];

  for (const filePath of candidatePaths) {
    try {
      const stats = await fs.promises.stat(filePath);
      if (stats && stats.mtime) {
        routeLastModifiedCache.set(primaryPath, stats.mtime);
        return stats.mtime;
      }
    } catch {
      // Candidate does not exist or cannot be statted; try next extension
    }
  }

  return fallbackDate;
}
