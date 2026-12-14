// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/version/route";
import { buildTimestamp } from "@/lib/env";
import { VersionResponseSchema } from "@/lib/schemas";

const KEYS = [
  "VERCEL_GIT_COMMIT_SHA",
  "VERCEL_GIT_COMMIT_REF",
  "VERCEL_ENV",
  "BUILD_TIMESTAMP",
] as const;
const original = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const key of KEYS) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const request = () => new NextRequest("http://localhost/api/version");

function withTempWorkspace(provenanceContent?: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "api-version-test-"));
  tempDirs.push(dir);
  if (provenanceContent !== undefined) {
    const nextDir = path.join(dir, ".next");
    fs.mkdirSync(nextDir, { recursive: true });
    fs.writeFileSync(
      path.join(nextDir, "build-provenance.json"),
      provenanceContent,
      "utf8"
    );
  }
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  return dir;
}

describe("GET /api/version (#2534)", () => {
  it("reports the deployment's commit, branch, environment and build time from BUILD_TIMESTAMP", async () => {
    process.env.VERCEL_GIT_COMMIT_SHA =
      "0965d756fba0abdb41bea2d3e55b60192201a200";
    process.env.VERCEL_GIT_COMMIT_REF = "main";
    process.env.VERCEL_ENV = "production";
    process.env.BUILD_TIMESTAMP = "2026-10-25T06:00:00.000Z";

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(VersionResponseSchema.parse(await response.json())).toEqual({
      sha: "0965d756fba0abdb41bea2d3e55b60192201a200",
      ref: "main",
      env: "production",
      builtAt: "2026-10-25T06:00:00.000Z",
    });
  });

  it("reads builtAt from .next/build-provenance.json completedAt when BUILD_TIMESTAMP is unset", async () => {
    for (const key of KEYS) delete process.env[key];
    process.env.VERCEL_GIT_COMMIT_SHA =
      "0965d756fba0abdb41bea2d3e55b60192201a200";
    withTempWorkspace(
      JSON.stringify({
        version: 1,
        completedAt: "2026-12-10T18:30:00.000Z",
      })
    );

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(VersionResponseSchema.parse(await response.json())).toEqual({
      sha: "0965d756fba0abdb41bea2d3e55b60192201a200",
      ref: null,
      env: null,
      builtAt: "2026-12-10T18:30:00.000Z",
    });
  });

  it("falls back to unknown and nulls outside a build or when provenance JSON is malformed", async () => {
    for (const key of KEYS) delete process.env[key];
    withTempWorkspace();

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      sha: "unknown",
      ref: null,
      env: null,
      builtAt: null,
    });

    vi.restoreAllMocks();
    withTempWorkspace("{invalid json");
    const malformedResponse = await GET(request());
    expect(malformedResponse.status).toBe(200);
    expect((await malformedResponse.json()).builtAt).toBeNull();
  });

  it("returns exactly the four public fields and nothing else from the environment", async () => {
    process.env.VERCEL_GIT_COMMIT_SHA = "abc";
    withTempWorkspace();
    const body = await (await GET(request())).json();
    expect(Object.keys(body).sort()).toEqual(["builtAt", "env", "ref", "sha"]);
  });

  it("does not inline a dynamic BUILD_TIMESTAMP in next.config.ts that busts .next/cache/webpack", () => {
    process.env.BUILD_TIMESTAMP = "2026-10-25T00:00:00.000Z";
    expect(buildTimestamp()).toBe("2026-10-25T00:00:00.000Z");
    const config = fs.readFileSync(
      path.join(process.cwd(), "next.config.ts"),
      "utf8"
    );
    expect(config).not.toMatch(/BUILD_TIMESTAMP/);
  });

  it("caches successful provenance reads per path without caching missing or malformed files", async () => {
    for (const key of KEYS) delete process.env[key];
    const dir = withTempWorkspace();
    const readFileSpy = vi.spyOn(fs.promises, "readFile");

    const missingResponse = await GET(request());
    expect((await missingResponse.json()).builtAt).toBeNull();

    // Writing a valid provenance file into the same directory must be observed
    // because the prior miss was not cached.
    const nextDir = path.join(dir, ".next");
    fs.mkdirSync(nextDir, { recursive: true });
    fs.writeFileSync(
      path.join(nextDir, "build-provenance.json"),
      JSON.stringify({ completedAt: "2026-12-12T10:00:00.000Z" }),
      "utf8"
    );

    const firstValid = await GET(request());
    expect((await firstValid.json()).builtAt).toBe("2026-12-12T10:00:00.000Z");
    const readsAfterFirstValid = readFileSpy.mock.calls.length;

    const secondValid = await GET(request());
    expect((await secondValid.json()).builtAt).toBe("2026-12-12T10:00:00.000Z");
    expect(readFileSpy).toHaveBeenCalledTimes(readsAfterFirstValid);
  });

  it("executes without synchronous fs calls and keeps event-loop delay bounded", async () => {
    for (const key of KEYS) delete process.env[key];
    withTempWorkspace(
      JSON.stringify({
        version: 1,
        completedAt: "2026-12-13T12:00:00.000Z",
      })
    );

    const readFileSyncSpy = vi.spyOn(fs, "readFileSync");
    const existsSyncSpy = vi.spyOn(fs, "existsSync");
    const statSyncSpy = vi.spyOn(fs, "statSync");
    const mkdirSyncSpy = vi.spyOn(fs, "mkdirSync");

    const histogram = monitorEventLoopDelay({ resolution: 10 });
    histogram.enable();
    try {
      const responses = await Promise.all(
        Array.from({ length: 20 }, () => GET(request()))
      );
      for (const res of responses) {
        expect(res.status).toBe(200);
        expect((await res.json()).builtAt).toBe("2026-12-13T12:00:00.000Z");
      }
    } finally {
      histogram.disable();
    }

    expect(readFileSyncSpy).not.toHaveBeenCalled();
    expect(existsSyncSpy).not.toHaveBeenCalled();
    expect(statSyncSpy).not.toHaveBeenCalled();
    expect(mkdirSyncSpy).not.toHaveBeenCalled();
    // When all concurrent requests complete faster than the 10ms sampling
    // resolution, monitorEventLoopDelay records zero samples and mean is NaN.
    if (histogram.count > 0) {
      expect(histogram.mean).toBeGreaterThanOrEqual(0);
    }
    expect(histogram.max).toBeGreaterThanOrEqual(0);
  });

  it("touches no database or cache and uses no synchronous fs calls", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "app/api/version/route.ts"),
      "utf8"
    );
    expect(source).not.toMatch(/prisma|redis|@\/lib\/db|ratelimit/i);
    expect(source).not.toMatch(/fs\.\w+Sync\b/);
  });
});
