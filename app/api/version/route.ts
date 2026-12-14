import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { buildTimestamp, getEnv } from "@/lib/env";
import { createApiHandler, openApiRef } from "@/lib/route-wrapper";
import { VersionResponseSchema, type VersionResponse } from "@/lib/schemas";

export const dynamic = "force-dynamic";

const BUILD_PROVENANCE_SEGMENTS = [".next", "build-provenance.json"] as const;
const provenanceTimestampCache = new Map<string, string>();

/**
 * Reads `completedAt` from `.next/build-provenance.json` written by
 * `scripts/build.js` so `next.config.ts` does not inline a dynamic timestamp
 * that busts `.next/cache/webpack` on every build. Successful reads are cached
 * in memory per full provenance path; missing or malformed files return `null`
 * without caching so transient failures can recover.
 */
async function readBuildProvenanceTimestamp(): Promise<string | null> {
  const provenancePath = path.join(process.cwd(), ...BUILD_PROVENANCE_SEGMENTS);
  const cached = provenanceTimestampCache.get(provenancePath);
  if (cached !== undefined) {
    return cached;
  }

  try {
    const raw = await fs.promises.readFile(provenancePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      "completedAt" in parsed &&
      typeof (parsed as { completedAt?: unknown }).completedAt === "string" &&
      (parsed as { completedAt: string }).completedAt.trim() !== ""
    ) {
      const completedAt = (parsed as { completedAt: string }).completedAt;
      provenanceTimestampCache.set(provenancePath, completedAt);
      return completedAt;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Reports which commit the serving deployment was built from, so the release
 * train can tell what is live without a Vercel token (#2534). Every field is
 * public build metadata. It touches no database or cache, and as a GET it
 * bypasses the rate limiter (AGENTS.md §22).
 */
export const GET = createApiHandler(
  async () => {
    const env = getEnv();
    const body: VersionResponse = VersionResponseSchema.parse({
      sha: env.VERCEL_GIT_COMMIT_SHA || "unknown",
      ref: env.VERCEL_GIT_COMMIT_REF || null,
      env: env.VERCEL_ENV || null,
      builtAt: buildTimestamp() ?? (await readBuildProvenanceTimestamp()),
    });
    return NextResponse.json(body, {
      headers: { "Cache-Control": "no-store" },
    });
  },
  {
    auth: "public",
    openApi: {
      summary: "Retrieve deployment build version metadata",
      description:
        "Reports public git commit SHA, ref, environment, and build timestamp for the serving deployment.",
      responses: {
        200: {
          description: "Deployment build metadata",
          schema: openApiRef("VersionResponse", VersionResponseSchema),
        },
      },
    },
  }
);
