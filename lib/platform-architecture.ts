/**
 * Conceptual, logical and physical views of the Clinical Data Platform
 * (issue #3558), drawn from one set of nodes so a component keeps its name
 * in every view it appears in.
 *
 * The conceptual and logical views reuse the platform presets
 * (`MEDALLION_LAYERS`, `PLATFORM_STAGES`). The physical view holds only the
 * two AWS resources ADR 0070 records as provisioned; anything else is listed
 * as proposed, never drawn as deployed.
 */

import {
  MEDALLION_LAYERS,
  PLATFORM_STAGES,
} from "@/lib/clinical-platform/presets";

/** One of the three views the case-study template asks for (ADR 0075). */
export type ArchitectureView = "conceptual" | "logical" | "physical";

/** A notation whose element names can be shown as tags on the nodes. */
export type ArchitectureNotation = "none" | "uml" | "bpmn";

/** A view, with the question it answers. */
export interface ArchitectureViewDefinition {
  id: ArchitectureView;
  label: string;
  question: string;
}

/** A notation, with the one-sentence legend shown beside its tags. */
export interface ArchitectureNotationDefinition {
  id: ArchitectureNotation;
  label: string;
  legend: string;
}

/** A box in one or more views. */
export interface ArchitectureNode {
  id: string;
  name: string;
  summary: string;
  views: readonly ArchitectureView[];
  /** Element names per notation; a node a notation cannot express has none. */
  notation?: Partial<Record<Exclude<ArchitectureNotation, "none">, string>>;
  /** Ids of the logical nodes a physical resource holds. */
  hosts?: readonly string[];
}

/** A data flow between two nodes of one view. */
export interface ArchitectureEdge {
  view: ArchitectureView;
  from: string;
  to: string;
  label: string;
}

/** A resource that is planned or decided but not provisioned. */
export interface ProposedResource {
  id: string;
  name: string;
  summary: string;
  issue: number;
}

/** Everything one view draws and lists. */
export interface ArchitectureViewModel {
  definition: ArchitectureViewDefinition;
  nodes: readonly ArchitectureNode[];
  edges: readonly ArchitectureEdge[];
}

/** The views in the order the toggle offers them. */
export const ARCHITECTURE_VIEWS: readonly ArchitectureViewDefinition[] =
  Object.freeze([
    {
      id: "conceptual",
      label: "Conceptual",
      question:
        "What the platform holds and how it relates, with no technology named.",
    },
    {
      id: "logical",
      label: "Logical",
      question:
        "Which components exist, what each is responsible for, and what data passes between them.",
    },
    {
      id: "physical",
      label: "Physical",
      question:
        "Where data is held outside the browser, on the resources ADR 0070 records as provisioned.",
    },
  ]);

/** The notations whose tags can be shown on the nodes. */
export const ARCHITECTURE_NOTATIONS: readonly ArchitectureNotationDefinition[] =
  Object.freeze([
    {
      id: "none",
      label: "No notation",
      legend: "Plain names, with no notation tags.",
    },
    {
      id: "uml",
      label: "UML",
      legend:
        "In UML, «component» marks a replaceable part with its own interface and «node» marks a resource that components are deployed on.",
    },
    {
      id: "bpmn",
      label: "BPMN",
      legend:
        "In BPMN, a data store holds information that outlives the process reading or writing it; the other boxes are not BPMN elements and stay untagged.",
    },
  ]);

/** Id of the Study Data Pipeline node, which feeds the gold layer. */
const STUDY_DATA_PIPELINE = "study-data-pipeline";

/**
 * Stages the catalogue names that have no code yet. The logical view draws
 * only built stages and lists these separately.
 */
export const UNBUILT_STAGE_IDS: readonly string[] = Object.freeze([
  "migration",
  "interop",
]);

const stage = (id: string) => {
  const found = PLATFORM_STAGES.find((s) => s.id === id);
  if (!found) throw new Error(`Unknown platform stage ${id}`);
  return found;
};

const layerNodes: ArchitectureNode[] = MEDALLION_LAYERS.map((layer) => ({
  id: layer.id,
  name: layer.label,
  summary: layer.summary,
  views: ["conceptual"],
  notation: { bpmn: "Data store" },
}));

const stageNodes: ArchitectureNode[] = PLATFORM_STAGES.filter(
  (s) => !UNBUILT_STAGE_IDS.includes(s.id)
).map((s) => ({
  id: s.id,
  name: s.label,
  summary: s.summary,
  views: ["logical"],
  notation:
    s.id === "warehouse"
      ? { uml: "«component»", bpmn: "Data store" }
      : { uml: "«component»" },
}));

const NODES: readonly ArchitectureNode[] = Object.freeze([
  ...layerNodes,
  {
    id: STUDY_DATA_PIPELINE,
    name: "Study Data Pipeline",
    summary:
      "Turns one synthetic study's collected data into SDTM and ADaM, checked by CDISC CORE.",
    views: ["conceptual", "logical"],
    notation: { uml: "«component»" },
  },
  ...stageNodes,
  {
    id: "aurora-dsql",
    name: "Aurora DSQL cluster",
    summary:
      "The warehouse of record ADR 0070 names for each release's gold layer, written only from GitHub Actions. No page reads it yet.",
    views: ["physical"],
    notation: { uml: "«node»", bpmn: "Data store" },
    hosts: ["warehouse"],
  },
  {
    id: "dynamodb",
    name: "DynamoDB table",
    summary:
      "The run ledger ADR 0070 names: one item per pipeline or release run, with versions, golden hashes and conformance results. No page reads it yet.",
    views: ["physical"],
    notation: { uml: "«node»", bpmn: "Data store" },
    hosts: [],
  },
]);

const EDGES: readonly ArchitectureEdge[] = Object.freeze([
  {
    view: "conceptual",
    from: "bronze",
    to: "silver",
    label: "conformed and checked",
  },
  {
    view: "conceptual",
    from: "silver",
    to: "gold",
    label: "modelled for questions",
  },
  {
    view: "conceptual",
    from: STUDY_DATA_PIPELINE,
    to: "gold",
    label: "SDTM and ADaM",
  },
  {
    view: "logical",
    from: "portfolio",
    to: "warehouse",
    label: "bronze feeds",
  },
  {
    view: "logical",
    from: STUDY_DATA_PIPELINE,
    to: "warehouse",
    label: "SDTM and ADaM",
  },
  {
    view: "logical",
    from: "governance",
    to: "warehouse",
    label: "data contracts",
  },
  {
    view: "logical",
    from: "warehouse",
    to: "semantic",
    label: "gold marts",
  },
  {
    view: "logical",
    from: "warehouse",
    to: "quality",
    label: "silver and gold tables",
  },
  {
    view: "logical",
    from: "warehouse",
    to: "lineage",
    label: "columns",
  },
  {
    view: "logical",
    from: "semantic",
    to: "lineage",
    label: "metric definitions",
  },
  {
    view: "logical",
    from: "warehouse",
    to: "rbqm",
    label: "visit, query and safety facts",
  },
  {
    view: "logical",
    from: "semantic",
    to: "rbqm",
    label: "risk indicator metrics",
  },
]);

/**
 * Resources decided or planned but not provisioned. #2974 moves the
 * warehouse and the run ledger off AWS to a separate Neon project.
 */
export const PROPOSED_RESOURCES: readonly ProposedResource[] = Object.freeze([
  {
    id: "neon-warehouse",
    name: "Neon warehouse project",
    summary:
      "A separate Postgres project for the gold layer, replacing the Aurora DSQL cluster.",
    issue: 3778,
  },
  {
    id: "neon-run-ledger",
    name: "Neon run ledger",
    summary:
      "The run ledger as Postgres rows in the same project, replacing the DynamoDB table.",
    issue: 3209,
  },
]);

/** Every node, in every view, for checks that span views. */
export const ARCHITECTURE_NODES: readonly ArchitectureNode[] = NODES;

/** Every edge, in every view. */
export const ARCHITECTURE_EDGES: readonly ArchitectureEdge[] = EDGES;

/** The catalogued stages the logical view leaves out because nothing is built. */
export function unbuiltStages(): readonly { id: string; label: string }[] {
  return UNBUILT_STAGE_IDS.map((id) => {
    const s = stage(id);
    return { id: s.id, label: s.label };
  });
}

/** The nodes and edges one view draws. */
export function architectureView(
  view: ArchitectureView
): ArchitectureViewModel {
  const definition = ARCHITECTURE_VIEWS.find((v) => v.id === view);
  if (!definition) throw new Error(`Unknown architecture view ${view}`);
  return {
    definition,
    nodes: NODES.filter((n) => n.views.includes(view)),
    edges: EDGES.filter((e) => e.view === view),
  };
}

/** The tag a node carries in a notation, or null when it has none. */
export function notationTag(
  node: ArchitectureNode,
  notation: ArchitectureNotation
): string | null {
  if (notation === "none") return null;
  return node.notation?.[notation] ?? null;
}

/** The name of a node, by id, in any view. */
export function architectureNodeName(id: string): string {
  const node = NODES.find((n) => n.id === id);
  if (!node) throw new Error(`Unknown architecture node ${id}`);
  return node.name;
}

const mermaidId = (id: string) => `n_${id.replace(/[^a-zA-Z0-9]/g, "_")}`;
const mermaidText = (text: string) => text.replace(/"/g, "'");

/** Mermaid flowchart source for one view, with the chosen notation's tags. */
export function architectureMermaid(
  model: ArchitectureViewModel,
  notation: ArchitectureNotation
): string {
  const lines = ["flowchart LR"];
  for (const node of model.nodes) {
    const tag = notationTag(node, notation);
    const label = tag ? `${tag} ${node.name}` : node.name;
    lines.push(`  ${mermaidId(node.id)}["${mermaidText(label)}"]`);
  }
  for (const edge of model.edges) {
    lines.push(
      `  ${mermaidId(edge.from)} -->|"${mermaidText(edge.label)}"| ${mermaidId(edge.to)}`
    );
  }
  return lines.join("\n");
}
