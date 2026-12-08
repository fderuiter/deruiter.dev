/**
 * Public Data & Terminal Command Contracts for Portfolio Case Studies
 *
 * Governed by ADR 0012, ADR 0016, ADR 0075, and issue #3488.
 */

export interface CaseStudyData {
  id: string;
  slug: string;
  title: string;
  primary_language: string;
  github_url: string;
  published: boolean;
  simulated_telemetry: boolean;
  tags: string;
  editorial_content: string;
  architectural_narrative: string;
  external_platform_url?: string | null;
  external_platform_type?: "github" | "kaggle" | "pypi" | "npm" | null;
  interactive_url?: string | null;
  interactive_label?: string | null;
  benchmarks?: Record<string, string | number> | null;
  commands_json?: string;
  playback_json?: string;
  hero_image_url?: string | null;
  /**
   * Seven-section template content (ADR 0075). Studies without it keep
   * rendering `editorial_content` and `architectural_narrative` only.
   */
  sections?: CaseStudySections;
  created_at: Date;
  updated_at: Date;
}

export interface CaseStudyCommandDefinition {
  description: string;
  payload: unknown;
}

export type CaseStudyCommands = Record<string, CaseStudyCommandDefinition>;

export interface CaseStudyPlaybackStep {
  command: string;
  description: string;
}

export type CaseStudyPlayback = CaseStudyPlaybackStep[];

/**
 * The seven sections of the case-study template, in render order
 * (ADR 0075, issue #3557).
 */
export type CaseStudySectionId =
  | "business-context"
  | "stakeholders"
  | "architecture-views"
  | "standards"
  | "compliance"
  | "quality-metrics"
  | "outcome";

/**
 * One section's content. A section either has a Markdown body or is marked
 * not applicable with the reason it does not apply to this system. A reason
 * never stands in for a fact that has not been sourced yet (ADR 0075).
 */
export type CaseStudySectionContent =
  | { body: string; notApplicable?: never }
  | { notApplicable: string; body?: never };

/** A case study's content for every template section. */
export type CaseStudySections = Record<
  CaseStudySectionId,
  CaseStudySectionContent
>;

/** The authoring prompt for one template section. */
export interface CaseStudyTemplateSection {
  id: CaseStudySectionId;
  title: string;
  prompt: string;
}
