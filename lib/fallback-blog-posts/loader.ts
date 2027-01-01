import { compileTerms } from "../term-compiler";
import type { BlogPostData } from "./types";

type FallbackPostLoader = () => Promise<{ post: BlogPostData }>;

const FALLBACK_POST_ENTRIES: ReadonlyArray<
  readonly [string, FallbackPostLoader]
> = [
  [
    "wai-aria-roving-tablist-state-machine-and-typescript-ast-dialog-guards",
    () => import("./fallback-blog-103"),
  ],
  [
    "gamepad-input-modality-lazy-hotplug-pause-and-visibility-gated-polling",
    () => import("./fallback-blog-102"),
  ],
  [
    "deterministic-reviewer-decision-log-replay-and-openlineage-export",
    () => import("./fallback-blog-101"),
  ],
  [
    "incremental-mutation-caching-policy-scoped-ci-and-staged-contracts",
    () => import("./fallback-blog-100"),
  ],
  [
    "nextjs-app-router-module-dynamic-and-request-cache-boundaries",
    () => import("./fallback-blog-99"),
  ],
  [
    "monotonic-join-semilattices-for-offline-client-state-in-typescript",
    () => import("./fallback-blog-98"),
  ],
  [
    "ai-bicr-imaging-endpoint-adjudication-boundaries",
    () => import("./fallback-blog-97"),
  ],
  [
    "ai-site-monitoring-mvr-drafting-and-capa-boundaries",
    () => import("./fallback-blog-96"),
  ],
  [
    "bigint-fourier-motzkin-linear-arithmetic-entailment-in-typescript",
    () => import("./fallback-blog-95"),
  ],
  [
    "modal-focus-trap-architecture-four-state-machines-in-react",
    () => import("./fallback-blog-94"),
  ],
  [
    "procedural-pixel-atlases-4-bit-autotiling-and-mixed-filter-fog",
    () => import("./fallback-blog-93"),
  ],
  [
    "isolating-github-actions-bot-pr-jobs-and-step-scoped-secrets",
    () => import("./fallback-blog-92"),
  ],
  [
    "pre-parse-rate-limits-and-bounded-upstream-timeouts-in-nextjs",
    () => import("./fallback-blog-91"),
  ],
  [
    "partitioned-csp-nonces-and-route-boundary-proofs-in-nextjs",
    () => import("./fallback-blog-90"),
  ],
  [
    "ai-irt-rtsm-uat-supply-forecasting-and-blinding-boundaries",
    () => import("./fallback-blog-89"),
  ],
  [
    "ecoa-and-epro-ai-boundaries-in-clinical-trials",
    () => import("./fallback-blog-88"),
  ],
  [
    "stage-8-csr-drafting-and-tfl-to-text-traceability",
    () => import("./fallback-blog-87"),
  ],
  [
    "tier-0-on-demand-previews-secret-isolation-and-fail-closed-quota-headroom",
    () => import("./fallback-blog-86"),
  ],
  [
    "demand-rendered-r3f-9-diegetic-canvas-textures-and-webgl-fallback",
    () => import("./fallback-blog-85"),
  ],
  [
    "keyboard-shortcut-isolation-boundaries-and-aria-command-palette-architecture",
    () => import("./fallback-blog-84"),
  ],
  [
    "commit-bound-build-provenance-and-real-browser-benchmark-gates",
    () => import("./fallback-blog-83"),
  ],
  [
    "ai-blinding-firewalls-for-dsmb-and-isc-interim-cuts",
    () => import("./fallback-blog-82"),
  ],
  [
    "ai-for-econsent-and-icf-versioning-in-clinical-trials",
    () => import("./fallback-blog-81"),
  ],
  [
    "building-a-browser-ast-tactic-engine-in-pure-typescript",
    () => import("./fallback-blog-80"),
  ],
  [
    "ast-service-contract-verification-and-logger-sanitization-boundaries",
    () => import("./fallback-blog-79"),
  ],
  [
    "browser-native-nifti-mgh-codecs-and-off-thread-roi-analytics",
    () => import("./fallback-blog-78"),
  ],
  [
    "reduced-motion-hydration-parity-and-css-contracts-in-react",
    () => import("./fallback-blog-77"),
  ],
  [
    "svix-webhooks-fail-closed-suppressions-and-skip-locked-email-retries",
    () => import("./fallback-blog-76"),
  ],
  [
    "zero-drift-diataxis-docs-and-static-llms-txt",
    () => import("./fallback-blog-75"),
  ],
  [
    "ai-etmf-classification-and-qc-boundaries-in-clinical-trials",
    () => import("./fallback-blog-74"),
  ],
  [
    "external-lab-reconciliation-dta-loinc-ai-boundaries",
    () => import("./fallback-blog-73"),
  ],
  [
    "catmull-rom-svg-geospatial-terrain-engine-and-dual-zone-viewports",
    () => import("./fallback-blog-72"),
  ],
  [
    "defensive-css-invariants-doctor-gate-and-wcag-reflow-stress-testing",
    () => import("./fallback-blog-71"),
  ],
  [
    "three-view-architectural-guardrails-fitness-functions-and-self-pruning-allowlists",
    () => import("./fallback-blog-70"),
  ],
  [
    "indexeddb-study-baselines-coalesced-undo-and-memoized-trees",
    () => import("./fallback-blog-69"),
  ],
  [
    "ai-safety-narrative-architecture-and-verification-boundaries",
    () => import("./fallback-blog-68"),
  ],
  [
    "mid-study-protocol-amendment-impact-and-edc-migration-boundaries",
    () => import("./fallback-blog-67"),
  ],
  [
    "static-build-proofs-webpack-chunk-cycles-and-openapi-integrity",
    () => import("./fallback-blog-66"),
  ],
  [
    "resilient-web-workers-trusted-types-fallback-and-stale-response-guards",
    () => import("./fallback-blog-65"),
  ],
  [
    "stateless-2d-canvas-animation-rigs-and-node-proxy-testing",
    () => import("./fallback-blog-64"),
  ],
  [
    "status-region-post-commit-form-focus-and-wcag-live-regions",
    () => import("./fallback-blog-63"),
  ],
  [
    "yaml-ast-and-shell-tokenization-in-ci-contract-tests",
    () => import("./fallback-blog-62"),
  ],
  [
    "protocol-deviation-ipd-triage-boundaries-and-shadow-pilot",
    () => import("./fallback-blog-61"),
  ],
  [
    "ai-eligibility-screening-ehr-edc-boundaries-and-pilot",
    () => import("./fallback-blog-60"),
  ],
  [
    "browser-proof-studio-ast-prover-countermodels-and-mobile-split",
    () => import("./fallback-blog-59"),
  ],
  [
    "polyglot-ci-hash-pinned-python-caches-and-release-train-hardening",
    () => import("./fallback-blog-58"),
  ],
  [
    "stage-7-sdtm-adam-define-xml-traceability-ai-boundaries",
    () => import("./fallback-blog-57"),
  ],
  [
    "sql-migration-safety-pipeline-static-lint-and-disposable-replay",
    () => import("./fallback-blog-56"),
  ],
  [
    "pretext-lcp-candidacy-and-dyslexia-reflow",
    () => import("./fallback-blog-55"),
  ],
  [
    "stage-7-medical-coding-meddra-whodrug-ai-boundaries",
    () => import("./fallback-blog-54"),
  ],
  [
    "compiling-plain-language-terms-and-css-anchor-tooltips",
    () => import("./fallback-blog-53"),
  ],
  [
    "rbqm-and-central-monitoring-ai-decision-framework",
    () => import("./fallback-blog-52"),
  ],
  [
    "browser-canvas-stage-fit-geometry-and-dpr",
    () => import("./fallback-blog-51"),
  ],
  [
    "ast-dead-code-scanner-and-ratcheted-export-baseline",
    () => import("./fallback-blog-50"),
  ],
  [
    "2d-canvas-crt-post-processing-pipeline",
    () => import("./fallback-blog-49"),
  ],
  [
    "callback-registries-and-prisma-summary-projections",
    () => import("./fallback-blog-48"),
  ],
  [
    "fail-closed-rate-limits-advisory-locks-and-replays",
    () => import("./fallback-blog-47"),
  ],
  [
    "live-announcer-state-machine-and-accessible-toasts",
    () => import("./fallback-blog-46"),
  ],
  [
    "typescript-7-migration-parity-audit-and-go-memory-budgets",
    () => import("./fallback-blog-45"),
  ],
  [
    "worker-marching-cubes-and-webgl-context-loss-recovery",
    () => import("./fallback-blog-44"),
  ],
  [
    "four-layer-verification-for-deterministic-randomization-engines",
    () => import("./fallback-blog-43"),
  ],
  [
    "stage-8-database-lock-readiness-boundaries-and-pilot",
    () => import("./fallback-blog-42"),
  ],
  [
    "stage-5-clinical-query-management-boundaries-and-pilot",
    () => import("./fallback-blog-41"),
  ],
  [
    "ai-study-design-boundaries-in-clinical-trials",
    () => import("./fallback-blog-40"),
  ],
  [
    "quota-evicting-localstorage-corrupt-save-quarantine-and-utc-daily-seeds",
    () => import("./fallback-blog-39"),
  ],
  [
    "unified-reduced-effects-pause-lifecycles-and-phone-budgets",
    () => import("./fallback-blog-38"),
  ],
  [
    "client-bundle-isolation-build-memory-and-staged-test-guards",
    () => import("./fallback-blog-37"),
  ],
  [
    "ai-safety-reconciliation-triage-boundaries-in-clinical-trials",
    () => import("./fallback-blog-36"),
  ],
  [
    "ai-edit-checks-and-uat-boundaries-in-clinical-trials",
    () => import("./fallback-blog-35"),
  ],
  [
    "schedule-grid-keyboard-reducers-and-wcag-target-geometry",
    () => import("./fallback-blog-34"),
  ],
  [
    "web-audio-gesture-activation-gain-buses-and-named-haptics",
    () => import("./fallback-blog-33"),
  ],
  [
    "offscreen-canvas-caching-object-pools-and-calm-motion-fx",
    () => import("./fallback-blog-32"),
  ],
  [
    "protocol-lens-workers-and-revision-bound-win-ratio-specs",
    () => import("./fallback-blog-31"),
  ],
  [
    "bounding-github-actions-runner-budgets-for-coding-agents",
    () => import("./fallback-blog-30"),
  ],
  [
    "trusted-types-static-csp-and-boundary-guards-in-nextjs",
    () => import("./fallback-blog-29"),
  ],
  [
    "arcade-input-pointer-capture-and-monotonic-game-clocks",
    () => import("./fallback-blog-28"),
  ],
  [
    "keyboard-and-svg-accessibility-in-interactive-web-tools",
    () => import("./fallback-blog-27"),
  ],
  [
    "browser-odm-xml-parsing-and-export-performance",
    () => import("./fallback-blog-26"),
  ],
  ["supply-chain-ci-for-coding-agents", () => import("./fallback-blog-25")],
  ["wcag-2-2-overlay-stack-and-ci-gate", () => import("./fallback-blog-24")],
  [
    "validating-a-clinical-suggestion-tool-by-context-of-use",
    () => import("./fallback-blog-23"),
  ],
  [
    "oxidizemath-when-the-paper-is-part-of-the-build",
    () => import("./fallback-blog-22"),
  ],
  [
    "ai-in-clinical-data-management-show-me-the-source",
    () => import("./fallback-blog-21"),
  ],
  ["cdisc-odm-sdtm-clinical-data-pipelines", () => import("./fallback-blog-1")],
  [
    "statecharts-invariant-verification-high-assurance-frontends",
    () => import("./fallback-blog-2"),
  ],
  [
    "sub-pixel-canvas-deterministic-browser-physics",
    () => import("./fallback-blog-3"),
  ],
  [
    "ast-compilers-vs-regex-clinical-form-validation",
    () => import("./fallback-blog-4"),
  ],
  ["pipelines-that-survive-an-audit", () => import("./fallback-blog-5")],
  [
    "typography-as-accessibility-infrastructure",
    () => import("./fallback-blog-6"),
  ],
  [
    "what-agent-first-tooling-actually-requires",
    () => import("./fallback-blog-7"),
  ],
  ["proving-numerical-code-lean4-and-rust", () => import("./fallback-blog-8")],
  ["the-cost-of-being-wrong-quietly", () => import("./fallback-blog-9")],
  ["notes-from-my-first-job", () => import("./fallback-blog-10")],
  [
    "the-claim-has-to-be-smaller-than-the-code",
    () => import("./fallback-blog-11"),
  ],
  ["four-lanes-one-merge-slot", () => import("./fallback-blog-12")],
  ["one-game-three-screens", () => import("./fallback-blog-13")],
  ["coverage-counts-what-ran", () => import("./fallback-blog-14")],
  ["a-check-that-always-fails", () => import("./fallback-blog-15")],
  [
    "the-engine-checks-the-standard-not-the-study",
    () => import("./fallback-blog-16"),
  ],
  ["merging-is-not-releasing", () => import("./fallback-blog-17")],
  [
    "an-export-is-a-claim-until-the-schema-agrees",
    () => import("./fallback-blog-18"),
  ],
  ["a-cloud-warehouse-no-visitor-waits-on", () => import("./fallback-blog-19")],
  ["one-metric-one-definition-every-tool", () => import("./fallback-blog-20")],
];

const FALLBACK_POST_LOADER_MAP = new Map<string, FallbackPostLoader>(
  FALLBACK_POST_ENTRIES
);

const compiledPostCache = new Map<string, BlogPostData>();
let compiledCatalogCache: BlogPostData[] | null = null;

/**
 * Lazily loads and compiles a single fallback blog post by slug.
 * Runs `compileTerms(post.body)` at most once per slug and memoizes the result.
 */
export async function getCompiledFallbackBlogPostBySlug(
  slug: string
): Promise<BlogPostData | null> {
  const cached = compiledPostCache.get(slug);
  if (cached) {
    return cached;
  }

  const load = FALLBACK_POST_LOADER_MAP.get(slug);
  if (!load) {
    return null;
  }

  const { post } = await load();
  const compiled: BlogPostData = {
    ...post,
    body: compileTerms(post.body),
  };
  compiledPostCache.set(slug, compiled);
  return compiled;
}

/**
 * Lazily loads and compiles all static fallback blog posts in catalog order.
 * Reuses any posts already compiled via single-slug lookups and memoizes the
 * full compiled list for repeat calls (such as RSS feed generation).
 */
export async function getAllCompiledFallbackBlogPosts(): Promise<
  BlogPostData[]
> {
  if (compiledCatalogCache) {
    return compiledCatalogCache;
  }

  const posts = await Promise.all(
    FALLBACK_POST_ENTRIES.map(async ([slug, load]) => {
      const cached = compiledPostCache.get(slug);
      if (cached) {
        return cached;
      }
      const { post } = await load();
      const compiled: BlogPostData = {
        ...post,
        body: compileTerms(post.body),
      };
      compiledPostCache.set(slug, compiled);
      return compiled;
    })
  );

  compiledCatalogCache = posts;
  return posts;
}

/**
 * Clears in-memory compiled fallback caches for deterministic test isolation.
 */
export function clearFallbackBlogPostCache(): void {
  compiledPostCache.clear();
  compiledCatalogCache = null;
}
