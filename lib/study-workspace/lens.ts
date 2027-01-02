/**
 * Study Workspace: ported CDISC CORE lens validation rules.
 *
 * Depth-2 entry point for the validation worker and host without pulling
 * reference USDM JSON payloads or unrelated workspace slices.
 */
export { STUDY_LENS_RULES, runStudyLensRules } from "./internal/lens";
