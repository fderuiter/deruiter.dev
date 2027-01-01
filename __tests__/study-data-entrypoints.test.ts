import { describe, expect, it } from "vitest";
import * as barrel from "@/lib/study-data";
import * as conformance from "@/lib/study-data/conformance";
import * as handoff from "@/lib/study-data/handoff";
import * as metadata from "@/lib/study-data/metadata";
import * as review from "@/lib/study-data/review";

describe("lib/study-data depth-2 entry points", () => {
  it("exports lightweight metadata constants matching the barrel", () => {
    expect(metadata.ADRG_PATH).toBe(barrel.ADRG_PATH);
    expect(metadata.CSDRG_PATH).toBe(barrel.CSDRG_PATH);
    expect(metadata.CONFORMANCE_RULES_VERSION).toBe(
      barrel.CONFORMANCE_RULES_VERSION
    );
    expect(metadata.CDISC_CORE_URL).toBe(barrel.CDISC_CORE_URL);
    expect(metadata.PACKAGE_FORMAT_VERSION).toBe(barrel.PACKAGE_FORMAT_VERSION);
    expect(metadata.MESSY_DATA_SCENARIOS).toBe(barrel.MESSY_DATA_SCENARIOS);
    expect(metadata.MESSY_DATA_SCENARIOS.length).toBeGreaterThan(0);
  });

  it("exports conformance rules matching the barrel", () => {
    expect(conformance.CONFORMANCE_RULES).toBe(barrel.CONFORMANCE_RULES);
    expect(conformance.CONFORMANCE_RULES.length).toBeGreaterThan(0);
  });

  it("exports USDM handoff helpers matching the barrel", () => {
    expect(handoff.prepareStudyHandoff).toBe(barrel.prepareStudyHandoff);
    expect(handoff.readStudyDefinition).toBe(barrel.readStudyDefinition);
    expect(handoff.StudyDefinitionError).toBe(barrel.StudyDefinitionError);
    expect(handoff.HANDOFF_GENERATED_DOMAINS).toBe(
      barrel.HANDOFF_GENERATED_DOMAINS
    );
    expect(handoff.MODELLED_TESTS).toBe(barrel.MODELLED_TESTS);
  });

  it("exports recorded CORE and suggestion review helpers matching the barrel", () => {
    expect(review.coreViewReport).toBe(barrel.coreViewReport);
    expect(review.loadRecordedCoreFindings).toBe(
      barrel.loadRecordedCoreFindings
    );
    expect(review.createSuggestionReviewState).toBe(
      barrel.createSuggestionReviewState
    );
    expect(review.suggestionReviewReducer).toBe(barrel.suggestionReviewReducer);
    expect(review.buildAcceptedMappingTable).toBe(
      barrel.buildAcceptedMappingTable
    );
    expect(review.countSuggestionReviewStatuses).toBe(
      barrel.countSuggestionReviewStatuses
    );
    expect(review.deriveSdtmFromAcceptedMappings).toBe(
      barrel.deriveSdtmFromAcceptedMappings
    );
    expect(review.loadRecordedSdtmSuggestions).toBe(
      barrel.loadRecordedSdtmSuggestions
    );
  });
});
