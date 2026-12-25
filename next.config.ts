import withSerwistInit from "@serwist/next";
import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import {
  PIPELINE_SIMULATOR_LEGACY_PATH,
  PIPELINE_SIMULATOR_PATH,
} from "./lib/clinical-tools/pipeline-simulator";
import { ChunkCycleGuardPlugin } from "./lib/dx/chunk-cycle-guard";
import { securityHeaderRules } from "./lib/security-headers";

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
  reloadOnOnline: true,
  // Precache all of public/ except videos: the arcade trailer is several
  // megabytes and plays on demand, so every visitor shouldn't download it (#1788).
  globPublicPatterns: ["*", "!(videos)/**/*"],
  // The SQL workbench's engine (#2633) is a 34 MB binary and its worker,
  // fetched only when a visitor starts it, so they are not precached either.
  // The first two patterns are Serwist's defaults, which this list replaces.
  exclude: [
    /\.map$/,
    /^manifest.*\.js$/,
    /^static\/media\/(?:duckdb-|(?:parquet|json)\.duckdb_extension\.)/,
  ],
});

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
  webpack: (config, { dev, isServer }) => {
    if (isServer) {
      config.externals = config.externals || [];
      config.externals.push("bufferutil", "utf-8-validate");
      // The SQL workbench's engine runs only in the browser, after a click
      // (#2633). Resolved on the server, the package's Node build is bundled
      // for nothing and its binaries would be traced into the function.
      config.resolve = config.resolve || {};
      config.resolve.alias = {
        ...config.resolve.alias,
        "@duckdb/duckdb-wasm": false,
      };
    }
    // Next.js enables a persistent filesystem pack cache for production builds,
    // which serializes ~2.0 GiB (server) + ~1.7 GiB (client) of module graphs
    // and source maps into in-memory Buffers at the end of each compile.
    // Disabling it in production keeps peak anonymous memory well below
    // Vercel's 8 GB (85% = 6.80 GiB) budget while dev keeps persistent caching.
    if (!dev) {
      config.cache = false;
    }
    // Fails the build on a cycle between runtime chunks instead of letting
    // webpack print a warning (AGENTS.md section 21, #853).
    config.plugins = config.plugins || [];
    config.plugins.push(new ChunkCycleGuardPlugin());
    return config;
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
    // The webpack compile itself outgrew Vercel's 8 GB build machine on
    // 2026-10-28 (OOM SIGKILL in "Creating an optimized production build").
    // Measured on 2 cores, this cut the compile peak from ~8.1 GB to ~6.3 GB
    // and the whole build from ~9.8 GB to ~7.0 GB, for a slightly slower
    // compile. Remove it only with a fresh memory measurement.
    webpackMemoryOptimizations: true,
    // Runs the server, edge and client compiles one at a time, each in its
    // own process under the build's heap cap, so the build's peak is the
    // largest compile rather than all three together. Next turns this on by
    // itself only without a custom webpack config, and this file and Sentry
    // both add one. It is what leaves room for Sentry's source maps.
    webpackBuildWorker: true,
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

export default withSentryConfig(withSerwist(nextConfig), {
  silent: true,
  org: process.env.SENTRY_ORG || "dummy-org",
  project: process.env.SENTRY_PROJECT || "dummy-project",
  // Narrow client source map uploads by default to keep Vercel builds fast;
  // opt back in with SENTRY_WIDEN_CLIENT_FILE_UPLOAD=1|true when full client
  // bundle map coverage is needed.
  widenClientFileUpload,
  // Source maps were off from 2026-10-28 because generating them took the
  // single-process webpack compile past its 3584 MB heap cap on Vercel's
  // 8 GB build machine. With `experimental.webpackBuildWorker` above, each
  // compile has the cap to itself. The upload runs only when SENTRY_ORG,
  // SENTRY_PROJECT and SENTRY_AUTH_TOKEN are set (production preflight).
  // Browser maps are hidden (no sourceMappingURL comment) and deleted at the
  // end of the client compile, uploaded or not, so `/_next/static` never
  // serves them. That is Sentry's default; it is written out so it can't
  // quietly change.
  sourcemaps: {
    deleteSourcemapsAfterUpload: true,
  },
});
