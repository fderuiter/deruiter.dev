"use client";

import React, { useState } from "react";
import { clamp } from "@/lib/game-utils";
import {
  IconTrash,
  IconCopy,
  IconMathFunction,
  IconWriting,
  IconGripVertical,
  IconEdit,
  IconCheck,
  IconShieldCheck,
  IconArrowUp,
  IconArrowDown,
  IconDots,
  IconTable,
  IconFolderSymlink,
} from "@tabler/icons-react";
import { CRFField, CodelistDefinition } from "@/lib/crf/types";

import { TooltipButton } from "@/components/ui/Tooltip";
import { KeyboardRegion } from "@/components/ui/KeyboardRegion";
import { MoveTransferMenu } from "@/components/ui/MoveTransferMenu";
interface FieldRendererProps {
  field: CRFField;
  isSelected: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  sections?: ReadonlyArray<{ id: string; title: string; fieldCount: number }>;
  currentSectionId?: string;
  onMoveToSection?: (targetSectionId: string, targetIndex?: number) => void;
  onUpdateField?: (updates: Partial<CRFField>) => void;
  onDragStart?: (e: React.DragEvent) => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  codelists: CodelistDefinition[];
}

export const FieldRenderer: React.FC<FieldRendererProps> = ({
  field,
  isSelected,
  onSelect,
  onDuplicate,
  onDelete,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
  sections,
  currentSectionId,
  onMoveToSection,
  onUpdateField,
  onDragStart,
  onDragOver,
  onDrop,
  codelists,
}) => {
  const [isInlineEditing, setIsInlineEditing] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [labelInput, setLabelInput] = useState(field.label);
  const [varInput, setVarInput] = useState(field.variableName);

  const codelist = codelists.find((cl) => cl.id === field.codelistId);
  const options = field.customOptions || codelist?.options;

  // Responsive Grid column span mapping (Full width on mobile xs, user span on sm+)
  const colSpanClasses: Record<number, string> = {
    1: "col-span-12 sm:col-span-1",
    2: "col-span-12 sm:col-span-2",
    3: "col-span-12 sm:col-span-3",
    4: "col-span-12 sm:col-span-4",
    5: "col-span-12 sm:col-span-5",
    6: "col-span-12 sm:col-span-6",
    7: "col-span-12 sm:col-span-7",
    8: "col-span-12 sm:col-span-8",
    9: "col-span-12 sm:col-span-9",
    10: "col-span-12 sm:col-span-10",
    11: "col-span-12 sm:col-span-11",
    12: "col-span-12 sm:col-span-12",
  };

  const spanClass =
    colSpanClasses[field.columnSpan] || "col-span-12 sm:col-span-6";

  const handleSaveInline = () => {
    if (onUpdateField) {
      onUpdateField({
        label: labelInput,
        variableName: varInput.toUpperCase(),
      });
    }
    setIsInlineEditing(false);
  };

  const handleAdjustSpan = (delta: number) => {
    if (!onUpdateField) return;
    const newSpan = clamp(field.columnSpan + delta, 1, 12);
    onUpdateField({ columnSpan: newSpan });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Only treat Enter/Space as "select this field card" when they originate on
    // the card itself. Child controls (the tier badge, move/duplicate/delete
    // buttons, inline inputs) bubble their own keydown here too; without this
    // guard, activating any of them by keyboard also re-triggers onSelect().
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      if (!isInlineEditing) {
        e.preventDefault();
        onSelect();
      }
    }
  };

  return (
    <KeyboardRegion
      data-field-id={field.id}
      role="group"
      tabIndex={0}
      aria-label={`Field ${field.variableName}: ${field.label}`}
      aria-current={isSelected ? "true" : undefined}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onKeyDown={handleKeyDown}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      className={`${spanClass} crf-field-card group relative p-3 sm:p-4 rounded-2xl border transition-all cursor-pointer select-none outline-none focus-visible:ring-2 studio-focus-ring ${
        isSelected
          ? "studio-surface-card studio-border-cyan ring-1 studio-ring-cyan"
          : "studio-surface-subtle studio-border-default studio-hover-border-strong studio-hover-subtle"
      }`}
    >
      {/* Field Top Meta & Progressive Micro-Toolbar */}
      <div className="flex items-center justify-between gap-2 mb-2">
        {/* Left Badges */}
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          <div
            className="cursor-grab active:cursor-grabbing p-1 studio-fg-muted studio-group-hover-fg-secondary hidden sm:block transition-colors"
            title="Drag to reorder"
          >
            <IconGripVertical className="w-3.5 h-3.5" />
          </div>

          {/* CDASH names are at most 8 characters, so the chip keeps its
              full width and the badges wrap instead (#1205). */}
          <span className="font-mono text-[10px] font-bold studio-accent-cyan px-1.5 py-0.5 rounded border shrink-0 whitespace-nowrap">
            {field.variableName}
          </span>
          <span className="font-mono text-[10px] studio-fg-muted studio-surface-card px-1.5 py-0.5 rounded border studio-border-default whitespace-nowrap">
            {field.dataType}
          </span>

          {/* Quick Requirement Tier Badge / Toggle */}
          <TooltipButton
            onClick={(e) => {
              e.stopPropagation();
              const nextTier =
                field.requirementTier === "hard_stop" ||
                (!field.requirementTier && field.required)
                  ? "auto_query"
                  : field.requirementTier === "auto_query"
                    ? "optional"
                    : "hard_stop";
              onUpdateField?.({
                requirementTier: nextTier,
                required: nextTier !== "optional",
              });
            }}
            className={`inline-flex items-center justify-center min-h-6 min-w-6 px-1.5 py-0.5 rounded text-[9px] font-mono whitespace-nowrap transition-colors border ${
              field.requirementTier === "auto_query"
                ? "studio-accent-amber font-bold"
                : field.requirementTier === "hard_stop" ||
                    (!field.requirementTier && field.required)
                  ? "studio-accent-red font-bold"
                  : "studio-surface-card studio-fg-muted studio-border-default studio-hover-fg-primary"
            } pointer-coarse:min-h-11`}
            tooltip={`Requirement Tier: ${
              field.requirementTier === "auto_query"
                ? "Auto-Query on empty"
                : field.requirementTier === "hard_stop" ||
                    (!field.requirementTier && field.required)
                  ? "Hard Stop (Blocks form)"
                  : "Optional"
            } (click to cycle)`}
          >
            {field.requirementTier === "auto_query"
              ? "? Auto-Query"
              : field.requirementTier === "hard_stop" ||
                  (!field.requirementTier && field.required)
                ? "* Hard Stop"
                : "Opt"}
          </TooltipButton>

          {field.requiresSdv && (
            <span
              className="inline-flex items-center gap-0.5 font-mono text-[9px] studio-accent-emerald px-1.5 py-0.5 rounded border"
              title="Requires CRA Source Document Verification"
            >
              <IconShieldCheck className="w-3 h-3" />
              <span>SDV Req</span>
            </span>
          )}

          {field.isBlinded && (
            <span
              className="inline-flex items-center gap-0.5 font-mono text-[9px] studio-accent-indigo px-1.5 py-0.5 rounded border"
              title="Masked / Blinded variable"
            >
              <span>Blinded</span>
            </span>
          )}

          {field.sdvVerified && (
            <span className="inline-flex items-center gap-0.5 font-mono text-[9px] studio-accent-emerald px-1.5 py-0.5 rounded border">
              <IconShieldCheck className="w-3 h-3" />
              <span>Verified</span>
            </span>
          )}
        </div>

        {/* Right Actions & Progressive Micro-Toolbar */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Compact Column Span Stepper (Visible on Hover / Focus / Selection) */}
          <div
            className={`hidden sm:flex items-center studio-surface-card border studio-border-default rounded-lg px-1.5 py-0.5 text-[9px] font-mono studio-fg-muted gap-1 transition-opacity ${
              isSelected
                ? "opacity-100"
                : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
            }`}
          >
            <TooltipButton
              onClick={(e) => {
                e.stopPropagation();
                handleAdjustSpan(-1);
              }}
              disabled={field.columnSpan <= 1}
              className="inline-flex items-center justify-center min-h-6 min-w-6 studio-hover-fg-primary disabled:opacity-30 px-0.5 font-bold pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              tooltip="Shrink column span"
              aria-label="Shrink column span"
            >
              -
            </TooltipButton>
            <span className="studio-fg-cyan font-bold">
              {field.columnSpan}/12
            </span>
            <TooltipButton
              onClick={(e) => {
                e.stopPropagation();
                handleAdjustSpan(1);
              }}
              disabled={field.columnSpan >= 12}
              className="inline-flex items-center justify-center min-h-6 min-w-6 studio-hover-fg-primary disabled:opacity-30 px-0.5 font-bold pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              tooltip="Expand column span"
              aria-label="Expand column span"
            >
              +
            </TooltipButton>
          </div>

          {/* Responsive Action Buttons (Single Pair of Move Buttons) */}
          <div
            className={`flex items-center gap-0.5 transition-opacity ${
              isSelected
                ? "opacity-100"
                : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100"
            }`}
          >
            {onMoveUp && (
              <TooltipButton
                type="button"
                data-action="move-up"
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveUp();
                }}
                disabled={!canMoveUp}
                className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-hover-surface studio-fg-muted studio-hover-fg-primary disabled:opacity-25 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                tooltip="Move Field Up"
                aria-label="Move Field Up"
              >
                <IconArrowUp className="w-3.5 h-3.5" />
              </TooltipButton>
            )}
            {onMoveDown && (
              <TooltipButton
                type="button"
                data-action="move-down"
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveDown();
                }}
                disabled={!canMoveDown}
                className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-hover-surface studio-fg-muted studio-hover-fg-primary disabled:opacity-25 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                tooltip="Move Field Down"
                aria-label="Move Field Down"
              >
                <IconArrowDown className="w-3.5 h-3.5" />
              </TooltipButton>
            )}
            {onMoveToSection && sections && sections.length > 1 && (
              <MoveTransferMenu
                triggerLabel="Move to Section"
                triggerTooltip="Move field to another section"
                triggerIcon={<IconFolderSymlink className="w-3.5 h-3.5" />}
                triggerClassName="min-h-6 min-w-6 p-1 studio-hover-surface studio-fg-muted studio-hover-fg-cyan"
                menuLabel={`Move ${field.label} to section`}
                restoreFocusOnSelect={false}
                items={sections
                  .filter((s) => s.id !== currentSectionId)
                  .map((s) => ({
                    id: s.id,
                    label: s.title,
                    description: `${s.fieldCount} ${s.fieldCount === 1 ? "field" : "fields"}`,
                  }))}
                onSelect={(targetSectionId) => onMoveToSection(targetSectionId)}
              />
            )}
            <TooltipButton
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isInlineEditing) {
                  handleSaveInline();
                } else {
                  setLabelInput(field.label);
                  setVarInput(field.variableName);
                  setIsInlineEditing(true);
                }
              }}
              className="hidden sm:inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-hover-surface studio-fg-muted studio-hover-fg-cyan transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              tooltip={isInlineEditing ? "Save Inline Edit" : "Quick Edit"}
              aria-label={isInlineEditing ? "Save Inline Edit" : "Quick Edit"}
            >
              {isInlineEditing ? (
                <IconCheck className="w-3.5 h-3.5 studio-fg-emerald" />
              ) : (
                <IconEdit className="w-3.5 h-3.5" />
              )}
            </TooltipButton>
            <TooltipButton
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDuplicate();
              }}
              className="hidden sm:inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-hover-surface studio-fg-muted studio-hover-fg-primary transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              tooltip="Duplicate Field"
              aria-label="Duplicate Field"
            >
              <IconCopy className="w-3.5 h-3.5" />
            </TooltipButton>
            <TooltipButton
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              className="hidden sm:inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-hover-bg-red studio-fg-muted studio-hover-fg-red transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              tooltip="Delete Field"
              aria-label="Delete Field"
            >
              <IconTrash className="w-3.5 h-3.5" />
            </TooltipButton>
          </div>

          {/* Mobile Touch 3-Dot Kebab Menu */}
          <div className="relative sm:hidden">
            <TooltipButton
              onClick={(e) => {
                e.stopPropagation();
                setIsMobileMenuOpen((prev) => !prev);
              }}
              className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-surface-card studio-fg-muted studio-hover-fg-primary pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              tooltip="Field Actions"
              aria-label="Field Actions"
            >
              <IconDots className="w-3.5 h-3.5" />
            </TooltipButton>

            {isMobileMenuOpen && (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Close field actions menu"
                  className="fixed inset-0 z-30 cursor-default bg-transparent border-0 p-0"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMobileMenuOpen(false);
                  }}
                />
                <div className="absolute right-0 top-full mt-1 w-36 studio-surface-card border studio-border-default rounded-xl shadow-xl p-1 z-40 space-y-0.5">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsMobileMenuOpen(false);
                      setLabelInput(field.label);
                      setVarInput(field.variableName);
                      setIsInlineEditing(true);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-xs studio-fg-secondary studio-hover-fg-primary studio-hover-surface rounded-lg"
                  >
                    <IconEdit className="w-3.5 h-3.5 studio-fg-cyan" />
                    <span>Quick Edit</span>
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsMobileMenuOpen(false);
                      onDuplicate();
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-xs studio-fg-secondary studio-hover-fg-primary studio-hover-surface rounded-lg"
                  >
                    <IconCopy className="w-3.5 h-3.5 studio-fg-muted" />
                    <span>Duplicate</span>
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsMobileMenuOpen(false);
                      onDelete();
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-xs studio-fg-red studio-hover-bg-red rounded-lg"
                  >
                    <IconTrash className="w-3.5 h-3.5 studio-fg-red" />
                    <span>Delete</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Field Label & Inline Edit Mode */}
      {isInlineEditing ? (
        <KeyboardRegion
          role="group"
          tabIndex={undefined}
          aria-label="Inline field editor"
          className="mb-2 space-y-1.5 p-2 studio-surface-card border studio-border-cyan rounded-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div>
            <label
              htmlFor={`field-label-${field.id}`}
              className="block text-[9px] font-mono studio-fg-muted"
            >
              Prompt / Label
            </label>
            <input
              id={`field-label-${field.id}`}
              type="text"
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              className="w-full px-2 py-1 text-xs studio-surface-subtle border studio-border-strong rounded studio-fg-primary font-sans"
            />
          </div>
          <div>
            <label
              htmlFor={`field-var-${field.id}`}
              className="block text-[9px] font-mono studio-fg-muted"
            >
              SDTM Variable (Max 8 chars)
            </label>
            <input
              id={`field-var-${field.id}`}
              type="text"
              maxLength={8}
              value={varInput}
              onChange={(e) => setVarInput(e.target.value)}
              className="w-full px-2 py-1 text-xs studio-surface-subtle border studio-border-strong rounded studio-fg-cyan font-mono uppercase"
            />
          </div>
          <div className="flex justify-end gap-1.5 pt-1">
            <button
              onClick={() => setIsInlineEditing(false)}
              className="px-2 py-0.5 text-[10px] font-mono studio-surface-muted studio-fg-secondary rounded"
            >
              Cancel
            </button>
            <button
              onClick={handleSaveInline}
              className="px-2 py-0.5 text-[10px] font-mono font-bold studio-btn-cyan rounded"
            >
              Save
            </button>
          </div>
        </KeyboardRegion>
      ) : (
        <div className="mb-2">
          <label
            htmlFor={`ecrf-canvas-${field.id}`}
            className="block text-xs font-semibold studio-fg-primary leading-snug cursor-pointer"
          >
            {field.label}
            {field.required && <span className="studio-fg-red ml-0.5">*</span>}
          </label>
          {field.description && (
            <p className="text-[11px] studio-fg-muted mt-0.5 font-sans leading-normal">
              {field.description}
            </p>
          )}
        </div>
      )}

      {/* Interactive Mock Input Preview */}
      <div className="pointer-events-none opacity-85">
        {field.dataType === "text" && (
          <input
            id={`ecrf-canvas-${field.id}`}
            type="text"
            readOnly
            placeholder={field.placeholder || "Enter text..."}
            className="w-full px-2.5 py-1.5 text-xs studio-surface-input border studio-border-default rounded-lg studio-fg-muted"
          />
        )}

        {field.dataType === "textarea" && (
          <textarea
            id={`ecrf-canvas-${field.id}`}
            readOnly
            rows={2}
            placeholder={field.placeholder || "Enter narrative..."}
            className="w-full px-2.5 py-1.5 text-xs studio-surface-input border studio-border-default rounded-lg studio-fg-muted resize-none"
          />
        )}

        {(field.dataType === "number" || field.dataType === "integer") && (
          <div className="relative">
            <input
              id={`ecrf-canvas-${field.id}`}
              type="text"
              readOnly
              placeholder={field.placeholder || "0.0"}
              className="w-full px-2.5 py-1.5 text-xs studio-surface-input border studio-border-default rounded-lg studio-fg-muted"
            />
            {field.unit && (
              <span className="absolute right-2.5 top-1.5 text-[11px] font-mono studio-fg-muted">
                {field.unit}
              </span>
            )}
          </div>
        )}

        {field.dataType === "precision_date" && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px]">
              <div className="p-1.5 rounded studio-surface-card border studio-border-default studio-fg-muted text-center">
                <span className="text-[9px] studio-fg-muted block">Day</span>
                <span>{field.allowPartial ? "DD / UNK" : "DD (01-31)"}</span>
              </div>
              <div className="p-1.5 rounded studio-surface-card border studio-border-default studio-fg-muted text-center">
                <span className="text-[9px] studio-fg-muted block">Month</span>
                <span>{field.allowPartial ? "MM / UNK" : "MMM (01-12)"}</span>
              </div>
              <div className="p-1.5 rounded studio-surface-card border studio-border-default studio-fg-muted text-center">
                <span className="text-[9px] studio-fg-muted block">Year</span>
                <span>YYYY</span>
              </div>
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono studio-fg-muted">
              <span>
                {field.allowPartial
                  ? "ISO: YYYY-MM-DD / UNK"
                  : "ISO: YYYY-MM-DD"}
              </span>
              {field.preventFutureDate && (
                <span className="studio-fg-amber">≤ Today UTC</span>
              )}
            </div>
          </div>
        )}

        {(field.dataType === "date" ||
          field.dataType === "partial_date" ||
          field.dataType === "datetime" ||
          field.dataType === "time") && (
          <input
            type="text"
            readOnly
            placeholder={
              field.placeholder ||
              (field.dataType === "partial_date"
                ? "YYYY-MM-DD (or YYYY)"
                : "YYYY-MM-DD")
            }
            className="w-full px-2.5 py-1.5 text-xs studio-surface-input border studio-border-default rounded-lg studio-fg-muted font-mono"
          />
        )}

        {(field.dataType === "radio" || field.dataType === "multi_select") && (
          <div className="space-y-1.5 pt-0.5">
            {(
              options || [
                { code: "Y", label: "Yes", order: 1 },
                { code: "N", label: "No", order: 2 },
              ]
            ).map((opt) => (
              <div
                key={opt.code}
                className="flex items-center gap-2 text-xs studio-fg-secondary"
              >
                <div
                  className={`w-3.5 h-3.5 border studio-border-strong studio-surface-card flex items-center justify-center ${
                    field.dataType === "radio" ? "rounded-full" : "rounded"
                  }`}
                />
                <span>{opt.label}</span>
              </div>
            ))}
          </div>
        )}

        {field.dataType === "single_select" && (
          <div className="w-full px-2.5 py-1.5 text-xs studio-surface-card border studio-border-default rounded-lg studio-fg-muted flex items-center justify-between">
            <span>
              {options && options.length > 0
                ? `-- Select from ${options.length} options --`
                : "-- Select --"}
            </span>
            <span className="text-[10px] studio-fg-muted">▼</span>
          </div>
        )}

        {field.dataType === "checkbox" && (
          <div className="flex items-center gap-2 text-xs studio-fg-secondary pt-0.5">
            <div className="w-3.5 h-3.5 rounded border studio-border-strong studio-surface-card" />
            <span>Confirm / Check</span>
          </div>
        )}

        {field.dataType === "calculated" && (
          <div className="p-2 rounded-lg studio-bg-cyan border studio-border-cyan flex items-center justify-between">
            <div className="flex items-center gap-1.5 studio-fg-cyan font-mono text-[11px]">
              <IconMathFunction className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {field.calculationFormula || "f(x)"}
              </span>
            </div>
            {field.unit && (
              <span className="text-[10px] font-mono studio-fg-muted ml-1">
                {field.unit}
              </span>
            )}
          </div>
        )}

        {field.dataType === "vas_scale" && (
          <div className="space-y-1.5 pt-1">
            <div className="w-full h-2 studio-surface-muted rounded-full relative overflow-hidden">
              <div className="w-1/3 h-full bg-gradient-to-r from-emerald-500 to-amber-500" />
            </div>
            <div className="flex justify-between text-[10px] studio-fg-muted font-mono">
              <span>{field.scaleMinLabel || "0 mm"}</span>
              <span>{field.scaleMaxLabel || "100 mm"}</span>
            </div>
          </div>
        )}

        {field.dataType === "repeating_table" && (
          <div
            data-testid={`repeating-table-preview-${field.id}`}
            className="rounded-lg border studio-border-default studio-surface-subtle overflow-hidden"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="studio-surface-card border-b studio-border-default">
                    <th className="py-1.5 px-2 font-mono text-[10px] studio-fg-muted w-8 text-center border-r studio-border-default">
                      #
                    </th>
                    {(field.repeatingColumns &&
                    field.repeatingColumns.length > 0
                      ? field.repeatingColumns
                      : [
                          {
                            id: "placeholder_col",
                            variableName: "TBL_COL",
                            label: "Configure columns in Inspector",
                            dataType: "text" as const,
                            required: false,
                            columnSpan: 12,
                          },
                        ]
                    ).map((col) => (
                      <th
                        key={col.id}
                        className="py-1.5 px-2.5 border-r last:border-r-0 studio-border-default"
                      >
                        <div className="font-semibold studio-fg-primary leading-tight">
                          {col.label}
                          {col.required && (
                            <span className="studio-fg-red ml-0.5">*</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 mt-0.5 text-[10px] font-mono studio-fg-cyan">
                          <span>{col.variableName}</span>
                          {col.unit && (
                            <span className="studio-fg-muted">
                              ({col.unit})
                            </span>
                          )}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y studio-divide-subtle font-mono text-[10px] studio-fg-muted">
                  {[1, 2].map((rowNum) => (
                    <tr key={rowNum}>
                      <td className="py-1.5 px-2 text-center border-r studio-border-default">
                        {rowNum}
                      </td>
                      {(field.repeatingColumns &&
                      field.repeatingColumns.length > 0
                        ? field.repeatingColumns
                        : [{ id: "placeholder_col", dataType: "text" }]
                      ).map((col) => (
                        <td
                          key={`${rowNum}_${col.id}`}
                          className="py-1.5 px-2.5 border-r last:border-r-0 studio-border-default"
                        >
                          <div className="px-2 py-1 rounded studio-surface-card border studio-border-subtle truncate">
                            {col.dataType === "number" ||
                            col.dataType === "integer"
                              ? "0"
                              : col.dataType === "checkbox"
                                ? "[ ] Flag"
                                : `Row ${rowNum} entry...`}
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-2.5 py-1.5 border-t studio-border-default studio-surface-card flex items-center justify-between text-[10px] font-mono studio-fg-muted">
              <span className="inline-flex items-center gap-1">
                <IconTable className="w-3 h-3 studio-fg-cyan" />
                <span>
                  ItemGroupRepeatKey · {field.repeatingColumns?.length || 0}{" "}
                  columns
                </span>
              </span>
              <span className="studio-fg-cyan font-semibold">+ Add Row</span>
            </div>
          </div>
        )}

        {field.dataType === "signature" && (
          <div className="p-2.5 rounded-lg border border-dashed studio-border-strong studio-surface-subtle flex items-center justify-between studio-fg-muted text-xs">
            <div className="flex items-center gap-2 font-mono text-[11px]">
              <IconWriting className="w-4 h-4 studio-fg-red" />
              <span>21 CFR Part 11 Electronic Signature Stamp</span>
            </div>
            <span className="text-[10px] font-mono studio-surface-muted px-2 py-0.5 rounded studio-fg-secondary">
              Pending
            </span>
          </div>
        )}
        {field.allowNullFlavor && (
          <div className="flex items-center justify-between pt-1 text-[10px] font-mono studio-fg-muted border-t studio-border-subtle mt-1">
            <span>Null Flavors:</span>
            <div className="flex gap-1">
              {(["ND", "NA", "UNK"] as const).map((nf) => (
                <span
                  key={nf}
                  className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold studio-surface-card studio-fg-muted border studio-border-default"
                >
                  {nf}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* CDASH SDTM Annotation Tag */}
      {field.cdashMetadata && (
        <div className="mt-2.5 pt-2 border-t studio-border-default flex items-center justify-between text-[10px] font-mono studio-fg-muted">
          <span>SDTM: {field.cdashMetadata.acrfAnnotation}</span>
          <span className="studio-fg-muted">
            Core: {field.cdashMetadata.core}
          </span>
        </div>
      )}
    </KeyboardRegion>
  );
};
