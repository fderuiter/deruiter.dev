"use client";

import React, { useMemo } from "react";
import {
  evaluateProofStatus,
  getCompatibleTargets,
  type CompatibleTargetInfo,
  type Edge,
  type FallacyDiagnosis,
  type ProofNode,
  type TheoremDefinition,
} from "@/lib/proof";

export interface ProofDragConnection {
  sourceId: string;
  sourceX: number;
  sourceY: number;
  currentX: number;
  currentY: number;
  hoveredTargetId: string | null;
  isValid: boolean;
  ruleBadge?: string;
}

export interface SharedProofSurfaceProps {
  activeTheorem: TheoremDefinition;
  edges: Edge[];
  selectedNodeIds: string[];
  inspectedNodeId: string;
  currentFallacy?: FallacyDiagnosis | null;
  hasCommittedFallacyEdge?: boolean;
  activePopoverNodeId: string | null;
  onTogglePopover: (nodeId: string) => void;
  onClosePopover: (nodeId: string, restoreFocus?: boolean) => void;
  onRegisterPopoverToggle: (
    nodeId: string,
    element: HTMLButtonElement | null
  ) => void;
  editingNodeId: string | null;
  editingFormula: string;
  editingError: string | null;
  onBeginEdit: (nodeId: string, currentLabel: string) => void;
  onChangeEditingFormula: (value: string) => void;
  onSubmitEdit: (e: React.FormEvent, nodeId: string) => void;
  onCancelEdit: () => void;
  onUpdateSandboxNode?: (
    nodeId: string,
    formula: string
  ) => { ok: boolean; error?: string };
  onDeleteSandboxNode?: (nodeId: string) => void;
  onLoadSandboxStarter?: () => void;
  onOpenImportExport?: () => void;
  handleNodeClick: (id: string, addToSelection?: boolean) => void;
  onConnectNodes?: (
    sourceId: string,
    targetId: string,
    ruleBadge?: string
  ) => void;
  handleRollback?: () => void;
  onInspectFallacy?: () => void;
}

type ProofStatusResult = ReturnType<typeof evaluateProofStatus>;

interface DeriveProofNodeViewStateInput {
  node: ProofNode;
  activeTheorem: TheoremDefinition;
  selectedNodeIds: string[];
  inspectedNodeId: string;
  proofStatus: ProofStatusResult;
  sandboxProvenSet: Set<string> | null;
  compatibleTargets: CompatibleTargetInfo[];
  currentFallacy?: FallacyDiagnosis | null;
  canUpdateSandboxNode: boolean;
}

interface ProofNodeViewState {
  isSelected: boolean;
  isInspected: boolean;
  isGivenPremise: boolean;
  isConclusion: boolean;
  isNodeProven: boolean;
  compatibleTarget: CompatibleTargetInfo | undefined;
  compatibleBadgeLabel: string | null;
  isFallacyTargetNode: boolean;
  canEditSandboxNode: boolean;
}

export function useProofCanvasDerivedState(
  activeTheorem: TheoremDefinition,
  edges: Edge[],
  selectedNodeIds: string[]
) {
  const proofStatus = useMemo(
    () => evaluateProofStatus(edges, activeTheorem),
    [edges, activeTheorem]
  );

  const sandboxProvenSet = useMemo(
    () =>
      activeTheorem.isSandbox ? new Set(proofStatus.provenNodeIds ?? []) : null,
    [activeTheorem.isSandbox, proofStatus.provenNodeIds]
  );

  const compatibleTargets = useMemo(
    () =>
      selectedNodeIds.length === 1
        ? getCompatibleTargets(selectedNodeIds[0], activeTheorem, edges)
        : [],
    [selectedNodeIds, activeTheorem, edges]
  );

  return {
    proofStatus,
    sandboxProvenSet,
    compatibleTargets,
  };
}

export function deriveProofNodeViewState({
  node,
  activeTheorem,
  selectedNodeIds,
  inspectedNodeId,
  proofStatus,
  sandboxProvenSet,
  compatibleTargets,
  currentFallacy,
  canUpdateSandboxNode,
}: DeriveProofNodeViewStateInput): ProofNodeViewState {
  const isSelected = selectedNodeIds.includes(node.id);
  const isInspected = inspectedNodeId === node.id;
  const isGivenPremise = node.type === "premise";
  const isConclusion = node.type === "conclusion";
  const isNodeProven = sandboxProvenSet
    ? sandboxProvenSet.has(node.id)
    : isGivenPremise ||
      (node.id === activeTheorem.intermediateNodeId
        ? proofStatus.isC_Proven
        : proofStatus.isE_Proven);

  const compatibleTarget = compatibleTargets.find(
    (t) => t.targetId === node.id
  );
  const fallacyTargetId = currentFallacy?.targetId;
  const isFallacyTargetNode = Boolean(
    currentFallacy &&
    (fallacyTargetId
      ? node.id === fallacyTargetId
      : node.id === activeTheorem.targetNodeId)
  );
  const canEditSandboxNode = Boolean(
    (node.type === "premise" || node.type === "conclusion") &&
    canUpdateSandboxNode
  );

  return {
    isSelected,
    isInspected,
    isGivenPremise,
    isConclusion,
    isNodeProven,
    compatibleTarget,
    compatibleBadgeLabel: compatibleTarget?.badgeLabel ?? null,
    isFallacyTargetNode,
    canEditSandboxNode,
  };
}
