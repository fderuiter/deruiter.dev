import type { CaseStudyTemplateSection } from "../types";

/** Template section 2: who the system serves and who signs off on it. */
export const stakeholders: CaseStudyTemplateSection = {
  id: "stakeholders",
  title: "Stakeholders",
  prompt:
    "Who uses the system, who depends on its output and who approves changes to it? Describe each group by role, what it needs from the system and where those needs pulled against each other.",
};
