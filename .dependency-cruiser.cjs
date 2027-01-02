// @ts-check
/**
 * Deep-Module Boundary Enforcement for dependency-cruiser.
 *
 * Each package under `lib/` is a DEEP MODULE:
 * 1. Root files (e.g. lib/crf/index.ts, lib/crf/types.ts) are PUBLIC ENTRY POINTS.
 * 2. Nested subfolders (e.g. lib/crf/presets/*, lib/crf/internal/*, lib/neuro/workers/*) are PRIVATE INTERNALS.
 * 3. Unit and integration tests must import only through public entry points.
 * 4. Zero circular dependencies across the entire repository.
 */

const PACKAGES_ROOT = "lib";
const R = PACKAGES_ROOT;

/**
 * A package's private internals: anything nested inside a package subfolder (depth 3+).
 * Package root files (depth 2) are entry points and are NOT matched here.
 */
const PACKAGE_INTERNALS = `^${R}/[^/]+/[^/]+/`;

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "entrypoint-boundary-from-app",
      comment:
        "App, components, root code and root lib/ files may import a package's entry points (root files), but nothing inside its subfolders.",
      severity: "error",
      // Only files inside a package are left to the across-packages rule.
      // Root lib/ files (lib/env.ts) are outside every package, so they are
      // held to entry points too (#3613).
      from: { pathNot: `^${R}/[^/]+/` },
      to: { path: PACKAGE_INTERNALS },
    },
    {
      name: "entrypoint-boundary-across-packages",
      comment:
        "A package's own files import each other freely, but may reach OTHER packages only through their entry points, never their subfolder internals.",
      severity: "error",
      from: { path: `^${R}/([^/]+)/`, pathNot: `^${R}/[^/]+/tests/` },
      to: {
        path: PACKAGE_INTERNALS,
        pathNot: `^${R}/$1/`, // same package -> intra-package freedom
      },
    },
    {
      name: "tests-through-entrypoints",
      comment:
        "Tests must exercise packages through their entry points: they may not reach into subfolder internals of any package (except their own local fixtures).",
      severity: "error",
      from: { path: `^(__tests__|${R}/[^/]+/tests)/` },
      to: {
        path: PACKAGE_INTERNALS,
        pathNot: `^${R}/[^/]+/tests/`,
      },
    },
    {
      name: "tests-folder-is-private",
      comment:
        "A package's tests/ folder is reachable only from tests: nothing else may import test fixtures.",
      severity: "error",
      from: { pathNot: `^(__tests__|${R}/[^/]+/tests)/` },
      to: { path: `^${R}/[^/]+/tests/` },
    },
    {
      name: "trial-and-error-isolation",
      comment:
        "Trial & Error (ADR 0046, #925) shares no code with Clinical Trial Chaos or CRF Studio, directly or through anything it imports.",
      severity: "error",
      from: {
        path: "^(lib/trial-and-error/|components/trial-and-error/|components/arcade/TrialAndErrorClient\\.tsx$|app/arcade/trial-and-error/)",
      },
      to: {
        path: "^(lib/clinical-trial-chaos|components/clinical-trial-chaos/|components/ClinicalTrialChaos\\.tsx$|components/arcade/ClinicalChaosClient\\.tsx$|lib/crf/|components/crf/|app/crf/)",
        reachable: true,
      },
    },
    {
      name: "arcade-views-stay-apart",
      comment:
        "A game's desktop, tablet and phone views never import each other; shared presentation goes in the game's parts/ (ADR 0062).",
      severity: "error",
      from: {
        path: "^components/([^/]+)/views/(Desktop|Tablet|Phone)View\\.tsx$",
      },
      to: { path: "^components/$1/views/(Desktop|Tablet|Phone)View\\.tsx$" },
    },
    {
      name: "arcade-session-reads-no-device",
      comment:
        "A game session never reads the viewport, pointer or form factor; choosing the view is the only device branch (ADR 0062).",
      severity: "error",
      from: {
        path: "^(components|lib)/.*/(use[A-Z][A-Za-z]*Session|session)\\.tsx?$",
      },
      to: {
        path: "^(components/arcade/mobile/(index|immersive|input-modality|CabinetTouchContext|useFormFactor)\\.tsx?|hooks/useMediaQuery\\.tsx?)$",
      },
    },
    {
      name: "arcade-parts-import-no-view",
      comment:
        "A game's parts/ are shared by all three views, so they never import a view (ADR 0062).",
      severity: "error",
      from: { path: "^components/([^/]+)/parts/" },
      to: { path: "^components/$1/views/" },
    },
    {
      name: "randomization-engine-purity",
      comment:
        "The pure randomization engine (ADR 0073, #3998) cannot import React, Next.js, routes, components/providers, study-workspace, study-data, or worker files.",
      severity: "error",
      from: { path: "^lib/randomization/" },
      to: {
        path: "^(app|components)/|^lib/(study-workspace|study-data)/|(^|/)node_modules/(react|react-dom|next)(/|$)|\\.worker\\.(ts|tsx|js|mjs)$",
        reachable: true,
      },
    },
    {
      name: "no-study-data-barrel-in-client-ui",
      comment:
        "Shared clinical context and non-worker client UI modules must import focused depth-2 lib/study-data/* entry points instead of the monolithic lib/study-data/index.ts barrel (workers, worker sessions/hosts, dynamic imports, and type-only imports are permitted).",
      severity: "error",
      from: {
        path: "^(lib/clinical-study-context\\.ts$|components/|app/.*\\.tsx$)",
        pathNot:
          "(\\.worker\\.(ts|tsx|js|mjs)$|/(pipeline-session|sql-data-session|governance-session|lineage-host)\\.ts$|/(page|layout|loading|error|not-found|opengraph-image|twitter-image|icon|apple-icon)\\.tsx$)",
      },
      to: {
        path: "^lib/study-data/index\\.ts$",
        dependencyTypesNot: ["type-only", "dynamic-import"],
      },
    },
    {
      name: "no-crf-barrel-in-client-ui",
      comment:
        "App routes, components, hooks, and clinical-trial-chaos must import focused depth-2 lib/crf/* entry points instead of the monolithic lib/crf/index.ts barrel.",
      severity: "error",
      from: {
        path: "^(app/|components/|hooks/|lib/clinical-trial-chaos/)",
      },
      to: {
        path: "^lib/crf/index\\.ts$",
      },
    },
    {
      name: "no-clinical-platform-barrel-in-client-ui",
      comment:
        "Main-thread client UI modules must import focused depth-2 lib/clinical-platform/* entry points instead of the monolithic lib/clinical-platform/index.ts barrel (workers, worker sessions, study-warehouse, pages, dynamic imports, and type-only imports are permitted).",
      severity: "error",
      from: {
        path: "^(components/|app/.*\\.tsx$|lib/clinical-ai-governance\\.ts$)",
        pathNot:
          "(\\.worker\\.(ts|tsx|js|mjs)$|-session\\.ts$|/study-warehouse\\.ts$|/(page|layout|loading|error|not-found|opengraph-image|twitter-image|icon|apple-icon)\\.tsx$)",
      },
      to: {
        path: "^lib/clinical-platform/index\\.ts$",
        dependencyTypesNot: ["type-only", "dynamic-import"],
      },
    },
    {
      name: "no-heavy-pipeline-in-clinical-platform-depth2",
      comment:
        "Focused depth-2 lib/clinical-platform/* client entry points must never transitively reach lib/study-data/index.ts, lib/randomization/index.ts, or lib/clinical-platform/internal/portfolio/pipeline.ts (type-only imports are stripped prior to cruising).",
      severity: "error",
      from: {
        path: "^lib/clinical-platform/(governance|lineage|explore|reporting|strategy|workbench|presets)\\.ts$",
      },
      to: {
        path: "^(lib/study-data/index\\.ts|lib/randomization/index\\.ts|lib/clinical-platform/internal/portfolio/pipeline\\.ts)$",
        reachable: true,
      },
    },
    {
      name: "no-warehouse-schema-in-governance-lineage-depth2",
      comment:
        "Focused depth-2 governance and lineage entry points must never transitively reach lib/clinical-platform/internal/warehouse/schema.ts.",
      severity: "error",
      from: {
        path: "^lib/clinical-platform/(governance|lineage)\\.ts$",
      },
      to: {
        path: "^lib/clinical-platform/internal/warehouse/schema\\.ts$",
        reachable: true,
      },
    },
    {
      name: "no-lineage-host-static-import-in-client-ui",
      comment:
        "Client UI modules must import lineage protocol constants, types, and pure resolvers from components/study-workspace/lineage-protocol.ts instead of statically importing components/study-workspace/lineage-host.ts (lineage.worker.ts, dynamic imports, and type-only imports are permitted).",
      severity: "error",
      from: {
        path: "^(components/|app/|hooks/)",
        pathNot: "^components/study-workspace/lineage\\.worker\\.ts$",
      },
      to: {
        path: "^components/study-workspace/lineage-host\\.ts$",
        dependencyTypesNot: ["type-only", "dynamic-import"],
      },
    },
    {
      name: "no-study-workspace-barrel-in-shared-bar",
      comment:
        "Shared clinical repository bar modules under components/clinical/ and Clinical Study Studio client modules under components/study-workspace/ must import focused depth-2 lib/study-workspace/* entry points instead of the monolithic lib/study-workspace/index.ts barrel (workers, worker sessions, dynamic imports, and type-only imports are permitted).",
      severity: "error",
      from: {
        path: "^(components/clinical/|components/study-workspace/)",
        pathNot: "(\\.worker\\.(ts|tsx|js|mjs)$|-session\\.ts$)",
      },
      to: {
        path: "^lib/study-workspace/index\\.ts$",
        dependencyTypesNot: ["type-only", "dynamic-import"],
      },
    },
    {
      name: "no-services-barrel-in-app",
      comment:
        "Production code in app/ and lib/ must import focused depth-2 lib/services/<domain>.ts entry points instead of the central lib/services/index.ts barrel (type-only imports, scripts, and tests are permitted).",
      severity: "error",
      from: {
        path: "^(app|lib)/",
        pathNot: "^lib/[^/]+/tests/",
      },
      to: {
        path: "^lib/services/index\\.ts$",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "no-game-barrel-in-arcade-wrappers",
      comment:
        "Lazy arcade cabinet wrappers (components/arcade/*Client.tsx) and their static control/tutorial helpers must import focused depth-2 game entry points (e.g. lib/<game>/tutorial.ts) instead of root game library barrels (lib/<game>/index.ts), so next/dynamic game engines are not eagerly bundled into initial page chunks.",
      severity: "error",
      from: {
        path: "^components/(arcade/[A-Za-z0-9]+Client\\.tsx|[^/]+/actions\\.ts|trial-and-error/tutorial-seen\\.ts)$",
        pathNot:
          "^components/arcade/(ArcadeHubClient|MemeVaultClient|ProtocolDriftClient)\\.tsx$",
      },
      to: {
        path: "^lib/[^/]+/index\\.ts$",
        pathNot: "^lib/arcade/index\\.ts$",
        dependencyTypesNot: ["type-only", "dynamic-import"],
      },
    },
    {
      name: "no-server-privacy-in-client-modules",
      comment:
        "Client UI modules (components/, hooks/) and shared client-reachable validation modules (lib/schemas.ts, lib/moderation.ts) must never reach server-only lib/privacy.ts or lib/moderation-server.ts, directly or transitively.",
      severity: "error",
      from: {
        path: "^(components/|hooks/|lib/schemas\\.ts$|lib/moderation\\.ts$)",
      },
      to: {
        path: "^lib/(privacy|moderation-server)\\.ts$",
        reachable: true,
      },
    },
    {
      name: "not-to-unresolvable",
      comment:
        "Every import must resolve to an existing file, Node built-in module, or installed package.",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "not-to-undeclared-dep",
      comment:
        "Every third-party import must be declared in package.json (never rely on hoisted transitive installs).",
      severity: "error",
      from: {},
      to: {
        dependencyTypes: [
          "npm-no-pkg",
          "npm-unknown",
          "npm-optional",
          "npm-peer",
        ],
      },
    },
    {
      name: "not-to-undeclared-dep",
      comment:
        "Production roots (app, components, hooks, and shipped lib modules) may import only packages declared in package.json dependencies.",
      severity: "error",
      from: {
        path: "^(app|components|hooks|lib)/",
        pathNot: `^(${R}/dx/|${R}/[^/]+/tests/)`,
      },
      to: {
        dependencyTypes: ["npm-dev"],
      },
    },
    {
      name: "no-circular",
      comment: "Zero circular dependency cycles allowed across the codebase.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types", "typings"],
      extensions: [
        ".ts",
        ".tsx",
        ".mts",
        ".cts",
        ".js",
        ".jsx",
        ".mjs",
        ".cjs",
        ".json",
        ".d.ts",
      ],
    },
    reporterOptions: {
      text: {
        highlightFocused: true,
      },
    },
  },
};
