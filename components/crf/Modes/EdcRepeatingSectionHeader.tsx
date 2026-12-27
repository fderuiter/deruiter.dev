"use client";

import React from "react";
import { CRFSection } from "@/lib/crf/types";
import { IconPlus, IconRepeat, IconTrash } from "@tabler/icons-react";
import { useRovingTablist } from "@/hooks/useRovingTablist";

interface EdcRepeatingSectionHeaderProps {
  section: CRFSection;
  instanceKeys: string[];
  activeInstanceKey: string;
  canEdit: boolean;
  idPrefix?: string;
  onSelectInstance: (repeatKey: string) => void;
  onAddInstance: () => void;
  onRetireInstance: (repeatKey: string) => void;
}

export const EdcRepeatingSectionHeader: React.FC<
  EdcRepeatingSectionHeaderProps
> = ({
  section,
  instanceKeys,
  activeInstanceKey,
  canEdit,
  idPrefix,
  onSelectInstance,
  onAddInstance,
  onRetireInstance,
}) => {
  const { tablistProps, getTabProps } = useRovingTablist({
    tabs: instanceKeys,
    activeTab: activeInstanceKey,
    onSelect: onSelectInstance,
    label: `${section.title} repeating instances`,
    idPrefix,
  });
  const reachedMax =
    typeof section.repeatMax === "number" &&
    section.repeatMax > 0 &&
    instanceKeys.length >= section.repeatMax;

  return (
    <div
      data-testid={`edc-repeating-section-${section.id}`}
      className="p-3 rounded-xl studio-surface-card border studio-border-default space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <IconRepeat className="w-4 h-4 studio-fg-cyan shrink-0" />
          <h3 className="text-xs font-bold studio-fg-primary font-mono">
            {section.title}
          </h3>
          <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold studio-accent-cyan border">
            ITEMGROUP · KEY: {activeInstanceKey}
          </span>
          {section.repeatMax && (
            <span className="text-[10px] font-mono studio-fg-muted">
              ({instanceKeys.length}/{section.repeatMax} max)
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canEdit || reachedMax}
            onClick={onAddInstance}
            data-testid={`edc-add-section-row-${section.id}`}
            className="inline-flex items-center justify-center gap-1 px-3 min-h-12 rounded-lg font-mono text-xs font-bold studio-accent-cyan studio-hover-bg-cyan border transition-colors disabled:opacity-40"
          >
            <IconPlus className="w-3.5 h-3.5" />
            <span>Add Section Row</span>
          </button>
          <button
            type="button"
            disabled={!canEdit || instanceKeys.length <= 1}
            aria-label={`Retire section row ${activeInstanceKey} from ${section.title}`}
            onClick={() => onRetireInstance(activeInstanceKey)}
            className="inline-flex items-center justify-center min-h-12 min-w-12 rounded-lg studio-surface-subtle studio-hover-surface studio-fg-muted studio-hover-fg-red border studio-border-default disabled:opacity-30 transition-colors"
          >
            <IconTrash className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div
        {...tablistProps}
        className="flex flex-wrap items-center gap-1.5 pt-1 border-t studio-border-subtle"
      >
        {instanceKeys.map((rk) => {
          const isActive = rk === activeInstanceKey;
          return (
            <button
              key={rk}
              {...getTabProps(rk)}
              className={`inline-flex items-center justify-center px-3 min-h-12 min-w-12 rounded-lg font-mono text-xs border transition-colors ${
                isActive
                  ? "studio-btn-cyan font-bold"
                  : "studio-surface-subtle studio-hover-surface studio-fg-secondary studio-border-default"
              }`}
            >
              Row #{rk}
            </button>
          );
        })}
      </div>
    </div>
  );
};
