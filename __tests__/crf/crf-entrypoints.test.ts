// @vitest-environment node
import { describe, it, expect } from "vitest";
import * as barrel from "@/lib/crf";
import * as core from "@/lib/crf/core";
import * as usdm from "@/lib/crf/usdm";
import * as conformance from "@/lib/crf/conformance";
import * as evaluator from "@/lib/crf/evaluator";
import * as exporters from "@/lib/crf/exporters";
import * as importers from "@/lib/crf/importers";
import * as edcSimulator from "@/lib/crf/edc-simulator";
import * as cli from "@/lib/crf/cli";
import * as baselines from "@/lib/crf/baselines";
import * as reviewPackage from "@/lib/crf/review-package";

describe("focused lib/crf/* root entry points", () => {
  it("exposes core studio symbols matching the backward-compatible barrel", () => {
    expect(core.getStudyBranding).toBe(barrel.getStudyBranding);
    expect(core.buildFormCatalog).toBe(barrel.buildFormCatalog);
    expect(core.exportUniversalCrfJson).toBe(barrel.exportUniversalCrfJson);
    expect(core.StudyProtocolCoreEngine).toBe(barrel.StudyProtocolCoreEngine);
    expect(Object.getPrototypeOf(barrel.StudyProtocolEngine)).toBe(
      core.StudyProtocolCoreEngine
    );
  });

  it("exposes USDM adaptation and draft persistence from lib/crf/usdm", () => {
    expect(usdm.importStudyFromUsdm).toBe(barrel.importStudyFromUsdm);
    expect(usdm.exportStudyToUsdmObject).toBe(barrel.exportStudyToUsdmObject);
    expect(usdm.loadStudyDraft).toBe(barrel.loadStudyDraft);
    expect(usdm.saveStudyDraft).toBe(barrel.saveStudyDraft);
  });

  it("exposes compliance validators and protocol validation from lib/crf/conformance", () => {
    expect(conformance.validateStudyCompliance).toBe(
      barrel.validateStudyCompliance
    );
    expect(conformance.evaluateStudyConformance).toBe(
      barrel.evaluateStudyConformance
    );
    expect(typeof conformance.validateStudyProtocol).toBe("function");
  });

  it("exposes pure expression evaluation and linting from lib/crf/evaluator", () => {
    expect(evaluator.evaluateCondition).toBe(barrel.evaluateCondition);
    expect(evaluator.evaluateRule).toBe(barrel.evaluateRule);
    expect(evaluator.explainRule).toBe(barrel.explainRule);
    expect(evaluator.lintForm).toBe(barrel.lintForm);
  });

  it("exposes on-demand exporters, importers, EDC simulator, CLI, baselines, and review packages", () => {
    expect(exporters.exportStudyToR).toBe(barrel.exportStudyToR);
    expect(exporters.exportStudyToSas).toBe(barrel.exportStudyToSas);
    expect(exporters.generateAcrfHtml).toBe(barrel.generateAcrfHtml);
    expect(exporters.exportStudyToCdiscOdmXml).toBe(
      barrel.exportStudyToCdiscOdmXml
    );
    expect(importers.detectAndParseStudyFile).toBe(
      barrel.detectAndParseStudyFile
    );
    expect(edcSimulator.seedEdcSimulationState).toBe(
      barrel.seedEdcSimulationState
    );
    expect(typeof edcSimulator.dispatchEdcSimulationAction).toBe("function");
    expect(cli.executeCliString).toBe(barrel.executeCliString);
    expect(baselines.listStudyBaselines).toBe(barrel.listStudyBaselines);
    expect(reviewPackage.buildReviewPackage).toBe(barrel.buildReviewPackage);
  });
});
