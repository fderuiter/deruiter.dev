"use client";

import { useState } from "react";
import { useAnnouncer } from "@/components/providers/A11yProvider";
import { toOpenLineageEvents } from "@/lib/clinical-platform/lineage";
import type { PlatformLineage } from "@/lib/clinical-platform/types";
import { downloadFile } from "@/lib/download";

/**
 * Downloads the full column lineage as OpenLineage run events (#3212). The
 * page first loads a sample of the graph, so the click loads the whole one.
 */
export function OpenLineageDownload({
  loadGraph,
  dataCut,
}: {
  /** Resolves with the full lineage graph for the active study. */
  readonly loadGraph: () => Promise<PlatformLineage>;
  /** ISO 8601 date of the data cut, which dates every event. */
  readonly dataCut: string;
}) {
  const { announce } = useAnnouncer();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const handleDownload = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const events = toOpenLineageEvents(
        await loadGraph(),
        `${dataCut}T00:00:00Z`
      );
      downloadFile(
        `${JSON.stringify(events, null, 2)}\n`,
        "openlineage-run-events.json",
        { mimeType: "application/json" }
      );
      announce(`Downloaded ${events.length} OpenLineage run events.`, "polite");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 min-w-0">
      <button
        type="button"
        onClick={() => void handleDownload()}
        disabled={busy}
        className="min-h-12 rounded border border-white/[0.12] bg-[#0d0e11] px-4 py-2 text-sm font-medium text-amber-300 hover:border-amber-400/50 focus-visible:outline-2 focus-visible:outline-amber-400 active:scale-[0.98] disabled:cursor-wait disabled:opacity-60"
      >
        {busy ? "Preparing lineage…" : "Download OpenLineage events (JSON)"}
      </button>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-amber-200">
          The lineage file could not be built. Select the button to try again.
        </p>
      )}
    </div>
  );
}
