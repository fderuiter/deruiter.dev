import type { CaseStudyTemplateSection } from "../types";

/** Template section 5: the regulatory and policy constraints. */
export const compliance: CaseStudyTemplateSection = {
  id: "compliance",
  title: "Compliance Constraints",
  prompt:
    "Which regulations, policies or contracts constrained the design? For each one, say what it required and which design choice it forced, such as an audit trail, access control or validation evidence.",
};
