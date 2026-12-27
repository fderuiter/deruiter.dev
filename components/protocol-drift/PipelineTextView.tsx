"use client";

import React, { useId, useMemo, useState } from "react";
import {
  AMENDMENT_GRAPH,
  CHIP_SPECS,
  FULL_GRAPH,
  STUDY_ID,
  TRACER_GRAPH,
  WAVE1_GRAPH,
  type ChipKind,
  type PipelineGraph,
} from "@/lib/protocol-drift";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { chipName, toFlowEdges, toFlowNodes } from "./graph-model";
import { findChipSpot } from "./parts/placement";
import { useProtocolDriftStore } from "./store";
import { canRewire } from "./touch-wire";

const CHIP_KINDS = Object.keys(CHIP_SPECS) as ChipKind[];

const REFERENCE_PIPELINES: {
  id: string;
  label: string;
  graph: PipelineGraph;
}[] = [
  { id: "tracer", label: "Tracer: four chips (Site A)", graph: TRACER_GRAPH },
  {
    id: "wave1",
    label: "Wave 1: regex, locale dates, kPa",
    graph: WAVE1_GRAPH,
  },
  {
    id: "amendment",
    label: "Amendment 01: router and standing BP",
    graph: AMENDMENT_GRAPH,
  },
  { id: "full", label: "Full: with the ADaM lane", graph: FULL_GRAPH },
];

interface PipelineTextViewProps {
  /** Opens the text workbench by default in a single-column reflow layout on phone viewports. */
  readonly phoneMode?: boolean;
}

/**
 * Accessible text alternative to the canvas: every chip and wire as a list,
 * with keyboard-operable controls to add chips, add a wire, remove a chip or
 * wire, load reference pipelines, and inspect scheduled waves.
 */
export function PipelineTextView({
  phoneMode = false,
}: PipelineTextViewProps = {}) {
  const nodes = useProtocolDriftStore((s) => s.nodes);
  const edges = useProtocolDriftStore((s) => s.edges);
  const view = useProtocolDriftStore((s) => s.view);
  const addChip = useProtocolDriftStore((s) => s.addChip);
  const connect = useProtocolDriftStore((s) => s.connect);
  const removeSelection = useProtocolDriftStore((s) => s.removeSelection);
  const loadTemplate = useProtocolDriftStore((s) => s.loadTemplate);
  const touch = useCabinetTouch();
  // The text view edits only when the canvas does: never after lock (#2276).
  const editable = canRewire(
    useProtocolDriftStore((s) => s.snapshot?.fsmState)
  );
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const isOpen = userOpen ?? phoneMode;
  const [selectedChip, setSelectedChip] = useState<ChipKind>(CHIP_KINDS[0]);
  const [reference, setReference] = useState(REFERENCE_PIPELINES[0].id);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const chipId = useId();
  const fromId = useId();
  const toId = useId();
  const refId = useId();

  // Chips read as "CDISCSink 1", never their internal ids (#2170).
  const nameOf = useMemo(() => {
    const names = new Map(nodes.map((n) => [n.id, chipName(n)]));
    return (id: string) => names.get(id) ?? id;
  }, [nodes]);

  const outputs = useMemo(
    () =>
      nodes.flatMap((n) =>
        CHIP_SPECS[n.data.kind].outputs.map((p) => ({
          value: `${n.id}::${p.handle}`,
          label: `${chipName(n)}.${p.handle} (${p.type})`,
        }))
      ),
    [nodes]
  );
  const inputs = useMemo(
    () =>
      nodes.flatMap((n) =>
        CHIP_SPECS[n.data.kind].inputs.map((p) => ({
          value: `${n.id}::${p.handle}`,
          label: `${chipName(n)}.${p.handle} (${p.type})`,
        }))
      ),
    [nodes]
  );

  const handleAddChip = () => {
    const spot = findChipSpot(selectedChip, nodes, {
      mode: touch ? "touch" : "desktop",
    });
    void addChip(selectedChip, spot);
  };

  const submit = () => {
    const [source, sourceHandle] = from.split("::");
    const [target, targetHandle] = to.split("::");
    if (!source || !target) return;
    void connect({ source, sourceHandle, target, targetHandle });
  };

  const waves = view?.schedule.waves ?? [];
  const completedWaves = view?.completedWaves ?? [];

  return (
    <details
      open={isOpen}
      data-testid="pipeline-text-view"
      className="min-w-0 border-t border-zinc-800 bg-[#0d0e11] font-mono text-xs text-zinc-300"
    >
      <summary
        onClick={(event) => {
          event.preventDefault();
          setUserOpen((prev) => !(prev ?? phoneMode));
        }}
        className="min-h-8 cursor-pointer px-3 py-2 text-zinc-200 hover:text-amber-400"
      >
        Pipeline as text ({nodes.length} chips, {edges.length} wires)
      </summary>
      <div
        className={
          phoneMode
            ? "grid min-w-0 gap-4 px-3 pb-3"
            : "grid max-h-48 min-w-0 gap-3 overflow-y-auto px-3 pb-3 @2xl:grid-cols-2"
        }
      >
        <section aria-label="Chips" className="min-w-0">
          <h2 className="mb-1 text-zinc-100">Chips</h2>
          <div className="mb-2 flex flex-wrap items-end gap-2">
            <label
              htmlFor={chipId}
              className="flex min-w-0 flex-1 flex-col gap-1"
            >
              Add chip
              <select
                id={chipId}
                value={selectedChip}
                onChange={(e) => setSelectedChip(e.target.value as ChipKind)}
                className="min-h-8 w-full max-w-full border border-zinc-700 bg-[#13151a] px-2 text-zinc-100 sm:max-w-64"
              >
                {CHIP_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind} ({CHIP_SPECS[kind].lane.toLowerCase()})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={handleAddChip}
              disabled={!editable}
              className="min-h-8 shrink-0 border border-amber-500 px-3 text-amber-400 hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:border-zinc-700 disabled:text-zinc-400"
            >
              Add chip
            </button>
          </div>
          {nodes.length === 0 ? (
            <p>No chips yet. Add one above or from the toolbox.</p>
          ) : (
            <ul className="space-y-1">
              {nodes.map((n) => (
                <li key={n.id} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 break-words">
                    {chipName(n)}, {CHIP_SPECS[n.data.kind].lane.toLowerCase()}{" "}
                    lane, at x{Math.round(n.position.x)} y
                    {Math.round(n.position.y)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void removeSelection([n.id], [])}
                    disabled={!editable}
                    className="min-h-8 shrink-0 border border-zinc-700 px-2 hover:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label={`Remove chip ${chipName(n)}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label="Wires" className="min-w-0">
          <h2 className="mb-1 text-zinc-100">Wires</h2>
          {edges.length === 0 ? (
            <p>No wires yet.</p>
          ) : (
            <ul className="space-y-1">
              {edges.map((e) => (
                <li key={e.id} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 break-words">
                    {nameOf(e.source)}.{e.sourceHandle} to {nameOf(e.target)}.
                    {e.targetHandle}
                  </span>
                  <button
                    type="button"
                    onClick={() => void removeSelection([], [e.id])}
                    disabled={!editable}
                    className="min-h-8 shrink-0 border border-zinc-700 px-2 hover:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label={`Remove wire ${nameOf(e.source)}.${e.sourceHandle} to ${nameOf(e.target)}.${e.targetHandle}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label
              htmlFor={fromId}
              className="flex min-w-0 flex-1 flex-col gap-1"
            >
              From output
              <select
                id={fromId}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="min-h-8 w-full max-w-full border border-zinc-700 bg-[#13151a] px-2 text-zinc-100 sm:max-w-56"
              >
                <option value="">Choose…</option>
                {outputs.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label
              htmlFor={toId}
              className="flex min-w-0 flex-1 flex-col gap-1"
            >
              To input
              <select
                id={toId}
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="min-h-8 w-full max-w-full border border-zinc-700 bg-[#13151a] px-2 text-zinc-100 sm:max-w-56"
              >
                <option value="">Choose…</option>
                {inputs.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={submit}
              disabled={!editable || !from || !to}
              className="min-h-8 shrink-0 border border-amber-500 px-3 text-amber-400 disabled:border-zinc-700 disabled:text-zinc-400"
            >
              Connect
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-zinc-800 pt-2">
            <label
              htmlFor={refId}
              className="flex min-w-0 flex-1 flex-col gap-1"
            >
              Load a reference pipeline (skips the design puzzle)
              <select
                id={refId}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="min-h-8 w-full max-w-full border border-zinc-700 bg-[#13151a] px-2 text-zinc-100 sm:max-w-64"
              >
                {REFERENCE_PIPELINES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                const pick = REFERENCE_PIPELINES.find(
                  (r) => r.id === reference
                );
                if (pick) {
                  void loadTemplate({
                    nodes: toFlowNodes(pick.graph.nodes),
                    edges: toFlowEdges(pick.graph.edges),
                    reference: pick.id,
                  });
                }
              }}
              disabled={!editable}
              className="min-h-8 shrink-0 border border-zinc-700 px-3 text-zinc-200 hover:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Load
            </button>
          </div>
        </section>
        {waves.length > 0 ? (
          <section
            aria-label="Study waves"
            className={
              phoneMode
                ? "min-w-0 border-t border-zinc-800 pt-3"
                : "min-w-0 border-t border-zinc-800 pt-2 @2xl:col-span-2"
            }
          >
            <h2 className="mb-1 text-zinc-100">
              Study waves ({view?.studyId ?? STUDY_ID})
            </h2>
            <ul className="space-y-1">
              {waves.map((wave) => {
                const done = completedWaves.includes(wave.wave);
                return (
                  <li
                    key={wave.wave}
                    className="flex min-w-0 flex-wrap items-center justify-between gap-2 border border-zinc-800 bg-[#13151a] px-2.5 py-1.5"
                  >
                    <span className="min-w-0 break-words text-zinc-200">
                      Wave {wave.wave} (Day {wave.releaseDay}):{" "}
                      {wave.encounterNames.join(" · ")}
                    </span>
                    <span
                      className={
                        done
                          ? "shrink-0 text-emerald-400"
                          : "shrink-0 text-zinc-400"
                      }
                    >
                      {done ? "Completed" : "Scheduled"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </details>
  );
}
