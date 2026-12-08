import type { CaseStudyTemplateSection } from "../types";

/** Template section 1: why the system had to exist. */
export const businessContext: CaseStudyTemplateSection = {
  id: "business-context",
  title: "Business Context",
  prompt:
    "What problem did the business have, and what did it cost before this system existed? Name the process, the volume and the people slowed down by it. Say what would have happened if nothing was built.",
};
