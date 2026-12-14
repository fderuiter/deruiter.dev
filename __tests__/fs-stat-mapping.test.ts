// @vitest-environment node
import { afterEach, describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  getRouteSourceFilePath,
  getRouteLastModified,
} from "@/lib/fs-stat-mapping";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Runtime File System Stat Mapping Utilities", () => {
  it("maps configured static route paths to corresponding page source files on disk", () => {
    const rootPath = getRouteSourceFilePath("/");
    expect(rootPath).toBe(path.resolve(process.cwd(), "app/page.tsx"));

    const arcadePath = getRouteSourceFilePath("/arcade");
    expect(arcadePath).toBe(path.resolve(process.cwd(), "app/arcade/page.tsx"));

    const laserLoonPath = getRouteSourceFilePath("/work/laser-loon");
    expect(laserLoonPath).toBe(
      path.resolve(process.cwd(), "app/work/laser-loon/page.tsx")
    );
  });

  it("inspects source file modification times dynamically during sitemap generation", async () => {
    const existsSyncSpy = vi.spyOn(fs, "existsSync");
    const statSyncSpy = vi.spyOn(fs, "statSync");

    const rootStat = await fs.promises.stat(
      path.resolve(process.cwd(), "app/page.tsx")
    );
    const rootLastModified = await getRouteLastModified("/");
    expect(rootLastModified.getTime()).toBe(rootStat.mtime.getTime());

    const arcadeStat = await fs.promises.stat(
      path.resolve(process.cwd(), "app/arcade/page.tsx")
    );
    const arcadeLastModified = await getRouteLastModified("/arcade");
    expect(arcadeLastModified.getTime()).toBe(arcadeStat.mtime.getTime());

    expect(existsSyncSpy).not.toHaveBeenCalled();
    expect(statSyncSpy).not.toHaveBeenCalled();
  });

  it("caches resolved mtime per primaryPath without caching misses", async () => {
    vi.resetModules();
    const statSpy = vi.spyOn(fs.promises, "stat");
    const fresh = await import("@/lib/fs-stat-mapping");

    const first = await fresh.getRouteLastModified("/arcade");
    const callsAfterFirst = statSpy.mock.calls.length;
    const second = await fresh.getRouteLastModified("/arcade");

    expect(second).toBe(first);
    expect(statSpy).toHaveBeenCalledTimes(callsAfterFirst);

    const fallbackOne = new Date("2026-08-21T12:00:00Z");
    const fallbackTwo = new Date("2026-08-22T12:00:00Z");
    expect(
      await fresh.getRouteLastModified("/unresolvable/cache-check", fallbackOne)
    ).toBe(fallbackOne);
    expect(
      await fresh.getRouteLastModified("/unresolvable/cache-check", fallbackTwo)
    ).toBe(fallbackTwo);
  });

  it("falls back to server boot or generation timestamp if a page source file cannot be statted", async () => {
    const fallbackDate = new Date("2026-08-21T12:00:00Z");
    const unresolvable = await getRouteLastModified(
      "/unresolvable/virtual/route",
      fallbackDate
    );
    expect(unresolvable).toEqual(fallbackDate);
  });

  it("fails open gracefully without throwing exceptions for missing file paths", async () => {
    const fallbackDate = new Date();
    const result = await getRouteLastModified(
      "/nonexistent-path-abc-123",
      fallbackDate
    );
    expect(result).toBe(fallbackDate);
  });

  it("uses no synchronous fs calls in lib/fs-stat-mapping.ts", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "lib/fs-stat-mapping.ts"),
      "utf8"
    );
    expect(source).not.toMatch(/fs\.\w+Sync\b/);
  });
});
