"use client";

import React, { useRef } from "react";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { useProtocolDriftStore } from "../store";

const BUTTON =
  "inline-flex min-h-9 items-center gap-1 border px-2.5 font-mono text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]";
const NEUTRAL = `${BUTTON} border-zinc-700 text-zinc-200 hover:border-amber-500 hover:text-amber-400`;

/**
 * Export and Import of the JSON save: in the header on touch, in the footer
 * on desktop (#2274).
 */
export function SaveButtons({ compact = false }: { compact?: boolean }) {
  const exportSave = useProtocolDriftStore((s) => s.exportSave);
  const importSave = useProtocolDriftStore((s) => s.importSave);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const touch = useCabinetTouch();
  const className = compact
    ? "min-h-6 border border-zinc-700 px-2 text-zinc-200 hover:border-amber-500 hover:text-amber-400"
    : NEUTRAL;

  const onImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    await importSave(await file.text());
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void exportSave()}
        className={className}
      >
        {touch ? "Export" : "Export JSON"}
      </button>
      <button
        type="button"
        onClick={() => fileInput.current?.click()}
        className={className}
      >
        {touch ? "Import" : "Import JSON"}
      </button>
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        // On touch the visible Import button opens it, so the input is
        // removed from focus and layout entirely (#2045).
        hidden={touch}
        aria-label="Import save file"
        onChange={(e) => void onImport(e)}
      />
    </>
  );
}
