import { describe, it, expect } from "vitest";
import {
  THEOREMS,
  evaluateProofStatus,
  getCompatibleTargets,
  type FallacyDiagnosis,
  type ProofNode,
  type TheoremDefinition,
} from "@/lib/proof";
import { deriveProofNodeViewState } from "@/components/proof/proofCanvasShared";

const FALLACY_FIXTURE: FallacyDiagnosis = {
  fallacyName: "Affirming the Consequent",
  formalFormula: "((P -> Q) & Q) |- P",
  plainEnglish: "Consequent truth does not imply antecedent truth.",
  softwareAnalogy: "Observing an alert does not prove one specific root cause.",
  truthTable: [],
  counterexampleValuation: { P: false, Q: true },
  sourceId: "A",
  targetId: "E",
};

describe("deriveProofNodeViewState", () => {
  it("derives proven, selection, and inspection flags for guided theorems", () => {
    const theorem = THEOREMS["modus-ponens"];
    const premiseNode = theorem.nodes.find((n) => n.id === "A")!;
    const intermediateNode = theorem.nodes.find(
      (n) => n.id === theorem.intermediateNodeId
    )!;
    const conclusionNode = theorem.nodes.find(
      (n) => n.id === theorem.targetNodeId
    )!;

    const partialEdges = [
      { source: "A", target: theorem.intermediateNodeId, ruleApplied: "MP" },
      { source: "B", target: theorem.intermediateNodeId, ruleApplied: "MP" },
    ];
    const proofStatus = evaluateProofStatus(partialEdges, theorem);

    const premiseState = deriveProofNodeViewState({
      node: premiseNode,
      activeTheorem: theorem,
      selectedNodeIds: ["A"],
      inspectedNodeId: "A",
      proofStatus,
      sandboxProvenSet: null,
      compatibleTargets: [],
      currentFallacy: null,
      canUpdateSandboxNode: false,
    });
    expect(premiseState.isSelected).toBe(true);
    expect(premiseState.isInspected).toBe(true);
    expect(premiseState.isGivenPremise).toBe(true);
    expect(premiseState.isConclusion).toBe(false);
    expect(premiseState.isNodeProven).toBe(true);
    expect(premiseState.canEditSandboxNode).toBe(false);

    const intermediateState = deriveProofNodeViewState({
      node: intermediateNode,
      activeTheorem: theorem,
      selectedNodeIds: [],
      inspectedNodeId: "A",
      proofStatus,
      sandboxProvenSet: null,
      compatibleTargets: [],
      currentFallacy: null,
      canUpdateSandboxNode: false,
    });
    expect(intermediateState.isGivenPremise).toBe(false);
    expect(intermediateState.isNodeProven).toBe(proofStatus.isC_Proven);
    expect(intermediateState.isNodeProven).toBe(true);

    const conclusionState = deriveProofNodeViewState({
      node: conclusionNode,
      activeTheorem: theorem,
      selectedNodeIds: [],
      inspectedNodeId: conclusionNode.id,
      proofStatus,
      sandboxProvenSet: null,
      compatibleTargets: [],
      currentFallacy: null,
      canUpdateSandboxNode: false,
    });
    expect(conclusionState.isConclusion).toBe(true);
    expect(conclusionState.isInspected).toBe(true);
    expect(conclusionState.isNodeProven).toBe(false);
  });

  it("uses sandboxProvenSet and restricts sandbox editability to premise and conclusion nodes", () => {
    const premiseNode: ProofNode = {
      id: "P1",
      label: "P",
      type: "premise",
      description: "Premise P",
      meaning: "Given P",
      x: 40,
      y: 40,
    };
    const derivedNode: ProofNode = {
      id: "D1",
      label: "Q",
      type: "intermediate",
      description: "Derived Q",
      meaning: "Derived Q",
      x: 240,
      y: 40,
    };
    const goalNode: ProofNode = {
      id: "G1",
      label: "R",
      type: "conclusion",
      description: "Goal R",
      meaning: "Target R",
      x: 440,
      y: 40,
    };
    const sandboxTheorem: TheoremDefinition = {
      id: "custom",
      title: "Open Sandbox",
      subtitle: "Freeform proof workspace",
      category: "Custom Studio",
      ruleName: "Open Sandbox",
      scenario: "Freeform proof workspace",
      goalDescription: "Derive target R",
      nodes: [premiseNode, derivedNode, goalNode],
      initialEdges: [],
      validPairs: [],
      intermediateNodeId: "",
      intermediateRequires: ["", ""],
      conclusionRequires: ["", ""],
      targetNodeId: "G1",
      simulationSteps: [],
      leanCode: "",
      latexCode: "",
      isSandbox: true,
    };

    const proofStatus = {
      isC_Proven: true,
      isE_Proven: false,
      provenNodeIds: ["P1", "D1"],
    };
    const sandboxProvenSet = new Set(proofStatus.provenNodeIds);

    const premiseState = deriveProofNodeViewState({
      node: premiseNode,
      activeTheorem: sandboxTheorem,
      selectedNodeIds: [],
      inspectedNodeId: "P1",
      proofStatus,
      sandboxProvenSet,
      compatibleTargets: [],
      currentFallacy: null,
      canUpdateSandboxNode: true,
    });
    expect(premiseState.isNodeProven).toBe(true);
    expect(premiseState.canEditSandboxNode).toBe(true);

    const derivedState = deriveProofNodeViewState({
      node: derivedNode,
      activeTheorem: sandboxTheorem,
      selectedNodeIds: [],
      inspectedNodeId: "P1",
      proofStatus,
      sandboxProvenSet,
      compatibleTargets: [],
      currentFallacy: null,
      canUpdateSandboxNode: true,
    });
    expect(derivedState.isNodeProven).toBe(true);
    expect(derivedState.canEditSandboxNode).toBe(false);

    const goalStateWithoutUpdater = deriveProofNodeViewState({
      node: goalNode,
      activeTheorem: sandboxTheorem,
      selectedNodeIds: [],
      inspectedNodeId: "P1",
      proofStatus,
      sandboxProvenSet,
      compatibleTargets: [],
      currentFallacy: null,
      canUpdateSandboxNode: false,
    });
    expect(goalStateWithoutUpdater.isNodeProven).toBe(false);
    expect(goalStateWithoutUpdater.canEditSandboxNode).toBe(false);

    const goalStateWithUpdater = deriveProofNodeViewState({
      node: goalNode,
      activeTheorem: sandboxTheorem,
      selectedNodeIds: [],
      inspectedNodeId: "P1",
      proofStatus,
      sandboxProvenSet,
      compatibleTargets: [],
      currentFallacy: null,
      canUpdateSandboxNode: true,
    });
    expect(goalStateWithUpdater.canEditSandboxNode).toBe(true);
  });

  it("highlights fallacy target nodes using explicit targetId or falling back to theorem targetNodeId", () => {
    const theorem = THEOREMS["modus-ponens"];
    const nodeC = theorem.nodes.find(
      (n) => n.id === theorem.intermediateNodeId
    )!;
    const nodeE = theorem.nodes.find((n) => n.id === theorem.targetNodeId)!;
    const proofStatus = evaluateProofStatus([], theorem);

    const explicitTargetMatch = deriveProofNodeViewState({
      node: nodeC,
      activeTheorem: theorem,
      selectedNodeIds: [],
      inspectedNodeId: "A",
      proofStatus,
      sandboxProvenSet: null,
      compatibleTargets: [],
      currentFallacy: { ...FALLACY_FIXTURE, targetId: nodeC.id },
      canUpdateSandboxNode: false,
    });
    expect(explicitTargetMatch.isFallacyTargetNode).toBe(true);

    const explicitTargetNonMatch = deriveProofNodeViewState({
      node: nodeE,
      activeTheorem: theorem,
      selectedNodeIds: [],
      inspectedNodeId: "A",
      proofStatus,
      sandboxProvenSet: null,
      compatibleTargets: [],
      currentFallacy: { ...FALLACY_FIXTURE, targetId: nodeC.id },
      canUpdateSandboxNode: false,
    });
    expect(explicitTargetNonMatch.isFallacyTargetNode).toBe(false);

    const countermodelWithoutTargetId: FallacyDiagnosis = {
      ...FALLACY_FIXTURE,
      sourceId: undefined,
      targetId: undefined,
    };
    const fallbackTargetMatch = deriveProofNodeViewState({
      node: nodeE,
      activeTheorem: theorem,
      selectedNodeIds: [],
      inspectedNodeId: "A",
      proofStatus,
      sandboxProvenSet: null,
      compatibleTargets: [],
      currentFallacy: countermodelWithoutTargetId,
      canUpdateSandboxNode: false,
    });
    expect(fallbackTargetMatch.isFallacyTargetNode).toBe(true);
  });

  it("populates compatibleTarget and compatibleBadgeLabel when node is a compatible target", () => {
    const theorem = THEOREMS["modus-ponens"];
    const compatibleTargets = getCompatibleTargets("A", theorem, []);
    expect(compatibleTargets.length).toBeGreaterThan(0);

    const targetNode = theorem.nodes.find(
      (n) => n.id === compatibleTargets[0].targetId
    )!;
    const nonTargetNode = theorem.nodes.find((n) => n.id === "A")!;
    const proofStatus = evaluateProofStatus([], theorem);

    const matchedState = deriveProofNodeViewState({
      node: targetNode,
      activeTheorem: theorem,
      selectedNodeIds: ["A"],
      inspectedNodeId: "A",
      proofStatus,
      sandboxProvenSet: null,
      compatibleTargets,
      currentFallacy: null,
      canUpdateSandboxNode: false,
    });
    expect(matchedState.compatibleTarget).toEqual(compatibleTargets[0]);
    expect(matchedState.compatibleBadgeLabel).toBe(
      compatibleTargets[0].badgeLabel
    );

    const unmatchedState = deriveProofNodeViewState({
      node: nonTargetNode,
      activeTheorem: theorem,
      selectedNodeIds: ["A"],
      inspectedNodeId: "A",
      proofStatus,
      sandboxProvenSet: null,
      compatibleTargets,
      currentFallacy: null,
      canUpdateSandboxNode: false,
    });
    expect(unmatchedState.compatibleTarget).toBeUndefined();
    expect(unmatchedState.compatibleBadgeLabel).toBeNull();
  });
});
