import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import {
  PIPELINE_SIMULATOR_LEGACY_PATH,
  PIPELINE_SIMULATOR_PATH,
} from "./lib/clinical-tools/pipeline-simulator";
import { securityHeaderRules } from "./lib/security-headers";

/** Route globs (picomatch, so bracketed segments match via wildcards) for every metadata image route. */
const OG_ROUTE_GLOBS = [
  "/opengraph-image",
  "/twitter-image",
  "/**/opengraph-image",
  "/**/twitter-image",
] as const;
const OG_TRACED_ASSETS = [
  "./assets/og-fonts/**/*",
  "./public/og/**/*",
  // Screenshot cards (lib/og-arcade-showcase.tsx) read the arcade previews.
  "./public/images/arcade/previews/**/*",
] as const;
const OG_TRACING_INCLUDES: Record<string, string[]> = Object.fromEntries(
  OG_ROUTE_GLOBS.map((route) => [route, [...OG_TRACED_ASSETS]])
);

/**
 * The phone user agents `proxy.ts` sends from the desktop studios to `/m/*`
 * (its `isMobileUa` regex). A `has` header value is a case-sensitive regex
 * anchored at both ends, so each word becomes a case-insensitive character
 * class and the alternation is wrapped in `.*` (#3204).
 */
const MOBILE_UA_WORDS = [
  "android",
  "iphone",
  "ipad",
  "ipod",
  "blackberry",
  "iemobile",
  "opera mini",
  "mobile",
] as const;
const anyCase = (word: string) =>
  word.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
const MOBILE_UA_HEADER_PATTERN = `.*(?:${MOBILE_UA_WORDS.map(anyCase).join("|")}).*`;

/** The desktop studios that have a phone view under `/m/<studio>`. */
const MOBILE_DECOUPLED_STUDIOS = "crf|proof|neuro|patrol";

const nextConfig: NextConfig = {
  compiler: {
    removeConsole: {
      exclude: ["error", "warn"],
    },
  },
  serverExternalPackages: [
    "ws",
    "bufferutil",
    "utf-8-validate",
    "@neondatabase/serverless",
    "@prisma/adapter-neon",
    "@prisma/client",
    "jsdom",
    "isomorphic-dompurify",
    "@exodus/bytes",
    "html-encoding-sniffer",
  ],
  turbopack: {
    resolveAlias: {
      // The SQL workbench's engine runs only in the browser, after a click
      // (#2633). Resolved on the server, the package's Node build is bundled
      // for nothing and its binaries would be traced into the function.
      "@duckdb/duckdb-wasm": {
        browser: "@duckdb/duckdb-wasm/dist/duckdb-browser.mjs",
        default: false,
      },
    },
  },
  // og-image.tsx reads fonts and artwork with fs.readFileSync(process.cwd()...),
  // which the file tracer cannot follow, so the assets never reached the
  // serverless bundle and Satori threw "No fonts are loaded" (#1674).
  outputFileTracingIncludes: OG_TRACING_INCLUDES,
  // scripts/build.js type-checks in its own phase before `next build`, with
  // route types from `next typegen`. Next's in-build checker would run the
  // same tsc while the build still holds its webpack heap, which ran Vercel's
  // 8 GB build machine out of memory (#2100). This skips only that duplicate.
  typescript: {
    ignoreBuildErrors: true,
  },
  // `next dev` keeps a managed block at the top of AGENTS.md when it detects
  // a coding agent (#3191). It stays on, and the committed block matches what
  // Next writes, so a dev server leaves the tree clean;
  // __tests__/agents-rule-index.test.ts fails when they drift apart.
  agentRules: true,
  // Drops the X-Powered-By: Next.js header, which only advertises the stack.
  poweredByHeader: false,
  experimental: {
    // Off (the default): no feedback block in AGENTS.md, and no agent
    // feedback reporting to Vercel.
    agentFeedback: false,
    optimizePackageImports: ["@tabler/icons-react"],
    // Persistent filesystem caching for Turbopack production builds speeds up
    // warm rebuilds without webpack's multi-gigabyte in-memory pack-file spike.
    turbopackFileSystemCacheForBuild: true,
    // Override Next's default `availableParallelism() - 1` (1 worker on 2-core
    // Vercel Hobby containers) so page data collection and static generation
    // use both cores while staying within the 6.80 GiB anonymous memory budget.
    cpus: 2,
  },
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [360, 414, 640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    minimumCacheTTL: 31536000,
  },
  async headers() {
    return [
      // Served here rather than from the proxy so static and ISR pages carry
      // them without a function invocation (#1900).
      ...securityHeaderRules(),
      {
        // No .txt here: robots.txt, the license notices and the llms manifests
        // change between releases at a fixed URL, so a year-long immutable
        // copy would outlive them in browsers, crawlers and the CDN.
        source:
          "/:all*(svg|jpg|png|webp|avif|glb|obj|ico|woff|woff2|ttf|eot|otf)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        // Regenerated on every build, so the CDN revalidates them hourly.
        source: "/:file(llms|llms-full).txt",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, s-maxage=3600, must-revalidate",
          },
          { key: "Content-Type", value: "text/plain; charset=utf-8" },
        ],
      },
      {
        source: "/models/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/duck/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        // The pipeline simulator is a workbench, so it left the arcade
        // (#1841) and then moved under Clinical (#3167). Old links, search
        // results and bookmarks follow in one hop.
        source: "/arcade/protocol-drift",
        destination: PIPELINE_SIMULATOR_PATH,
        permanent: true,
      },
      {
        source: PIPELINE_SIMULATOR_LEGACY_PATH,
        destination: PIPELINE_SIMULATOR_PATH,
        permanent: true,
      },
      {
        source: "/transparency",
        destination: "/proof",
        permanent: true,
      },
      {
        // Retired duplicate of the Equipose case study, which made compliance
        // claims the source does not support. Its seed row is unpublished (#1781).
        source: "/case-studies/equipose",
        destination: "/case-studies/equipose-randomization",
        permanent: true,
      },
      {
        // The old feed address. A config redirect answers at the edge, so
        // it no longer runs a function per request (#3204).
        source: "/feed.xml",
        destination: "/blog/rss.xml",
        statusCode: 301,
      },
      // Phones on a desktop studio go to its phone view, as the proxy did,
      // without invoking it. Temporary, because the answer depends on the
      // user agent (#3204).
      {
        source: `/:studio(${MOBILE_DECOUPLED_STUDIOS})/:path*`,
        has: [
          {
            type: "header",
            key: "user-agent",
            value: MOBILE_UA_HEADER_PATTERN,
          },
        ],
        destination: "/m/:studio/:path*",
        permanent: false,
      },
      {
        source: `/:studio(${MOBILE_DECOUPLED_STUDIOS})/:path*`,
        has: [{ type: "header", key: "sec-ch-ua-mobile", value: "\\?1" }],
        destination: "/m/:studio/:path*",
        permanent: false,
      },
    ];
  },
};

const widenClientFileUpload =
  process.env.SENTRY_WIDEN_CLIENT_FILE_UPLOAD === "1" ||
  process.env.SENTRY_WIDEN_CLIENT_FILE_UPLOAD === "true";

export default withSentryConfig(nextConfig, {
  silent: true,
  org: process.env.SENTRY_ORG || "dummy-org",
  project: process.env.SENTRY_PROJECT || "dummy-project",
  // Narrow client source map uploads by default to keep Vercel builds fast;
  // opt back in with SENTRY_WIDEN_CLIENT_FILE_UPLOAD=1|true when full client
  // bundle map coverage is needed.
  widenClientFileUpload,
  // @sentry/nextjs handles Turbopack source map upload, deletion, and
  // sourceMappingURL stripping natively. The upload runs only when SENTRY_ORG,
  // SENTRY_PROJECT and SENTRY_AUTH_TOKEN are set (production preflight).
  // Browser maps are deleted at the end of the build, uploaded or not, so
  // `/_next/static` never serves them.
  sourcemaps: {
    deleteSourcemapsAfterUpload: true,
  },
});
