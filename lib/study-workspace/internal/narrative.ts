import type {
  StudyCriterionView,
  StudyDesignTerm,
  StudyEdit,
  StudyEndpointView,
  StudyNarrativeFinding,
  StudyNarrativeView,
  StudyObjectiveView,
  StudyPatchOperation,
  StudyPopulationAgeRangeView,
  StudyPopulationChanges,
  StudyPopulationView,
  StudyWorkspace,
} from "../types";
import {
  StudyDesignError,
  orderedChain,
  recordsOf,
  selectedDesign,
  termOf,
  textOf,
  type JsonRecord,
} from "./design-grid";
import { cleanName, findTerm, idMaker, removal } from "./design-ops";
import {
  STUDY_AGE_UNITS,
  STUDY_CRITERION_CATEGORIES,
  STUDY_ENDPOINT_LEVELS,
  STUDY_OBJECTIVE_LEVELS,
  STUDY_SEX_TYPES,
  usdmCode,
} from "./design-terms";
import { createStudyEdit } from "./ops";

/** Input for adding a study objective. */
export interface NewStudyObjectiveInput {
  readonly name: string;
  readonly levelCode: string;
  readonly text: string;
}

/** Changes to apply to an existing study objective. */
export interface StudyObjectiveChanges {
  readonly name?: string;
  readonly levelCode?: string;
  readonly text?: string;
}

/** Input for adding an endpoint inside a study objective. */
export interface NewStudyEndpointInput {
  readonly objectiveId: string;
  readonly name: string;
  readonly levelCode: string;
  readonly purpose: string;
  readonly text: string;
}

/** Changes to apply to an existing endpoint inside a study objective. */
export interface StudyEndpointChanges {
  readonly objectiveId: string;
  readonly endpointId: string;
  readonly name?: string;
  readonly levelCode?: string;
  readonly purpose?: string;
  readonly text?: string;
}

/** Input for adding an eligibility criterion and its criterion text item. */
export interface NewStudyCriterionInput {
  readonly name: string;
  readonly identifier: string;
  readonly categoryCode: string;
  readonly text: string;
  readonly itemName?: string;
}

/** Changes to apply to an existing eligibility criterion and its text item. */
export interface StudyCriterionChanges {
  readonly name?: string;
  readonly identifier?: string;
  readonly categoryCode?: string;
  readonly text?: string;
  readonly itemName?: string;
}

function objectOf(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function aliasTermOf(value: unknown): StudyDesignTerm | null {
  const rec = objectOf(value);
  return rec ? termOf(rec.standardCode) : null;
}

function numberOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function projectPopulation(
  design: JsonRecord,
  findings: StudyNarrativeFinding[]
): {
  readonly view: StudyPopulationView | null;
  readonly criterionIds: ReadonlySet<string> | null;
} {
  const designId = textOf(design.id);
  const pop = objectOf(design.population);
  if (!pop) {
    findings.push({
      kind: "missing-population",
      message: "The selected study design has no StudyDesignPopulation record.",
      ids: [designId],
    });
    return { view: null, criterionIds: null };
  }

  const id = textOf(pop.id);
  const name = textOf(pop.name);
  const description = textOf(pop.description);
  const includesHealthySubjects = pop.includesHealthySubjects === true;

  if (!name.trim()) {
    findings.push({
      kind: "missing-population-name",
      message: `Study population ${id || "(unnamed)"} has no name.`,
      ids: [id || designId],
    });
  }

  const plannedSex: StudyDesignTerm[] = recordsOf(pop.plannedSex).flatMap(
    (entry) => {
      const term = termOf(entry);
      return term ? [term] : [];
    }
  );

  const criterionIds = Array.isArray(pop.criterionIds)
    ? pop.criterionIds.map(textOf).filter(Boolean)
    : [];

  let plannedAge: StudyPopulationAgeRangeView | null = null;
  if (pop.plannedAge !== undefined && pop.plannedAge !== null) {
    const ageRec = objectOf(pop.plannedAge);
    if (!ageRec) {
      findings.push({
        kind: "invalid-population-age",
        message: "Study population plannedAge is not a valid USDM Range.",
        ids: [id || designId],
      });
    } else {
      const minRec = objectOf(ageRec.minValue);
      const maxRec = objectOf(ageRec.maxValue);
      const minValue = numberOf(minRec?.value);
      const maxValue = numberOf(maxRec?.value);
      const minUnit = aliasTermOf(minRec?.unit);
      const maxUnit = aliasTermOf(maxRec?.unit);
      const unit = minUnit ?? maxUnit;
      const isApproximate = ageRec.isApproximate === true;

      if (
        minValue === null ||
        maxValue === null ||
        minValue < 0 ||
        maxValue < 0 ||
        minValue > maxValue ||
        !unit ||
        (minUnit && maxUnit && minUnit.code !== maxUnit.code)
      ) {
        findings.push({
          kind: "invalid-population-age",
          message:
            "Study population plannedAge has invalid bounds or missing/mismatched age units.",
          ids: [id || designId],
        });
      }

      plannedAge = { minValue, maxValue, unit, isApproximate };
    }
  }

  return {
    view: {
      id,
      name,
      description,
      includesHealthySubjects,
      plannedSex,
      plannedAge,
      criterionIds,
    },
    criterionIds: Array.isArray(pop.criterionIds)
      ? new Set(criterionIds)
      : null,
  };
}

function clampIndex(index: number, length: number): number {
  const whole = Math.trunc(index);
  if (whole < 0) return 0;
  return whole > length ? length : whole;
}

function relinkCriteria(items: JsonRecord[]): JsonRecord[] {
  return items.map((item, index) => ({
    ...item,
    previousId: index > 0 ? items[index - 1].id : null,
    nextId: index < items.length - 1 ? items[index + 1].id : null,
  }));
}

/**
 * Projects study objectives, nested endpoints, and eligibility criteria from
 * the selected design and version, surfacing explicit findings when coded
 * levels, criterion text items, or structured texts are missing.
 */
export function projectStudyNarrative(
  workspace: StudyWorkspace
): StudyNarrativeView {
  const { version, design } = selectedDesign(workspace);
  const findings: StudyNarrativeFinding[] = [];

  let endpointCount = 0;
  const objectives: StudyObjectiveView[] = recordsOf(design.objectives).map(
    (obj) => {
      const objId = textOf(obj.id);
      const objName = textOf(obj.name);
      const objText = textOf(obj.text);
      const objLevel = termOf(obj.level);

      if (!objText.trim()) {
        findings.push({
          kind: "missing-objective-text",
          message: `Objective "${objName || objId}" has no structured text.`,
          ids: [objId],
        });
      }
      if (!objLevel) {
        findings.push({
          kind: "missing-objective-level",
          message: `Objective "${objName || objId}" has no coded level.`,
          ids: [objId],
        });
      }

      const endpoints: StudyEndpointView[] = recordsOf(obj.endpoints).map(
        (ep) => {
          endpointCount += 1;
          const epId = textOf(ep.id);
          const epName = textOf(ep.name);
          const epText = textOf(ep.text);
          const epPurpose = textOf(ep.purpose);
          const epLevel = termOf(ep.level);

          if (!epText.trim()) {
            findings.push({
              kind: "missing-endpoint-text",
              message: `Endpoint "${epName || epId}" in "${objName || objId}" has no structured text.`,
              ids: [objId, epId],
            });
          }
          if (!epPurpose.trim()) {
            findings.push({
              kind: "missing-endpoint-purpose",
              message: `Endpoint "${epName || epId}" in "${objName || objId}" has no purpose.`,
              ids: [objId, epId],
            });
          }
          if (!epLevel) {
            findings.push({
              kind: "missing-endpoint-level",
              message: `Endpoint "${epName || epId}" in "${objName || objId}" has no coded level.`,
              ids: [objId, epId],
            });
          }

          return {
            id: epId,
            objectiveId: objId,
            name: epName,
            text: epText,
            purpose: epPurpose,
            level: epLevel,
          };
        }
      );

      return {
        id: objId,
        name: objName,
        text: objText,
        level: objLevel,
        endpoints,
      };
    }
  );

  const criterionOrder = orderedChain(recordsOf(design.eligibilityCriteria));
  if (criterionOrder.broken) {
    findings.push({
      kind: "criterion-order",
      message:
        "Eligibility criteria previous and next links do not form one chain, so they are shown in file order.",
      ids: criterionOrder.items.map((item) => textOf(item.id)),
    });
  }

  const itemById = new Map<string, JsonRecord>(
    recordsOf(version.eligibilityCriterionItems).map((item) => [
      textOf(item.id),
      item,
    ])
  );

  const { view: population, criterionIds: populationCriterionIds } =
    projectPopulation(design, findings);

  const criteria: StudyCriterionView[] = criterionOrder.items.map((crit) => {
    const id = textOf(crit.id);
    const name = textOf(crit.name);
    const identifier = textOf(crit.identifier);
    const category = termOf(crit.category);
    const criterionItemId = textOf(crit.criterionItemId);
    const item = criterionItemId ? itemById.get(criterionItemId) : undefined;
    const itemText = item ? textOf(item.text) : "";

    if (!category) {
      findings.push({
        kind: "missing-criterion-category",
        message: `Criterion "${name || id}" has no coded Inclusion or Exclusion category.`,
        ids: [id],
      });
    }
    if (!item) {
      findings.push({
        kind: "missing-criterion-item",
        message: `Criterion "${name || id}" references criterion item ${criterionItemId || "(empty)"}, which is missing from the study version.`,
        ids: criterionItemId ? [id, criterionItemId] : [id],
      });
    } else if (!itemText.trim()) {
      findings.push({
        kind: "missing-criterion-text",
        message: `Criterion "${name || id}" has empty criterion text.`,
        ids: [id, criterionItemId],
      });
    }
    if (populationCriterionIds && !populationCriterionIds.has(id)) {
      findings.push({
        kind: "unlisted-population-criterion",
        message: `Criterion "${name || id}" is not listed in the study population's criterionIds.`,
        ids: [id],
      });
    }

    return {
      id,
      name,
      identifier,
      category,
      criterionItemId,
      itemName: item ? textOf(item.name) : "",
      text: itemText,
      hasCriterionItem: Boolean(item),
    };
  });

  return {
    designId: textOf(design.id),
    population,
    objectives,
    endpointCount,
    criteria,
    findings,
  };
}

// Study Design Population

function buildPlannedSexCodes(
  existing: unknown,
  codes: readonly string[],
  nextId: (prefix: string) => string
): JsonRecord[] {
  const existingByCode = new Map<string, string>();
  for (const entry of recordsOf(existing)) {
    const code = textOf(entry.code);
    const id = textOf(entry.id);
    if (code && id && !existingByCode.has(code)) {
      existingByCode.set(code, id);
    }
  }
  const seen = new Set<string>();
  const result: JsonRecord[] = [];
  for (const rawCode of codes) {
    const code = rawCode.trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const term = findTerm(STUDY_SEX_TYPES, code, "planned sex");
    const id = existingByCode.get(term.code) ?? nextId("Code");
    result.push(usdmCode(id, term));
  }
  return result;
}

function buildPlannedAgeRange(
  existing: unknown,
  input: NonNullable<StudyPopulationChanges["plannedAge"]>,
  nextId: (prefix: string) => string
): JsonRecord {
  const { minValue, maxValue, unitCode } = input;
  if (
    !Number.isFinite(minValue) ||
    !Number.isFinite(maxValue) ||
    minValue < 0 ||
    maxValue < 0
  ) {
    throw new StudyDesignError(
      "Planned age bounds must be valid non-negative numbers."
    );
  }
  if (minValue > maxValue) {
    throw new StudyDesignError(
      "Planned minimum age cannot exceed maximum age."
    );
  }
  const unitTerm = findTerm(STUDY_AGE_UNITS, unitCode.trim(), "age unit");

  const existingRange = objectOf(existing);
  const existingMin = objectOf(existingRange?.minValue);
  const existingMax = objectOf(existingRange?.maxValue);
  const existingMinUnit = objectOf(existingMin?.unit);
  const existingMaxUnit = objectOf(existingMax?.unit);
  const existingMinStd = objectOf(existingMinUnit?.standardCode);
  const existingMaxStd = objectOf(existingMaxUnit?.standardCode);

  const rangeId = textOf(existingRange?.id) || nextId("Range");
  const minQtyId = textOf(existingMin?.id) || nextId("Quantity");
  const minUnitId = textOf(existingMinUnit?.id) || nextId("AliasCode");
  const minStdId = textOf(existingMinStd?.id) || nextId("Code");
  const maxQtyId = textOf(existingMax?.id) || nextId("Quantity");
  const maxUnitId = textOf(existingMaxUnit?.id) || nextId("AliasCode");
  const maxStdId = textOf(existingMaxStd?.id) || nextId("Code");

  const minAliases = Array.isArray(existingMinUnit?.standardCodeAliases)
    ? existingMinUnit.standardCodeAliases
    : [];
  const maxAliases = Array.isArray(existingMaxUnit?.standardCodeAliases)
    ? existingMaxUnit.standardCodeAliases
    : [];

  return {
    id: rangeId,
    minValue: {
      id: minQtyId,
      value: minValue,
      unit: {
        id: minUnitId,
        standardCode: usdmCode(minStdId, unitTerm),
        standardCodeAliases: minAliases,
        instanceType: "AliasCode",
      },
      instanceType: "Quantity",
    },
    maxValue: {
      id: maxQtyId,
      value: maxValue,
      unit: {
        id: maxUnitId,
        standardCode: usdmCode(maxStdId, unitTerm),
        standardCodeAliases: maxAliases,
        instanceType: "AliasCode",
      },
      instanceType: "Quantity",
    },
    isApproximate: input.isApproximate ?? existingRange?.isApproximate === true,
    instanceType: "Range",
  };
}

/**
 * Updates `StudyDesignPopulation` fields on the selected design via RFC 6902
 * JSON patches while preserving `criterionIds`, `cohorts`, and untouched USDM
 * fields.
 */
export function updateStudyPopulation(
  workspace: StudyWorkspace,
  changes: StudyPopulationChanges
): StudyEdit {
  const { pointer, design } = selectedDesign(workspace);
  const nextId = idMaker(workspace);
  const popPath = `${pointer}/population`;
  const existing = objectOf(design.population);

  if (!existing) {
    const name = cleanName(
      changes.name ?? "Study population",
      "study population"
    );
    const created: JsonRecord = {
      id: nextId("StudyDesignPopulation"),
      name,
      includesHealthySubjects: changes.includesHealthySubjects === true,
      instanceType: "StudyDesignPopulation",
    };
    if (changes.description !== undefined) {
      created.description = changes.description.trim() || null;
    }
    if (changes.plannedSexCodes !== undefined) {
      created.plannedSex = buildPlannedSexCodes(
        undefined,
        changes.plannedSexCodes,
        nextId
      );
    }
    if (changes.plannedAge !== undefined) {
      created.plannedAge =
        changes.plannedAge === null
          ? null
          : buildPlannedAgeRange(undefined, changes.plannedAge, nextId);
    }
    const op = "population" in design ? "replace" : "add";
    return createStudyEdit(
      workspace,
      [{ op, path: popPath, value: created }],
      `Update study population "${name}"`
    );
  }

  const patch: StudyPatchOperation[] = [];
  let nextName = textOf(existing.name) || "Study population";

  if (changes.name !== undefined) {
    nextName = cleanName(changes.name, "study population");
    patch.push({
      op: "name" in existing ? "replace" : "add",
      path: `${popPath}/name`,
      value: nextName,
    });
  }

  if (changes.description !== undefined) {
    patch.push({
      op: "description" in existing ? "replace" : "add",
      path: `${popPath}/description`,
      value: changes.description.trim() || null,
    });
  }

  if (changes.includesHealthySubjects !== undefined) {
    patch.push({
      op: "includesHealthySubjects" in existing ? "replace" : "add",
      path: `${popPath}/includesHealthySubjects`,
      value: changes.includesHealthySubjects,
    });
  }

  if (changes.plannedSexCodes !== undefined) {
    const nextSex = buildPlannedSexCodes(
      existing.plannedSex,
      changes.plannedSexCodes,
      nextId
    );
    patch.push({
      op: "plannedSex" in existing ? "replace" : "add",
      path: `${popPath}/plannedSex`,
      value: nextSex,
    });
  }

  if (changes.plannedAge !== undefined) {
    if (changes.plannedAge === null) {
      if ("plannedAge" in existing && existing.plannedAge !== null) {
        patch.push({
          op: "replace",
          path: `${popPath}/plannedAge`,
          value: null,
        });
      }
    } else {
      const nextAge = buildPlannedAgeRange(
        existing.plannedAge,
        changes.plannedAge,
        nextId
      );
      patch.push({
        op: "plannedAge" in existing ? "replace" : "add",
        path: `${popPath}/plannedAge`,
        value: nextAge,
      });
    }
  }

  return createStudyEdit(
    workspace,
    patch,
    `Update study population "${nextName}"`
  );
}

// Objectives

/** Adds a study objective with a CDISC Objective Level code. */
export function addStudyObjective(
  workspace: StudyWorkspace,
  input: NewStudyObjectiveInput
): StudyEdit {
  const name = cleanName(input.name, "objective");
  const level = findTerm(
    STUDY_OBJECTIVE_LEVELS,
    input.levelCode,
    "objective level"
  );
  const { pointer, design } = selectedDesign(workspace);
  const nextId = idMaker(workspace);
  const objective: JsonRecord = {
    id: nextId("Objective"),
    name,
    text: input.text.trim(),
    level: usdmCode(nextId("Code"), level),
    endpoints: [],
    instanceType: "Objective",
  };
  const patch: StudyPatchOperation[] = Array.isArray(design.objectives)
    ? [{ op: "add", path: `${pointer}/objectives/-`, value: objective }]
    : [{ op: "add", path: `${pointer}/objectives`, value: [objective] }];
  return createStudyEdit(workspace, patch, `Add objective "${name}"`);
}

/** Updates an objective's name, coded level, or structured text. */
export function updateStudyObjective(
  workspace: StudyWorkspace,
  objectiveId: string,
  changes: StudyObjectiveChanges
): StudyEdit {
  const { pointer, design } = selectedDesign(workspace);
  const objectives = recordsOf(design.objectives);
  const index = objectives.findIndex((item) => item.id === objectiveId);
  if (index < 0) {
    throw new StudyDesignError(`The design has no objective ${objectiveId}.`);
  }
  const current = objectives[index];
  const nextId = idMaker(workspace);
  const patch: StudyPatchOperation[] = [];
  const basePath = `${pointer}/objectives/${index}`;

  let nextName = textOf(current.name);
  if (changes.name !== undefined) {
    nextName = cleanName(changes.name, "objective");
    patch.push({ op: "replace", path: `${basePath}/name`, value: nextName });
  }
  if (changes.text !== undefined) {
    patch.push({
      op: "replace",
      path: `${basePath}/text`,
      value: changes.text.trim(),
    });
  }
  if (changes.levelCode !== undefined) {
    const level = findTerm(
      STUDY_OBJECTIVE_LEVELS,
      changes.levelCode,
      "objective level"
    );
    const existingLevelId =
      typeof current.level === "object" && current.level !== null
        ? textOf((current.level as JsonRecord).id)
        : "";
    patch.push({
      op: "replace",
      path: `${basePath}/level`,
      value: usdmCode(existingLevelId || nextId("Code"), level),
    });
  }

  return createStudyEdit(workspace, patch, `Update objective "${nextName}"`);
}

/** Moves an objective to a new position in the study's objective list. */
export function moveStudyObjective(
  workspace: StudyWorkspace,
  objectiveId: string,
  toIndex: number
): StudyEdit {
  const { pointer, design } = selectedDesign(workspace);
  const objectives = [...recordsOf(design.objectives)];
  const from = objectives.findIndex((item) => item.id === objectiveId);
  if (from < 0) {
    throw new StudyDesignError(`The design has no objective ${objectiveId}.`);
  }
  const to = clampIndex(toIndex, objectives.length - 1);
  const patch: StudyPatchOperation[] =
    from === to
      ? []
      : [
          { op: "remove", path: `${pointer}/objectives/${from}` },
          {
            op: "add",
            path: `${pointer}/objectives/${to}`,
            value: objectives[from],
          },
        ];
  return createStudyEdit(
    workspace,
    patch,
    `Move objective "${textOf(objectives[from].name)}"`
  );
}

/**
 * Removes an objective and its nested endpoints, refusing when an estimand
 * or other part of the study still references the objective or its endpoints.
 */
export function removeStudyObjective(
  workspace: StudyWorkspace,
  objectiveId: string
): StudyEdit {
  const { pointer, design } = selectedDesign(workspace);
  const objectives = recordsOf(design.objectives);
  const index = objectives.findIndex((item) => item.id === objectiveId);
  if (index < 0) {
    throw new StudyDesignError(`The design has no objective ${objectiveId}.`);
  }
  const target = objectives[index];
  const endpointIds = recordsOf(target.endpoints).map((ep) => textOf(ep.id));
  return removal(
    workspace,
    [{ op: "remove", path: `${pointer}/objectives/${index}` }],
    [objectiveId, ...endpointIds],
    `Remove objective "${textOf(target.name)}"`
  );
}

// Endpoints

/** Adds a nested endpoint inside an objective with a CDISC Endpoint Level code. */
export function addStudyEndpoint(
  workspace: StudyWorkspace,
  input: NewStudyEndpointInput
): StudyEdit {
  const name = cleanName(input.name, "endpoint");
  const level = findTerm(
    STUDY_ENDPOINT_LEVELS,
    input.levelCode,
    "endpoint level"
  );
  const { pointer, design } = selectedDesign(workspace);
  const objectives = recordsOf(design.objectives);
  const objIndex = objectives.findIndex(
    (item) => item.id === input.objectiveId
  );
  if (objIndex < 0) {
    throw new StudyDesignError(
      `The design has no objective ${input.objectiveId}.`
    );
  }

  const nextId = idMaker(workspace);
  const endpoint: JsonRecord = {
    id: nextId("Endpoint"),
    name,
    text: input.text.trim(),
    purpose: input.purpose.trim(),
    level: usdmCode(nextId("Code"), level),
    instanceType: "Endpoint",
  };
  const basePath = `${pointer}/objectives/${objIndex}`;
  const patch: StudyPatchOperation[] = Array.isArray(
    objectives[objIndex].endpoints
  )
    ? [{ op: "add", path: `${basePath}/endpoints/-`, value: endpoint }]
    : [{ op: "add", path: `${basePath}/endpoints`, value: [endpoint] }];

  return createStudyEdit(workspace, patch, `Add endpoint "${name}"`);
}

/** Updates an endpoint's name, coded level, purpose, or structured text. */
export function updateStudyEndpoint(
  workspace: StudyWorkspace,
  changes: StudyEndpointChanges
): StudyEdit {
  const { pointer, design } = selectedDesign(workspace);
  const objectives = recordsOf(design.objectives);
  const objIndex = objectives.findIndex(
    (item) => item.id === changes.objectiveId
  );
  if (objIndex < 0) {
    throw new StudyDesignError(
      `The design has no objective ${changes.objectiveId}.`
    );
  }
  const endpoints = recordsOf(objectives[objIndex].endpoints);
  const epIndex = endpoints.findIndex((item) => item.id === changes.endpointId);
  if (epIndex < 0) {
    throw new StudyDesignError(
      `Objective ${changes.objectiveId} has no endpoint ${changes.endpointId}.`
    );
  }

  const current = endpoints[epIndex];
  const nextId = idMaker(workspace);
  const basePath = `${pointer}/objectives/${objIndex}/endpoints/${epIndex}`;
  const patch: StudyPatchOperation[] = [];

  let nextName = textOf(current.name);
  if (changes.name !== undefined) {
    nextName = cleanName(changes.name, "endpoint");
    patch.push({ op: "replace", path: `${basePath}/name`, value: nextName });
  }
  if (changes.text !== undefined) {
    patch.push({
      op: "replace",
      path: `${basePath}/text`,
      value: changes.text.trim(),
    });
  }
  if (changes.purpose !== undefined) {
    patch.push({
      op: "replace",
      path: `${basePath}/purpose`,
      value: changes.purpose.trim(),
    });
  }
  if (changes.levelCode !== undefined) {
    const level = findTerm(
      STUDY_ENDPOINT_LEVELS,
      changes.levelCode,
      "endpoint level"
    );
    const existingLevelId =
      typeof current.level === "object" && current.level !== null
        ? textOf((current.level as JsonRecord).id)
        : "";
    patch.push({
      op: "replace",
      path: `${basePath}/level`,
      value: usdmCode(existingLevelId || nextId("Code"), level),
    });
  }

  return createStudyEdit(workspace, patch, `Update endpoint "${nextName}"`);
}

/** Moves an endpoint within its parent objective. */
export function moveStudyEndpoint(
  workspace: StudyWorkspace,
  input: {
    readonly objectiveId: string;
    readonly endpointId: string;
    readonly toIndex: number;
  }
): StudyEdit {
  const { pointer, design } = selectedDesign(workspace);
  const objectives = recordsOf(design.objectives);
  const objIndex = objectives.findIndex(
    (item) => item.id === input.objectiveId
  );
  if (objIndex < 0) {
    throw new StudyDesignError(
      `The design has no objective ${input.objectiveId}.`
    );
  }
  const endpoints = [...recordsOf(objectives[objIndex].endpoints)];
  const from = endpoints.findIndex((item) => item.id === input.endpointId);
  if (from < 0) {
    throw new StudyDesignError(
      `Objective ${input.objectiveId} has no endpoint ${input.endpointId}.`
    );
  }
  const to = clampIndex(input.toIndex, endpoints.length - 1);
  const basePath = `${pointer}/objectives/${objIndex}/endpoints`;
  const patch: StudyPatchOperation[] =
    from === to
      ? []
      : [
          { op: "remove", path: `${basePath}/${from}` },
          { op: "add", path: `${basePath}/${to}`, value: endpoints[from] },
        ];
  return createStudyEdit(
    workspace,
    patch,
    `Move endpoint "${textOf(endpoints[from].name)}"`
  );
}

/**
 * Removes an endpoint from its objective, refusing when an estimand's
 * `variableOfInterestId` or another part of the study still references it.
 */
export function removeStudyEndpoint(
  workspace: StudyWorkspace,
  input: { readonly objectiveId: string; readonly endpointId: string }
): StudyEdit {
  const { pointer, design } = selectedDesign(workspace);
  const objectives = recordsOf(design.objectives);
  const objIndex = objectives.findIndex(
    (item) => item.id === input.objectiveId
  );
  if (objIndex < 0) {
    throw new StudyDesignError(
      `The design has no objective ${input.objectiveId}.`
    );
  }
  const endpoints = recordsOf(objectives[objIndex].endpoints);
  const epIndex = endpoints.findIndex((item) => item.id === input.endpointId);
  if (epIndex < 0) {
    throw new StudyDesignError(
      `Objective ${input.objectiveId} has no endpoint ${input.endpointId}.`
    );
  }
  const target = endpoints[epIndex];
  return removal(
    workspace,
    [
      {
        op: "remove",
        path: `${pointer}/objectives/${objIndex}/endpoints/${epIndex}`,
      },
    ],
    [input.endpointId],
    `Remove endpoint "${textOf(target.name)}"`
  );
}

// Eligibility Criteria

function syncPopulationCriterionIdsPatch(
  pointer: string,
  design: JsonRecord,
  criteria: JsonRecord[]
): StudyPatchOperation[] {
  const population = design.population;
  if (typeof population !== "object" || population === null) return [];
  const ids = criteria.map((crit) => textOf(crit.id));
  const popRecord = population as JsonRecord;
  return Array.isArray(popRecord.criterionIds)
    ? [
        {
          op: "replace",
          path: `${pointer}/population/criterionIds`,
          value: ids,
        },
      ]
    : [{ op: "add", path: `${pointer}/population/criterionIds`, value: ids }];
}

/**
 * Adds an eligibility criterion to the selected design together with its
 * `EligibilityCriterionItem` on the study version and updates `population.criterionIds`.
 */
export function addStudyCriterion(
  workspace: StudyWorkspace,
  input: NewStudyCriterionInput
): StudyEdit {
  const name = cleanName(input.name, "eligibility criterion");
  const identifier = cleanName(input.identifier, "criterion identifier");
  const category = findTerm(
    STUDY_CRITERION_CATEGORIES,
    input.categoryCode,
    "criterion category"
  );

  const { versionPointer, version, pointer, design } =
    selectedDesign(workspace);
  const nextId = idMaker(workspace);
  const itemId = nextId("EligibilityCriterionItem");
  const criterionId = nextId("EligibilityCriterion");

  const item: JsonRecord = {
    id: itemId,
    name: input.itemName?.trim() || name,
    text: input.text.trim(),
    instanceType: "EligibilityCriterionItem",
  };

  const criterion: JsonRecord = {
    id: criterionId,
    name,
    identifier,
    category: usdmCode(nextId("Code"), category),
    criterionItemId: itemId,
    instanceType: "EligibilityCriterion",
  };

  const ordered = [
    ...orderedChain(recordsOf(design.eligibilityCriteria)).items,
    criterion,
  ];
  const relinked = relinkCriteria(ordered);

  const patch: StudyPatchOperation[] = [
    Array.isArray(version.eligibilityCriterionItems)
      ? {
          op: "add",
          path: `${versionPointer}/eligibilityCriterionItems/-`,
          value: item,
        }
      : {
          op: "add",
          path: `${versionPointer}/eligibilityCriterionItems`,
          value: [item],
        },
    Array.isArray(design.eligibilityCriteria)
      ? {
          op: "replace",
          path: `${pointer}/eligibilityCriteria`,
          value: relinked,
        }
      : { op: "add", path: `${pointer}/eligibilityCriteria`, value: relinked },
    ...syncPopulationCriterionIdsPatch(pointer, design, relinked),
  ];

  return createStudyEdit(workspace, patch, `Add criterion "${name}"`);
}

/**
 * Updates an eligibility criterion's name, identifier, Inclusion/Exclusion
 * category, or structured criterion item text (creating a missing item when
 * repairing an incomplete criterion).
 */
export function updateStudyCriterion(
  workspace: StudyWorkspace,
  criterionId: string,
  changes: StudyCriterionChanges
): StudyEdit {
  const { versionPointer, version, pointer, design } =
    selectedDesign(workspace);
  const criteria = recordsOf(design.eligibilityCriteria);
  const index = criteria.findIndex((item) => item.id === criterionId);
  if (index < 0) {
    throw new StudyDesignError(`The design has no criterion ${criterionId}.`);
  }
  const current = criteria[index];
  const nextId = idMaker(workspace);
  const basePath = `${pointer}/eligibilityCriteria/${index}`;
  const patch: StudyPatchOperation[] = [];

  let nextName = textOf(current.name);
  if (changes.name !== undefined) {
    nextName = cleanName(changes.name, "eligibility criterion");
    patch.push({ op: "replace", path: `${basePath}/name`, value: nextName });
  }
  if (changes.identifier !== undefined) {
    const cleanIdent = cleanName(changes.identifier, "criterion identifier");
    patch.push({
      op: "replace",
      path: `${basePath}/identifier`,
      value: cleanIdent,
    });
  }
  if (changes.categoryCode !== undefined) {
    const category = findTerm(
      STUDY_CRITERION_CATEGORIES,
      changes.categoryCode,
      "criterion category"
    );
    const existingCatId =
      typeof current.category === "object" && current.category !== null
        ? textOf((current.category as JsonRecord).id)
        : "";
    patch.push({
      op: "replace",
      path: `${basePath}/category`,
      value: usdmCode(existingCatId || nextId("Code"), category),
    });
  }

  if (changes.text !== undefined || changes.itemName !== undefined) {
    const items = recordsOf(version.eligibilityCriterionItems);
    const currentItemId = textOf(current.criterionItemId);
    const itemIndex = items.findIndex((item) => item.id === currentItemId);
    if (itemIndex >= 0) {
      if (changes.text !== undefined) {
        patch.push({
          op: "replace",
          path: `${versionPointer}/eligibilityCriterionItems/${itemIndex}/text`,
          value: changes.text.trim(),
        });
      }
      if (changes.itemName !== undefined) {
        const cleanItemName = cleanName(changes.itemName, "criterion item");
        patch.push({
          op: "replace",
          path: `${versionPointer}/eligibilityCriterionItems/${itemIndex}/name`,
          value: cleanItemName,
        });
      }
    } else {
      const repairedId = currentItemId || nextId("EligibilityCriterionItem");
      const createdItem: JsonRecord = {
        id: repairedId,
        name: changes.itemName?.trim() || nextName,
        text: (changes.text ?? "").trim(),
        instanceType: "EligibilityCriterionItem",
      };
      patch.push(
        Array.isArray(version.eligibilityCriterionItems)
          ? {
              op: "add",
              path: `${versionPointer}/eligibilityCriterionItems/-`,
              value: createdItem,
            }
          : {
              op: "add",
              path: `${versionPointer}/eligibilityCriterionItems`,
              value: [createdItem],
            }
      );
      if (!currentItemId) {
        patch.push({
          op: "replace",
          path: `${basePath}/criterionItemId`,
          value: repairedId,
        });
      }
    }
  }

  return createStudyEdit(workspace, patch, `Update criterion "${nextName}"`);
}

/** Moves an eligibility criterion to a new position in the criterion chain. */
export function moveStudyCriterion(
  workspace: StudyWorkspace,
  criterionId: string,
  toIndex: number
): StudyEdit {
  const { pointer, design } = selectedDesign(workspace);
  const ordered = [
    ...orderedChain(recordsOf(design.eligibilityCriteria)).items,
  ];
  const from = ordered.findIndex((item) => item.id === criterionId);
  if (from < 0) {
    throw new StudyDesignError(`The design has no criterion ${criterionId}.`);
  }
  const [moved] = ordered.splice(from, 1);
  ordered.splice(clampIndex(toIndex, ordered.length), 0, moved);
  const relinked = relinkCriteria(ordered);

  return createStudyEdit(
    workspace,
    [
      {
        op: "replace",
        path: `${pointer}/eligibilityCriteria`,
        value: relinked,
      },
      ...syncPopulationCriterionIdsPatch(pointer, design, relinked),
    ],
    `Move criterion "${textOf(moved.name)}"`
  );
}

/**
 * Removes an eligibility criterion and (when unshared) its criterion text
 * item, relinking the remaining criteria and `population.criterionIds`.
 */
export function removeStudyCriterion(
  workspace: StudyWorkspace,
  criterionId: string
): StudyEdit {
  const { versionPointer, version, pointer, design } =
    selectedDesign(workspace);
  const ordered = orderedChain(recordsOf(design.eligibilityCriteria)).items;
  const target = ordered.find((item) => item.id === criterionId);
  if (!target) {
    throw new StudyDesignError(`The design has no criterion ${criterionId}.`);
  }
  const rest = ordered.filter((item) => item.id !== criterionId);
  const relinked = relinkCriteria(rest);

  const patch: StudyPatchOperation[] = [
    { op: "replace", path: `${pointer}/eligibilityCriteria`, value: relinked },
    ...syncPopulationCriterionIdsPatch(pointer, design, relinked),
  ];
  const removedIds: string[] = [criterionId];

  const itemId = textOf(target.criterionItemId);
  const sharedItem = rest.some(
    (item) => textOf(item.criterionItemId) === itemId
  );
  if (itemId && !sharedItem) {
    const items = recordsOf(version.eligibilityCriterionItems);
    const itemIndex = items.findIndex((item) => item.id === itemId);
    if (itemIndex >= 0) {
      patch.push({
        op: "remove",
        path: `${versionPointer}/eligibilityCriterionItems/${itemIndex}`,
      });
      removedIds.push(itemId);
    }
  }

  return removal(
    workspace,
    patch,
    removedIds,
    `Remove criterion "${textOf(target.name)}"`
  );
}
