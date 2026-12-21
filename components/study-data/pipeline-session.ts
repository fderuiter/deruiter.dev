/**
 * The pipeline session the worker runs: one run at a time, kept in memory,
 * answering the page's requests (see `protocol.ts`). It imports the engine
 * through the public `@/lib/study-data` entry and never imports the module
 * that constructs the worker (chunk cycle guard, #853).
 *
 * Where Workers are unavailable (jsdom tests, very old browsers) the client
 * loads this same module on demand and runs it on the main thread.
 */
import {
  standardCitation,
  validateUsdmV4Document,
  type UsdmStudySelection,
} from "@/lib/clinical-standards";
import { clamp } from "@/lib/game-utils";
import {
  DEFAULT_SEED,
  DEFAULT_SUBJECT_COUNT,
  DEMO_301_STUDY,
  MESSY_DATA_SCENARIOS,
  PACKAGE_FIXED_TIMESTAMP,
  SYNTHETIC_DATA_NOTICE,
  StudyDefinitionError,
  buildDefine,
  buildReviewerGuides,
  buildStudyDataPackage,
  buildTlfOutputs,
  createLineageIndex,
  diffRuns,
  describeAllocationSeam,
  prepareStudyHandoff,
  proposeAllocationOptIn,
  recordedCoreView,
  renderReviewerGuideHtml,
  runPipeline,
  sha256Hex,
  writeCsv,
  writeTlfFiles,
  zipStudyDataPackage,
  type CellValue,
  type Dataset,
  type DefineDocument,
  type Finding,
  type LineageIndex,
  type PipelineRun,
  type ScenarioId,
  type StudyDefinition,
  type StudyDesignDefinition,
  type TlfOutputs,
} from "@/lib/study-data";
import {
  FINDING_SAMPLE_SIZE,
  ROW_PAGE_SIZE,
  SCHEMA_ISSUE_SAMPLE_SIZE,
  type AllocationRequest,
  type CsvExportResult,
  type DatasetQuery,
  type DatasetSummary,
  type FindingsQuery,
  type FindingsWindow,
  type InjectedIssue,
  type PackageFileResult,
  type PreparedStudy,
  type RerunResult,
  type RowWindow,
  type RunSummary,
  type StageCounts,
  type StudyDataRequest,
} from "./protocol";
import { toDefinitionCounts, toScheduleDesign } from "./schedule-design";

interface ActiveRun {
  readonly runId: number;
  /** What produced the run, so a rerun can repeat it with an edited design. */
  readonly inputs: {
    readonly definition: StudyDefinition;
    readonly seed: number;
    readonly nSubjects: number;
    readonly scenario: ScenarioId | undefined;
    readonly allocation: AllocationRequest | undefined;
    /** Whether the run is DEMO-301 as published, which CORE has recorded. */
    readonly defaultStudy: boolean;
  };
  readonly run: PipelineRun;
  readonly outputs: TlfOutputs;
  readonly lineage: LineageIndex;
  readonly byKey: ReadonlyMap<string, Dataset>;
  /** Cached filtered/sorted row indices keyed by `${key}|${queryKey}`. */
  readonly rowIndexCache: Map<string, Int32Array>;
}

/** The largest row window one request may ask for. */
const MAX_ROW_WINDOW = ROW_PAGE_SIZE * 5;

/** Maximum cached filtered/sorted index arrays kept per run. */
const MAX_ROW_INDEX_CACHE_ENTRIES = 32;

const FINDINGS_CSV_VARIABLES = [
  { name: "RULEID", label: "Rule ID", type: "text", origin: "Derived" },
  { name: "SEVERITY", label: "Severity", type: "text", origin: "Derived" },
  { name: "LAYER", label: "Data Layer", type: "text", origin: "Derived" },
  { name: "DATASET", label: "Dataset", type: "text", origin: "Derived" },
  { name: "VARIABLE", label: "Variable", type: "text", origin: "Derived" },
  { name: "ROW", label: "Row Number", type: "integer", origin: "Derived" },
  { name: "MESSAGE", label: "Message", type: "text", origin: "Derived" },
  { name: "CITATION", label: "Citation", type: "text", origin: "Derived" },
] as const;

interface NormalizedDatasetQuery {
  readonly search: string;
  readonly filters: readonly (readonly [string, string])[];
  readonly sort: {
    readonly column: string;
    readonly direction: "asc" | "desc";
  } | null;
  readonly cacheKey: string | null;
}

function normalizeDatasetQuery(
  key: string,
  dataset: Dataset,
  query?: DatasetQuery
): NormalizedDatasetQuery {
  const search = query?.search?.trim().toLowerCase() ?? "";
  const filters: [string, string][] = [];
  if (query?.filters) {
    for (const [column, rawValue] of Object.entries(query.filters)) {
      const value = rawValue.trim().toLowerCase();
      if (value.length > 0 && column in dataset.columns) {
        filters.push([column, value]);
      }
    }
    filters.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }
  const sort =
    query?.sort && query.sort.column in dataset.columns
      ? { column: query.sort.column, direction: query.sort.direction }
      : null;
  if (search.length === 0 && filters.length === 0 && sort === null) {
    return { search, filters, sort, cacheKey: null };
  }
  return {
    search,
    filters,
    sort,
    cacheKey: JSON.stringify({ key, search, filters, sort }),
  };
}

function cellMatchesSubstring(
  value: CellValue | undefined,
  needle: string
): boolean {
  if (value === null || value === undefined) return false;
  return String(value).toLowerCase().includes(needle);
}

function compareCells(
  a: CellValue | undefined,
  b: CellValue | undefined,
  direction: "asc" | "desc"
): number {
  const aMissing = a === null || a === undefined;
  const bMissing = b === null || b === undefined;
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  let cmp: number;
  if (typeof a === "number" && typeof b === "number") {
    cmp = a - b;
  } else {
    const sa = String(a).toLowerCase();
    const sb = String(b).toLowerCase();
    cmp = sa < sb ? -1 : sa > sb ? 1 : 0;
  }
  return direction === "asc" ? cmp : -cmp;
}

function resolveRowIndices(
  activeRun: ActiveRun,
  key: string,
  dataset: Dataset,
  query?: DatasetQuery
): Int32Array | null {
  const normalized = normalizeDatasetQuery(key, dataset, query);
  if (normalized.cacheKey === null) return null;
  const cached = activeRun.rowIndexCache.get(normalized.cacheKey);
  if (cached) return cached;

  const allColumns = dataset.variables.map(
    (variable) => dataset.columns[variable.name] ?? []
  );
  const filterColumns = normalized.filters.map(([col, needle]) => ({
    values: dataset.columns[col] ?? [],
    needle,
  }));
  const matched: number[] = [];

  for (let row = 0; row < dataset.rowCount; row += 1) {
    let keep = true;
    for (let i = 0; i < filterColumns.length; i += 1) {
      const filter = filterColumns[i];
      if (!cellMatchesSubstring(filter.values[row], filter.needle)) {
        keep = false;
        break;
      }
    }
    if (!keep) continue;
    if (normalized.search.length > 0) {
      let found = false;
      for (let c = 0; c < allColumns.length; c += 1) {
        if (cellMatchesSubstring(allColumns[c][row], normalized.search)) {
          found = true;
          break;
        }
      }
      if (!found) continue;
    }
    matched.push(row);
  }

  if (normalized.sort) {
    const sortValues = dataset.columns[normalized.sort.column] ?? [];
    const direction = normalized.sort.direction;
    matched.sort((rowA, rowB) => {
      const cmp = compareCells(sortValues[rowA], sortValues[rowB], direction);
      return cmp !== 0 ? cmp : rowA - rowB;
    });
  }

  const result = Int32Array.from(matched);
  if (activeRun.rowIndexCache.size >= MAX_ROW_INDEX_CACHE_ENTRIES) {
    const oldest = activeRun.rowIndexCache.keys().next().value;
    if (oldest !== undefined) activeRun.rowIndexCache.delete(oldest);
  }
  activeRun.rowIndexCache.set(normalized.cacheKey, result);
  return result;
}

function filterFindings(
  all: readonly Finding[],
  query?: FindingsQuery
): readonly Finding[] {
  if (!query) return all;
  const dataset = query.dataset?.trim() || undefined;
  const ruleId = query.ruleId?.trim() || undefined;
  const severity = query.severity;
  const search = query.search?.trim().toLowerCase() ?? "";
  if (!dataset && !ruleId && !severity && search.length === 0) return all;
  return all.filter((finding) => {
    if (dataset !== undefined && finding.dataset !== dataset) return false;
    if (ruleId !== undefined && finding.ruleId !== ruleId) return false;
    if (severity !== undefined && finding.severity !== severity) return false;
    if (search.length > 0) {
      const haystack = [
        finding.ruleId,
        finding.severity,
        finding.dataset ?? "",
        finding.variable ?? "",
        finding.row === undefined ? "" : String(finding.row + 1),
        finding.message,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
}

function projectDataset(dataset: Dataset, indices: Int32Array): Dataset {
  const columns: Record<string, CellValue[]> = {};
  for (const variable of dataset.variables) {
    const source = dataset.columns[variable.name] ?? [];
    const projected: CellValue[] = new Array<CellValue>(indices.length);
    for (let i = 0; i < indices.length; i += 1) {
      projected[i] = source[indices[i]] ?? null;
    }
    columns[variable.name] = projected;
  }
  return {
    ...dataset,
    columns,
    rowCount: indices.length,
  };
}

function findingsToDataset(items: readonly Finding[]): Dataset {
  return {
    name: "FINDINGS",
    label: "Conformance Findings",
    layer: "sdtm",
    class: "Findings",
    keys: ["RULEID"],
    variables: FINDINGS_CSV_VARIABLES,
    columns: {
      RULEID: items.map((item) => item.ruleId),
      SEVERITY: items.map((item) => item.severity),
      LAYER: items.map((item) => item.layer),
      DATASET: items.map((item) => item.dataset ?? null),
      VARIABLE: items.map((item) => item.variable ?? null),
      ROW: items.map((item) => (item.row === undefined ? null : item.row + 1)),
      MESSAGE: items.map((item) => item.message),
      CITATION: items.map((item) => item.citation ?? null),
    },
    rowCount: items.length,
  };
}

function datasetKey(dataset: Dataset): string {
  return `${dataset.layer}:${dataset.name}`;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function stageCounts(
  run: PipelineRun,
  outputs: TlfOutputs,
  define: { sdtm: DefineDocument; adam: DefineDocument },
  nSubjects: number
): StageCounts {
  const layer = (name: Dataset["layer"]) =>
    run.datasets.filter((dataset) => dataset.layer === name);
  const records = (datasets: readonly Dataset[]) =>
    sum(datasets.map((dataset) => dataset.rowCount));
  const statuses = run.conformance.ruleResults;
  const docs = [define.sdtm, define.adam];
  return {
    collected: {
      records: records(layer("collected")),
      datasets: layer("collected").length,
      subjects: nSubjects,
    },
    sdtm: { records: records(layer("sdtm")), datasets: layer("sdtm").length },
    conformance: {
      checks: statuses.length,
      pass: statuses.filter((result) => result.status === "pass").length,
      warning: statuses.filter((result) => result.status === "warning").length,
      error: statuses.filter((result) => result.status === "error").length,
      findings: run.findings.length,
    },
    adam: { records: records(layer("adam")), datasets: layer("adam").length },
    define: {
      datasets: sum(docs.map((doc) => doc.itemGroups.length)),
      variables: sum(
        docs.map(
          (doc) =>
            doc.items.filter((item) => item.whereValue === undefined).length
        )
      ),
      codelists: new Set(
        docs.flatMap((doc) => doc.codeLists.map((list) => list.oid))
      ).size,
      methods: new Set(
        docs.flatMap((doc) => doc.methods.map((method) => method.oid))
      ).size,
    },
    tlf: {
      tables: outputs.tables.length,
      figures: outputs.figures.length,
      results: sum(
        outputs.reportingEvent.analyses.map(
          (analysis) => analysis.results.length
        )
      ),
    },
  };
}

function summarise(dataset: Dataset): DatasetSummary {
  return {
    key: datasetKey(dataset),
    name: dataset.name,
    label: dataset.label,
    layer: dataset.layer,
    datasetClass: dataset.subClass
      ? `${dataset.class} · ${dataset.subClass}`
      : dataset.class,
    ...(dataset.structure ? { structure: dataset.structure } : {}),
    keys: dataset.keys,
    rowCount: dataset.rowCount,
    variables: dataset.variables,
  };
}

async function zipOutputs(
  files: readonly { path: string; bytes: Uint8Array }[],
  readme: string
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const hashes = await Promise.all(files.map((file) => sha256Hex(file.bytes)));
  const manifest = {
    notice: SYNTHETIC_DATA_NOTICE,
    files: files.map((file, index) => ({
      path: file.path,
      bytes: file.bytes.length,
      sha256: hashes[index],
    })),
  };
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const date = new Date(PACKAGE_FIXED_TIMESTAMP);
  const options = { date, createFolders: false, binary: true } as const;
  zip.file("README.txt", encoder.encode(readme), options);
  zip.file(
    "MANIFEST.json",
    encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`),
    options
  );
  for (const file of files) zip.file(file.path, file.bytes, options);
  return zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
    platform: "DOS",
  });
}

/**
 * Checks a handed-off USDM document against the USDM v4.0.0 schema, then
 * narrows it to what the pipeline can run.
 */
async function prepare(
  study: unknown,
  selection?: UsdmStudySelection
): Promise<PreparedStudy> {
  const issues = await validateUsdmV4Document(study);
  if (issues.length > 0) {
    return {
      ok: false,
      problem: "schema",
      issues: issues.slice(0, SCHEMA_ISSUE_SAMPLE_SIZE),
      total: issues.length,
    };
  }
  try {
    const { definition, report } = prepareStudyHandoff(study, selection);
    return {
      ok: true,
      report,
      design: toScheduleDesign(definition),
      counts: toDefinitionCounts(definition),
      allocationSiteIds: describeAllocationSeam(definition).siteIds,
    };
  } catch (error) {
    if (!(error instanceof StudyDefinitionError)) throw error;
    return {
      ok: false,
      problem: "definition",
      issues: [error.message],
      total: 1,
    };
  }
}

/**
 * Where the gate caught an injected scenario: the findings on the changed
 * subject from the rules the scenario declares, and the declared rules that
 * raised nothing there.
 */
function injectedIssue(result: PipelineRun, id: ScenarioId): InjectedIssue {
  const scenario = MESSY_DATA_SCENARIOS.find((item) => item.id === id);
  if (!scenario) throw new RangeError(`There is no scenario ${id}.`);
  const subject =
    result.manifest.scenarios?.find((item) => item.id === id)?.subject ?? null;
  const declared = new Set(scenario.expected.findings);
  const caught =
    subject === null
      ? []
      : result.findings.filter((finding) => {
          if (!declared.has(finding.ruleId) || finding.row === undefined) {
            return false;
          }
          const data = result.datasets.find(
            (item) =>
              item.layer === finding.layer && item.name === finding.dataset
          );
          return data?.columns.USUBJID?.[finding.row] === subject;
        });
  const raised = new Set(caught.map((finding) => finding.ruleId));
  return {
    scenario,
    subject,
    caught,
    missed: scenario.expected.findings.filter((rule) => !raised.has(rule)),
  };
}

/** Creates a session that holds at most one run. */
export function createStudyDataSession() {
  let active: ActiveRun | null = null;
  let lastRunId = 0;

  const current = (runId: number): ActiveRun => {
    if (!active || active.runId !== runId) {
      throw new Error(
        "That run has been replaced by a newer one. Run the pipeline again."
      );
    }
    return active;
  };

  const run = (
    seed: number,
    nSubjects: number,
    study: unknown,
    selection: UsdmStudySelection | undefined,
    scenario: ScenarioId | undefined,
    allocation: AllocationRequest | undefined
  ): RunSummary =>
    runDefinition(
      study === undefined
        ? DEMO_301_STUDY
        : prepareStudyHandoff(study, selection).definition,
      seed,
      nSubjects,
      scenario,
      study === undefined,
      allocation
    );

  const runDefinition = (
    definition: StudyDefinition,
    seed: number,
    nSubjects: number,
    scenario: ScenarioId | undefined,
    defaultStudy: boolean,
    allocation: AllocationRequest | undefined
  ): RunSummary => {
    const started = performance.now();
    if (
      scenario !== undefined &&
      !MESSY_DATA_SCENARIOS.some((item) => item.id === scenario)
    ) {
      throw new RangeError(`There is no scenario ${scenario}.`);
    }
    // A plan that doesn't match the study in full refuses the run: the
    // page never falls back to the keyed allocation behind a chosen plan.
    const proposal = allocation
      ? proposeAllocationOptIn(definition, allocation.plan, allocation.sites)
      : undefined;
    if (proposal && !proposal.optIn) {
      throw new RangeError(
        `Plan "${allocation!.plan.name}" can't allocate this study. ${proposal.problems.join(" ")}`
      );
    }
    const result = runPipeline(definition, {
      seed,
      nSubjects,
      ...(scenario === undefined ? {} : { scenarios: [scenario] }),
      ...(proposal?.optIn ? { allocation: proposal.optIn } : {}),
    });
    const outputs = buildTlfOutputs(definition, result);
    const define = {
      sdtm: buildDefine(result, {
        layer: "sdtm",
        createdAt: PACKAGE_FIXED_TIMESTAMP,
      }),
      adam: buildDefine(result, {
        layer: "adam",
        createdAt: PACKAGE_FIXED_TIMESTAMP,
      }),
    };
    const guides = buildReviewerGuides(result, outputs.reportingEvent);
    lastRunId += 1;
    active = {
      runId: lastRunId,
      inputs: {
        definition,
        seed,
        nSubjects,
        scenario,
        defaultStudy,
        allocation,
      },
      run: result,
      outputs,
      lineage: createLineageIndex(definition, result, outputs),
      byKey: new Map(
        result.datasets.map((dataset) => [datasetKey(dataset), dataset])
      ),
      rowIndexCache: new Map(),
    };
    return {
      runId: lastRunId,
      seed,
      nSubjects,
      elapsedMs: Math.round(performance.now() - started),
      counts: stageCounts(result, outputs, define, nSubjects),
      design: definition.design,
      datasets: result.datasets.map(summarise),
      conformance: result.conformance,
      findings: {
        total: result.findings.length,
        items: result.findings.slice(0, FINDING_SAMPLE_SIZE),
      },
      ...(scenario === undefined
        ? {}
        : { injected: injectedIssue(result, scenario) }),
      coreView: recordedCoreView({
        defaultStudy,
        seed,
        nSubjects,
        scenario,
        defaults: { seed: DEFAULT_SEED, nSubjects: DEFAULT_SUBJECT_COUNT },
      }),
      define,
      tables: outputs.tables,
      figures: outputs.figures,
      guides: {
        csdrg: renderReviewerGuideHtml(guides.csdrg),
        adrg: renderReviewerGuideHtml(guides.adrg),
      },
      ...(allocation && result.manifest.allocation
        ? {
            allocation: {
              planName: allocation.plan.name,
              planDigest: result.manifest.allocation.planDigest,
              assigned: result.manifest.allocation.assigned,
              capExhausted: result.manifest.allocation.capExhausted,
              screenFailures: result.manifest.allocation.screenFailures,
            },
          }
        : {}),
    };
  };

  const rows = (
    runId: number,
    key: string,
    offset: number,
    limit: number,
    query?: DatasetQuery
  ): RowWindow => {
    const activeRun = current(runId);
    const dataset = activeRun.byKey.get(key);
    if (!dataset) throw new RangeError(`The run has no dataset ${key}.`);
    const indices = resolveRowIndices(activeRun, key, dataset, query);
    const totalRows = indices ? indices.length : dataset.rowCount;
    const start = Math.max(0, Math.floor(offset));
    const end = Math.min(
      totalRows,
      start + clamp(Math.floor(limit), 0, MAX_ROW_WINDOW)
    );
    const columns = dataset.variables.map(
      (variable) => dataset.columns[variable.name] ?? []
    );
    const window: CellValue[][] = [];
    const sourceRows: number[] = [];
    for (let position = start; position < end; position += 1) {
      const sourceRow = indices ? indices[position] : position;
      sourceRows.push(sourceRow);
      window.push(columns.map((column) => column[sourceRow] ?? null));
    }
    return { key, offset: start, rows: window, totalRows, sourceRows };
  };

  const findings = (
    runId: number,
    offset: number,
    limit: number,
    query?: FindingsQuery
  ): FindingsWindow => {
    const all = current(runId).run.findings;
    const matched = filterFindings(all, query);
    const start = Math.max(0, Math.floor(offset));
    const end = Math.min(
      matched.length,
      start + clamp(Math.floor(limit), 0, MAX_ROW_WINDOW)
    );
    return {
      offset: start,
      total: all.length,
      totalMatching: matched.length,
      items: matched.slice(start, end),
    };
  };

  const csvExport = (
    request: Extract<StudyDataRequest, { type: "csvExport" }>
  ): CsvExportResult => {
    const activeRun = current(request.runId);
    const studyId = activeRun.run.manifest.studyId.toLowerCase();
    const encoder = new TextEncoder();
    if (request.target === "dataset") {
      const dataset = activeRun.byKey.get(request.key);
      if (!dataset) {
        throw new RangeError(`The run has no dataset ${request.key}.`);
      }
      const indices =
        request.scope === "filtered"
          ? resolveRowIndices(activeRun, request.key, dataset, request.query)
          : null;
      const targetDataset = indices
        ? projectDataset(dataset, indices)
        : dataset;
      const csv = writeCsv(targetDataset);
      const suffix = indices ? "-filtered" : "";
      return {
        fileName: `${studyId}-${dataset.layer}-${dataset.name.toLowerCase()}${suffix}.csv`,
        bytes: encoder.encode(csv),
        rowCount: targetDataset.rowCount,
      };
    }
    const all = activeRun.run.findings;
    const items =
      request.scope === "filtered" ? filterFindings(all, request.query) : all;
    const isFiltered =
      request.scope === "filtered" &&
      Boolean(
        request.query?.dataset?.trim() ||
        request.query?.ruleId?.trim() ||
        request.query?.severity ||
        request.query?.search?.trim()
      );
    const csv = writeCsv(findingsToDataset(items));
    return {
      fileName: `${studyId}-conformance-findings${isFiltered ? "-filtered" : ""}.csv`,
      bytes: encoder.encode(csv),
      rowCount: items.length,
    };
  };

  const packageFile = async (
    runId: number,
    kind: "submission" | "outputs"
  ): Promise<PackageFileResult> => {
    const { run: result } = current(runId);
    const { studyId, seed, nSubjects } = result.manifest;
    const base = `${studyId.toLowerCase()}-seed-${seed}-n-${nSubjects}`;
    if (kind === "submission") {
      const pkg = await buildStudyDataPackage(result, {
        generatedAt: new Date().toISOString(),
        reportingEvent: current(runId).outputs.reportingEvent,
      });
      return {
        fileName: `${base}-datasets.zip`,
        bytes: await zipStudyDataPackage(pkg),
        fileCount: pkg.files.length,
      };
    }
    const files = writeTlfFiles(current(runId).outputs);
    const readme = [
      `Tables and figures for ${studyId}`,
      "",
      SYNTHETIC_DATA_NOTICE,
      "",
      `Seed ${seed}, ${nSubjects} subjects. The same study, seed and subject count give the same files, byte for byte.`,
      "",
      "Each table is written as accessible HTML and as RTF, and the Kaplan-Meier figure as SVG and as HTML with its data tables.",
      `ars-reporting-event.json holds every analysis result as an ${standardCitation("ARS")} reporting event, and ars-result-lineage.json the ADaM rows each result was computed from.`,
      "MANIFEST.json lists the SHA-256 of every other file.",
      "",
    ].join("\r\n");
    return {
      fileName: `${base}-tables-figures.zip`,
      bytes: await zipOutputs(files, readme),
      fileCount: files.length + 2,
    };
  };

  /**
   * Reruns the current run with an edited design and compares the two runs
   * (#3160). The study, seed, subject count and scenario stay the same, so an
   * unchanged design gives the same run and an empty diff.
   */
  const rerun = (design: StudyDesignDefinition): RerunResult => {
    const previous = active;
    if (!previous) {
      throw new Error("There is no run to rerun. Run the pipeline first.");
    }
    const { definition, seed, nSubjects, scenario, defaultStudy, allocation } =
      previous.inputs;
    const unchanged =
      JSON.stringify(design) === JSON.stringify(definition.design);
    const summary = runDefinition(
      { ...definition, design },
      seed,
      nSubjects,
      scenario,
      defaultStudy && unchanged,
      allocation
    );
    const next = current(summary.runId);
    return {
      summary,
      diff: diffRuns(
        {
          findings: previous.run.findings,
          datasets: previous.run.datasets,
          tables: previous.outputs.tables,
        },
        {
          findings: next.run.findings,
          datasets: next.run.datasets,
          tables: next.outputs.tables,
        }
      ),
    };
  };

  /** Answers one request; throws on a bad or stale request. */
  const handle = async (request: StudyDataRequest): Promise<unknown> => {
    switch (request.type) {
      case "prepare":
        return prepare(request.study, request.selection);
      case "run":
        return run(
          request.seed,
          request.nSubjects,
          request.study,
          request.selection,
          request.scenario,
          request.allocation
        );
      case "rerun":
        return rerun(request.design);
      case "rows":
        return rows(
          request.runId,
          request.key,
          request.offset,
          request.limit,
          request.query
        );
      case "findings":
        return findings(
          request.runId,
          request.offset,
          request.limit,
          request.query
        );
      case "csvExport":
        return csvExport(request);
      case "trace":
        return current(request.runId).lineage.trace(request.origin, {
          limit: request.limit,
        });
      case "package":
        return packageFile(request.runId, request.kind);
    }
  };

  return { handle };
}
