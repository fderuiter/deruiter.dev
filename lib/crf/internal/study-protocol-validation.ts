/**
 * Pure 4-tier regulatory and logic conformance validation wrapper projected from
 * the declarative AST, formula, SoA, and CDASHIG 2.2 rule packs.
 */

import type { StudyProtocol } from "../types";
import { evaluateStudyConformance } from "./conformance/engine";
import type { ConformanceFinding } from "./conformance/types";

export interface ValidationIssue {
  form: string;
  field?: string;
  rule: string;
  message: string;
  severity: "error" | "warning";
}

export interface ProtocolValidationResult {
  isCompliant: boolean;
  totalIssues: number;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  issues: ValidationIssue[];
}

export function validateStudyProtocol(
  study: StudyProtocol
): ProtocolValidationResult {
  const result = evaluateStudyConformance(study);
  const issues: ValidationIssue[] = result.findings
    .filter(
      (f): f is ConformanceFinding & { severity: "error" | "warning" } =>
        f.severity === "error" || f.severity === "warning"
    )
    .map((f) => ({
      form: f.formDomain || f.formName || f.formId,
      ...(f.variableName ? { field: f.variableName } : {}),
      rule: f.legacyEngineRule,
      message: f.message,
      severity: f.severity,
    }));

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  return {
    isCompliant: errors.length === 0,
    totalIssues: issues.length,
    errors,
    warnings,
    issues,
  };
}
