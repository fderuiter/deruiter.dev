import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiGovernanceWorkspace } from "@/app/clinical/ai-governance/AiGovernanceWorkspace";
import { loadAiGovernanceEvidence } from "@/app/clinical/ai-governance/evidence";
import { createStudyRepositoryClient } from "@/components/clinical/study-repository-client";
import * as crf from "@/lib/crf";
import { TAVR_SAVR_USDM } from "@/lib/study-workspace";
import { resetMockStorage } from "./helpers/storage-mock";

describe("AI Governance active study propagation", () => {
  beforeEach(() => {
    resetMockStorage("localStorage");
    resetMockStorage("sessionStorage");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it("keeps DEMO-301 R1 on the static baseline fast path without reference baseline badges", async () => {
    const evidence = await loadAiGovernanceEvidence();
    const repository = createStudyRepositoryClient();
    await repository.initialize();

    render(
      <AiGovernanceWorkspace evidence={evidence} repository={repository} />
    );

    expect(
      screen.queryByRole("region", {
        name: "Active workspace study local conformance evaluation",
      })
    ).toBeNull();
    expect(screen.queryByText(/DEMO-301 R1 reference baseline/i)).toBeNull();

    repository.dispose();
  });

  it("evaluates local conformance rules for an active custom study and badges recorded CDISC CORE findings as DEMO-301 reference baselines", async () => {
    const evidence = await loadAiGovernanceEvidence();
    const repository = createStudyRepositoryClient();
    await repository.initialize();
    await repository.activateOrImportUsdm("DEV-2026-VALVE-RCT", TAVR_SAVR_USDM);

    render(
      <AiGovernanceWorkspace evidence={evidence} repository={repository} />
    );

    const evalRegion = await screen.findByRole("region", {
      name: "Active workspace study local conformance evaluation",
    });
    expect(evalRegion.textContent).toMatch(/DEV-2026-VALVE-RCT/);
    expect(evalRegion.textContent).toMatch(/Local conformance rules/i);
    expect(evalRegion.textContent).toMatch(/Local CRF CDASH\/SDTM linter/i);

    expect(
      screen.getAllByText(/DEMO-301 R1 reference baseline/i).length
    ).toBeGreaterThan(0);

    repository.dispose();
  });

  it("reports CRF evaluation as unavailable when CRF import or validation throws while keeping pipeline conformance results visible", async () => {
    const evidence = await loadAiGovernanceEvidence();
    const repository = createStudyRepositoryClient();
    await repository.initialize();
    await repository.activateOrImportUsdm("DEV-2026-VALVE-RCT", TAVR_SAVR_USDM);

    vi.spyOn(crf, "importStudyFromUsdm").mockImplementation(() => {
      throw new Error("Unsupported CRF form schedule");
    });

    render(
      <AiGovernanceWorkspace evidence={evidence} repository={repository} />
    );

    const evalRegion = await screen.findByRole("region", {
      name: "Active workspace study local conformance evaluation",
    });
    expect(evalRegion.textContent).toMatch(/DEV-2026-VALVE-RCT/);
    // Pipeline conformance results remain visible.
    expect(evalRegion.textContent).toMatch(/Local conformance rules/i);
    expect(evalRegion.textContent).toMatch(/\d+ passed/i);
    // CRF panel reports unavailable rather than zero counts or claiming CRF checks were evaluated.
    expect(evalRegion.textContent).toMatch(
      /Evaluation unavailable \(Unsupported CRF form schedule\)/i
    );
    expect(evalRegion.textContent).toMatch(
      /CRF CDASH\/SDTM evaluation was unavailable for this revision/i
    );
    expect(evalRegion.textContent).not.toMatch(
      /Local conformance rules and CRF CDASH\/SDTM checks are evaluated/i
    );
    expect(evalRegion.textContent).not.toMatch(/0 errors · 0 warnings/i);

    repository.dispose();
  });

  it("shows an accessible fallback alert when the active workspace draft is invalid", async () => {
    const evidence = await loadAiGovernanceEvidence();
    const repository = createStudyRepositoryClient();
    await repository.initialize();
    await repository.activateOrImportUsdm("DEV-2026-VALVE-RCT", TAVR_SAVR_USDM);
    const baseSnapshot = repository.getSnapshot();
    const brokenRecord = {
      ...baseSnapshot.activeRecord!,
      studyId: "BROKEN-GOV-01",
      protocolCode: "BROKEN-GOV-01",
      workspace: {
        ...baseSnapshot.activeRecord!.workspace,
        revision: {
          ...baseSnapshot.activeRecord!.workspace.revision,
          id: "R2",
        },
        usdm: { study: { versions: [] } } as unknown as typeof TAVR_SAVR_USDM,
      },
    };
    const brokenSnapshot = {
      ...baseSnapshot,
      activeStudyId: brokenRecord.studyId,
      activeRecord: brokenRecord,
    };
    const brokenRepo = {
      ...repository,
      getSnapshot: () => brokenSnapshot,
      subscribe: () => () => {},
      initialize: async () => brokenSnapshot,
    };

    render(
      <AiGovernanceWorkspace evidence={evidence} repository={brokenRepo} />
    );

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toMatch(/DEMO-301/);
    });

    repository.dispose();
  });
});
