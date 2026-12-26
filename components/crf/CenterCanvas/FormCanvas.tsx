"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  IconFolderPlus,
  IconTrash,
  IconPlus,
  IconEdit,
  IconCheck,
  IconArrowUp,
  IconArrowDown,
  IconSparkles,
  IconCopy,
  IconFileSpreadsheet,
  IconBookmark,
  IconRepeat,
} from "@tabler/icons-react";
import {
  CRFForm,
  CRFField,
  CodelistDefinition,
  DeviceViewport,
  StudioMode,
} from "@/lib/crf/types";
import { createDefaultRepeatingColumns } from "@/lib/crf/core";
import { KeyboardRegion } from "@/components/ui/KeyboardRegion";
import { FieldRenderer } from "./FieldRenderer";
import { ViewportSwitcher } from "./ViewportSwitcher";
import { generateId } from "@/lib/utils";
import { useAnnouncer } from "@/components/providers/A11yProvider";

import { TooltipButton } from "@/components/ui/Tooltip";
interface FormCanvasProps {
  form: CRFForm;
  selectedFieldId: string | null;
  viewport: DeviceViewport;
  codelists: CodelistDefinition[];
  onChangeViewport: (vp: DeviceViewport) => void;
  onSelectField: (fieldId: string | null) => void;
  onUpdateFormMeta: (updates: Partial<CRFForm>) => void;
  onAddSection: () => void;
  onDeleteSection: (sectionId: string) => void;
  onUpdateSectionTitle: (sectionId: string, title: string) => void;
  onDuplicateField: (sectionId: string, fieldId: string) => void;
  onDeleteField: (sectionId: string, fieldId: string) => void;
  onUpdateField?: (fieldId: string, updates: Partial<CRFField>) => void;
  onCommitReviewTargetChange?: (
    fieldId: string,
    updates?: Partial<CRFField>
  ) => void;
  /** Opens the widget palette. Pass a section id so the field the author
   * picks next is inserted into that section rather than a default one. */
  onOpenPalette: (sectionId?: string) => void;
  onDuplicateForm?: (formId: string) => void;
  /** Saves the form to the personal form-template list. */
  onSaveAsTemplate?: (formId: string) => void;
  onOpenSlashPalette?: (targetSectionId?: string, targetIndex?: number) => void;
  onSwitchMode?: (mode: StudioMode) => void;
}

export const FormCanvas: React.FC<FormCanvasProps> = ({
  form,
  selectedFieldId,
  viewport,
  codelists,
  onChangeViewport,
  onSelectField,
  onUpdateFormMeta,
  onAddSection,
  onDeleteSection,
  onUpdateSectionTitle,
  onDuplicateField,
  onDeleteField,
  onUpdateField,
  onCommitReviewTargetChange,
  onOpenPalette,
  onDuplicateForm,
  onSaveAsTemplate,
  onOpenSlashPalette,
  onSwitchMode,
}) => {
  // Bring the selected field into view, so a field added from the Palette
  // doesn't land below the fold unnoticed (#1205). Only the visible canvas
  // (desktop or mobile) scrolls, and "nearest" leaves on-screen fields alone.
  useEffect(() => {
    if (!selectedFieldId) return;
    const frame = requestAnimationFrame(() => {
      const target = Array.from(
        document.querySelectorAll<HTMLElement>(
          `[data-field-id="${selectedFieldId}"]`
        )
      ).find((el) => el.offsetParent !== null);
      const reduceMotion = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)"
      )?.matches;
      target?.scrollIntoView?.({
        block: "nearest",
        behavior: reduceMotion ? "auto" : "smooth",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedFieldId]);

  const { announce } = useAnnouncer();
  const pendingFocusRef = useRef<{
    fieldId: string;
    direction: "up" | "down" | "section";
  } | null>(null);

  useEffect(() => {
    if (!pendingFocusRef.current) return;
    const { fieldId, direction } = pendingFocusRef.current;
    pendingFocusRef.current = null;

    const fieldEl = document.querySelector<HTMLElement>(
      `[data-field-id="${fieldId}"]`
    );
    if (!fieldEl) return;

    if (direction === "section") {
      const moveSectionBtn = fieldEl.querySelector<HTMLButtonElement>(
        'button[aria-label="Move to Section"]'
      );
      if (moveSectionBtn && !moveSectionBtn.disabled) {
        moveSectionBtn.focus();
      } else {
        fieldEl.focus();
      }
      return;
    }

    const preferredAction = direction === "up" ? "move-up" : "move-down";
    const fallbackAction = direction === "up" ? "move-down" : "move-up";

    const preferredBtn =
      fieldEl.querySelector<HTMLButtonElement>(
        `button[data-action="${preferredAction}"]`
      ) ??
      fieldEl.querySelector<HTMLButtonElement>(
        `button[aria-label="${direction === "up" ? "Move Field Up" : "Move Field Down"}"]`
      );
    const fallbackBtn =
      fieldEl.querySelector<HTMLButtonElement>(
        `button[data-action="${fallbackAction}"]`
      ) ??
      fieldEl.querySelector<HTMLButtonElement>(
        `button[aria-label="${direction === "up" ? "Move Field Down" : "Move Field Up"}"]`
      );

    if (preferredBtn && !preferredBtn.disabled) {
      preferredBtn.focus();
    } else if (fallbackBtn && !fallbackBtn.disabled) {
      fallbackBtn.focus();
    }
  }, [form.sections]);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState(form.name);
  const [descInput, setDescInput] = useState(form.description);
  const [domainInput, setDomainInput] = useState(form.domain);

  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionTitleInput, setSectionTitleInput] = useState("");

  // Drag and drop tracking state
  const [draggedFieldInfo, setDraggedFieldInfo] = useState<{
    sectionId: string;
    fieldId: string;
  } | null>(null);
  const [dropTargetInfo, setDropTargetInfo] = useState<{
    sectionId: string;
    targetIndex: number;
  } | null>(null);

  const handleSaveTitle = () => {
    onUpdateFormMeta({
      name: titleInput,
      description: descInput,
      domain: domainInput.toUpperCase(),
    });
    setIsEditingTitle(false);
  };

  // Section reordering
  const handleMoveSection = (
    sectionIndex: number,
    direction: "up" | "down"
  ) => {
    const targetIndex =
      direction === "up" ? sectionIndex - 1 : sectionIndex + 1;
    if (targetIndex < 0 || targetIndex >= form.sections.length) return;

    const newSections = [...form.sections];
    const [moved] = newSections.splice(sectionIndex, 1);
    newSections.splice(targetIndex, 0, moved);
    onUpdateFormMeta({ sections: newSections });
    announce(
      `Moved section "${moved.title}" to ${targetIndex + 1} of ${newSections.length}`,
      "polite"
    );
  };

  // Field move up / down (touch & accessible navigation)
  const handleMoveField = (
    sectionId: string,
    fieldIndex: number,
    direction: "up" | "down"
  ) => {
    const targetIndex = direction === "up" ? fieldIndex - 1 : fieldIndex + 1;
    const targetSec = form.sections.find((s) => s.id === sectionId);
    if (!targetSec || targetIndex < 0 || targetIndex >= targetSec.fields.length)
      return;

    const moved = targetSec.fields[fieldIndex];

    const updatedSections = form.sections.map((sec) => {
      if (sec.id !== sectionId) return sec;
      const fields = [...sec.fields];
      const [item] = fields.splice(fieldIndex, 1);
      fields.splice(targetIndex, 0, item);
      return { ...sec, fields };
    });

    pendingFocusRef.current = { fieldId: moved.id, direction };

    onUpdateFormMeta({ sections: updatedSections });
    onSelectField?.(moved.id);

    announce(
      `Moved to ${targetIndex + 1} of ${targetSec.fields.length}`,
      "polite"
    );
  };

  const transferFieldAcrossSections = (
    sourceSectionId: string,
    sourceFieldId: string,
    targetSectionId: string,
    targetIndex: number
  ) => {
    const sourceSec = form.sections.find((s) => s.id === sourceSectionId);
    const movedField = sourceSec?.fields.find((f) => f.id === sourceFieldId);
    if (!movedField) return null;

    const updatedSections = form.sections.map((section) => {
      let fields = [...section.fields];

      // Remove from source
      if (section.id === sourceSectionId) {
        fields = fields.filter((f) => f.id !== sourceFieldId);
      }

      // Insert into target
      if (section.id === targetSectionId) {
        const adjustedIndex =
          section.id === sourceSectionId &&
          sourceSec &&
          sourceSec.fields.findIndex((f) => f.id === sourceFieldId) <
            targetIndex
            ? Math.max(0, targetIndex - 1)
            : targetIndex;

        fields.splice(adjustedIndex, 0, movedField);
      }

      return { ...section, fields };
    });

    return { movedField, updatedSections };
  };

  // Single-pointer & keyboard cross-section field transfer
  const handleMoveFieldToSection = (
    sourceSectionId: string,
    fieldId: string,
    targetSectionId: string,
    targetIndex?: number
  ) => {
    const targetSec = form.sections.find((s) => s.id === targetSectionId);
    if (!targetSec) return;
    const insertIndex = targetIndex ?? targetSec.fields.length;
    const result = transferFieldAcrossSections(
      sourceSectionId,
      fieldId,
      targetSectionId,
      insertIndex
    );
    if (!result) return;

    pendingFocusRef.current = { fieldId, direction: "section" };
    onUpdateFormMeta({ sections: result.updatedSections });
    onSelectField?.(fieldId);
    announce(
      `Moved ${result.movedField.label} to ${targetSec.title}`,
      "polite"
    );
  };

  // Drag & drop field reordering
  const handleFieldDragStart = (
    e: React.DragEvent,
    sectionId: string,
    fieldId: string
  ) => {
    e.stopPropagation();
    setDraggedFieldInfo({ sectionId, fieldId });
    e.dataTransfer.setData(
      "text/plain",
      JSON.stringify({ sectionId, fieldId })
    );
  };

  const handleFieldDragOver = (
    e: React.DragEvent,
    sectionId: string,
    targetIndex: number
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetInfo({ sectionId, targetIndex });
  };

  const handleFieldDrop = (
    e: React.DragEvent,
    targetSectionId: string,
    targetIndex: number
  ) => {
    e.preventDefault();
    e.stopPropagation();

    // Check for widget drop payload from WidgetPalette
    let payload: {
      type?: string;
      widgetType?: string;
      defaultField?: Partial<CRFField>;
    } | null = null;
    let jsonStr = "";
    try {
      const dt =
        e.dataTransfer ||
        (e.nativeEvent as unknown as { dataTransfer?: DataTransfer })
          .dataTransfer;
      jsonStr =
        dt?.getData("application/json") || dt?.getData("text/plain") || "";
      if (jsonStr) {
        payload = JSON.parse(jsonStr);
      }
    } catch {
      // Ignore JSON parse errors
    }

    if (payload?.type === "widget" && payload.widgetType) {
      try {
        const widgetType = payload.widgetType;
        const defaultField = payload.defaultField || {};
        const newField: CRFField = {
          id: generateId(`f_${widgetType}`),
          variableName: defaultField.variableName || "FIELD",
          label: defaultField.label || "New Question",
          dataType: widgetType as CRFField["dataType"],
          columnSpan: defaultField.columnSpan || 6,
          required: !!defaultField.required,
          readOnly: defaultField.readOnly,
          placeholder: defaultField.placeholder,
          unit: defaultField.unit,
          minValue: defaultField.minValue,
          maxValue: defaultField.maxValue,
          codelistId: defaultField.codelistId,
          customOptions: defaultField.customOptions
            ? defaultField.customOptions.map((o) => ({ ...o }))
            : undefined,
          repeatingColumns:
            widgetType === "repeating_table"
              ? (
                  (defaultField as Partial<CRFField>).repeatingColumns ||
                  createDefaultRepeatingColumns()
                ).map((col) => ({
                  ...col,
                  id: generateId("f_col"),
                }))
              : undefined,
          calculationFormula: defaultField.calculationFormula,
          scaleMinLabel: defaultField.scaleMinLabel,
          scaleMaxLabel: defaultField.scaleMaxLabel,
        };

        const updatedSections = form.sections.map((section) => {
          if (section.id !== targetSectionId) return section;
          const fields = [...section.fields];
          fields.splice(targetIndex, 0, newField);
          return { ...section, fields };
        });

        onUpdateFormMeta({ sections: updatedSections });
        setDraggedFieldInfo(null);
        setDropTargetInfo(null);
      } catch {
        // Ignore drop errors
      }
      return;
    }

    if (!draggedFieldInfo) {
      setDropTargetInfo(null);
      return;
    }

    const { sectionId: sourceSectionId, fieldId: sourceFieldId } =
      draggedFieldInfo;

    const transfer = transferFieldAcrossSections(
      sourceSectionId,
      sourceFieldId,
      targetSectionId,
      targetIndex
    );

    if (!transfer) {
      setDraggedFieldInfo(null);
      setDropTargetInfo(null);
      return;
    }

    onUpdateFormMeta({ sections: transfer.updatedSections });
    setDraggedFieldInfo(null);
    setDropTargetInfo(null);
  };

  // Viewport container width constraints
  const viewportWidthClass = {
    desktop: "w-full max-w-5xl",
    tablet: "w-full max-w-2xl",
    mobile: "w-full max-w-sm",
  }[viewport];

  const sectionTitleInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editingSectionId) {
      sectionTitleInputRef.current?.focus();
    }
  }, [editingSectionId]);

  return (
    <KeyboardRegion
      role={undefined}
      onClick={() => onSelectField(null)}
      data-studio-canvas="true"
      tabIndex={-1}
      className="@container flex-1 flex flex-col min-w-0 h-auto md:h-full studio-surface-canvas crf-canvas-area overflow-visible md:overflow-y-auto p-3 sm:p-6 transition-all relative outline-none"
    >
      {/* Top Canvas Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4 sm:mb-6 pb-3 sm:pb-4 border-b studio-border-default">
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="font-mono text-xs font-bold studio-fg-secondary">
            Layout Canvas
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded studio-surface-card studio-fg-cyan border studio-border-default hidden @4xl:inline-block whitespace-nowrap">
            12-Column Responsive Grid
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 min-w-0">
          <ViewportSwitcher
            viewport={viewport}
            onChangeViewport={onChangeViewport}
            gridCols={12}
          />
          {onSwitchMode && (
            <TooltipButton
              onClick={(e) => {
                e.stopPropagation();
                onSwitchMode("grid");
              }}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl studio-surface-card studio-hover-surface border studio-border-strong studio-fg-secondary text-xs font-mono transition-all shadow-sm whitespace-nowrap pointer-coarse:min-h-11"
              tooltip="Edit this form's fields as a table (Form Grid)"
              aria-label="Grid View"
            >
              <IconFileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 studio-fg-cyan" />
              <span className="hidden @2xl:inline">Grid View</span>
            </TooltipButton>
          )}
          <TooltipButton
            onClick={(e) => {
              e.stopPropagation();
              if (onOpenSlashPalette) {
                onOpenSlashPalette();
              } else {
                onOpenPalette();
              }
            }}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl studio-accent-cyan studio-hover-bg-cyan border text-xs font-mono transition-all shadow-sm whitespace-nowrap pointer-coarse:min-h-11"
            tooltip="Open Slash Command Palette (/)"
            aria-label="Slash Commands"
          >
            <IconSparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="hidden @2xl:inline">Slash Commands</span>
            <kbd className="hidden md:inline-block text-[9px] px-1 py-0.2 rounded studio-surface-card border studio-border-strong studio-fg-muted">
              /
            </kbd>
          </TooltipButton>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onAddSection();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl studio-surface-muted studio-hover-active border studio-border-strong studio-fg-primary text-xs font-mono transition-all shadow-sm"
          >
            <IconFolderPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 studio-fg-cyan" />
            <span className="hidden sm:inline">Add Section</span>
            <span className="sm:hidden">+ Section</span>
          </button>
        </div>
      </div>

      {/* Main Canvas Scroll Area with Centered Viewport */}
      <div className="flex-1 flex justify-center pb-28">
        <div
          className={`${viewportWidthClass} transition-all duration-300 space-y-4 sm:space-y-6`}
        >
          {/* Form Header Card */}
          <div className="p-4 sm:p-5 rounded-2xl studio-surface-card crf-paper-sheet border studio-border-default shadow-lg relative group">
            {isEditingTitle ? (
              <KeyboardRegion
                role="group"
                tabIndex={undefined}
                aria-label="Edit form metadata"
                className="space-y-3"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-3">
                    <label
                      htmlFor={`form-title-${form.id}`}
                      className="block text-[11px] font-mono studio-fg-muted mb-1"
                    >
                      Form Display Name
                    </label>
                    <input
                      id={`form-title-${form.id}`}
                      type="text"
                      value={titleInput}
                      onChange={(e) => setTitleInput(e.target.value)}
                      className="w-full px-3 py-1.5 studio-surface-subtle border studio-border-strong rounded-lg text-sm studio-fg-primary font-sans studio-focus-input focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`form-domain-${form.id}`}
                      className="block text-[11px] font-mono studio-fg-muted mb-1"
                    >
                      CDASH Domain
                    </label>
                    <input
                      id={`form-domain-${form.id}`}
                      type="text"
                      value={domainInput}
                      onChange={(e) => setDomainInput(e.target.value)}
                      className="w-full px-3 py-1.5 studio-surface-subtle border studio-border-strong rounded-lg text-sm studio-fg-primary font-mono uppercase studio-focus-input focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={`form-desc-${form.id}`}
                    className="block text-[11px] font-mono studio-fg-muted mb-1"
                  >
                    Form Description &amp; Scope
                  </label>
                  <textarea
                    id={`form-desc-${form.id}`}
                    rows={2}
                    value={descInput}
                    onChange={(e) => setDescInput(e.target.value)}
                    className="w-full px-3 py-1.5 studio-surface-subtle border studio-border-strong rounded-lg text-xs studio-fg-secondary font-sans resize-none studio-focus-input focus:outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    onClick={() => setIsEditingTitle(false)}
                    className="px-3 py-1 text-xs font-mono rounded studio-surface-muted studio-fg-secondary studio-hover-active"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveTitle}
                    className="inline-flex items-center gap-1 px-3 py-1 text-xs font-mono font-bold rounded studio-btn-cyan transition-all"
                  >
                    <IconCheck className="w-3.5 h-3.5" />
                    <span>Save Form Details</span>
                  </button>
                </div>
              </KeyboardRegion>
            ) : (
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded text-xs font-mono font-bold studio-accent-cyan-strong border">
                      {form.domain || "CRF"}
                    </span>
                    <h2 className="text-base sm:text-xl font-extrabold studio-fg-primary font-mono truncate">
                      {form.name}
                    </h2>
                    {form.isLogForm && (
                      <span className="text-[10px] font-mono studio-accent-purple px-2 py-0.5 rounded border">
                        Log Form
                      </span>
                    )}
                  </div>
                  <p className="text-xs studio-fg-muted font-sans leading-relaxed max-w-2xl">
                    {form.description || "No description provided."}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {onSaveAsTemplate && (
                    <TooltipButton
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSaveAsTemplate(form.id);
                      }}
                      className="p-1.5 rounded-lg studio-surface-muted studio-hover-active studio-fg-muted studio-hover-fg-primary border studio-border-strong transition-all opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 shrink-0 pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                      tooltip="Save as Form Template"
                      aria-label={`Save form ${form.name} as a template`}
                    >
                      <IconBookmark className="w-4 h-4 studio-fg-amber" />
                    </TooltipButton>
                  )}
                  {onDuplicateForm && (
                    <TooltipButton
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDuplicateForm(form.id);
                      }}
                      className="p-1.5 rounded-lg studio-surface-muted studio-hover-active studio-fg-muted studio-hover-fg-primary border studio-border-strong transition-all opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 shrink-0 pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                      tooltip="Duplicate Form"
                      aria-label={`Duplicate form ${form.name}`}
                    >
                      <IconCopy className="w-4 h-4 studio-fg-cyan" />
                    </TooltipButton>
                  )}
                  <TooltipButton
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setTitleInput(form.name);
                      setDescInput(form.description);
                      setDomainInput(form.domain);
                      setIsEditingTitle(true);
                    }}
                    className="p-1.5 rounded-lg studio-surface-muted studio-hover-active studio-fg-muted studio-hover-fg-primary border studio-border-strong transition-all opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 shrink-0 pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    tooltip="Edit Form Properties"
                    aria-label="Edit Form Properties"
                  >
                    <IconEdit className="w-4 h-4" />
                  </TooltipButton>
                </div>
              </div>
            )}
          </div>

          {/* Form Sections */}
          {form.sections.map((section, sIdx) => {
            const isEditingSec = editingSectionId === section.id;

            return (
              <div
                key={section.id}
                data-section-id={section.id}
                onDragOver={(e) =>
                  handleFieldDragOver(e, section.id, section.fields.length)
                }
                onDrop={(e) =>
                  handleFieldDrop(e, section.id, section.fields.length)
                }
                className="p-3.5 sm:p-5 rounded-2xl studio-surface-card crf-paper-sheet border studio-border-default space-y-3 sm:space-y-4"
              >
                {/* Section Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b studio-border-subtle pb-3">
                  {isEditingSec ? (
                    <KeyboardRegion
                      role="group"
                      tabIndex={undefined}
                      aria-label="Edit section title"
                      className="flex items-center gap-2 flex-1 basis-full sm:basis-auto max-w-md min-w-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        ref={sectionTitleInputRef}
                        type="text"
                        aria-label="Section title"
                        value={sectionTitleInput}
                        onChange={(e) => setSectionTitleInput(e.target.value)}
                        className="w-full px-2.5 py-1 studio-surface-subtle border studio-border-strong rounded-md text-xs studio-fg-primary studio-focus-input focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label="Save section title"
                        onClick={() => {
                          onUpdateSectionTitle(section.id, sectionTitleInput);
                          setEditingSectionId(null);
                        }}
                        className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-btn-cyan shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                      >
                        <IconCheck className="w-3.5 h-3.5" />
                      </button>
                    </KeyboardRegion>
                  ) : (
                    <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0 flex-1 basis-full sm:basis-auto sm:flex-initial">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-mono font-bold studio-fg-muted shrink-0">
                          §{sIdx + 1}.
                        </span>
                        <h2 className="text-xs sm:text-sm font-bold studio-fg-primary font-mono truncate">
                          {section.title}
                        </h2>
                        {section.isRepeating && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold studio-accent-cyan border shrink-0">
                            REPEATING
                            {section.repeatMax
                              ? ` (≤${section.repeatMax})`
                              : ""}
                          </span>
                        )}
                      </div>
                      <TooltipButton
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingSectionId(section.id);
                          setSectionTitleInput(section.title);
                        }}
                        className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 studio-fg-muted studio-hover-fg-secondary transition-colors shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                        tooltip="Rename Section"
                        aria-label="Rename Section"
                      >
                        <IconEdit className="w-3.5 h-3.5" />
                      </TooltipButton>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 w-full sm:w-auto shrink-0">
                    {/* Section Move Up / Down Buttons */}
                    <TooltipButton
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMoveSection(sIdx, "up");
                      }}
                      disabled={sIdx === 0}
                      className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-hover-surface studio-fg-muted studio-hover-fg-primary disabled:opacity-25 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                      tooltip="Move Section Up"
                      aria-label="Move Section Up"
                    >
                      <IconArrowUp className="w-3.5 h-3.5" />
                    </TooltipButton>
                    <TooltipButton
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMoveSection(sIdx, "down");
                      }}
                      disabled={sIdx === form.sections.length - 1}
                      className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-hover-surface studio-fg-muted studio-hover-fg-primary disabled:opacity-25 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                      tooltip="Move Section Down"
                      aria-label="Move Section Down"
                    >
                      <IconArrowDown className="w-3.5 h-3.5" />
                    </TooltipButton>

                    <span className="text-[10px] font-mono studio-fg-muted ml-1 hidden xs:inline">
                      {section.fields.length}{" "}
                      {section.fields.length === 1 ? "field" : "fields"}
                    </span>
                    <TooltipButton
                      onClick={(e) => {
                        e.stopPropagation();
                        const updatedSections = form.sections.map((s) =>
                          s.id === section.id
                            ? { ...s, isRepeating: !s.isRepeating }
                            : s
                        );
                        onUpdateFormMeta({ sections: updatedSections });
                      }}
                      className={`inline-flex items-center justify-center gap-1 px-2 min-h-12 min-w-12 rounded-lg text-[10px] font-mono border transition-colors ml-1 ${
                        section.isRepeating
                          ? "studio-accent-cyan font-bold"
                          : "studio-surface-subtle studio-fg-muted studio-hover-fg-cyan studio-border-default"
                      }`}
                      tooltip={
                        section.isRepeating
                          ? "Disable Repeating Section (ItemGroupRepeatKey)"
                          : "Enable Repeating Section (ItemGroupRepeatKey)"
                      }
                      aria-label={`Repeat rows for ${section.title}`}
                      aria-pressed={!!section.isRepeating}
                    >
                      <IconRepeat className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Repeat</span>
                    </TooltipButton>
                    <TooltipButton
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onOpenSlashPalette) {
                          onOpenSlashPalette(section.id, section.fields.length);
                        } else {
                          onOpenPalette(section.id);
                        }
                      }}
                      className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-hover-surface studio-fg-cyan studio-hover-fg-primary transition-colors ml-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                      tooltip="Insert Field or Smart Block into Section (/)"
                      aria-label={`Add field to ${section.title}`}
                    >
                      <IconPlus className="w-3.5 h-3.5" />
                    </TooltipButton>
                    {form.sections.length > 1 && (
                      <TooltipButton
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSection(section.id);
                        }}
                        className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-fg-muted studio-hover-fg-red transition-colors ml-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                        tooltip="Delete Section"
                        aria-label="Delete Section"
                      >
                        <IconTrash className="w-3.5 h-3.5" />
                      </TooltipButton>
                    )}
                  </div>
                </div>

                {/* 12-Column Responsive Grid */}
                {section.fields.length === 0 ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onOpenSlashPalette) {
                        onOpenSlashPalette(section.id, 0);
                      } else {
                        onOpenPalette(section.id);
                      }
                    }}
                    aria-label={`Add field to ${section.title}`}
                    className="w-full p-6 sm:p-8 border-2 border-dashed studio-border-default studio-hover-border-cyan rounded-xl text-center cursor-pointer transition-all studio-surface-subtle group"
                  >
                    <IconPlus className="w-5 h-5 sm:w-6 sm:h-6 studio-fg-muted studio-group-hover-fg-cyan mx-auto mb-2 transition-colors" />
                    <p className="text-xs studio-fg-muted font-mono">
                      No fields in this section yet.
                    </p>
                    <p className="text-[11px] studio-fg-muted mt-1">
                      Tap or click to pick a widget or press / for Smart Blocks.
                    </p>
                  </button>
                ) : (
                  <div className="grid grid-cols-12 gap-2.5 sm:gap-4">
                    {section.fields.map((field, fIdx) => (
                      <React.Fragment key={field.id}>
                        {/* Drop indicator line if dragging over this position */}
                        {dropTargetInfo?.sectionId === section.id &&
                          dropTargetInfo?.targetIndex === fIdx &&
                          draggedFieldInfo?.fieldId !== field.id && (
                            <div className="col-span-12 h-1 studio-dot-cyan rounded-full motion-safe:animate-pulse my-1" />
                          )}

                        <FieldRenderer
                          field={field}
                          isSelected={field.id === selectedFieldId}
                          codelists={codelists}
                          onSelect={() => onSelectField(field.id)}
                          onDuplicate={() =>
                            onDuplicateField(section.id, field.id)
                          }
                          onDelete={() => onDeleteField(section.id, field.id)}
                          canMoveUp={fIdx > 0}
                          canMoveDown={fIdx < section.fields.length - 1}
                          onMoveUp={() =>
                            handleMoveField(section.id, fIdx, "up")
                          }
                          onMoveDown={() =>
                            handleMoveField(section.id, fIdx, "down")
                          }
                          sections={form.sections.map((s) => ({
                            id: s.id,
                            title: s.title,
                            fieldCount: s.fields.length,
                          }))}
                          currentSectionId={section.id}
                          onMoveToSection={(targetSectionId, targetIndex) =>
                            handleMoveFieldToSection(
                              section.id,
                              field.id,
                              targetSectionId,
                              targetIndex
                            )
                          }
                          onUpdateField={(updates) => {
                            if (
                              onCommitReviewTargetChange &&
                              (updates.label !== undefined ||
                                updates.variableName !== undefined)
                            ) {
                              onCommitReviewTargetChange(field.id, updates);
                            } else if (onUpdateField) {
                              onUpdateField(field.id, updates);
                            }
                          }}
                          onDragStart={(e) =>
                            handleFieldDragStart(e, section.id, field.id)
                          }
                          onDragOver={(e) =>
                            handleFieldDragOver(e, section.id, fIdx)
                          }
                          onDrop={(e) => handleFieldDrop(e, section.id, fIdx)}
                        />
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {/* Bottom Add Section Button */}
          <div className="pt-2 text-center">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onAddSection();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl studio-surface-card studio-hover-surface border studio-border-default studio-fg-secondary studio-hover-fg-primary text-xs font-mono transition-all"
            >
              <IconPlus className="w-4 h-4 studio-fg-cyan" />
              <span>Add New Section to Form</span>
            </button>
          </div>
        </div>
      </div>

      {/* Floating Action Button (FAB) for Mobile Quick Widget Addition */}
      <TooltipButton
        onClick={(e) => {
          e.stopPropagation();
          onOpenPalette();
        }}
        className="sm:hidden self-end mt-5 flex items-center gap-1.5 px-3.5 py-2.5 rounded-full studio-btn-cyan font-mono text-xs font-extrabold shadow-lg transition-all active:scale-[0.98]"
        tooltip="Add Field / Open Widget Palette"
        aria-label="Add Field Widget"
      >
        <IconSparkles className="w-4 h-4" />
        <span>+ Widget</span>
      </TooltipButton>
    </KeyboardRegion>
  );
};
