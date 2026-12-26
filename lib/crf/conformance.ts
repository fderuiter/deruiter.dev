/**
 * Focused public entry point for CRF regulatory compliance and conformance
 * validation (CDASHIG 2.2, AST, formula, and SoA rule packs).
 */

export * from "./internal/cdisc-conformance-linter";
export * from "./internal/conformance";
export {
  validateStudyProtocol,
  type ProtocolValidationResult,
  type ValidationIssue,
} from "./internal/study-protocol-validation";
