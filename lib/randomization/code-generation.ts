/**
 * Lazy entry point for static R, Python, SAS and Stata code export
 * (#4012). The work area loads it with a dynamic `import()`, so the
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
