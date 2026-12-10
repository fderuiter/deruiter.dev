"use client";

import { useMemo } from "react";
import { StudyRepositoryBar } from "@/components/clinical/StudyRepositoryBar";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { useStudyRepository } from "@/components/clinical/useStudyRepository";
import {
  isDefaultPlatformStudy,
  resolvePlatformStudy,
  toPlatformStudyInput,
  type PlatformStudyInput,
} from "./study-context";

/** Active study state consumed by Clinical Data Platform client workbenches. */
interface PlatformActiveStudyState {
  /** Worker-safe study payload, or `null` when running the default DEMO-301 R1 fast path. */
  readonly studyInput: PlatformStudyInput | null;
  /** True when running default DEMO-301 R1 (either selected or after fallback). */
  readonly isDefault: boolean;
  /** Stable cache key for React effects (`"default:DEMO-301:R1"` on the fast path). */
  readonly studyKey: string;
  /** Accessible inline notice when the active workspace draft is invalid and falls back to DEMO-301. */
  readonly fallbackNotice: string | null;
}

/**
 * Subscribes a Clinical Data Platform workbench to `useStudyRepository`.
 * Keeps default `DEMO-301` revision `R1` on a zero-cost fast path without
 * running USDM validation or worker recomputation.
 */
export function usePlatformActiveStudy(
  repository?: StudyRepositoryClient
): PlatformActiveStudyState {
  const { snapshot } = useStudyRepository(repository);
  const rawInput = useMemo(
    () => toPlatformStudyInput(snapshot.activeRecord),
    [snapshot.activeRecord]
  );

  return useMemo(() => {
    if (isDefaultPlatformStudy(rawInput) || !rawInput) {
      return {
        studyInput: null,
        isDefault: true,
        studyKey: "default:DEMO-301:R1",
        fallbackNotice: null,
      };
    }
    const resolved = resolvePlatformStudy(rawInput);
    if (resolved.isDefault || resolved.fallbackNotice !== null) {
      return {
        studyInput: null,
        isDefault: true,
        studyKey: "default:DEMO-301:R1",
        fallbackNotice: resolved.fallbackNotice,
      };
    }
    return {
      studyInput: rawInput,
      isDefault: false,
      studyKey: resolved.cacheKey,
      fallbackNotice: null,
    };
  }, [rawInput]);
}

/**
 * Shared study selector strip for Clinical Data Platform workbenches, with an
 * accessible inline fallback notice when an active draft is invalid.
 */
export function PlatformStudyBar({
  fallbackNotice,
  repository,
}: {
  readonly fallbackNotice: string | null;
  readonly repository?: StudyRepositoryClient;
}) {
  return (
    <div className="mb-6 min-w-0 space-y-3">
      <StudyRepositoryBar
        compact
        allowCreateBlank={false}
        repository={repository}
      />
      {fallbackNotice !== null ? (
        <p
          role="alert"
          className="border-l-2 border-amber-500 bg-amber-500/10 px-3 py-2 text-sm text-amber-200"
        >
          {fallbackNotice}
        </p>
      ) : null}
    </div>
  );
}
