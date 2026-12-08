/**
 * Seven-section case-study template (ADR 0075, issue #3557).
 *
 * One module per section holds its title and authoring prompt; this file
 * fixes the order every case study renders them in.
 */

import type { CaseStudyTemplateSection } from "../types";
import { businessContext } from "./business-context";
import { stakeholders } from "./stakeholders";
import { architectureViews } from "./architecture-views";
import { standards } from "./standards";
import { compliance } from "./compliance";
import { qualityMetrics } from "./quality-metrics";
import { outcome } from "./outcome";

/** The template sections in render order. */
export const CASE_STUDY_TEMPLATE: readonly CaseStudyTemplateSection[] =
  Object.freeze([
    businessContext,
    stakeholders,
    architectureViews,
    standards,
    compliance,
    qualityMetrics,
    outcome,
  ]);
