"use client";

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ASTNode } from "@/lib/quasi-perfect/types";
import { findNodeById, renderASTString } from "@/lib/quasi-perfect/engine";
import { createRng } from "@/lib/arcade";
import { resolveReducedEffectsPolicy } from "@/lib/arcade/polish";
import { useResizeObserver } from "@/hooks/useResizeObserver";
import { ASTNodeView } from "./ASTNodeView";
import {
  DEFAULT_PROOF_LAYOUT,
  countLeaves,
  fitLevelGap,
  fitSlotWidth,
  layoutProofTree,
  treeDepth,
  prettyMath,
} from "./boardArt";
import { useCalmMotion } from "./useCalmMotion";
import { useCabinetTouch } from "@/components/arcade/mobile";
import { IconFocus2, IconSparkles } from "@tabler/icons-react";

// Short desktop screens (1024x768) pull the tree rows closer together so the
// tactic hand under the board stays on screen (#1939).
const SHORT_VIEWPORT_QUERY = "(max-height: 820px)";
const SHORT_LEVEL_GAP = 64;

function subscribeShortViewport(onChange: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mql = window.matchMedia(SHORT_VIEWPORT_QUERY);
  mql.addEventListener?.("change", onChange);
  return () => mql.removeEventListener?.("change", onChange);
}

function isShortViewport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(SHORT_VIEWPORT_QUERY).matches
  );
}

interface ExpressionTreeProps {
  goalAST: ASTNode;
  hypotheses: ASTNode[];
  selectedTargetId: string | null;
  hoveredTargetId: string | null;
  onSelectTarget: (nodeId: string) => void;
  onHoverTarget: (nodeId: string | null) => void;
  isProofComplete?: boolean;
  isTacticActive?: boolean;
  /** Number of tactic rewrites applied so far; pulses active edges on change. */
  rewriteCount?: number;
  /** Optional hit-stop trigger fired briefly when a proof closes. */
  onHitStop?: (ms: number) => void;
  /** Rule shown before a tap so a wrong target is never a surprise penalty. */
  targetingHint?: string;
  /** Latest simulator message, shown on the board so feedback stays in view. */
  statusMessage?: {
    text: string;
    type: "info" | "success" | "warning" | "error";
  };
  /**
   * Desktop only: the height the tree should fit in so it clears the docked
   * tactic hand. Rows close up (down to the minimum gap) to fit (#2196).
   */
  fitHeight?: number;
}

const STATUS_TONE: Record<
  NonNullable<ExpressionTreeProps["statusMessage"]>["type"],
  string
> = {
  info: "text-zinc-300",
  success: "text-emerald-300",
  warning: "text-amber-300",
  error: "text-rose-300",
};

/**
 * The proof board: the goal as a large typeset formula, the hypotheses in
 * context, and the goal's AST drawn as a tree with SVG edges. Nodes are
 * buttons, so a tactic can be dropped or tapped onto any of them.
 */
export const ExpressionTree: React.FC<ExpressionTreeProps> = ({
  goalAST,
  hypotheses,
  selectedTargetId,
  hoveredTargetId,
  onSelectTarget,
  onHoverTarget,
  isProofComplete = false,
  isTacticActive = false,
  rewriteCount = 0,
  onHitStop,
  targetingHint,
  statusMessage,
  fitHeight,
}) => {
  const calm = useCalmMotion();
  const policy = useMemo(
    () =>
      resolveReducedEffectsPolicy({
        prefersReducedMotion: calm,
        reducedEffects: calm,
      }),
    [calm]
  );
  const wasProofCompleteRef = useRef(isProofComplete);

  useEffect(() => {
    const wasComplete = wasProofCompleteRef.current;
    wasProofCompleteRef.current = isProofComplete;
    if (!wasComplete && isProofComplete && policy.allowHitStop) {
      onHitStop?.(45);
    }
  }, [isProofComplete, policy.allowHitStop, onHitStop]);

  const stampParticles = useMemo(() => {
    const rng = createRng("qp-qed-stamp-burst");
    const count = Math.round(10 * policy.particleScale);
    if (count <= 0) return [];
    return Array.from({ length: count }, (_, idx) => {
      const baseAngle = (idx / count) * Math.PI * 2;
      const angle = baseAngle + rng.range(-0.22, 0.22);
      const distance = rng.range(36, 62);
      return {
        id: idx,
        dx: Math.round(Math.cos(angle) * distance),
        dy: Math.round(Math.sin(angle) * distance),
        size: rng.range(4, 7),
        delayMs: Math.round(rng.range(0, 60)),
        tone: idx % 3 === 0 ? "#fbbf24" : "#34d399",
      };
    });
  }, [policy.particleScale]);
  // On the touch cabinet the panel fills the board region and the tree scrolls
  // inside it, so the helper line stays in the box (#2042).
  const inCabinet = useCabinetTouch();
  const mathematicalNotation = renderASTString(goalAST);
  const [boardWidth, setBoardWidth] = useState(0);
  // On the touch cabinet the tree region has a fixed height, so the rows close
  // up to fit a deep goal instead of cutting off its leaves (#2042 playtest).
  const [boardHeight, setBoardHeight] = useState(0);
  const boardRef = useResizeObserver<HTMLDivElement>((entry) => {
    setBoardWidth(Math.floor(entry.contentRect.width));
    setBoardHeight(Math.floor(entry.contentRect.height));
  });

  const shortViewport = useSyncExternalStore(
    subscribeShortViewport,
    isShortViewport,
    () => false
  );
  // The induction hypothesis is the one the step case needs, so it leads
  // the Γ row rather than sitting past its edge (#2247).
  const orderedHypotheses = useMemo(
    () =>
      [...hypotheses].sort(
        (a, b) =>
          Number(b.metadata?.name === "ih") - Number(a.metadata?.name === "ih")
      ),
    [hypotheses]
  );
  const hypothesesRowRef = useRef<HTMLDivElement | null>(null);
  const [hypothesesOverflow, setHypothesesOverflow] = useState(false);
  useEffect(() => {
    const row = hypothesesRowRef.current;
    if (!row) return;
    const check = () =>
      setHypothesesOverflow(row.scrollWidth > row.clientWidth + 1);
    check();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(check);
    observer.observe(row);
    return () => observer.disconnect();
  }, [orderedHypotheses]);

  const layout = useMemo(() => {
    const slotWidth = fitSlotWidth(boardWidth, countLeaves(goalAST));
    const options = {
      ...DEFAULT_PROOF_LAYOUT,
      slotWidth,
      ...(shortViewport ? { levelGap: SHORT_LEVEL_GAP, padding: 8 } : {}),
    };
    if (inCabinet) {
      options.levelGap = fitLevelGap(boardHeight, treeDepth(goalAST), options);
    } else if (fitHeight) {
      options.levelGap = fitLevelGap(fitHeight, treeDepth(goalAST), options);
    }
    return layoutProofTree(goalAST, options);
  }, [goalAST, boardWidth, boardHeight, shortViewport, inCabinet, fitHeight]);

  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    for (const item of layout.nodes) map.set(item.id, { x: item.x, y: item.y });
    return map;
  }, [layout]);

  const activeTargetId = selectedTargetId || hoveredTargetId;
  const inspectedNode = useMemo(() => {
    if (!activeTargetId) return null;
    return findNodeById(goalAST, activeTargetId);
  }, [goalAST, activeTargetId]);

  const isNodeInteractive = !isProofComplete;

  return (
    <div
      className={`qp-board relative w-full rounded-2xl font-mono${inCabinet ? " qp-touch-panel" : ""}`}
    >
      {/* Goal formula, the largest thing on the board */}
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-3">
        <div className="min-w-0">
          <span className="qp-text-accent text-[10px] font-bold tracking-[0.2em]">
            GOAL ⊢
          </span>
          <p className="mt-0.5 flex min-w-0 flex-wrap items-baseline text-zinc-100">
            <span className="qp-math min-w-0 break-words text-[32px] leading-tight tracking-tight">
              {isProofComplete
                ? "Q.E.D. (Proof Complete)"
                : prettyMath(mathematicalNotation)}
            </span>
          </p>
        </div>

        <div className="flex min-w-0 items-center gap-2 pt-1 text-[11px] text-zinc-400">
          {isProofComplete ? (
            <span className="text-emerald-300 font-bold">✔ Closed</span>
          ) : inspectedNode ? (
            <span className="qp-chip-accent rounded border px-2 py-0.5 font-bold flex items-center gap-1">
              <IconFocus2 className="w-3 h-3" />
              <span>
                {inspectedNode.type}:{" "}
                <code className="text-zinc-100 font-mono">
                  {renderASTString(inspectedNode)}
                </code>
              </span>
            </span>
          ) : (
            <span>Target: Root Goal</span>
          )}
        </div>
      </div>

      {/* Hypotheses in context (Γ), above the tree rather than beside it, so
          a long context never pushes the tree off the board (#2195, #2196).
          One line keeps the tree's room; the induction hypothesis leads it,
          and a fade marks a row that scrolls on (#2247). */}
      {hypotheses.length > 0 && (
        <div
          ref={hypothesesRowRef}
          className={`mt-2 flex items-center gap-2 overflow-x-auto px-5 py-1 ${
            hypothesesOverflow
              ? "[mask-image:linear-gradient(to_right,black_85%,transparent)]"
              : ""
          }`}
          data-testid="hypotheses-row"
          data-overflow={hypothesesOverflow ? "true" : undefined}
        >
          <span
            className="qp-math shrink-0 text-base text-zinc-300"
            title="Active Hypotheses Context"
          >
            Γ
          </span>
          <span className="sr-only">
            Active Hypotheses Context (Γ), {hypotheses.length} in context
          </span>
          {orderedHypotheses.map((hyp) => {
            const hypName = (hyp.metadata?.name as string) || "h";
            const hypFormula = renderASTString(hyp);
            const isSelected = selectedTargetId === hyp.id;
            const isHovered = hoveredTargetId === hyp.id;
            const isTargetEligible = isTacticActive && !isProofComplete;
            return (
              <button
                type="button"
                key={hyp.id}
                data-node-id={hyp.id}
                data-target-eligible={isTargetEligible ? "true" : undefined}
                onClick={() => onSelectTarget(hyp.id)}
                onMouseEnter={() => onHoverTarget(hyp.id)}
                onMouseLeave={() => onHoverTarget(null)}
                className={`qp-focus inline-flex shrink-0 items-center whitespace-nowrap gap-1.5 rounded-lg border px-2.5 py-1 text-sm transition-colors cursor-pointer ${
                  isSelected || isHovered
                    ? "border-[color:var(--qp-accent)] bg-[color:var(--qp-accent-soft)] text-zinc-100"
                    : isTargetEligible
                      ? "border-dashed border-[color:var(--qp-accent)] bg-[color:var(--qp-raised)] text-zinc-100"
                      : "border-[color:var(--qp-hairline)] bg-[color:var(--qp-raised)] text-zinc-200 hover:border-[color:var(--qp-accent-line)]"
                }`}
              >
                <span className="font-mono text-xs font-bold qp-text-accent-strong">
                  {hypName}:
                </span>
                <span className="qp-math">{prettyMath(hypFormula)}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* The AST, drawn top-down with SVG edges */}
      <div
        ref={boardRef}
        className={`relative mt-2 w-full overflow-x-auto${inCabinet ? " qp-touch-tree" : ""}`}
      >
        <div
          className="relative mx-auto"
          style={{ width: layout.width, height: layout.height }}
          data-testid="proof-board-tree"
        >
          <svg
            aria-hidden="true"
            className="absolute inset-0 overflow-visible"
            width={layout.width}
            height={layout.height}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
          >
            {layout.edges.map((edge) => {
              const lit =
                activeTargetId !== null &&
                (edge.toId === activeTargetId ||
                  edge.fromId === activeTargetId);
              const pulseRewrite =
                !calm && !isProofComplete && rewriteCount > 0;
              return (
                <path
                  key={`${edge.id}:${edge.d}:${pulseRewrite ? rewriteCount : 0}`}
                  d={edge.d}
                  fill="none"
                  stroke={lit ? "#818cf8" : "#94a3b8"}
                  strokeOpacity={lit ? 0.9 : isProofComplete ? 0.2 : 0.4}
                  strokeWidth={lit ? 2 : 1.5}
                  strokeLinecap="round"
                  data-rewrite-pulse={pulseRewrite ? "true" : undefined}
                  className={`qp-edge ${lit ? "[stroke:var(--qp-accent)]" : ""}`}
                />
              );
            })}
          </svg>

          {layout.nodes.map((item) => {
            const origin = (item.parentId && positions.get(item.parentId)) || {
              x: item.x,
              y: item.y - 24,
            };
            return (
              <ASTNodeView
                key={item.id}
                item={item}
                origin={origin}
                selectedTargetId={selectedTargetId}
                hoveredTargetId={hoveredTargetId}
                onSelectTarget={onSelectTarget}
                onHoverTarget={onHoverTarget}
                isInteractive={isNodeInteractive}
                isTacticActive={isTacticActive}
                isSettled={isProofComplete}
                calm={calm}
              />
            );
          })}

          {isProofComplete && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              {!calm && (
                <span
                  data-testid="qed-stamp-particles"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center"
                >
                  {stampParticles.map((p) => (
                    <span
                      key={p.id}
                      className="qp-stamp-particle absolute rounded-full"
                      style={
                        {
                          width: `${p.size}px`,
                          height: `${p.size}px`,
                          backgroundColor: p.tone,
                          animationDelay: `${p.delayMs}ms`,
                          "--qp-px": `${p.dx}px`,
                          "--qp-py": `${p.dy}px`,
                        } as React.CSSProperties
                      }
                    />
                  ))}
                </span>
              )}
              <span
                data-animate={calm ? undefined : "true"}
                className="qp-stamp rounded-lg px-4 py-1.5 font-mono text-xl font-extrabold tracking-[0.18em]"
              >
                ∎ Q.E.D.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Board footer: what to do next, the rule before a tap, last result */}
      <div className="border-t border-[color:var(--qp-hairline)] px-5 py-2.5 text-center [@media(max-height:820px)]:py-1.5">
        {!isProofComplete && (
          <p className="text-[11px] text-zinc-400 font-mono">
            {selectedTargetId ? (
              <span className="qp-text-accent-strong font-semibold flex items-center justify-center gap-1">
                <IconSparkles className="w-3.5 h-3.5" />
                <span>
                  Subterm locked: &apos;
                  {inspectedNode
                    ? renderASTString(inspectedNode)
                    : selectedTargetId}
                  &apos;. Click or drop a tactic card!
                </span>
              </span>
            ) : (
              <span>
                Drag a tactic card onto any target node, or click a node then
                click a card.
              </span>
            )}
          </p>
        )}
        {!isProofComplete && targetingHint && (
          <p
            data-testid="targeting-hint"
            className="mt-1.5 text-[11px] font-mono text-amber-300"
          >
            {targetingHint}
          </p>
        )}
        {statusMessage && (
          <p
            role="status"
            data-testid="board-status"
            className={`mt-1.5 text-[11px] font-mono break-words ${STATUS_TONE[statusMessage.type]}`}
          >
            {statusMessage.text}
          </p>
        )}
      </div>
    </div>
  );
};
