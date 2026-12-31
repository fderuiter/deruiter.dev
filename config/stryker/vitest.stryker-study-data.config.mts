import { defineConfig } from "vitest/config";
import path from "path";

// #2607: tests for the weekly study data derivation mutation run
// (stryker.study-data.config.mjs). Stryker re-imports every file holding a
// test that covers a mutant, so the independent QC suite, which re-derives
// a whole study in about 30 seconds, stays out; the unit suites below
// assert the derivations directly.
const repoRoot = path.resolve(import.meta.dirname, "../..");

const ALL_STUDY_DATA_TESTS = [
  "**/__tests__/study-data-adam-core.test.ts",
  "**/__tests__/study-data-adam-edges.test.ts",
  "**/__tests__/study-data-adam-events.test.ts",
  "**/__tests__/study-data-km.test.ts",
  "**/__tests__/study-data-subject-domains.test.ts",
  "**/__tests__/study-data-tlf.test.ts",
  "**/__tests__/study-data-trial-design.test.ts",
  "**/__tests__/study-data.test.ts",
] as const;

const STUDY_DATA_LAYER_TESTS: Record<string, readonly string[]> = {
  "sdtm-subject-domains": [
    "**/__tests__/study-data-subject-domains.test.ts",
    "**/__tests__/study-data.test.ts",
  ],
  "sdtm-trial-design": [
    "**/__tests__/study-data-trial-design.test.ts",
    "**/__tests__/study-data.test.ts",
  ],
  "adam-events": [
    "**/__tests__/study-data-adam-events.test.ts",
    "**/__tests__/study-data-adam-edges.test.ts",
    "**/__tests__/study-data.test.ts",
  ],
  "adam-core": [
    "**/__tests__/study-data-adam-core.test.ts",
    "**/__tests__/study-data-adam-edges.test.ts",
    "**/__tests__/study-data.test.ts",
  ],
  tlf: [
    "**/__tests__/study-data-km.test.ts",
    "**/__tests__/study-data-tlf.test.ts",
    "**/__tests__/study-data.test.ts",
  ],
};

function resolveStudyDataTestIncludes(layer: string): string[] {
  if (layer === "") {
    return [...ALL_STUDY_DATA_TESTS];
  }
  const scoped = STUDY_DATA_LAYER_TESTS[layer];
  if (!scoped) {
    throw new Error(
      `STRYKER_STUDY_DATA_LAYER must be one of ${Object.keys(STUDY_DATA_LAYER_TESTS).join(", ")}, not "${layer}".`
    );
  }
  return [...scoped];
}

const activeLayer = process.env.STRYKER_STUDY_DATA_LAYER ?? "";

export default defineConfig({
  root: repoRoot,
  test: {
    environment: "node",
    testTimeout: 30000,
    include: resolveStudyDataTestIncludes(activeLayer),
    exclude: ["**/node_modules/**", "**/e2e/**", "**/.stryker-tmp/**"],
  },
  resolve: {
    alias: {
      "@": repoRoot,
    },
  },
});
