"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type OnNodeDrag,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  canConnect,
  computeMagneticSnap,
  getCompatibleTargets,
  type AlignmentGuide,
} from "@/lib/proof";
import {
  PROOF_NODE_CARD_HEIGHT,
  PROOF_NODE_CARD_WIDTH,
  ProofNodeCard,
  type ProofFlowNode,
} from "./ProofNodeCard";
import { ProofRuleEdge, type ProofFlowEdge } from "./ProofRuleEdge";
import {
  deriveProofNodeViewState,
  useProofCanvasDerivedState,
  type ProofDragConnection,
  type SharedProofSurfaceProps,
} from "./proofCanvasShared";
import { ProofAlignmentGuides } from "./ProofAlignmentGuides";
import { ProofEmptySandboxCard } from "./ProofEmptySandboxCard";
import { DirectionalControlPad } from "@/components/ui/DirectionalControlPad";
import { KeyboardRegion } from "@/components/ui/KeyboardRegion";
import { useDirectionalKeyboard } from "@/hooks/useDirectionalKeyboard";
import { IconFocus2 } from "@tabler/icons-react";

const nodeTypes = { proofNode: ProofNodeCard };
const edgeTypes = { proofRule: ProofRuleEdge };

/** Margin per side when fitting the view, as a share of the canvas. */
const FIT_PADDING = "3.27%";
const PAN_STEP_PX = 80;
const NODE_NUDGE_STEP_PX = 20;

interface ProofFlowCanvasProps extends SharedProofSurfaceProps {
  nodeOffsets: Record<string, { x: number; y: number }>;
  isSnappingEnabled: boolean;
  activeGuides: AlignmentGuide[];
  dragConnection: ProofDragConnection | null;
  containerWidth: number;
  onRejectConnection?: (sourceId: string, targetId: string) => void;
  onCommitNodeMove?: (nodeId: string, x: number, y: number) => void;
  keyboardPanRef?: React.MutableRefObject<
    ((event: React.KeyboardEvent) => void) | null
  >;
}

function ProofFlowCanvasInner({
  activeTheorem,
  edges,
  nodeOffsets,
  selectedNodeIds,
  inspectedNodeId,
  isSnappingEnabled,
  activeGuides,
  dragConnection,
  containerWidth,
  currentFallacy,
  hasCommittedFallacyEdge = false,
  activePopoverNodeId,
  onTogglePopover,
  onClosePopover,
  onRegisterPopoverToggle,
  editingNodeId,
  editingFormula,
  editingError,
  onBeginEdit,
  onChangeEditingFormula,
  onSubmitEdit,
  onCancelEdit,
  onUpdateSandboxNode,
  onDeleteSandboxNode,
  onLoadSandboxStarter,
  onOpenImportExport,
  handleNodeClick,
  onConnectNodes,
  onRejectConnection,
  onCommitNodeMove,
  handleRollback,
  onInspectFallacy,
  keyboardPanRef,
}: ProofFlowCanvasProps) {
  const flow = useReactFlow<ProofFlowNode, ProofFlowEdge>();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const [flowPositions, setFlowPositions] = useState<
    Record<string, { x: number; y: number }>
  >({});
  const [flowGuides, setFlowGuides] = useState<AlignmentGuide[]>([]);

  useEffect(() => {
    return () => {
      if (
        dragRafRef.current !== null &&
        typeof cancelAnimationFrame === "function"
      ) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
    };
  }, []);

  const theoremLayoutSignature = useMemo(
    () =>
      `${activeTheorem.id}:${activeTheorem.nodes
        .map((n) => `${n.id}@${n.x},${n.y}:${n.label}`)
        .join("|")}:${Object.keys(nodeOffsets).length}`,
    [activeTheorem.id, activeTheorem.nodes, nodeOffsets]
  );

  const [prevSig, setPrevSig] = useState(theoremLayoutSignature);
  if (prevSig !== theoremLayoutSignature) {
    setPrevSig(theoremLayoutSignature);
    if (Object.keys(flowPositions).length > 0) {
      setFlowPositions({});
    }
    if (flowGuides.length > 0) {
      setFlowGuides([]);
    }
  }

  const safeFitView = useCallback(() => {
    if (activeTheorem.nodes.length === 0) return;
    try {
      void flow.fitView({
        padding: FIT_PADDING,
        minZoom: 0.85,
        maxZoom: 1,
        duration: 0,
      });
    } catch {
      // Safe no-op in JSDOM test environments lacking DOMMatrixReadOnly
    }
  }, [activeTheorem.nodes.length, flow]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    safeFitView();
    const raf =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => safeFitView())
        : null;
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => safeFitView());
      observer.observe(el);
      return () => {
        if (raf !== null && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(raf);
        }
        observer.disconnect();
      };
    }
    return () => {
      if (raf !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(raf);
      }
    };
  }, [safeFitView, theoremLayoutSignature]);

  const { proofStatus, sandboxProvenSet, compatibleTargets } =
    useProofCanvasDerivedState(activeTheorem, edges, selectedNodeIds);

  const flowNodes = useMemo<ProofFlowNode[]>(() => {
    return activeTheorem.nodes.map((node) => {
      const extOffset = nodeOffsets[node.id] || { x: 0, y: 0 };
      const resolvedPos = flowPositions[node.id] ?? {
        x: node.x + extOffset.x,
        y: node.y + extOffset.y,
      };
      const {
        isSelected,
        isInspected,
        isGivenPremise,
        isNodeProven,
        compatibleBadgeLabel,
        isFallacyTargetNode,
        canEditSandboxNode,
      } = deriveProofNodeViewState({
        node,
        activeTheorem,
        selectedNodeIds,
        inspectedNodeId,
        proofStatus,
        sandboxProvenSet,
        compatibleTargets,
        currentFallacy,
        canUpdateSandboxNode: Boolean(onUpdateSandboxNode),
      });

      const isDimmed = Boolean(
        dragConnection &&
        dragConnection.sourceId !== node.id &&
        dragConnection.hoveredTargetId !== node.id &&
        !dragConnection.isValid
      );
      const isHoveredInDrag = dragConnection?.hoveredTargetId === node.id;

      return {
        id: node.id,
        type: "proofNode",
        position: resolvedPos,
        initialWidth: PROOF_NODE_CARD_WIDTH,
        initialHeight: PROOF_NODE_CARD_HEIGHT,
        width: PROOF_NODE_CARD_WIDTH,
        zIndex: activePopoverNodeId === node.id ? 40 : isSelected ? 20 : 10,
        data: {
          node,
          isSelected,
          isInspected,
          isGivenPremise,
          isNodeProven,
          isDimmed,
          isHoveredInDrag,
          dragIsValid: Boolean(dragConnection?.isValid),
          compatibleBadgeLabel,
          isFallacyTargetNode,
          currentFallacy: currentFallacy ?? null,
          hasCommittedFallacyEdge,
          isPopoverOpen: activePopoverNodeId === node.id,
          isSandbox: Boolean(activeTheorem.isSandbox),
          isEditing: editingNodeId === node.id,
          editingFormula: editingNodeId === node.id ? editingFormula : "",
          editingError: editingNodeId === node.id ? editingError : null,
          canEditSandboxNode,
          onNodeClick: handleNodeClick,
          onTogglePopover,
          onClosePopover,
          onRegisterPopoverToggle,
          onBeginEdit,
          onChangeEditingFormula,
          onSubmitEdit,
          onCancelEdit,
          onDeleteSandboxNode,
          onRollback: handleRollback,
          onInspectFallacy,
        },
      };
    });
  }, [
    activeTheorem,
    nodeOffsets,
    flowPositions,
    selectedNodeIds,
    inspectedNodeId,
    proofStatus,
    sandboxProvenSet,
    dragConnection,
    compatibleTargets,
    currentFallacy,
    hasCommittedFallacyEdge,
    activePopoverNodeId,
    editingNodeId,
    editingFormula,
    editingError,
    onUpdateSandboxNode,
    handleNodeClick,
    onTogglePopover,
    onClosePopover,
    onRegisterPopoverToggle,
    onBeginEdit,
    onChangeEditingFormula,
    onSubmitEdit,
    onCancelEdit,
    onDeleteSandboxNode,
    handleRollback,
    onInspectFallacy,
  ]);

  const flowEdges = useMemo<ProofFlowEdge[]>(() => {
    return edges.map((edge, idx) => {
      const isTargetProven = sandboxProvenSet
        ? sandboxProvenSet.has(edge.target)
        : edge.target === activeTheorem.intermediateNodeId
          ? proofStatus.isC_Proven
          : edge.target === activeTheorem.targetNodeId
            ? proofStatus.isE_Proven
            : false;

      return {
        id: `${edge.source}->${edge.target}-${idx}`,
        source: edge.source,
        target: edge.target,
        type: "proofRule",
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: isTargetProven ? "#10b981" : "#06b6d4",
          width: 18,
          height: 18,
        },
        data: {
          ruleLabel: edge.ruleApplied,
          isProven: isTargetProven,
        },
      };
    });
  }, [
    edges,
    sandboxProvenSet,
    activeTheorem.intermediateNodeId,
    activeTheorem.targetNodeId,
    proofStatus.isC_Proven,
    proofStatus.isE_Proven,
  ]);

  const handleNodeDrag: OnNodeDrag<ProofFlowNode> = useCallback(
    (_event, draggedNode) => {
      const peerNodes = activeTheorem.nodes
        .filter((n) => n.id !== draggedNode.id)
        .map((n) => {
          const extOffset = nodeOffsets[n.id] || { x: 0, y: 0 };
          const pos = flowPositions[n.id] ?? {
            x: n.x + extOffset.x,
            y: n.y + extOffset.y,
          };
          return {
            id: n.id,
            x: pos.x,
            y: pos.y,
            width: PROOF_NODE_CARD_WIDTH,
            height: PROOF_NODE_CARD_HEIGHT,
          };
        });

      const snapped = computeMagneticSnap(
        draggedNode.position.x,
        draggedNode.position.y,
        PROOF_NODE_CARD_WIDTH,
        PROOF_NODE_CARD_HEIGHT,
        peerNodes,
        {
          gridSize: 20,
          threshold: 12,
          enableGrid: isSnappingEnabled,
          enableAlignment: isSnappingEnabled,
        }
      );

      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
      }
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        setFlowPositions((prev) => ({
          ...prev,
          [draggedNode.id]: { x: snapped.x, y: snapped.y },
        }));
        setFlowGuides(snapped.guides);
      });
    },
    [activeTheorem.nodes, nodeOffsets, flowPositions, isSnappingEnabled]
  );

  const handleNodeDragStop: OnNodeDrag<ProofFlowNode> = useCallback(
    (_event, draggedNode) => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      const finalPos = flowPositions[draggedNode.id] ?? draggedNode.position;
      setFlowGuides([]);
      if (activeTheorem.isSandbox && onCommitNodeMove) {
        onCommitNodeMove(
          draggedNode.id,
          Math.round(finalPos.x),
          Math.round(finalPos.y)
        );
      }
    },
    [flowPositions, activeTheorem.isSandbox, onCommitNodeMove]
  );

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      const check = canConnect(
        connection.source,
        connection.target,
        edges,
        activeTheorem
      );
      if (check.allowed) {
        const found = getCompatibleTargets(
          connection.source,
          activeTheorem,
          edges
        ).find((c) => c.targetId === connection.target);
        onConnectNodes?.(
          connection.source,
          connection.target,
          found?.badgeLabel || "Valid Inferred Target"
        );
      } else {
        onRejectConnection?.(connection.source, connection.target);
      }
    },
    [edges, activeTheorem, onConnectNodes, onRejectConnection]
  );

  const panViewport = useCallback(
    (dx: number, dy: number) => {
      try {
        const vp = flow.getViewport();
        void flow.setViewport(
          { x: vp.x + dx, y: vp.y + dy, zoom: vp.zoom },
          { duration: 120 }
        );
      } catch {
        // Safe no-op in JSDOM test environments lacking DOMMatrixReadOnly
      }
    },
    [flow]
  );

  const nudgeNode = useCallback(
    (nodeId: string, dx: number, dy: number) => {
      const targetNode = activeTheorem.nodes.find((n) => n.id === nodeId);
      if (!targetNode) return "";
      const extOffset = nodeOffsets[nodeId] || { x: 0, y: 0 };
      const currentPos = flowPositions[nodeId] ?? {
        x: targetNode.x + extOffset.x,
        y: targetNode.y + extOffset.y,
      };
      const nextX = Math.round(currentPos.x + dx);
      const nextY = Math.round(currentPos.y + dy);
      setFlowPositions((prev) => ({
        ...prev,
        [nodeId]: { x: nextX, y: nextY },
      }));
      onCommitNodeMove?.(nodeId, nextX, nextY);
      return `Moved Node ${nodeId} to ${nextX}, ${nextY}`;
    },
    [activeTheorem.nodes, nodeOffsets, flowPositions, onCommitNodeMove]
  );

  const { onKeyDown: handleDirectionalKeyDown, announcePolite } =
    useDirectionalKeyboard({
      step: NODE_NUDGE_STEP_PX,
      shiftMultiplier: 3,
      disabled: editingNodeId !== null,
      onStep: (dx, dy, event) => {
        if (event.target instanceof HTMLElement) {
          const nodeEl = event.target.closest<HTMLElement>(
            "[data-proof-node-id], .react-flow__node[data-id]"
          );
          const focusedNodeId =
            nodeEl?.getAttribute("data-proof-node-id") ??
            nodeEl?.getAttribute("data-id") ??
            null;
          if (focusedNodeId) {
            return nudgeNode(focusedNodeId, dx, dy);
          }
        }
        const panDx = -(dx / NODE_NUDGE_STEP_PX) * PAN_STEP_PX;
        const panDy = -(dy / NODE_NUDGE_STEP_PX) * PAN_STEP_PX;
        panViewport(panDx, panDy);
        const dir = dx > 0 ? "right" : dx < 0 ? "left" : dy > 0 ? "down" : "up";
        return `Panned proof canvas ${dir}`;
      },
      onReset: () => {
        safeFitView();
        return "Reset proof graph view";
      },
    });

  const selectedNode = useMemo(() => {
    const selectedId =
      selectedNodeIds.length > 0
        ? selectedNodeIds[selectedNodeIds.length - 1]
        : null;
    if (!selectedId) return null;
    return activeTheorem.nodes.find((n) => n.id === selectedId) ?? null;
  }, [activeTheorem.nodes, selectedNodeIds]);

  const handleNudgeSelectedNode = useCallback(
    (dx: number, dy: number) => {
      if (!selectedNode || editingNodeId !== null) return;
      const message = nudgeNode(selectedNode.id, dx, dy);
      if (message) {
        announcePolite(message);
      }
    },
    [selectedNode, editingNodeId, nudgeNode, announcePolite]
  );

  useEffect(() => {
    if (!keyboardPanRef) return;
    keyboardPanRef.current = handleDirectionalKeyDown;
    return () => {
      keyboardPanRef.current = null;
    };
  }, [keyboardPanRef, handleDirectionalKeyDown]);

  return (
    <KeyboardRegion
      ref={wrapperRef}
      role={undefined}
      tabIndex={undefined}
      onKeyDown={handleDirectionalKeyDown}
      className="relative w-full h-full"
    >
      <ReactFlow<ProofFlowNode, ProofFlowEdge>
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodeDrag={handleNodeDrag}
        onNodeDragStop={handleNodeDragStop}
        onConnect={handleConnect}
        nodesDraggable
        nodesConnectable
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable
        nodeDragThreshold={4}
        snapToGrid={isSnappingEnabled}
        snapGrid={[20, 20]}
        panOnDrag
        zoomOnPinch
        zoomOnScroll={false}
        zoomOnDoubleClick={false}
        preventScrolling={false}
        minZoom={0.82}
        maxZoom={1.5}
        connectionRadius={48}
        proOptions={{ hideAttribution: true }}
        forceColorMode="dark"
        className="!bg-transparent [&_.react-flow__controls]:!shadow-xl [&_.react-flow__controls-button]:!bg-slate-900 [&_.react-flow__controls-button]:!border-slate-700 [&_.react-flow__controls-button]:!text-slate-200 hover:[&_.react-flow__controls-button]:!bg-slate-800 [&_.react-flow__controls-button_svg]:!fill-current"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={isSnappingEnabled ? 1.5 : 1}
          color={isSnappingEnabled ? "#475569" : "#1e293b"}
        />
        <Controls
          showInteractive={false}
          position="bottom-right"
          fitViewOptions={{ padding: FIT_PADDING, minZoom: 0.85, maxZoom: 1 }}
        />
      </ReactFlow>

      {/* Single-pointer & keyboard directional pan and selected-node nudge controls (WCAG 2.5.7) */}
      <div className="absolute bottom-3 left-3 z-20 flex flex-wrap items-end gap-2">
        <DirectionalControlPad
          compact
          data-testid="proof-pan-control-pad"
          label="Proof graph pan controls"
          upLabel="Pan proof canvas up"
          downLabel="Pan proof canvas down"
          leftLabel="Pan proof canvas left"
          rightLabel="Pan proof canvas right"
          onUp={() => {
            panViewport(0, PAN_STEP_PX);
            announcePolite("Panned proof canvas up");
          }}
          onDown={() => {
            panViewport(0, -PAN_STEP_PX);
            announcePolite("Panned proof canvas down");
          }}
          onLeft={() => {
            panViewport(PAN_STEP_PX, 0);
            announcePolite("Panned proof canvas left");
          }}
          onRight={() => {
            panViewport(-PAN_STEP_PX, 0);
            announcePolite("Panned proof canvas right");
          }}
          centerAction={{
            label: "Reset proof view",
            tooltip: "Reset proof view (Home)",
            icon: <IconFocus2 className="w-3.5 h-3.5" aria-hidden="true" />,
            onClick: () => {
              safeFitView();
              announcePolite("Reset proof graph view");
            },
          }}
        />

        {selectedNode && (
          <div className="flex flex-col items-center gap-1">
            <span
              aria-hidden="true"
              className="rounded-md border border-brand-cyan/30 bg-zinc-950/90 px-2 py-0.5 text-[10px] font-mono text-brand-cyan shadow"
            >
              Move Node {selectedNode.id}
            </span>
            <DirectionalControlPad
              compact
              data-testid="proof-node-nudge-pad"
              label={`Move Node ${selectedNode.id} controls`}
              upLabel={`Move Node ${selectedNode.id} up`}
              downLabel={`Move Node ${selectedNode.id} down`}
              leftLabel={`Move Node ${selectedNode.id} left`}
              rightLabel={`Move Node ${selectedNode.id} right`}
              disabled={editingNodeId !== null}
              onUp={() => handleNudgeSelectedNode(0, -NODE_NUDGE_STEP_PX)}
              onDown={() => handleNudgeSelectedNode(0, NODE_NUDGE_STEP_PX)}
              onLeft={() => handleNudgeSelectedNode(-NODE_NUDGE_STEP_PX, 0)}
              onRight={() => handleNudgeSelectedNode(NODE_NUDGE_STEP_PX, 0)}
            />
          </div>
        )}
      </div>

      {/* Internal XYFlow Drag Alignment Guides */}
      {activeGuides.length === 0 && flowGuides.length > 0 && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full z-20"
        >
          <ProofAlignmentGuides
            guides={flowGuides}
            containerWidth={containerWidth}
          />
        </svg>
      )}

      {/* Empty Sandbox Helper Card */}
      {activeTheorem.isSandbox && activeTheorem.nodes.length === 0 && (
        <ProofEmptySandboxCard
          variant="flow"
          title="Open Sandbox Proof Canvas"
          description="Enter propositional formulas in the bar above to add premise and goal cards, then select cards and fire tactics from the Rule Palette to spawn derived steps dynamically."
          onLoadSandboxStarter={onLoadSandboxStarter}
          onOpenImportExport={onOpenImportExport}
        />
      )}
    </KeyboardRegion>
  );
}

export function ProofFlowCanvas(props: ProofFlowCanvasProps) {
  return (
    <ReactFlowProvider>
      <ProofFlowCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
