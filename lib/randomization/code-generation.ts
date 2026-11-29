/**
 * Lazy entry point for static R, Python, SAS and Stata code export
 * (#4012) and the dynamic Python and R block scripts (#4013). The work area loads it with a dynamic `import()`, so the
 * renderers and JSZip stay out of the Studio's first bundle; the package
 * index does not re-export it for the same reason.
 */
export {
  RANDOMIZATION_CODE_MANIFEST_FORMAT_ID,
  prepareRandomizationCode,
  prepareRandomizationCodePackage,
} from "./internal/exports/code/package";
export type {
  PreparedRandomizationCode,
  PreparedRandomizationCodePackage,
  RandomizationCodeFile,
  RandomizationCodeManifest,
} from "./internal/exports/code/package";
export {
  RANDOMIZATION_CODE_GENERATOR_VERSION,
  pythonString,
  rString,
  sasString,
  stataString,
} from "./internal/exports/code/render";
export {
  CODE_TABLE_BASE_COLUMNS,
  buildCodeTable,
  buildTestDataCsv,
  checkCodeTableText,
} from "./internal/exports/code/table";
export type {
  CodeFactorMapping,
  CodeTable,
  CodeTableColumn,
  CodeTableValue,
} from "./internal/exports/code/table";
export { DYNAMIC_PRNG_VECTOR_LENGTH } from "./internal/exports/code/dynamic-plan";
export {
  DYNAMIC_PYTHON_COMPANION_FILE,
  DYNAMIC_PYTHON_SCRIPT_FILE,
  RANDOMIZATION_DYNAMIC_GENERATOR_VERSION,
} from "./internal/exports/code/dynamic-python";
export {
  DYNAMIC_R_COMPANION_FILE,
  DYNAMIC_R_SCRIPT_FILE,
} from "./internal/exports/code/dynamic-r";
export { RANDOMIZATION_PARITY_PROFILES } from "./internal/exports/code/parity-profiles";
export type { RandomizationParityProfile } from "./internal/exports/code/parity-profiles";
