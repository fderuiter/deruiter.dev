import type { CaseStudyTemplateSection } from "../types";

/** Template section 3: the conceptual, logical and physical views. */
export const architectureViews: CaseStudyTemplateSection = {
  id: "architecture-views",
  title: "Architecture Views",
  prompt:
    "Describe the system in three views. Conceptual: the main ideas and how they relate, with no technology named. Logical: the components, their responsibilities and the data passed between them. Physical: where each component runs and what it is built with.",
};
