import React from "react";
import { PageLayout } from "@/components/PageLayout";

/**
 * Placeholder for `ArchetypeSimulatorClient`. It uses the same `PageLayout`
 * and the same header rows, so the card is already below the navbar and
 * nothing moves when the client replaces it. Without them the page scored a
 * layout shift of 0.33.
 */
export function ArchetypeSimulatorSkeleton() {
  return (
    <PageLayout
      variant="standard"
      className="bg-[#0d0e11] text-foreground relative flex flex-col items-center justify-start"
    >
      <div
        role="region"
        aria-label="Incident simulator workspace skeleton"
        className="w-full max-w-2xl mx-auto min-w-0 motion-safe:animate-pulse"
      >
        <div className="w-full flex items-center justify-between gap-4 mb-6 border-b border-zinc-800 pb-4 flex-wrap">
          <div className="h-6 w-40 bg-zinc-800/60 rounded-md" />
          <div className="h-5 w-36 bg-zinc-800/60 rounded-full" />
        </div>
        <div className="flex items-center justify-end w-full mb-8">
          <div className="h-9 w-40 bg-zinc-800/60 rounded-lg" />
        </div>
        <div className="w-full bg-[#13151a] border border-white/[0.08] rounded-2xl p-5 sm:p-10 flex flex-col gap-4">
          <div className="h-4 w-32 bg-zinc-800 rounded-md" />
          <div className="h-8 w-3/4 bg-zinc-800 rounded-lg" />
          <div className="h-4 w-5/6 bg-zinc-800/60 rounded-md mb-4" />
          <div className="h-24 w-full bg-[#0d0e11] border border-zinc-800 rounded-xl" />
          <div className="h-24 w-full bg-[#0d0e11] border border-zinc-800 rounded-xl" />
        </div>
      </div>
    </PageLayout>
  );
}
