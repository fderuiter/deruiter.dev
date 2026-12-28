import {
  PIPELINE_SIMULATOR_NAME,
  PIPELINE_SIMULATOR_PATH,
} from "@/lib/clinical-tools/pipeline-simulator";

/** Evidence that a visitor can open now. Work that is not built is not listed. */
interface CapabilityLink {
  label: string;
  href: string;
  kind: "route" | "artifact";
}

interface PlatformCapability {
  id: string;
  name: string;
  summary: string;
  evidence: readonly CapabilityLink[];
}

const route = (href: string, label: string): CapabilityLink => ({
  label,
  href,
  kind: "route",
});

/**
 * The capabilities of ADR 0066 that shipped. The ones the owner declined are
 * recorded in ADR 0076 and are not shown.
 */
export const PLATFORM_CAPABILITIES: readonly PlatformCapability[] = [
  {
    id: "platform-evolution",
    name: "Platform evolution",
    summary:
      "A route from study execution to portfolio decisions, with one governed delivery plan.",
    evidence: [
      {
        label: "Architecture decision",
        href: "https://github.com/fderuiter/deruiter.dev/blob/main/adr/0066-clinical-data-platform-architecture.md",
        kind: "artifact",
      },
      route("/platform/strategy", "Vendor scoring (Platform Strategy)"),
    ],
  },
  {
    id: "data-products",
    name: "Data products & semantic models",
    summary:
      "Versioned contracts, conformed marts, one metric definition per business question.",
    evidence: [
      route("/platform/sql", "Star schema and contracts (SQL Workbench)"),
      route("/platform/explore", "Governed metrics (Metrics Explorer)"),
    ],
  },
  {
    id: "cdisc",
    name: "CDISC in solutions",
    summary:
      "Collection, tabulation and analysis connected by study metadata and lineage.",
    evidence: [
      route("/crf", "CRF Studio"),
      route(PIPELINE_SIMULATOR_PATH, PIPELINE_SIMULATOR_NAME),
      route("/study-data", "Study Data Pipeline"),
    ],
  },
  {
    id: "cloud",
    name: "Cloud architecture with IT & EA",
    summary:
      "An AWS reference design, deployment boundaries and cost decisions for an architecture review.",
    evidence: [
      route("/platform/architecture", "Architecture views"),
      {
        label: "AWS decision",
        href: "https://github.com/fderuiter/deruiter.dev/blob/main/adr/0070-always-free-aws-data-stores.md",
        kind: "artifact",
      },
    ],
  },
  {
    id: "governance",
    name: "Governance, quality & traceability",
    summary:
      "Stewardship, quality rules, column lineage and a business glossary.",
    evidence: [
      route(
        "/platform/governance",
        "Catalog, quality and lineage (Data Governance)"
      ),
    ],
  },
  {
    id: "reporting",
    name: "Dashboards & operational reporting",
    summary:
      "Study and portfolio measures with drill-down and accessible table equivalents.",
    evidence: [
      route("/platform/explore", "Study metrics explorer (Metrics Explorer)"),
      route("/platform/operations", "Operations dashboards"),
      route("/platform/portfolio", "Portfolio dashboard"),
    ],
  },
  {
    id: "strategy",
    name: "Vendor & investment decisions",
    summary:
      "Weighted evaluation, build versus buy, five-year cost and decision memos.",
    evidence: [
      route("/platform/strategy", "Vendor scoring (Platform Strategy)"),
    ],
  },
  {
    id: "sql-bi",
    name: "SQL across engines",
    summary:
      "A query workbench that shows each governed metric in DuckDB, PostgreSQL and T-SQL.",
    evidence: [route("/platform/sql", "Query workbench (SQL Workbench)")],
  },
  {
    id: "contexts",
    name: "Drug, device & CRO contexts",
    summary:
      "One synthetic portfolio spanning pharmaceutical, device and outsourced studies.",
    evidence: [route("/platform/operations", "Drug, device and CRO studies")],
  },
];

/** The number of capabilities a visitor can open now. */
export function platformLiveCoverageLabel(): string {
  return `${PLATFORM_CAPABILITIES.length} CAPABILITIES LIVE`;
}
