"use client";

import React from "react";
import { IconSparkles, IconUpload } from "@tabler/icons-react";

interface ProofEmptySandboxCardProps {
  title: string;
  description: string;
  variant: "flow" | "stack";
  onLoadSandboxStarter?: () => void;
  onOpenImportExport?: () => void;
}

export function ProofEmptySandboxCard({
  title,
  description,
  variant,
  onLoadSandboxStarter,
  onOpenImportExport,
}: ProofEmptySandboxCardProps) {
  const isFlow = variant === "flow";
  const cardClassName = isFlow
    ? "pointer-events-auto max-w-md w-full rounded-2xl border border-slate-800 bg-slate-950/90 p-5 text-center shadow-2xl space-y-3"
    : "w-full rounded-2xl border border-slate-800 bg-slate-950/90 p-5 text-center shadow-xl space-y-3";
  const starterButtonClassName = isFlow
    ? "px-3 py-1.5 pointer-coarse:min-h-11 rounded-lg border border-brand-cyan/50 bg-brand-cyan/15 hover:bg-brand-cyan/25 text-brand-cyan text-xs font-mono font-bold inline-flex items-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
    : "min-h-11 px-3 py-2 rounded-lg border border-brand-cyan/50 bg-brand-cyan/15 hover:bg-brand-cyan/25 text-brand-cyan text-xs font-mono font-bold inline-flex items-center gap-1.5 transition cursor-pointer";
  const importButtonClassName = isFlow
    ? "px-3 py-1.5 pointer-coarse:min-h-11 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-mono font-bold inline-flex items-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
    : "min-h-11 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-mono font-bold inline-flex items-center gap-1.5 transition cursor-pointer";
  const iconClassName = isFlow ? "w-3.5 h-3.5" : "w-4 h-4";

  const card = (
    <div className={cardClassName}>
      <div className="text-sm font-bold text-white">{title}</div>
      <p className="text-xs text-slate-300 leading-relaxed">{description}</p>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        {onLoadSandboxStarter && (
          <button
            type="button"
            onClick={onLoadSandboxStarter}
            className={starterButtonClassName}
          >
            <IconSparkles className={iconClassName} />
            <span>Load Starter Example</span>
          </button>
        )}
        {onOpenImportExport && (
          <button
            type="button"
            onClick={onOpenImportExport}
            className={importButtonClassName}
          >
            <IconUpload className={`${iconClassName} text-brand-cyan`} />
            <span>Import .proof.json</span>
          </button>
        )}
      </div>
    </div>
  );

  if (isFlow) {
    return (
      <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none z-20">
        {card}
      </div>
    );
  }

  return card;
}
