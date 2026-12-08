import type { CaseStudyTemplateSection } from "../types";

/** Template section 4: which standards applied and how they were enforced. */
export const standards: CaseStudyTemplateSection = {
  id: "standards",
  title: "Standards and Enforcement",
  prompt:
    "Which data, interface or engineering standards did the system follow, and how was each one enforced? Name the check, the gate or the review that would have caught a violation, not only the standard.",
};
