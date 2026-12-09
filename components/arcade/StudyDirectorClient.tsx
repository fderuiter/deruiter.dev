"use client";

import React from "react";
import { IntentLink } from "@/components/ui/IntentLink";
import { IconArrowLeft, IconClipboardCheck } from "@tabler/icons-react";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { PlayCabinet } from "@/components/arcade/PlayCabinet";
import { defineGameViews } from "@/components/arcade/views";
import { requestStudyDirectorAutoPause } from "@/components/study-director-world/auto-pause";
import { StudyDirectorCabinetSession } from "@/components/study-director/StudyDirectorSession";
import { NextPrevNav } from "@/components/ui/NextPrevNav";
import { getArcadeNeighbors } from "@/lib/arcade";
import {
  STUDY_DIRECTOR_CONTROLS,
  STUDY_DIRECTOR_TUTORIAL,
} from "@/lib/study-director";

/** The game opens in the walkable office; the classic desk is one click away. */
const StudyDirectorLoader = () =>
  import("@/components/study-director/StudyDirectorGame").then((mod) => {
    const { StudyDirectorGame } = mod;
    const OfficeFirstStudyDirector: React.FC = () => (
      <StudyDirectorGame officeFirst />
    );
    return OfficeFirstStudyDirector;
  });

/**
 * The cabinet's three views (ADR 0062). One session holds the study above them
 * so live view swaps preserve the run.
 */
const STUDY_DIRECTOR_VIEWS = defineGameViews({
  session: StudyDirectorCabinetSession,
  desktop: () =>
    import("@/components/study-director/views/DesktopView").then((mod) => ({
      default: mod.DesktopView,
    })),
  tablet: () =>
    import("@/components/study-director/views/TabletView").then((mod) => ({
      default: mod.TabletView,
    })),
  phone: () =>
    import("@/components/study-director/views/PhoneView").then((mod) => ({
      default: mod.PhoneView,
    })),
});

export const StudyDirectorClient: React.FC = () => {
  return (
    <div className="min-h-dvh overflow-x-hidden bg-[#0d0e11] px-4 pb-24 text-zinc-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-center gap-3 border-b border-zinc-800 pb-4 sm:gap-4">
          <IntentLink
            href="/arcade"
            className="inline-flex min-h-[48px] items-center gap-1.5 font-mono text-xs text-zinc-300 hover:text-amber-400"
          >
            <IconArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Arcade Hub</span>
          </IntentLink>
          <Breadcrumbs path="/arcade/study-director" />
        </div>

        <div className="mb-8 min-w-0">
          <h1 className="font-mono text-3xl font-extrabold tracking-[-0.035em] break-words text-zinc-100 sm:text-4xl">
            Study Director:{" "}
            <span className="text-amber-400">Everything Is Fine</span>
          </h1>
          <p className="mt-2 max-w-3xl font-mono text-xs text-zinc-300 sm:text-sm">
            Walk the floor of a contract research organization and shepherd one
            clinical study from kickoff to closeout. Talk to a team that is not
            always fine, drive out to the sites, and watch the office show what
            the dashboard will not. Every study, site and person here is
            fictional; nothing is clinical or regulatory advice.
          </p>
        </div>

        <div className="border border-zinc-800 bg-[#13151a] p-1.5 sm:p-4">
          <PlayCabinet
            gameId="study-director"
            title="Study Director: Everything Is Fine"
            subtitle="Study 24-081 · Clinical Study Management"
            icon={
              <IconClipboardCheck
                className="h-8 w-8 text-amber-400"
                aria-hidden="true"
              />
            }
            instructions="Walk the office, talk to your team, work the query queue at the EDC, and drive out to the sites behind the green dashboard. Every action costs minutes and energy, and skipped documentation comes back at inspection. Prefer the dashboard? The classic desk is one button away."
            controls={[...STUDY_DIRECTOR_CONTROLS]}
            importComponent={StudyDirectorLoader}
            fullscreenKey={false}
            mobileOrientation="portrait"
            mobileLayout="fit"
            onAutoPause={requestStudyDirectorAutoPause}
            tutorial={STUDY_DIRECTOR_TUTORIAL}
            views={STUDY_DIRECTOR_VIEWS}
          />
        </div>
        <NextPrevNav
          {...getArcadeNeighbors("/arcade/study-director")}
          backToHub={{ title: "All Arcade Games", href: "/arcade" }}
        />
      </div>
    </div>
  );
};
