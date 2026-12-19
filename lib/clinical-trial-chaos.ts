export * from "./clinical-trial-chaos/types";
export * from "./clinical-trial-chaos/engine";
export * from "./clinical-trial-chaos/shift";
export * from "./clinical-trial-chaos/arcade-engine";
export * from "./clinical-trial-chaos/scenarios";
export * from "./clinical-trial-chaos/offices";
export * from "./clinical-trial-chaos/sponsor";
export * from "./clinical-trial-chaos/outfits";
export * from "./clinical-trial-chaos/sound-effects";
export * from "./clinical-trial-chaos/escalation";
export * from "./clinical-trial-chaos/amendments";
export * from "./clinical-trial-chaos/observation-generators";
export * from "./clinical-trial-chaos/inspection";
export * from "./clinical-trial-chaos/terminology";
export * from "./clinical-trial-chaos/tutorial";

import { CDISCDomain } from "./clinical-trial-chaos/types";

export interface ClinicalScenario {
  id: string;
  subjectLabel: string;
  observations: readonly {
    field: string;
    value: string;
    correction?: string;
    destination: CDISCDomain;
  }[];
}
