"use client";

import { useState } from "react";
import { MermaidDiagram } from "@/components/MermaidDiagram";
import {
  ARCHITECTURE_NOTATIONS,
  ARCHITECTURE_VIEWS,
  PROPOSED_RESOURCES,
  architectureMermaid,
  architectureNodeName,
  architectureView,
  notationTag,
  unbuiltStages,
  type ArchitectureNotation,
  type ArchitectureView,
} from "@/lib/platform-architecture";

interface Option<T extends string> {
  id: T;
  label: string;
}

/** Native radio buttons, so arrow keys move between options. */
function SegmentedControl<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
}: {
  name: string;
  legend: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <fieldset role="radiogroup" aria-label={legend} className="min-w-0">
      <legend className="font-mono text-xs uppercase tracking-[0.16em] text-slate-400">
        {legend}
      </legend>
      <div className="mt-2 inline-flex flex-wrap rounded-lg border border-zinc-800 bg-[#13151a] p-1">
        {options.map((option) => (
          <label
            key={option.id}
            className="cursor-pointer rounded-md px-3 py-2 text-sm text-slate-300 has-[:checked]:bg-amber-500/15 has-[:checked]:text-amber-200 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-amber-400 active:scale-[0.98]"
          >
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={value === option.id}
              onChange={() => onChange(option.id)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The view and notation toggles, the diagram and its text summary. */
export default function ArchitectureViews() {
  const [view, setView] = useState<ArchitectureView>("conceptual");
  const [notation, setNotation] = useState<ArchitectureNotation>("none");
  const model = architectureView(view);
  const legend = ARCHITECTURE_NOTATIONS.find((n) => n.id === notation)!;

  return (
    <div className="mt-8">
      <div className="flex flex-wrap gap-6">
        <SegmentedControl
          name="architecture-view"
          legend="View"
          options={ARCHITECTURE_VIEWS}
          value={view}
          onChange={setView}
        />
        <SegmentedControl
          name="architecture-notation"
          legend="Notation"
          options={ARCHITECTURE_NOTATIONS}
          value={notation}
          onChange={setNotation}
        />
      </div>
      {notation !== "none" ? (
        <p className="mt-4 max-w-3xl text-sm text-slate-300">{legend.legend}</p>
      ) : null}

      <MermaidDiagram
        key={`${view}-${notation}`}
        source={architectureMermaid(model, notation)}
      />

      <section aria-labelledby="architecture-summary" className="mt-2">
        <h3
          id="architecture-summary"
          className="text-xl font-semibold tracking-[-0.035em]"
        >
          {model.definition.label} view
        </h3>
        <p className="mt-2 max-w-3xl text-slate-300">
          {model.definition.question}
        </p>
        <ul className="mt-4 grid gap-3 @container sm:grid-cols-2">
          {model.nodes.map((node) => {
            const tag = notationTag(node, notation);
            return (
              <li
                key={node.id}
                className="min-w-0 rounded-lg border border-zinc-800 bg-[#13151a] p-4"
              >
                <p className="font-medium">
                  {tag ? (
                    <span className="mr-2 font-mono text-xs text-amber-300">
                      {tag}
                    </span>
                  ) : null}
                  {node.name}
                </p>
                <p className="mt-1 text-sm text-slate-400">{node.summary}</p>
                {node.hosts && node.hosts.length > 0 ? (
                  <p className="mt-1 text-sm text-slate-400">
                    Holds: {node.hosts.map(architectureNodeName).join(", ")}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
        {model.edges.length > 0 ? (
          <>
            <h4 className="mt-6 font-mono text-xs uppercase tracking-[0.16em] text-slate-400">
              Data flows
            </h4>
            <ul className="mt-2 space-y-1 text-sm text-slate-300">
              {model.edges.map((edge) => (
                <li key={`${edge.from}-${edge.to}`}>
                  {architectureNodeName(edge.from)} to{" "}
                  {architectureNodeName(edge.to)}: {edge.label}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {view === "logical" ? (
          <p className="mt-4 text-sm text-slate-400">
            Catalogued but not built yet, so not drawn:{" "}
            {unbuiltStages()
              .map((s) => s.label)
              .join(" and ")}
            .
          </p>
        ) : null}
        {view === "physical" ? (
          <>
            <p className="mt-4 max-w-3xl text-sm text-slate-400">
              No visitor request reaches these resources and no page reads them
              yet. Under ADR 0070 only GitHub Actions writes to them and pages
              would read them at build time; the rest of the platform runs in
              the browser or at build time. Issue #2974 moves both to Neon.
            </p>
            <h4 className="mt-6 font-mono text-xs uppercase tracking-[0.16em] text-slate-400">
              Proposed, not provisioned
            </h4>
            <ul className="mt-2 grid gap-3 sm:grid-cols-2">
              {PROPOSED_RESOURCES.map((resource) => (
                <li
                  key={resource.id}
                  className="min-w-0 rounded-lg border border-dashed border-zinc-700 p-4"
                >
                  <p className="font-medium">
                    <span className="mr-2 font-mono text-xs text-slate-400">
                      proposed
                    </span>
                    {resource.name}
                  </p>
                  <p className="mt-1 text-sm text-slate-400">
                    {resource.summary}{" "}
                    <a
                      href={`https://github.com/fderuiter/deruiter.dev/issues/${resource.issue}`}
                      className="text-amber-300 underline underline-offset-2"
                    >
                      Issue #{resource.issue}
                    </a>
                  </p>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </div>
  );
}
