import type {
  UsdmV4NarrativeContent,
  UsdmV4NarrativeContentItem,
  UsdmV4StudyDefinitionDocument,
  UsdmV4StudyDefinitionDocumentVersion,
} from "@/lib/clinical-standards";
import type {
  GeneratedM11ProtocolDocument,
  M11GeneratedSectionKey,
  StudyAnalysisIntentView,
  StudyDesignGrid,
  StudyEstimandView,
  StudyInterventionView,
  StudyMetadataView,
  StudyNarrativeView,
  StudyObjectiveView,
  StudyScheduleGrid,
  StudyScheduleVisit,
  StudyWorkspace,
} from "../../types";
import { projectStudyAnalysisIntent } from "../analysis";
import { projectStudyDesignGrid } from "../design-grid";
import { projectStudyMetadata } from "../design-ops";
import { usdmCode } from "../design-terms";
import { projectStudyInterventions } from "../interventions";
import { projectStudyNarrative } from "../narrative";
import { projectStudySchedule } from "../schedule";
import { getM11SectionHeading } from "./headings";

const GENERATED_SECTION_KEYS: readonly M11GeneratedSectionKey[] = Object.freeze(
  [
    "synopsis",
    "trial-schema",
    "schedule-of-activities",
    "objectives-and-estimands",
    "design",
    "population",
    "intervention",
    "assessments",
  ]
);

const PROTOCOL_DOCUMENT_TYPE = { code: "C70817", decode: "Protocol" } as const;
const DRAFT_DOCUMENT_STATUS = { code: "C85255", decode: "Draft" } as const;

const SAFETY_SDTM_DOMAINS = new Set(["AE", "VS", "LB", "EG", "DS"]);

interface SectionNodeSpec {
  readonly code: string;
  readonly text: string | null;
  readonly children: readonly SectionNodeSpec[];
}

function sectionToken(code: string): string {
  return code.replaceAll(".", "_");
}

function narrativeContentId(code: string): string {
  return `NarrativeContent_M11_${sectionToken(code)}`;
}

function narrativeContentItemId(code: string): string {
  return `NarrativeContentItem_M11_${sectionToken(code)}`;
}

function formatDayWindow(visit: StudyScheduleVisit): string {
  if (visit.targetDay === null) {
    return "Untimed";
  }
  const dayLabel = `Day ${visit.targetDay}`;
  if (visit.windowBefore === 0 && visit.windowAfter === 0) {
    return visit.isAnchor ? `${dayLabel} (anchor)` : dayLabel;
  }
  return `${dayLabel} (-${visit.windowBefore}/+${visit.windowAfter} days)`;
}

function formatAgeRange(narrative: StudyNarrativeView): string {
  const age = narrative.population?.plannedAge;
  if (!age) {
    return "Not specified";
  }
  const unit = age.unit?.decode ?? "units";
  const prefix = age.isApproximate ? "Approximately " : "";
  if (age.minValue !== null && age.maxValue !== null) {
    return `${prefix}${age.minValue} to ${age.maxValue} ${unit}`;
  }
  if (age.minValue !== null) {
    return `${prefix}${age.minValue}+ ${unit}`;
  }
  if (age.maxValue !== null) {
    return `${prefix}up to ${age.maxValue} ${unit}`;
  }
  return "Not specified";
}

function buildSynopsisText(
  metadata: StudyMetadataView,
  grid: StudyDesignGrid,
  schedule: StudyScheduleGrid,
  narrative: StudyNarrativeView,
  analysis: StudyAnalysisIntentView,
  interventions: readonly StudyInterventionView[]
): string {
  const lines: string[] = [
    `Protocol Identifier: ${metadata.protocolId || "Not specified"}`,
    `Study Title: ${metadata.studyName || "Not specified"}`,
    `Study Phase: ${metadata.phase?.decode ?? "Not specified"}`,
    `Blinding Schema: ${metadata.blinding?.decode ?? "Not specified"}`,
    `Trial Intent: ${
      metadata.intents.length > 0
        ? metadata.intents.map((intent) => intent.decode).join(", ")
        : "Not specified"
    }`,
    `Arms (${grid.arms.length}): ${
      grid.arms.length > 0
        ? grid.arms.map((arm) => arm.name).join("; ")
        : "None defined"
    }`,
    `Epochs (${grid.epochs.length}): ${
      grid.epochs.length > 0
        ? grid.epochs.map((epoch) => epoch.name).join(" -> ")
        : "None defined"
    }`,
    `Interventions (${interventions.length}): ${
      interventions.length > 0
        ? interventions
            .map((item) =>
              item.role ? `${item.name} (${item.role.decode})` : item.name
            )
            .join("; ")
        : "None defined"
    }`,
    `Scheduled Visits: ${schedule.visits.length}; Clinical Activities: ${schedule.activities.length}; Scheduled Activity Links: ${schedule.scheduledLinkCount}`,
    `Objectives: ${narrative.objectives.length}; Endpoints: ${narrative.endpointCount}; Estimands: ${analysis.estimands.length}`,
  ];
  return lines.join("\n");
}

function buildTrialSchemaText(grid: StudyDesignGrid): string {
  if (grid.epochs.length === 0 && grid.arms.length === 0) {
    return "No arms or epochs are defined in the selected study design.";
  }

  const lines: string[] = [];
  if (grid.epochs.length > 0) {
    lines.push(
      `Epoch Sequence: ${grid.epochs
        .map((epoch) =>
          epoch.type ? `${epoch.name} (${epoch.type.decode})` : epoch.name
        )
        .join(" -> ")}`
    );
  }

  for (const row of grid.rows) {
    const armLabel = row.arm.type
      ? `${row.arm.name} [${row.arm.type.decode}]`
      : row.arm.name;
    const transitions = row.cells.map((cell, index) => {
      const epochName = grid.epochs[index]?.name ?? cell.epochId;
      const elementNames =
        cell.elements.length > 0
          ? cell.elements.map((element) => element.name).join(", ")
          : "None";
      return `${epochName}: ${elementNames}`;
    });
    lines.push(`${armLabel} | ${transitions.join(" | ")}`);
  }

  return lines.join("\n");
}

function buildScheduleText(schedule: StudyScheduleGrid): string {
  if (schedule.visits.length === 0 && schedule.activities.length === 0) {
    return "No visits or scheduled activities are defined in the selected study design.";
  }

  const lines: string[] = [];
  if (schedule.epochBands.length > 0) {
    lines.push(
      `Epoch Bands: ${schedule.epochBands
        .map((band) => `${band.name} (${band.colSpan} visits)`)
        .join("; ")}`
    );
  }

  lines.push("Visits:");
  for (const visit of schedule.visits) {
    lines.push(`- ${visit.name}: ${formatDayWindow(visit)}`);
  }

  lines.push("Activities by Visit:");
  for (const row of schedule.rows) {
    const scheduledVisits = row.cells
      .filter((cell) => cell.scheduled)
      .map(
        (cell) =>
          schedule.visits.find((visit) => visit.id === cell.encounterId)
            ?.name ?? cell.encounterId
      );
    const domainSuffix = row.activity.sdtmDomain
      ? ` [${row.activity.sdtmDomain}]`
      : "";
    lines.push(
      `- ${row.activity.name}${domainSuffix}: ${
        scheduledVisits.length > 0 ? scheduledVisits.join(", ") : "Unscheduled"
      }`
    );
  }

  return lines.join("\n");
}

function formatEstimandBlock(
  estimand: StudyEstimandView,
  interventionNameById: ReadonlyMap<string, string>
): string {
  const interventionLabels =
    estimand.interventionIds.length > 0
      ? estimand.interventionIds
          .map((id) => interventionNameById.get(id) ?? id)
          .join(", ")
      : "None linked";
  const parts: string[] = [
    `Estimand ${estimand.name}: ${estimand.description || estimand.populationSummary || "No description"}`,
    `  Population: ${estimand.analysisPopulationName ?? estimand.analysisPopulationId} (${estimand.populationSummary || "No summary"})`,
    `  Variable of Interest: ${estimand.endpointName ?? estimand.variableOfInterestId}`,
    `  Interventions: ${interventionLabels}`,
  ];
  if (estimand.intercurrentEvents.length > 0) {
    for (const ice of estimand.intercurrentEvents) {
      parts.push(
        `  Intercurrent Event (${ice.name}): ${ice.text} [Strategy: ${ice.strategy}]`
      );
    }
  }
  return parts.join("\n");
}

function buildObjectivesLevelText(
  levelLabel: string,
  levelCode: string,
  narrative: StudyNarrativeView,
  analysis: StudyAnalysisIntentView,
  interventionNameById: ReadonlyMap<string, string>
): string {
  const matchingObjectives = narrative.objectives.filter(
    (objective: StudyObjectiveView) => objective.level?.code === levelCode
  );
  if (matchingObjectives.length === 0) {
    return `No ${levelLabel.toLowerCase()} objectives are defined in the selected study design.`;
  }

  const lines: string[] = [];
  for (const objective of matchingObjectives) {
    lines.push(`Objective (${objective.name}): ${objective.text}`);
    for (const endpoint of objective.endpoints) {
      const endpointLevel = endpoint.level?.decode ?? "Unspecified level";
      lines.push(
        `- Endpoint (${endpoint.name}, ${endpointLevel}): ${endpoint.text}`
      );
      const linkedEstimands = analysis.estimands.filter(
        (estimand) => estimand.variableOfInterestId === endpoint.id
      );
      for (const estimand of linkedEstimands) {
        lines.push(formatEstimandBlock(estimand, interventionNameById));
      }
    }
  }
  return lines.join("\n");
}

function buildDesignText(
  metadata: StudyMetadataView,
  grid: StudyDesignGrid
): string {
  const lines: string[] = [
    `Design Classification: ${metadata.interventional ? "Interventional" : "Non-interventional"}`,
    `Phase: ${metadata.phase?.decode ?? "Not specified"}`,
    `Blinding Schema: ${metadata.blinding?.decode ?? "Not specified"}`,
    `Trial Intents: ${
      metadata.intents.length > 0
        ? metadata.intents.map((intent) => intent.decode).join(", ")
        : "Not specified"
    }`,
    `Study Arms (${grid.arms.length}):`,
  ];

  for (const arm of grid.arms) {
    const typeLabel = arm.type?.decode ?? "Unspecified type";
    const originLabel = arm.dataOrigin?.decode ?? "Unspecified origin";
    lines.push(`- ${arm.name}: ${typeLabel} (${originLabel})`);
  }

  lines.push(`Study Epochs (${grid.epochs.length}):`);
  for (const epoch of grid.epochs) {
    const typeLabel = epoch.type?.decode ?? "Unspecified type";
    lines.push(`- ${epoch.name}: ${typeLabel}`);
  }

  return lines.join("\n");
}

function buildPopulationSummaryText(
  narrative: StudyNarrativeView,
  analysis: StudyAnalysisIntentView
): string {
  const pop = narrative.population;
  const lines: string[] = [];

  if (!pop) {
    lines.push("No target population is defined in the selected study design.");
  } else {
    lines.push(`Target Population: ${pop.name || "Not specified"}`);
    if (pop.description) {
      lines.push(`Description: ${pop.description}`);
    }
    lines.push(
      `Includes Healthy Subjects: ${pop.includesHealthySubjects ? "Yes" : "No"}`
    );
    lines.push(
      `Planned Sex: ${
        pop.plannedSex.length > 0
          ? pop.plannedSex.map((sex) => sex.decode).join(", ")
          : "Not specified"
      }`
    );
    lines.push(`Planned Age Range: ${formatAgeRange(narrative)}`);
  }

  if (analysis.analysisPopulations.length > 0) {
    lines.push("Analysis Sets:");
    for (const analysisPop of analysis.analysisPopulations) {
      const labelSuffix = analysisPop.label ? ` (${analysisPop.label})` : "";
      lines.push(
        `- ${analysisPop.name}${labelSuffix}: ${analysisPop.text || "No definition provided"}`
      );
    }
  }

  return lines.join("\n");
}

function buildCriteriaText(
  narrative: StudyNarrativeView,
  categoryCode: string,
  emptyLabel: string
): string {
  const matching = narrative.criteria.filter(
    (criterion) => criterion.category?.code === categoryCode
  );
  if (matching.length === 0) {
    return `No ${emptyLabel} are defined in the selected study design.`;
  }
  return matching
    .map(
      (criterion) =>
        `- ${criterion.identifier || criterion.name}: ${criterion.text || "No text provided"}`
    )
    .join("\n");
}

function buildInterventionDescriptionText(
  interventions: readonly StudyInterventionView[],
  grid: StudyDesignGrid
): string {
  if (interventions.length === 0) {
    return "No study interventions are defined in the selected study design.";
  }

  const elementNames = new Map<string, string>();
  for (const row of grid.rows) {
    for (const cell of row.cells) {
      for (const element of cell.elements) {
        elementNames.set(element.id, element.name);
      }
    }
  }

  return interventions
    .map((intervention) => {
      const role = intervention.role?.decode ?? "Unspecified role";
      const type = intervention.type?.decode ?? "Unspecified type";
      const elements =
        intervention.elementIds.length > 0
          ? intervention.elementIds
              .map((id) => elementNames.get(id) ?? id)
              .join(", ")
          : "Unassigned";
      const desc = intervention.description
        ? ` ${intervention.description}`
        : "";
      return `- ${intervention.name} (${role}; ${type}).${desc} Assigned Elements: ${elements}.`;
    })
    .join("\n");
}

function buildInterventionAssignmentText(
  metadata: StudyMetadataView,
  grid: StudyDesignGrid
): string {
  const lines: string[] = [
    `Blinding Schema: ${metadata.blinding?.decode ?? "Not specified"}`,
    `Arm Assignments (${grid.rows.length}):`,
  ];
  for (const row of grid.rows) {
    const distinctElements = Array.from(
      new Set(
        row.cells.flatMap((cell) =>
          cell.elements.map((element) => element.name)
        )
      )
    );
    lines.push(
      `- ${row.arm.name}: ${
        distinctElements.length > 0 ? distinctElements.join(", ") : "None"
      }`
    );
  }
  return lines.join("\n");
}

function buildScreeningBaselineAssessmentsText(
  schedule: StudyScheduleGrid
): string {
  const screeningVisits = schedule.visits.filter(
    (visit) =>
      (visit.targetDay !== null && visit.targetDay <= 1) ||
      /screen|baseline/i.test(visit.name)
  );
  if (screeningVisits.length === 0) {
    return "No screening or baseline visits are defined in the selected study design.";
  }

  const screeningIds = new Set(screeningVisits.map((visit) => visit.id));
  const activities = schedule.rows
    .filter((row) =>
      row.cells.some(
        (cell) => cell.scheduled && screeningIds.has(cell.encounterId)
      )
    )
    .map((row) => {
      const visitNames = row.cells
        .filter((cell) => cell.scheduled && screeningIds.has(cell.encounterId))
        .map(
          (cell) =>
            screeningVisits.find((visit) => visit.id === cell.encounterId)
              ?.name ?? cell.encounterId
        );
      const domain = row.activity.sdtmDomain
        ? ` [${row.activity.sdtmDomain}]`
        : "";
      return `- ${row.activity.name}${domain}: ${visitNames.join(", ")}`;
    });

  if (activities.length === 0) {
    return "No activities are scheduled during screening or baseline visits.";
  }

  return [
    `Screening and Baseline Visits: ${screeningVisits.map((visit) => visit.name).join(", ")}`,
    ...activities,
  ].join("\n");
}

function buildEfficacyAssessmentsText(
  narrative: StudyNarrativeView,
  schedule: StudyScheduleGrid
): string {
  const primaryEndpoints = narrative.objectives.flatMap((objective) =>
    objective.endpoints.filter((endpoint) => endpoint.level?.code === "C94496")
  );
  const lines: string[] = [];

  if (primaryEndpoints.length > 0) {
    lines.push("Primary Endpoints:");
    for (const endpoint of primaryEndpoints) {
      lines.push(`- ${endpoint.name}: ${endpoint.text}`);
    }
  } else {
    lines.push(
      "No primary efficacy endpoints are defined in the selected study design."
    );
  }

  const postBaselineVisits = schedule.visits.filter(
    (visit) => visit.targetDay !== null && visit.targetDay > 1
  );
  if (postBaselineVisits.length > 0) {
    lines.push(
      `Post-Baseline Assessment Visits: ${postBaselineVisits
        .map((visit) => `${visit.name} (${formatDayWindow(visit)})`)
        .join("; ")}`
    );
  }

  return lines.join("\n");
}

function buildSafetyAssessmentsText(
  narrative: StudyNarrativeView,
  schedule: StudyScheduleGrid
): string {
  const safetyActivities = schedule.rows.filter(
    (row) =>
      row.activity.sdtmDomain !== null &&
      SAFETY_SDTM_DOMAINS.has(row.activity.sdtmDomain)
  );
  const safetyObjectives = narrative.objectives.filter(
    (objective) =>
      /safety/i.test(objective.name) || /safety|adverse/i.test(objective.text)
  );

  const lines: string[] = [];
  if (safetyActivities.length > 0) {
    lines.push("Scheduled Safety Activities:");
    for (const row of safetyActivities) {
      const visits = row.cells
        .filter((cell) => cell.scheduled)
        .map(
          (cell) =>
            schedule.visits.find((visit) => visit.id === cell.encounterId)
              ?.name ?? cell.encounterId
        );
      lines.push(
        `- ${row.activity.name} [${row.activity.sdtmDomain}]: ${
          visits.length > 0 ? visits.join(", ") : "Unscheduled"
        }`
      );
    }
  } else {
    lines.push(
      "No safety-domain activities are scheduled in the selected study design."
    );
  }

  if (safetyObjectives.length > 0) {
    lines.push("Safety Endpoints:");
    for (const objective of safetyObjectives) {
      for (const endpoint of objective.endpoints) {
        lines.push(`- ${endpoint.name}: ${endpoint.text}`);
      }
    }
  }

  return lines.join("\n");
}

function buildNarrativeTree(specs: readonly SectionNodeSpec[]): {
  readonly contents: UsdmV4NarrativeContent[];
  readonly items: UsdmV4NarrativeContentItem[];
} {
  const contents: UsdmV4NarrativeContent[] = [];
  const items: UsdmV4NarrativeContentItem[] = [];

  const emitSiblings = (siblings: readonly SectionNodeSpec[]) => {
    siblings.forEach((spec, index) => {
      const heading = getM11SectionHeading(spec.code);
      if (!heading) {
        throw new Error(`Unknown HL7 M11 section code: ${spec.code}`);
      }

      const id = narrativeContentId(spec.code);
      const previousId =
        index > 0 ? narrativeContentId(siblings[index - 1].code) : null;
      const nextId =
        index < siblings.length - 1
          ? narrativeContentId(siblings[index + 1].code)
          : null;
      const childIds = spec.children.map((child) =>
        narrativeContentId(child.code)
      );

      let contentItemId: string | null = null;
      if (spec.text !== null) {
        contentItemId = narrativeContentItemId(spec.code);
        items.push({
          id: contentItemId,
          name: `M11_${sectionToken(spec.code)}_CONTENT`,
          text: spec.text,
          instanceType: "NarrativeContentItem",
        });
      }

      contents.push({
        id,
        name: `M11_${sectionToken(spec.code)}`,
        sectionNumber: heading.sectionNumber,
        sectionTitle: heading.title,
        displaySectionNumber: true,
        displaySectionTitle: true,
        childIds,
        previousId,
        nextId,
        contentItemId,
        instanceType: "NarrativeContent",
      });

      if (spec.children.length > 0) {
        emitSiblings(spec.children);
      }
    });
  };

  emitSiblings(specs);
  return { contents, items };
}

/**
 * Generates a deterministic USDM v4 `StudyDefinitionDocument` and linked
 * `NarrativeContentItem` records for the eight core ICH M11 protocol sections
 * from a study workspace.
 */
export function generateM11ProtocolSections(
  workspace: StudyWorkspace
): GeneratedM11ProtocolDocument {
  const metadata = projectStudyMetadata(workspace);
  const grid = projectStudyDesignGrid(workspace);
  const schedule = projectStudySchedule(workspace);
  const narrative = projectStudyNarrative(workspace);
  const analysis = projectStudyAnalysisIntent(workspace);
  const interventions = projectStudyInterventions(workspace);

  const interventionNameById = new Map<string, string>(
    interventions.map((item) => [item.id, item.name])
  );

  const selectedVersion =
    workspace.usdm.study.versions?.find(
      (version) => version.id === workspace.selection.studyVersionId
    ) ?? workspace.usdm.study.versions?.[0];
  const versionIdentifier = selectedVersion?.versionIdentifier || "1.0";

  const treeSpecs: readonly SectionNodeSpec[] = [
    {
      code: "1",
      text: null,
      children: [
        {
          code: "1.1",
          text: buildSynopsisText(
            metadata,
            grid,
            schedule,
            narrative,
            analysis,
            interventions
          ),
          children: [],
        },
        {
          code: "1.2",
          text: buildTrialSchemaText(grid),
          children: [],
        },
        {
          code: "1.3",
          text: buildScheduleText(schedule),
          children: [],
        },
      ],
    },
    {
      code: "3",
      text: null,
      children: [
        {
          code: "3.1",
          text: buildObjectivesLevelText(
            "Primary",
            "C85826",
            narrative,
            analysis,
            interventionNameById
          ),
          children: [],
        },
        {
          code: "3.2",
          text: buildObjectivesLevelText(
            "Secondary",
            "C85827",
            narrative,
            analysis,
            interventionNameById
          ),
          children: [],
        },
        {
          code: "3.3",
          text: buildObjectivesLevelText(
            "Exploratory",
            "C163559",
            narrative,
            analysis,
            interventionNameById
          ),
          children: [],
        },
      ],
    },
    {
      code: "4",
      text: null,
      children: [
        {
          code: "4.1",
          text: buildDesignText(metadata, grid),
          children: [],
        },
      ],
    },
    {
      code: "5",
      text: null,
      children: [
        {
          code: "5.1",
          text: buildPopulationSummaryText(narrative, analysis),
          children: [],
        },
        {
          code: "5.2",
          text: buildCriteriaText(narrative, "C25532", "inclusion criteria"),
          children: [],
        },
        {
          code: "5.3",
          text: buildCriteriaText(narrative, "C25370", "exclusion criteria"),
          children: [],
        },
      ],
    },
    {
      code: "6",
      text: null,
      children: [
        {
          code: "6.1",
          text: buildInterventionDescriptionText(interventions, grid),
          children: [],
        },
        {
          code: "6.7",
          text: buildInterventionAssignmentText(metadata, grid),
          children: [],
        },
      ],
    },
    {
      code: "8",
      text: null,
      children: [
        {
          code: "8.1",
          text: buildScreeningBaselineAssessmentsText(schedule),
          children: [],
        },
        {
          code: "8.2",
          text: buildEfficacyAssessmentsText(narrative, schedule),
          children: [],
        },
        {
          code: "8.3",
          text: buildSafetyAssessmentsText(narrative, schedule),
          children: [],
        },
      ],
    },
  ];

  const { contents, items } = buildNarrativeTree(treeSpecs);

  const documentVersion: UsdmV4StudyDefinitionDocumentVersion = {
    id: "StudyDefinitionDocumentVersion_M11_1",
    version: versionIdentifier,
    status: usdmCode("Code_M11_DocumentStatus", DRAFT_DOCUMENT_STATUS),
    contents,
    instanceType: "StudyDefinitionDocumentVersion",
  };

  const label = metadata.protocolId
    ? `${metadata.protocolId} ICH M11 Protocol`
    : "ICH M11 Protocol";

  const document: UsdmV4StudyDefinitionDocument = {
    id: "StudyDefinitionDocument_M11",
    name: "ICH_M11_PROTOCOL",
    label,
    description:
      "Structured ICH M11 protocol sections generated from the selected study workspace design.",
    language: {
      id: "Code_M11_Language_en",
      code: "en",
      codeSystem: "ISO 639-1",
      codeSystemVersion: "2007",
      decode: "English",
      instanceType: "Code",
    },
    type: usdmCode("Code_M11_DocumentType", PROTOCOL_DOCUMENT_TYPE),
    templateName: "ICH M11",
    versions: [documentVersion],
    childIds: [],
    instanceType: "StudyDefinitionDocument",
  };

  return {
    document,
    documentVersion,
    narrativeContentItems: items,
    sectionKeys: GENERATED_SECTION_KEYS,
  };
}
