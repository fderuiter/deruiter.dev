/**
 * Worker-safe helpers for resolving the active workspace study into a
 * deterministic Clinical Data Platform portfolio warehouse.
 *
 * This module has no React, DOM, or Worker-constructor imports so Web Workers
 * can import it directly without violating the chunk cycle guard (#853).
 */
import type { UsdmStudySelection } from "@/lib/clinical-standards";
import {
  DEFAULT_PORTFOLIO_SEED,
  buildWarehouse,
  generatePortfolio,
  type Warehouse,
} from "@/lib/clinical-platform";
import {
  StudyDefinitionError,
  prepareStudyHandoff,
} from "@/lib/study-data/handoff";
import type { StudyDefinition } from "@/lib/study-data/types";
import type { StudyRepositoryRecord } from "@/lib/study-workspace";

/** Serialisable active study payload passed from a platform page to its worker. */
export interface PlatformStudyInput {
  readonly studyId: string;
  readonly protocolCode: string;
  readonly revisionId: string;
  readonly revisionSha256: string;
  readonly usdm: unknown;
  readonly selection?: UsdmStudySelection;
}

/** Resolved active study parameters for deterministic platform generation. */
interface ResolvedPlatformStudy {
  readonly isDefault: boolean;
  readonly cacheKey: string;
  readonly seed: number;
  readonly studyDefinition: StudyDefinition | undefined;
  readonly fallbackNotice: string | null;
}

const DEFAULT_CACHE_KEY = "default:DEMO-301:R1";

/** Returns true when the input represents the default DEMO-301 revision R1 fast path. */
export function isDefaultPlatformStudy(
  input: PlatformStudyInput | null | undefined
): boolean {
  if (!input) return true;
  return input.studyId === "DEMO-301" && input.revisionId === "R1";
}

/** Converts a browser study repository record into a worker-safe study payload. */
export function toPlatformStudyInput(
  record: StudyRepositoryRecord | null
): PlatformStudyInput | null {
  if (!record) return null;
  return {
    studyId: record.studyId,
    protocolCode: record.protocolCode,
    revisionId: record.workspace.revision.id,
    revisionSha256: record.workspace.revision.sha256,
    usdm: record.workspace.usdm,
    ...(record.workspace.selection
      ? { selection: record.workspace.selection }
      : {}),
  };
}

/**
 * Derives a deterministic 32-bit unsigned integer seed from
 * `(studyId, revisionSha256, baseSeed)` using FNV-1a so repeated views of the
 * same study revision produce identical synthetic portfolio outputs.
 */
function derivePlatformStudySeed(
  studyId: string,
  revisionSha256: string,
  baseSeed: number = DEFAULT_PORTFOLIO_SEED
): number {
  const material = `${studyId}|${revisionSha256}|${baseSeed}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < material.length; i += 1) {
    hash ^= material.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Validates and prepares an active workspace study for the Clinical Data
 * Platform. Returns the default DEMO-301 fast path when the input is absent,
 * matches DEMO-301 R1, or fails USDM validation (with an explanatory notice).
 */
export function resolvePlatformStudy(
  input: PlatformStudyInput | null | undefined,
  baseSeed: number = DEFAULT_PORTFOLIO_SEED
): ResolvedPlatformStudy {
  if (isDefaultPlatformStudy(input) || !input) {
    return {
      isDefault: true,
      cacheKey: DEFAULT_CACHE_KEY,
      seed: baseSeed,
      studyDefinition: undefined,
      fallbackNotice: null,
    };
  }

  if (
    !input.usdm ||
    typeof input.usdm !== "object" ||
    Array.isArray(input.usdm)
  ) {
    return {
      isDefault: true,
      cacheKey: DEFAULT_CACHE_KEY,
      seed: baseSeed,
      studyDefinition: undefined,
      fallbackNotice: `Study ${input.protocolCode} (${input.revisionId}) is missing a valid USDM JSON document, so the platform falls back to DEMO-301.`,
    };
  }
  const doc = input.usdm as Record<string, unknown>;
  const studyObj = doc.study;
  const versions =
    studyObj && typeof studyObj === "object" && !Array.isArray(studyObj)
      ? (studyObj as Record<string, unknown>).versions
      : null;
  if (!Array.isArray(versions) || versions.length === 0) {
    return {
      isDefault: true,
      cacheKey: DEFAULT_CACHE_KEY,
      seed: baseSeed,
      studyDefinition: undefined,
      fallbackNotice: `Study ${input.protocolCode} (${input.revisionId}) is missing USDM study versions, so the platform falls back to DEMO-301.`,
    };
  }

  try {
    const { definition } = prepareStudyHandoff(input.usdm, input.selection);
    const seed = derivePlatformStudySeed(
      definition.studyId,
      input.revisionSha256,
      baseSeed
    );
    return {
      isDefault: false,
      cacheKey: `${definition.studyId}:${input.revisionSha256}:${seed}`,
      seed,
      studyDefinition: definition,
      fallbackNotice: null,
    };
  } catch (error) {
    const detail =
      error instanceof StudyDefinitionError
        ? error.message
        : error instanceof Error
          ? error.message
          : String(error);
    return {
      isDefault: true,
      cacheKey: DEFAULT_CACHE_KEY,
      seed: baseSeed,
      studyDefinition: undefined,
      fallbackNotice: `Study ${input.protocolCode} (${input.revisionId}) cannot be prepared for the Clinical Data Platform (${detail}), so the platform falls back to DEMO-301.`,
    };
  }
}

/** Single-entry cache for a worker session's active portfolio warehouse. */
export interface PlatformWarehouseCache {
  key: string | null;
  warehouse: Warehouse | null;
}

/** Returns the cached warehouse for `input`, rebuilding only when the study key changes. */
export function getOrBuildPlatformWarehouse(
  cache: PlatformWarehouseCache,
  input: PlatformStudyInput | null | undefined,
  baseSeed: number = DEFAULT_PORTFOLIO_SEED
): { readonly warehouse: Warehouse; readonly resolved: ResolvedPlatformStudy } {
  const resolved = resolvePlatformStudy(input, baseSeed);
  if (cache.warehouse !== null && cache.key === resolved.cacheKey) {
    return { warehouse: cache.warehouse, resolved };
  }
  const warehouse = buildWarehouse(
    generatePortfolio({
      seed: resolved.seed,
      ...(resolved.studyDefinition
        ? { studyDefinition: resolved.studyDefinition }
        : {}),
    })
  );
  cache.key = resolved.cacheKey;
  cache.warehouse = warehouse;
  return { warehouse, resolved };
}
