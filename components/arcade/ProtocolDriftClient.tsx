"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { DesktopOnlyGate } from "@/components/arcade/DesktopOnlyGate";
import {
  CabinetTouchContext,
  useCabinetAutoPause,
  useTouchDevice,
} from "@/components/arcade/mobile";
import {
  CabinetPauseProvider,
  createPauseController,
} from "@/components/arcade/pause";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { useStudyRepository } from "@/components/clinical/useStudyRepository";
import { ProtocolDriftWorkspaceBar } from "@/components/protocol-drift/ProtocolDriftWorkspaceBar";
import {
  adaptUsdmScheduleToProtocolDrift,
  validateUsdmForProtocolDrift,
  type ProtocolDriftScheduleSource,
} from "@/lib/protocol-drift";
import { DEMO_301_USDM } from "@/lib/study-data/presets";
import {
  getClinicalGlossaryEntry,
  type ClinicalGlossaryId,
} from "@/lib/clinical-glossary";
import {
  PIPELINE_SIMULATOR_NAME,
  PIPELINE_SIMULATOR_PATH,
} from "@/lib/clinical-tools/pipeline-simulator";

const SIMULATOR_GLOSSARY_IDS: readonly ClinicalGlossaryId[] = [
  "sdtm",
  "adam",
  "database-lock",
  "protocol-amendment",
  "crf",
];

const SIMULATOR_GLOSSARY_ENTRIES = SIMULATOR_GLOSSARY_IDS.map((id) =>
  getClinicalGlossaryEntry(id)
);

// React Flow and the engine adapter load dynamically on the client so SSR and
// unrelated routes never pay for them.
const ProtocolDriftLoader = () =>
  import("@/components/protocol-drift/ProtocolDriftGame").then(
    (mod) => mod.ProtocolDriftGame
  );

const DynamicProtocolDrift = dynamic(ProtocolDriftLoader, {
  ssr: false,
  loading: () => (
    <div className="flex min-h-[380px] items-center justify-center p-8 font-mono text-xs text-zinc-300">
      Opening the workbench…
    </div>
  ),
});

interface ProtocolDriftClientProps {
  /** The clinical journey strip, rendered below the page heading (#3195). */
  readonly journey?: React.ReactNode;
  /** When true, mounts the workspace schedule bar and feeds the active USDM schedule into the engine. */
  readonly enableWorkspaceSchedule?: boolean;
  /** Optional study repository client override for tests. */
  readonly repository?: StudyRepositoryClient;
}

export const ProtocolDriftClient: React.FC<ProtocolDriftClientProps> = ({
  journey,
  enableWorkspaceSchedule = false,
  repository,
}) => {
  const isTouch = useTouchDevice();
  const [pauseController] = useState(() =>
    createPauseController({ gameId: "protocol-drift", view: "desktop" })
  );
  const [source, setSource] =
    useState<ProtocolDriftScheduleSource>("workspace");
  const { snapshot } = useStudyRepository(repository);

  const activeSchedule = useMemo(() => {
    if (!enableWorkspaceSchedule) return undefined;
    if (source === "pd-101") {
      return adaptUsdmScheduleToProtocolDrift(null, { source: "pd-101" });
    }
    const activeRecord = snapshot.activeRecord;
    const activeUsdm = activeRecord?.workspace.usdm ?? DEMO_301_USDM;
    if (activeRecord && !validateUsdmForProtocolDrift(activeUsdm).valid) {
      return adaptUsdmScheduleToProtocolDrift(null, { source: "pd-101" });
    }
    return adaptUsdmScheduleToProtocolDrift(activeUsdm, {
      source: "workspace",
    });
  }, [enableWorkspaceSchedule, snapshot.activeRecord, source]);
  // A hidden tab, pagehide or (on touch) a window blur pauses a running clock.
  useCabinetAutoPause(pauseController.pause, {
    pauseOnBlur: isTouch,
    pauseOnRotate: false,
    onSuspend: pauseController.suspend,
  });

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[#0d0e11] px-4 pb-24 text-zinc-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1600px]">
        <div className="mb-6 flex flex-wrap items-center gap-3 border-b border-zinc-800 pb-4 sm:gap-4">
          <Breadcrumbs path={PIPELINE_SIMULATOR_PATH} />
        </div>

        <div className="mb-8 min-w-0">
          <h1 className="font-mono text-3xl font-extrabold tracking-[-0.035em] break-words text-zinc-100 sm:text-4xl">
            {PIPELINE_SIMULATOR_NAME}:{" "}
            <span className="text-amber-400">
              Design the trial. Debug reality.
            </span>
          </h1>
          <p className="mt-2 max-w-3xl font-mono text-xs leading-relaxed text-zinc-300 sm:text-sm">
            You build the path from site data to the analysis, then see what
            breaks when the protocol changes. What happens to collected data
            when a study&apos;s rules change partway through? A dataset that
            passes the locks, with every gap explained.
          </p>
          <p className="mt-2 max-w-3xl font-mono text-xs text-zinc-400">
            Every study, site and person here is fictional; nothing is clinical
            or regulatory advice.
          </p>
          <details className="mt-3 max-w-3xl rounded-md border border-zinc-800 bg-[#13151a] px-3 py-2 font-mono text-xs text-zinc-300">
            <summary className="cursor-pointer select-none font-semibold text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400">
              Terms used here
            </summary>
            <dl className="mt-2.5 space-y-2 border-t border-zinc-800 pt-2.5">
              {SIMULATOR_GLOSSARY_ENTRIES.map((entry) => (
                <div key={entry.id} className="min-w-0">
                  <dt className="font-semibold text-amber-400">{entry.term}</dt>
                  <dd className="mt-0.5 text-zinc-300">{entry.definition}</dd>
                </div>
              ))}
            </dl>
          </details>
        </div>

        {journey || enableWorkspaceSchedule ? (
          <div className="mb-8 min-w-0 space-y-4">
            {journey}
            {enableWorkspaceSchedule ? (
              <ProtocolDriftWorkspaceBar
                repository={repository}
                source={source}
                onSourceChange={setSource}
              />
            ) : null}
          </div>
        ) : null}

        <DesktopOnlyGate gameId="protocol-drift">
          <div
            className={
              isTouch
                ? "flex h-[calc(100dvh-2rem)] min-h-[560px] flex-col border border-zinc-800 bg-[#13151a]"
                : "border border-zinc-800 bg-[#13151a] p-1.5 sm:p-4"
            }
          >
            <CabinetTouchContext.Provider value={isTouch}>
              <CabinetPauseProvider controller={pauseController}>
                <DynamicProtocolDrift schedule={activeSchedule} />
              </CabinetPauseProvider>
            </CabinetTouchContext.Provider>
          </div>
        </DesktopOnlyGate>
      </div>
    </div>
  );
};
