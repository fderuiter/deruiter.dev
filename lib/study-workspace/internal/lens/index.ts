import type { StudyLensFinding, StudyLensRule } from "../../types";
import { DDF00006_RULE } from "./ddf00006";
import { DDF00007_RULE } from "./ddf00007";
import { DDF00080_RULE } from "./ddf00080";

/** Ordered catalog of CDISC CORE lens rules ported to Clinical Study Studio. */
export const STUDY_LENS_RULES: readonly StudyLensRule[] = Object.freeze([
  DDF00006_RULE,
  DDF00007_RULE,
  DDF00080_RULE,
]);

/**
 * Runs every registered CDISC CORE lens rule against a working USDM v4
 * document and returns all findings in rule order.
 */
export function runStudyLensRules(doc: unknown): readonly StudyLensFinding[] {
  const findings: StudyLensFinding[] = [];
  for (const rule of STUDY_LENS_RULES) {
    findings.push(...rule.evaluate(doc));
  }
  return findings;
}
