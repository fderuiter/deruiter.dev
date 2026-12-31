import engineConfig from "./stryker.engines.config.mjs";

// @ts-check
/**
 * #2607: the study data derivations' mutation run, weekly only.
 *
 * SDTM, ADaM and TLF derivations (`lib/study-data/internal/{sdtm,adam,tlf}`)
 * run in their own scope beside `stryker.engines.config.mjs` and
 * `stryker.garmin.config.mjs`, via `npm run test:mutation -- --study-data`
 * in `mutation-weekly.yml`.
 *
 * `fileBreaks` holds each file's floor: its measured score, floored. The
 * 2026-10-24 baseline was 80.65% over 1,891 mutants (adam/core 91.90,
 * where 91.06, km 88.26, subject-domains 83.05, stats 81.03, trial-design
 * 78.46, km-evaluate 76.27, adam/events 74.90, row-sets 69.57, evaluate
 * 65.09, adam/shared 64.15, row-ids 61.19, tables 56.90). sdtm/codelists.ts
 * holds only data, so Stryker finds nothing in it to mutate.
 * `scripts/run-mutation-tests.ts` fails the run when any file drops below
 * its floor. Raise a floor as survivors get killed; never lower one.
 *
 * The weekly run shards the scope by layer, one job per entry of
 * `STUDY_DATA_LAYERS`, because the whole scope outgrew one job's bound: the
 * 2026-10-26 run took 126 of its 150 minutes over 2,243 mutants, 555 of them
 * timeouts, and by 2026-11-02 it had grown to 2,688 mutants and was
 * cancelled. Oversized `sdtm` (`subject-domains.ts`, 2,337 LOC) and `adam`
 * (`events.ts`, 1,100 LOC) layers are further split into dedicated shards so
 * every job finishes comfortably inside its timeout. `STRYKER_STUDY_DATA_LAYER`
 * (`sdtm-subject-domains`, `sdtm-trial-design`, `adam-events`, `adam-core`, or
 * `tlf`) narrows the mutated files, the floors, and the report and incremental
 * file names to one shard. Unset, the scope is the whole set, as
 * `npm run test:mutation -- --study-data` runs it locally.
 */
const ALL_FILE_BREAKS = {
  "lib/study-data/internal/sdtm/subject-domains.ts": 83,
  "lib/study-data/internal/sdtm/trial-design.ts": 78,
  "lib/study-data/internal/adam/core.ts": 91,
  "lib/study-data/internal/adam/events.ts": 74,
  "lib/study-data/internal/adam/shared.ts": 64,
  "lib/study-data/internal/tlf/evaluate.ts": 65,
  "lib/study-data/internal/tlf/km.ts": 88,
  "lib/study-data/internal/tlf/km-evaluate.ts": 76,
  "lib/study-data/internal/tlf/stats.ts": 81,
  "lib/study-data/internal/tlf/tables.ts": 56,
  "lib/study-data/internal/tlf/where.ts": 91,
  "lib/study-data/internal/tlf/row-sets.ts": 69,
  "lib/study-data/internal/tlf/row-ids.ts": 61,
};

/** Disjoint file partition for each weekly study-data mutation shard. */
export const STUDY_DATA_LAYER_FILES = {
  "sdtm-subject-domains": ["lib/study-data/internal/sdtm/subject-domains.ts"],
  "sdtm-trial-design": ["lib/study-data/internal/sdtm/trial-design.ts"],
  "adam-events": ["lib/study-data/internal/adam/events.ts"],
  "adam-core": [
    "lib/study-data/internal/adam/core.ts",
    "lib/study-data/internal/adam/shared.ts",
  ],
  tlf: [
    "lib/study-data/internal/tlf/evaluate.ts",
    "lib/study-data/internal/tlf/km.ts",
    "lib/study-data/internal/tlf/km-evaluate.ts",
    "lib/study-data/internal/tlf/stats.ts",
    "lib/study-data/internal/tlf/tables.ts",
    "lib/study-data/internal/tlf/where.ts",
    "lib/study-data/internal/tlf/row-sets.ts",
    "lib/study-data/internal/tlf/row-ids.ts",
  ],
};

/** The shards the weekly run splits the scope into, one job each. */
export const STUDY_DATA_LAYERS = Object.keys(STUDY_DATA_LAYER_FILES);

const layer = process.env.STRYKER_STUDY_DATA_LAYER ?? "";
if (layer !== "" && !STUDY_DATA_LAYERS.includes(layer)) {
  throw new Error(
    `STRYKER_STUDY_DATA_LAYER must be one of ${STUDY_DATA_LAYERS.join(", ")}, not "${layer}".`
  );
}
const suffix = layer === "" ? "" : `-${layer}`;

/** Each mutated file's floor, for the shard named, or for every shard. */
export const fileBreaks =
  layer === ""
    ? ALL_FILE_BREAKS
    : Object.fromEntries(
        STUDY_DATA_LAYER_FILES[
          /** @type {keyof typeof STUDY_DATA_LAYER_FILES} */ (layer)
        ].map((file) => [
          file,
          ALL_FILE_BREAKS[/** @type {keyof typeof ALL_FILE_BREAKS} */ (file)],
        ])
      );

/** Where the JSON report the per-file check reads is written. */
export const ENGINES_JSON_REPORT = `.stryker-tmp/study-data${suffix}-mutation-report.json`;

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  ...engineConfig,
  vitest: {
    configFile: "config/stryker/vitest.stryker-study-data.config.mts",
    related: false,
  },
  htmlReporter: {
    fileName: `.stryker-tmp/study-data${suffix}-mutation-report.html`,
  },
  jsonReporter: {
    fileName: ENGINES_JSON_REPORT,
  },
  incrementalFile: `reports/stryker-study-data${suffix}-incremental.json`,
  mutate: Object.keys(fileBreaks),
  thresholds: {
    high: 90,
    low: 80,
    break: 80,
  },
};

export default config;
