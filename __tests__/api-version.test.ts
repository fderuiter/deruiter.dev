// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

  it("touches no database or cache", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "app/api/version/route.ts"),
      "utf8"
    );
    expect(source).not.toMatch(/prisma|redis|@\/lib\/db|ratelimit/i);
  });
});
