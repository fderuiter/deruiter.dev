"use client";

import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { KeyboardRegion } from "@/components/ui/KeyboardRegion";
import { ScrollableRegion } from "@/components/ui/ScrollableRegion";
import { useResizeObserver } from "@/hooks/useResizeObserver";
import {
  LINEAGE_STAGES,
  lineageImpact,
  lineageUpstream,
} from "@/lib/clinical-platform/lineage";
import type {
  LineageGraphEdge,
  LineageImpact,
  LineageNode,
  LineageReach,
  LineageStage,
  PlatformLineage,
} from "@/lib/clinical-platform/types";

type ViewMode = "graph" | "list";

const STAGE_LABEL: Readonly<Record<LineageStage, string>> = {
  collected: "Collected",
  sdtm: "SDTM",
  adam: "ADaM",
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
  metric: "Metric",
  measure: "Measure",
  report: "Report",
};

const HEADER_HEIGHT = 36;
const COLUMN_PADDING_X = 12;
const COLUMN_PADDING_Y = 16;
const TARGET_COLUMN_WIDTH = 168;
const NODE_HEIGHT = 48;
const NODE_GAP_Y = 12;
const BAND_GAP_Y = 16;
const NARROW_BREAKPOINT = 640;
const DEFAULT_CONTAINER_WIDTH = 960;
const DISPLAY_CAP = 54;
const PER_STAGE_CAP = 6;

interface PositionedNode {
  readonly node: LineageNode;
  readonly bandIndex: number;
  readonly colIndex: number;
  readonly rowIndex: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface StageColumnLayout {
  readonly stage: LineageStage;
  readonly bandIndex: number;
  readonly colInBand: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly nodeWidth: number;
  readonly nodes: readonly PositionedNode[];
}

function matchesSearch(node: LineageNode, normalizedQuery: string): boolean {
  if (normalizedQuery === "") {
    return true;
  }
  if (node.id.toLowerCase().includes(normalizedQuery)) return true;
  if (node.label.toLowerCase().includes(normalizedQuery)) return true;
  if (node.dataset.toLowerCase().includes(normalizedQuery)) return true;
  if (node.field.toLowerCase().includes(normalizedQuery)) return true;
  if (node.stage.toLowerCase().includes(normalizedQuery)) return true;
  if (STAGE_LABEL[node.stage].toLowerCase().includes(normalizedQuery)) {
    return true;
  }
  return node.owners.some((owner) =>
    owner.toLowerCase().includes(normalizedQuery)
  );
}

function edgePath(from: PositionedNode, to: PositionedNode): string {
  if (from.bandIndex !== to.bandIndex) {
    const x1 = from.x + from.width / 2;
    const y1 = from.y + from.height;
    const x2 = to.x + to.width / 2;
    const y2 = to.y;
    const midY = (y1 + y2) / 2;
    return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
  }
  if (from.colIndex === to.colIndex) {
    const x = from.x + from.width;
    const y1 = from.y + from.height / 2;
    const y2 = to.y + to.height / 2;
    const arc = 12;
    return `M ${x} ${y1} C ${x + arc} ${y1}, ${x + arc} ${y2}, ${x} ${y2}`;
  }
  const x1 = from.x + from.width;
  const y1 = from.y + from.height / 2;
  const x2 = to.x;
  const y2 = to.y + to.height / 2;
  const midX = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
}

function groupReachByDistance(reaches: readonly LineageReach[]): readonly {
  readonly distance: number;
  readonly items: readonly LineageReach[];
}[] {
  const byDistance = new Map<number, LineageReach[]>();
  for (const reach of reaches) {
    const existing = byDistance.get(reach.distance);
    if (existing === undefined) {
      byDistance.set(reach.distance, [reach]);
    } else {
      existing.push(reach);
    }
  }
  return [...byDistance.entries()]
    .sort(([a], [b]) => a - b)
    .map(([distance, items]) => ({ distance, items }));
}

function nodeStateLabel(
  nodeId: string,
  activeSelectedId: string | null,
  downstreamDistance: ReadonlyMap<string, number>,
  upstreamDistance: ReadonlyMap<string, number>
): string | null {
  if (activeSelectedId === nodeId) {
    return "Selected";
  }
  const down = downstreamDistance.get(nodeId);
  if (down !== undefined) {
    return `Hop ${down} · Downstream`;
  }
  const up = upstreamDistance.get(nodeId);
  if (up !== undefined) {
    return `Hop ${up} · Upstream`;
  }
  return null;
}

/**
 * Searchable, keyboard-accessible column lineage explorer with a fluid 1:1 SVG
 * graph and a synchronized accessible list view, backed by `PlatformLineage`.
 */
export function LineageView({
  graph,
  totalNodeCount,
  stageTotals,
  isCompactPreview = false,
  isLoadingFullGraph = false,
  onRequestFullGraph,
}: {
  readonly graph: PlatformLineage;
  readonly totalNodeCount?: number;
  readonly stageTotals?: Readonly<Record<LineageStage, number>>;
  readonly isCompactPreview?: boolean;
  readonly isLoadingFullGraph?: boolean;
  readonly onRequestFullGraph?: () => void;
}) {
  const searchId = useId();
  const resultsId = useId();
  const svgTitleId = useId();
  const svgDescId = useId();
  const svgClipPrefix = useId();
  const impactHeadingId = useId();

  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState<LineageStage | null>(null);
  const [userViewMode, setUserViewMode] = useState<ViewMode | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(
    DEFAULT_CONTAINER_WIDTH
  );

  const nodeRefs = useRef<Map<string, SVGGElement>>(new Map());

  const handleResize = useCallback((entry: ResizeObserverEntry) => {
    const measured = Math.floor(entry.contentRect.width);
    if (measured > 0) {
      setContainerWidth(measured);
    }
  }, []);

  const workspaceContainerRef = useResizeObserver<HTMLDivElement>(handleResize);

  const isNarrowViewport = containerWidth < NARROW_BREAKPOINT;
  const viewMode: ViewMode =
    userViewMode ?? (isNarrowViewport ? "list" : "graph");

  const requestFullGraphIfNeeded = useCallback(() => {
    if (isCompactPreview) {
      onRequestFullGraph?.();
    }
  }, [isCompactPreview, onRequestFullGraph]);

  const nodeById = useMemo(
    () =>
      new Map<string, LineageNode>(graph.nodes.map((node) => [node.id, node])),
    [graph.nodes]
  );

  // Derive active selection against the current graph so study switches drop
  // stale node IDs cleanly without calling setState inside an effect.
  const activeSelectedId =
    selectedId !== null && nodeById.has(selectedId) ? selectedId : null;
  const activeSelectedNode =
    activeSelectedId !== null ? (nodeById.get(activeSelectedId) ?? null) : null;

  const normalizedQuery = query.trim().toLowerCase();

  const filteredNodes = useMemo(() => {
    return graph.nodes.filter((node) => {
      if (stageFilter !== null && node.stage !== stageFilter) {
        return false;
      }
      return matchesSearch(node, normalizedQuery);
    });
  }, [graph.nodes, normalizedQuery, stageFilter]);

  const effectiveTotalNodes = totalNodeCount ?? graph.nodes.length;
  const usingPreviewTotals =
    isCompactPreview && normalizedQuery === "" && stageFilter === null;
  const effectiveMatchingCount = usingPreviewTotals
    ? effectiveTotalNodes
    : filteredNodes.length;
  const isCapped = !showAll && effectiveMatchingCount > DISPLAY_CAP;

  // One shared node list drives both Graph view and List view so both always
  // render the exact same node set while keeping large graphs fast and scannable.
  const displayedNodes = useMemo<readonly LineageNode[]>(() => {
    if (!isCapped) {
      return filteredNodes;
    }
    const perStage = new Map<LineageStage, number>();
    const sampled: LineageNode[] = [];
    for (const node of filteredNodes) {
      const count = perStage.get(node.stage) ?? 0;
      if (count < PER_STAGE_CAP) {
        sampled.push(node);
        perStage.set(node.stage, count + 1);
      }
    }
    if (
      activeSelectedNode !== null &&
      filteredNodes.some((n) => n.id === activeSelectedNode.id) &&
      !sampled.some((n) => n.id === activeSelectedNode.id)
    ) {
      sampled.push(activeSelectedNode);
    }
    return sampled;
  }, [activeSelectedNode, filteredNodes, isCapped]);

  const displayedIdSet = useMemo(
    () => new Set(displayedNodes.map((node) => node.id)),
    [displayedNodes]
  );

  const visibleEdges = useMemo<readonly LineageGraphEdge[]>(() => {
    return graph.edges.filter(
      (edge) => displayedIdSet.has(edge.from) && displayedIdSet.has(edge.to)
    );
  }, [graph.edges, displayedIdSet]);

  const effectiveFocusedId =
    focusedId !== null && displayedIdSet.has(focusedId)
      ? focusedId
      : (displayedNodes[0]?.id ?? null);

  const impact = useMemo<LineageImpact | null>(() => {
    if (activeSelectedId === null) {
      return null;
    }
    return lineageImpact(graph, activeSelectedId);
  }, [graph, activeSelectedId]);

  const upstream = useMemo<readonly LineageReach[]>(() => {
    if (activeSelectedId === null) {
      return [];
    }
    return lineageUpstream(graph, activeSelectedId);
  }, [graph, activeSelectedId]);

  const downstreamDistance = useMemo(() => {
    const map = new Map<string, number>();
    if (impact !== null) {
      for (const item of impact.downstream) {
        map.set(item.id, item.distance);
      }
    }
    return map;
  }, [impact]);

  const upstreamDistance = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of upstream) {
      map.set(item.id, item.distance);
    }
    return map;
  }, [upstream]);

  const groupedDownstream = useMemo(
    () => (impact !== null ? groupReachByDistance(impact.downstream) : []),
    [impact]
  );

  const stageCounts = useMemo(() => {
    const counts = new Map<LineageStage, number>();
    if (
      isCompactPreview &&
      normalizedQuery === "" &&
      stageTotals !== undefined
    ) {
      for (const stage of LINEAGE_STAGES) {
        counts.set(stage, stageTotals[stage] ?? 0);
      }
      return counts;
    }
    for (const stage of LINEAGE_STAGES) {
      counts.set(stage, 0);
    }
    for (const node of graph.nodes) {
      if (matchesSearch(node, normalizedQuery)) {
        counts.set(node.stage, (counts.get(node.stage) ?? 0) + 1);
      }
    }
    return counts;
  }, [graph.nodes, isCompactPreview, normalizedQuery, stageTotals]);

  const layout = useMemo(() => {
    const byStage = new Map<LineageStage, LineageNode[]>();
    for (const stage of LINEAGE_STAGES) {
      byStage.set(stage, []);
    }
    for (const node of displayedNodes) {
      byStage.get(node.stage)?.push(node);
    }

    const activeStages = LINEAGE_STAGES.filter(
      (stage) => (byStage.get(stage)?.length ?? 0) > 0
    );
    const svgWidth = containerWidth;
    const maxColsPerBand = Math.max(
      1,
      Math.floor(svgWidth / TARGET_COLUMN_WIDTH)
    );
    const bandCount =
      activeStages.length > 0
        ? Math.ceil(activeStages.length / maxColsPerBand)
        : 1;
    const colsPerBand =
      activeStages.length > 0 ? Math.ceil(activeStages.length / bandCount) : 1;

    const columns: StageColumnLayout[] = [];
    const positionedById = new Map<string, PositionedNode>();
    let bandTop = 0;

    for (let bandIndex = 0; bandIndex < bandCount; bandIndex += 1) {
      const bandStages = activeStages.slice(
        bandIndex * colsPerBand,
        (bandIndex + 1) * colsPerBand
      );
      if (bandStages.length === 0) {
        continue;
      }
      const bandColWidth = svgWidth / bandStages.length;
      const nodeWidth = Math.max(48, bandColWidth - COLUMN_PADDING_X * 2);

      let bandMaxRows = 1;
      for (const stage of bandStages) {
        const count = byStage.get(stage)?.length ?? 0;
        if (count > bandMaxRows) {
          bandMaxRows = count;
        }
      }

      const bandHeight =
        HEADER_HEIGHT +
        COLUMN_PADDING_Y * 2 +
        bandMaxRows * NODE_HEIGHT +
        (bandMaxRows > 1 ? (bandMaxRows - 1) * NODE_GAP_Y : 0);

      bandStages.forEach((stage, colInBand) => {
        const colIndex = bandIndex * colsPerBand + colInBand;
        const stageNodes = byStage.get(stage) ?? [];
        const colX = colInBand * bandColWidth;
        const positionedNodes: PositionedNode[] = stageNodes.map(
          (node, rowIndex) => {
            const positioned: PositionedNode = {
              node,
              bandIndex,
              colIndex,
              rowIndex,
              x: colX + COLUMN_PADDING_X,
              y:
                bandTop +
                HEADER_HEIGHT +
                COLUMN_PADDING_Y +
                rowIndex * (NODE_HEIGHT + NODE_GAP_Y),
              width: nodeWidth,
              height: NODE_HEIGHT,
            };
            positionedById.set(node.id, positioned);
            return positioned;
          }
        );
        columns.push({
          stage,
          bandIndex,
          colInBand,
          x: colX,
          y: bandTop,
          width: bandColWidth,
          height: bandHeight,
          nodeWidth,
          nodes: positionedNodes,
        });
      });

      bandTop += bandHeight + (bandIndex + 1 < bandCount ? BAND_GAP_Y : 0);
    }

    const svgHeight =
      bandTop > 0
        ? bandTop
        : HEADER_HEIGHT + COLUMN_PADDING_Y * 2 + NODE_HEIGHT;

    return {
      columns,
      positionedById,
      svgWidth,
      svgHeight,
    };
  }, [displayedNodes, containerWidth]);

  const focusNode = useCallback((nodeId: string) => {
    setFocusedId(nodeId);
    const element = nodeRefs.current.get(nodeId);
    if (element !== undefined) {
      element.focus();
      element.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
  }, []);

  const handleGraphKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (displayedNodes.length === 0 || effectiveFocusedId === null) {
        return;
      }
      const current = layout.positionedById.get(effectiveFocusedId);
      if (current === undefined) {
        return;
      }

      const { key } = event;
      if (key === "Enter" || key === " ") {
        event.preventDefault();
        requestFullGraphIfNeeded();
        setSelectedId(effectiveFocusedId);
        return;
      }

      const { columns } = layout;
      let nextId: string | null = null;

      if (key === "Home") {
        nextId = displayedNodes[0]?.id ?? null;
      } else if (key === "End") {
        nextId = displayedNodes[displayedNodes.length - 1]?.id ?? null;
      } else if (key === "ArrowDown") {
        const col = columns[current.colIndex];
        if (current.rowIndex + 1 < col.nodes.length) {
          nextId = col.nodes[current.rowIndex + 1].node.id;
        } else if (current.colIndex + 1 < columns.length) {
          nextId = columns[current.colIndex + 1].nodes[0]?.node.id ?? null;
        }
      } else if (key === "ArrowUp") {
        const col = columns[current.colIndex];
        if (current.rowIndex > 0) {
          nextId = col.nodes[current.rowIndex - 1].node.id;
        } else if (current.colIndex > 0) {
          const prevCol = columns[current.colIndex - 1];
          nextId = prevCol.nodes[prevCol.nodes.length - 1]?.node.id ?? null;
        }
      } else if (key === "ArrowRight") {
        if (columns.length === 1) {
          const col = columns[0];
          const nextRow =
            current.rowIndex + 1 < col.nodes.length
              ? current.rowIndex + 1
              : current.rowIndex;
          nextId = col.nodes[nextRow]?.node.id ?? null;
        } else if (current.colIndex + 1 < columns.length) {
          const targetCol = columns[current.colIndex + 1];
          const targetRow =
            current.rowIndex < targetCol.nodes.length
              ? current.rowIndex
              : targetCol.nodes.length - 1;
          nextId = targetCol.nodes[targetRow]?.node.id ?? null;
        }
      } else if (key === "ArrowLeft") {
        if (columns.length === 1) {
          const col = columns[0];
          const prevRow = current.rowIndex > 0 ? current.rowIndex - 1 : 0;
          nextId = col.nodes[prevRow]?.node.id ?? null;
        } else if (current.colIndex > 0) {
          const targetCol = columns[current.colIndex - 1];
          const targetRow =
            current.rowIndex < targetCol.nodes.length
              ? current.rowIndex
              : targetCol.nodes.length - 1;
          nextId = targetCol.nodes[targetRow]?.node.id ?? null;
        }
      } else {
        return;
      }

      event.preventDefault();
      if (nextId !== null && nextId !== effectiveFocusedId) {
        focusNode(nextId);
      }
    },
    [
      effectiveFocusedId,
      displayedNodes,
      focusNode,
      layout,
      requestFullGraphIfNeeded,
    ]
  );

  const hasActiveFilters = normalizedQuery !== "" || stageFilter !== null;

  const resetFilters = () => {
    setQuery("");
    setStageFilter(null);
    setShowAll(false);
  };

  const selectAndInspect = (nodeId: string) => {
    requestFullGraphIfNeeded();
    setSelectedId(nodeId);
    setFocusedId(nodeId);
  };

  return (
    <div className="@container min-w-0 space-y-4">
      {/* Search, stage filters, view switcher, and live node count */}
      <search
        aria-label="Column lineage"
        className="min-w-0 rounded border border-white/[0.08] bg-[#13151a] p-4"
      >
        <form
          className="space-y-4"
          onSubmit={(event) => event.preventDefault()}
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0 flex-1 basis-60">
              <label
                htmlFor={searchId}
                className="block text-xs text-slate-400"
              >
                Search column lineage
              </label>
              <input
                id={searchId}
                type="search"
                value={query}
                onFocus={requestFullGraphIfNeeded}
                onChange={(event) => {
                  requestFullGraphIfNeeded();
                  setQuery(event.target.value);
                }}
                aria-controls={resultsId}
                placeholder="Column, dataset, stage, or owner (e.g. visit_date)"
                className="mt-1 min-h-12 w-full rounded border border-white/[0.12] bg-[#0d0e11] px-3 py-2 font-mono text-sm text-[#f4f4f6] placeholder:text-slate-400 focus:outline-none focus-visible:outline-2 focus-visible:outline-amber-400"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <p
                role="status"
                aria-live="polite"
                className="rounded border border-white/[0.08] bg-[#0d0e11] px-3 py-2 font-mono text-xs tabular-nums text-slate-300"
              >
                {isCapped
                  ? `Showing ${displayedNodes.length} of ${effectiveMatchingCount} matching (${effectiveTotalNodes} total)`
                  : `${effectiveMatchingCount} of ${effectiveTotalNodes} nodes`}
                {isLoadingFullGraph ? " · Loading full lineage…" : ""}
              </p>

              {effectiveMatchingCount > DISPLAY_CAP && (
                <button
                  type="button"
                  onClick={() => {
                    requestFullGraphIfNeeded();
                    setShowAll((prev) => !prev);
                  }}
                  className="min-h-12 rounded border border-white/[0.12] bg-[#0d0e11] px-3 text-xs font-medium text-amber-300 hover:border-amber-400/50 focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  {showAll
                    ? "Show compact sample"
                    : `Show all ${effectiveMatchingCount} nodes`}
                </button>
              )}

              <div
                role="group"
                aria-label="Lineage view mode"
                className="inline-flex rounded border border-white/[0.08] bg-[#0d0e11] p-1"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === "graph"}
                  onClick={() => setUserViewMode("graph")}
                  className={`min-h-12 rounded px-4 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    viewMode === "graph"
                      ? "bg-[#1e222b] text-[#f4f4f6] ring-1 ring-white/[0.14]"
                      : "text-slate-300 hover:text-[#f4f4f6]"
                  }`}
                >
                  Graph view
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === "list"}
                  onClick={() => setUserViewMode("list")}
                  className={`min-h-12 rounded px-4 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    viewMode === "list"
                      ? "bg-[#1e222b] text-[#f4f4f6] ring-1 ring-white/[0.14]"
                      : "text-slate-300 hover:text-[#f4f4f6]"
                  }`}
                >
                  List view
                </button>
              </div>
            </div>
          </div>

          <div
            role="group"
            aria-label="Filter by lineage stage"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              aria-pressed={stageFilter === null}
              onClick={() => setStageFilter(null)}
              className={`min-h-10 rounded border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                stageFilter === null
                  ? "border-amber-400 bg-amber-400 text-[#0d0e11]"
                  : "border-white/[0.08] bg-[#0d0e11] text-slate-300 hover:border-white/[0.2] hover:text-[#f4f4f6]"
              }`}
            >
              All stages
            </button>
            {LINEAGE_STAGES.map((stage) => {
              const count = stageCounts.get(stage) ?? 0;
              const active = stageFilter === stage;
              return (
                <button
                  key={stage}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    requestFullGraphIfNeeded();
                    setStageFilter((prev) => (prev === stage ? null : stage));
                  }}
                  className={`min-h-10 rounded border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    active
                      ? "border-amber-400 bg-amber-400 text-[#0d0e11]"
                      : "border-white/[0.08] bg-[#0d0e11] text-slate-300 hover:border-white/[0.2] hover:text-[#f4f4f6]"
                  }`}
                >
                  {STAGE_LABEL[stage]}{" "}
                  <span
                    className={`font-mono tabular-nums ${
                      active ? "text-[#0d0e11]/80" : "text-slate-400"
                    }`}
                  >
                    ({count})
                  </span>
                </button>
              );
            })}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-10 rounded border border-white/[0.12] px-3 py-1.5 text-xs text-amber-300 underline underline-offset-4 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                Reset filters
              </button>
            )}
          </div>
        </form>
      </search>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <p className="min-w-0">
          Use arrow keys, Home, and End to move between graph nodes; press Enter
          or Space to inspect impact.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-sm border-2 border-amber-400 bg-[#13151a]"
            />
            Selected node
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-0.5 w-3 bg-emerald-400"
            />
            Downstream impact
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-0.5 w-3 bg-slate-400"
            />
            Upstream input
          </span>
        </div>
      </div>

      {/* Results workspace: empty state, fluid 1:1 SVG graph, or synchronized list */}
      <div
        id={resultsId}
        ref={workspaceContainerRef}
        className="@container min-w-0"
      >
        {filteredNodes.length === 0 ? (
          <div className="rounded border border-white/[0.08] bg-[#13151a] p-6 text-center">
            <p className="text-sm text-slate-300">
              {isLoadingFullGraph
                ? "Loading full column lineage graph…"
                : "No lineage nodes match your current search or stage filter."}
            </p>
            {!isLoadingFullGraph && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 inline-flex min-h-12 items-center rounded border border-amber-400/50 bg-[#0d0e11] px-4 text-sm font-medium text-amber-300 hover:bg-[#1a1d24] focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                Reset search and filters
              </button>
            )}
          </div>
        ) : viewMode === "graph" ? (
          <div className="min-w-0 overflow-x-hidden rounded border border-white/[0.08] bg-[#0d0e11]">
            <KeyboardRegion
              onKeyDown={handleGraphKeyDown}
              className="max-h-[34rem] min-w-0 overflow-y-auto overflow-x-hidden"
            >
              <svg
                role="group"
                aria-labelledby={svgTitleId}
                aria-describedby={svgDescId}
                viewBox={`0 0 ${layout.svgWidth} ${layout.svgHeight}`}
                className="block h-auto w-full w-[100cqw]"
              >
                <title id={svgTitleId}>
                  {`Column lineage graph (${displayedNodes.length} visible nodes)`}
                </title>
                <desc id={svgDescId}>
                  Staged column-level lineage across clinical pipeline layers.
                  Move focus with arrow keys, Home, or End, and press Enter or
                  Space to inspect downstream impact and accountable owners.
                </desc>

                <defs>
                  {layout.columns.map((column) => (
                    <clipPath
                      key={column.stage}
                      id={`${svgClipPrefix}-${column.stage}`}
                    >
                      <rect
                        x={column.x + COLUMN_PADDING_X + 6}
                        y={column.y}
                        width={Math.max(0, column.nodeWidth - 12)}
                        height={column.height}
                      />
                    </clipPath>
                  ))}
                </defs>

                {/* Stage column headers and dividers */}
                <g aria-hidden="true">
                  {layout.columns.map((column) => {
                    const hasSelected =
                      activeSelectedNode?.stage === column.stage;
                    return (
                      <g key={column.stage}>
                        <rect
                          x={column.x}
                          y={column.y}
                          width={column.width}
                          height={HEADER_HEIGHT}
                          fill="#13151a"
                        />
                        <text
                          x={column.x + COLUMN_PADDING_X}
                          y={column.y + 22}
                          fill={hasSelected ? "#f59e0b" : "#94a3b8"}
                          fontSize={11}
                          fontWeight={600}
                          letterSpacing="0.06em"
                        >
                          {STAGE_LABEL[column.stage].toUpperCase()} (
                          {column.nodes.length})
                        </text>
                        {column.colInBand > 0 && (
                          <line
                            x1={column.x}
                            x2={column.x}
                            y1={column.y}
                            y2={column.y + column.height}
                            stroke="rgba(255, 255, 255, 0.08)"
                            strokeWidth={1}
                          />
                        )}
                        <line
                          x1={column.x}
                          x2={column.x + column.width}
                          y1={column.y + HEADER_HEIGHT}
                          y2={column.y + HEADER_HEIGHT}
                          stroke="rgba(255, 255, 255, 0.12)"
                          strokeWidth={1}
                        />
                        {column.bandIndex > 0 && (
                          <line
                            x1={column.x}
                            x2={column.x + column.width}
                            y1={column.y}
                            y2={column.y}
                            stroke="rgba(255, 255, 255, 0.12)"
                            strokeWidth={1}
                          />
                        )}
                      </g>
                    );
                  })}
                </g>

                {/* Connecting lineage edges */}
                <g aria-hidden="true" fill="none">
                  {visibleEdges.map((edge) => {
                    const from = layout.positionedById.get(edge.from);
                    const to = layout.positionedById.get(edge.to);
                    if (from === undefined || to === undefined) {
                      return null;
                    }
                    const isDownstreamEdge =
                      activeSelectedId !== null &&
                      (edge.from === activeSelectedId ||
                        downstreamDistance.has(edge.from)) &&
                      downstreamDistance.has(edge.to);
                    const isUpstreamEdge =
                      activeSelectedId !== null &&
                      upstreamDistance.has(edge.from) &&
                      (edge.to === activeSelectedId ||
                        upstreamDistance.has(edge.to));

                    let stroke = "rgba(148, 163, 184, 0.35)";
                    let strokeWidth = 1.1;
                    let strokeOpacity = activeSelectedId === null ? 0.6 : 0.22;

                    if (isDownstreamEdge) {
                      stroke = "#10b981";
                      strokeWidth = 1.8;
                      strokeOpacity = 0.95;
                    } else if (isUpstreamEdge) {
                      stroke = "#94a3b8";
                      strokeWidth = 1.5;
                      strokeOpacity = 0.85;
                    }

                    return (
                      <path
                        key={`${edge.from}->${edge.to}:${edge.transformation}`}
                        d={edgePath(from, to)}
                        stroke={stroke}
                        strokeWidth={strokeWidth}
                        strokeOpacity={strokeOpacity}
                      />
                    );
                  })}
                </g>

                {/* Interactive focusable lineage nodes */}
                <g>
                  {layout.columns.flatMap((column) =>
                    column.nodes.map((item) => {
                      const { node, x, y, width, height } = item;
                      const isSelected = activeSelectedId === node.id;
                      const isFocused = effectiveFocusedId === node.id;
                      const downHop = downstreamDistance.get(node.id);
                      const upHop = upstreamDistance.get(node.id);
                      const stateText = nodeStateLabel(
                        node.id,
                        activeSelectedId,
                        downstreamDistance,
                        upstreamDistance
                      );

                      let fill = "#13151a";
                      let stroke = "rgba(255, 255, 255, 0.14)";
                      let strokeWidth = 1;
                      let subFill = "#94a3b8";

                      if (isSelected) {
                        fill = "#1f1d17";
                        stroke = "#f59e0b";
                        strokeWidth = 2;
                        subFill = "#fbbf24";
                      } else if (downHop !== undefined) {
                        fill = "#10211c";
                        stroke = "#10b981";
                        strokeWidth = 1.5;
                        subFill = "#34d399";
                      } else if (upHop !== undefined) {
                        fill = "#171c24";
                        stroke = "#94a3b8";
                        strokeWidth = 1.3;
                        subFill = "#cbd5e1";
                      }

                      const stageName = STAGE_LABEL[node.stage];
                      const subtitle =
                        stateText !== null
                          ? stateText
                          : node.label !== node.field
                            ? node.label
                            : (node.type ?? stageName);

                      // Start the accessible name with the exact visible text
                      // order (id, then subtitle) to satisfy WCAG 2.5.3 Label
                      // in Name (`label-content-name-mismatch`).
                      const ariaLabelParts = [node.id, subtitle];
                      if (subtitle !== stageName) {
                        ariaLabelParts.push(stageName);
                      }
                      if (
                        stateText !== null &&
                        node.label !== node.field &&
                        node.label !== subtitle
                      ) {
                        ariaLabelParts.push(node.label);
                      }
                      const ariaLabel = ariaLabelParts.join(", ");
                      const columnClipId = `${svgClipPrefix}-${column.stage}`;

                      return (
                        <g
                          key={node.id}
                          ref={(element) => {
                            if (element !== null) {
                              nodeRefs.current.set(node.id, element);
                            } else {
                              nodeRefs.current.delete(node.id);
                            }
                          }}
                          role="button"
                          tabIndex={isFocused ? 0 : -1}
                          aria-pressed={isSelected}
                          aria-label={ariaLabel}
                          data-lineage-node-id={node.id}
                          onFocus={() => setFocusedId(node.id)}
                          onClick={() => selectAndInspect(node.id)}
                          className="cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400"
                        >
                          <title>{`${node.id} (${stageName})`}</title>
                          {isSelected && (
                            <rect
                              x={x - 3}
                              y={y - 3}
                              width={width + 6}
                              height={height + 6}
                              rx={6}
                              fill="none"
                              stroke="#f59e0b"
                              strokeWidth={1.5}
                              strokeDasharray="4 2"
                            />
                          )}
                          <rect
                            x={x}
                            y={y}
                            width={width}
                            height={height}
                            rx={4}
                            fill={fill}
                            stroke={stroke}
                            strokeWidth={strokeWidth}
                          />
                          <g clipPath={`url(#${columnClipId})`}>
                            <text
                              x={x + 8}
                              y={y + 19}
                              fill="#f4f4f6"
                              fontSize={10.5}
                              fontFamily="var(--font-geist-mono), ui-monospace, SFMono-Regular, monospace"
                              fontWeight={isSelected ? 600 : 500}
                            >
                              {`${node.id} `}
                            </text>
                            <text
                              x={x + 8}
                              y={y + 36}
                              fill={subFill}
                              fontSize={10}
                            >
                              {subtitle}
                            </text>
                          </g>
                        </g>
                      );
                    })
                  )}
                </g>
              </svg>
            </KeyboardRegion>
          </div>
        ) : (
          <ScrollableRegion
            className="max-h-[34rem] min-w-0 overflow-x-auto overflow-y-auto rounded border border-white/[0.08] bg-[#13151a]"
            aria-label="Column lineage table"
          >
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">
                Column lineage nodes ({displayedNodes.length} of{" "}
                {effectiveTotalNodes})
              </caption>
              <thead className="sticky top-0 bg-[#0d0e11] text-xs uppercase tracking-wider text-slate-400">
                <tr className="border-b border-white/[0.08]">
                  <th scope="col" className="px-2.5 py-3 font-medium @sm:px-4">
                    Stage
                  </th>
                  <th scope="col" className="px-2.5 py-3 font-medium @sm:px-4">
                    Node identifier
                  </th>
                  <th scope="col" className="px-2.5 py-3 font-medium @sm:px-4">
                    Relation
                  </th>
                  <th scope="col" className="px-2.5 py-3 font-medium @sm:px-4">
                    Owners
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.08]">
                {displayedNodes.map((node) => {
                  const isSelected = activeSelectedId === node.id;
                  const stateText = nodeStateLabel(
                    node.id,
                    activeSelectedId,
                    downstreamDistance,
                    upstreamDistance
                  );
                  const isDownstream = downstreamDistance.has(node.id);
                  return (
                    <tr
                      key={node.id}
                      data-lineage-node-id={node.id}
                      className={
                        isSelected ? "bg-[#1f1d17]" : "hover:bg-white/[0.03]"
                      }
                    >
                      <td className="px-2.5 py-2.5 align-middle @sm:px-4">
                        <span
                          className={`inline-block rounded border px-2 py-0.5 font-mono text-xs ${
                            isSelected
                              ? "border-amber-400/60 text-amber-300"
                              : isDownstream
                                ? "border-emerald-400/50 text-emerald-300"
                                : "border-white/[0.1] text-slate-300"
                          }`}
                        >
                          {STAGE_LABEL[node.stage]}
                        </span>
                      </td>
                      <td className="min-w-0 px-2.5 py-2.5 align-middle @sm:px-4">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => selectAndInspect(node.id)}
                          className="min-h-12 w-full text-left focus-visible:outline-2 focus-visible:outline-amber-400"
                        >
                          <span className="block break-all font-mono text-xs font-medium text-[#f4f4f6]">
                            {node.id}
                          </span>
                          <span className="block text-xs text-slate-400">
                            {node.label}
                          </span>
                        </button>
                      </td>
                      <td className="px-2.5 py-2.5 align-middle text-xs @sm:px-4">
                        {stateText !== null ? (
                          <span
                            className={
                              isSelected
                                ? "font-medium text-amber-300"
                                : isDownstream
                                  ? "font-medium text-emerald-300"
                                  : "text-slate-300"
                            }
                          >
                            {stateText}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 align-middle text-xs text-slate-300 @sm:px-4">
                        {node.owners.length > 0
                          ? node.owners.join(", ")
                          : "Unassigned"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollableRegion>
        )}
      </div>

      {/* Impact panel */}
      {activeSelectedNode !== null && impact !== null ? (
        <section
          aria-labelledby={impactHeadingId}
          className="min-w-0 rounded border border-white/[0.08] bg-[#13151a] p-4"
        >
          {isLoadingFullGraph && (
            <p className="mb-3 text-xs text-amber-300">
              Loading full lineage graph for complete upstream and downstream
              traversal…
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
            <h3
              id={impactHeadingId}
              className="min-w-0 break-all text-base font-semibold text-[#f4f4f6]"
            >
              Impact for{" "}
              <span className="font-mono text-amber-300">
                {activeSelectedNode.id}
              </span>
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-emerald-400/30 bg-[#0d0e11] px-2.5 py-1 font-mono text-xs text-emerald-300">
                {impact.downstream.length} downstream · {upstream.length}{" "}
                upstream
              </span>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="min-h-12 rounded border border-white/[0.12] bg-[#0d0e11] px-3 text-xs text-slate-200 hover:border-white/[0.25] focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                Clear selection
              </button>
            </div>
          </div>

          {/* Selected node metadata */}
          <dl className="mt-4 grid grid-cols-1 gap-3 border-b border-white/[0.08] pb-4 text-xs @md:grid-cols-2 @3xl:grid-cols-6">
            <div className="min-w-0">
              <dt className="text-slate-400">Dataset</dt>
              <dd className="mt-0.5 break-all font-mono text-[#f4f4f6]">
                {activeSelectedNode.dataset}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-slate-400">Field</dt>
              <dd className="mt-0.5 break-all font-mono text-[#f4f4f6]">
                {activeSelectedNode.field}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-slate-400">Stage</dt>
              <dd className="mt-0.5 text-[#f4f4f6]">
                {STAGE_LABEL[activeSelectedNode.stage]}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-slate-400">Type</dt>
              <dd className="mt-0.5 font-mono text-[#f4f4f6]">
                {activeSelectedNode.type ?? "n/a"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-slate-400">Method</dt>
              <dd className="mt-0.5 break-words text-[#f4f4f6]">
                {activeSelectedNode.method ?? "Declared inputs"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-slate-400">Owners</dt>
              <dd className="mt-0.5 break-words text-[#f4f4f6]">
                {activeSelectedNode.owners.length > 0
                  ? activeSelectedNode.owners.join(", ")
                  : "Unassigned"}
              </dd>
            </div>
          </dl>

          {/* Three-column impact breakdown */}
          <div className="mt-4 grid grid-cols-1 gap-5 @3xl:grid-cols-3">
            {/* Downstream impact grouped by distance */}
            <div className="min-w-0 space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Downstream impact
              </h4>
              {groupedDownstream.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No downstream nodes depend on this column.
                </p>
              ) : (
                <div className="space-y-3">
                  {groupedDownstream.map((group) => (
                    <div key={group.distance} className="min-w-0 space-y-1.5">
                      <p className="font-mono text-xs font-medium text-emerald-300">
                        Hop {group.distance} ({group.items.length})
                      </p>
                      <ul className="space-y-1.5">
                        {group.items.map((item) => (
                          <li key={item.id} className="min-w-0">
                            <button
                              type="button"
                              onClick={() => selectAndInspect(item.id)}
                              className="flex min-h-11 w-full items-center justify-between gap-2 rounded border border-white/[0.08] bg-[#0d0e11] px-2.5 py-2 text-left hover:border-emerald-400/40 focus-visible:outline-2 focus-visible:outline-amber-400"
                            >
                              <span className="min-w-0 break-all font-mono text-xs text-[#f4f4f6]">
                                {item.id}
                              </span>
                              <span className="shrink-0 font-mono text-xs text-emerald-300">
                                {STAGE_LABEL[item.stage]}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Accountable owners from impact.notify */}
            <div className="min-w-0 space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Accountable owners
              </h4>
              {impact.notify.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No downstream owners to notify.
                </p>
              ) : (
                <ul className="space-y-2">
                  {impact.notify.map((entry) => (
                    <li
                      key={entry.owner}
                      className="min-w-0 rounded border border-white/[0.08] bg-[#0d0e11] p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 break-words text-xs font-medium text-[#f4f4f6]">
                          {entry.owner}
                        </span>
                        <span className="shrink-0 font-mono text-xs text-amber-300">
                          {entry.nodeIds.length}{" "}
                          {entry.nodeIds.length === 1 ? "node" : "nodes"}
                        </span>
                      </div>
                      <p className="mt-1 break-all font-mono text-xs text-slate-400">
                        {entry.nodeIds.join(", ")}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Upstream inputs from lineageUpstream */}
            <div className="min-w-0 space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Upstream inputs
              </h4>
              {upstream.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No declared upstream inputs (source column).
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {upstream.map((item) => (
                    <li key={item.id} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => selectAndInspect(item.id)}
                        className="flex min-h-11 w-full items-center justify-between gap-2 rounded border border-white/[0.08] bg-[#0d0e11] px-2.5 py-2 text-left hover:border-slate-400/50 focus-visible:outline-2 focus-visible:outline-amber-400"
                      >
                        <span className="min-w-0 break-all font-mono text-xs text-[#f4f4f6]">
                          {item.id}
                        </span>
                        <span className="shrink-0 font-mono text-xs text-slate-400">
                          {STAGE_LABEL[item.stage]} · Hop {item.distance}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      ) : (
        <div className="rounded border border-white/[0.08] bg-[#13151a] px-4 py-3 text-xs text-slate-300">
          Select a node in the graph or list (or press Enter on a focused node)
          to inspect its downstream impact, accountable owners, and upstream
          inputs.
        </div>
      )}
    </div>
  );
}
