"use client";

import { useState } from "react";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { RandomizationWorkspace } from "@/components/randomization/RandomizationWorkspace";
import {
  StudyDesignPanel,
  StudyStudioShell,
  type StudyApplyFn,
} from "./StudyDesignPanel";

export type { StudyApplyFn };

/**
 * The design view of Clinical Study Studio (#3401, ADR 0074): arms as rows,
 * epochs as columns and the study elements in each cell. Every arm, epoch
 * and cell is a button; the inspector beside the grid holds the edits for
 * what is selected, so the grid works from the keyboard alone. Every edit
 * goes through the shared browser study repository and can be undone.
 */
export function StudyDesignGrid({
  repository,
}: {
  readonly repository?: StudyRepositoryClient;
} = {}) {
  const [metadataFocusTick, setMetadataFocusTick] = useState(0);

  return (
    <StudyStudioShell repository={repository}>
      {({ studyId, workspace, apply, resetKey }) => (
        <>
          <StudyDesignPanel
            key={`${studyId}:${resetKey}:${metadataFocusTick}`}
            workspace={workspace}
            apply={apply}
          />
          <RandomizationWorkspace
            workspace={workspace}
            apply={apply}
            onEditMetadata={() => {
              setMetadataFocusTick((n) => n + 1);
              requestAnimationFrame(() => {
                document.getElementById("study-metadata-protocol-id")?.focus();
              });
            }}
          />
        </>
      )}
    </StudyStudioShell>
  );
}
