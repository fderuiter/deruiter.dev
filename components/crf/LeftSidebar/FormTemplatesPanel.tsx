"use client";

import React, { useState } from "react";
import {
  IconBookmark,
  IconDownload,
  IconTrash,
  IconUpload,
} from "@tabler/icons-react";
import {
  MAX_TEMPLATE_PACKAGE_CHARS,
  deleteFormTemplate,
  exportFormTemplates,
  importFormTemplates,
  type FormTemplate,
} from "@/lib/crf/core";
import { downloadFile } from "@/lib/download";
import { useSavedFormTemplates } from "../useSavedFormTemplates";

function countFields(template: FormTemplate): number {
  let total = 0;
  const walk = (fields: { repeatingColumns?: unknown[] }[]) => {
    for (const field of fields) {
      total += 1;
      walk((field.repeatingColumns as typeof fields | undefined) ?? []);
    }
  };
  for (const section of template.form.sections) walk(section.fields);
  return total;
}

const BUTTON =
  "inline-flex min-h-[28px] items-center gap-1 rounded border studio-border-strong studio-surface-card px-2 py-1 text-[10px] font-mono studio-fg-primary transition-colors studio-hover-surface studio-hover-fg-primary focus:outline-none focus-visible:ring-1 studio-focus-ring active:scale-[0.98]";

/**
 * Saved whole-form templates: delete, export and import. Adding one to the
 * study happens from the form catalog, alongside every other ready-made form.
 */
export function FormTemplatesPanel() {
  const templates = useSavedFormTemplates();
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const handleDelete = (template: FormTemplate) => {
    deleteFormTemplate(template.id);
    setPendingDeleteId(null);
    setMessage(`Deleted ${template.name}.`);
  };

  const handleExport = () => {
    downloadFile(exportFormTemplates(templates), "crf-form-templates.json", {
      mimeType: "application/json",
    });
    setMessage(`Exported ${templates.length} templates.`);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_TEMPLATE_PACKAGE_CHARS) {
      setMessage("That template package is too large to import.");
      return;
    }
    file
      .text()
      .then((text) => {
        const { imported, skipped, result } = importFormTemplates(text);
        if (result.status === "limit") {
          setMessage(
            `The template list is full (${result.max}). Delete one first.`
          );
        } else if (result.status !== "saved") {
          setMessage("Templates could not be saved in this browser.");
        } else {
          setMessage(
            `Imported ${imported} template${imported === 1 ? "" : "s"}${
              skipped ? `, skipped ${skipped}` : ""
            }.`
          );
        }
      })
      .catch((err: unknown) =>
        setMessage(
          err instanceof Error ? err.message : "Could not read that file."
        )
      );
  };

  return (
    <div className="space-y-2 pt-2 border-t studio-border-default">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="flex min-w-0 items-center gap-1 text-[11px] font-mono font-semibold uppercase tracking-wider studio-fg-amber">
          <IconBookmark className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            My form templates ({templates.length})
          </span>
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <label className={`${BUTTON} cursor-pointer`}>
            <IconUpload className="h-3 w-3" aria-hidden="true" />
            <span>Import</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImport}
              className="sr-only"
              aria-label="Import form template package"
            />
          </label>
          {templates.length > 0 && (
            <button
              type="button"
              onClick={handleExport}
              aria-label="Export all form templates as a package"
              className={BUTTON}
            >
              <IconDownload className="h-3 w-3" aria-hidden="true" />
              <span>Export</span>
            </button>
          )}
        </div>
      </div>

      {templates.length === 0 ? (
        <p className="px-1 text-[11px] font-mono italic studio-fg-muted">
          No saved form templates. Use the bookmark button on a form to save it
          here; saved templates appear in the form catalog.
        </p>
      ) : (
        <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
          {templates.map((template) => (
            <li
              key={template.id}
              className="rounded-xl border studio-border-default studio-surface-subtle p-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="truncate text-xs font-bold studio-fg-primary">
                    {template.name}
                  </h4>
                  <p className="truncate text-[10px] studio-fg-muted">
                    {template.form.sections.length} sections ·{" "}
                    {countFields(template)} fields
                  </p>
                </div>
                {pendingDeleteId === template.id ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleDelete(template)}
                      className={`${BUTTON} studio-border-red studio-fg-red`}
                      aria-label={`Confirm delete ${template.name}`}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteId(null)}
                      className={BUTTON}
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPendingDeleteId(template.id)}
                      className={BUTTON}
                      aria-label={`Delete template ${template.name}`}
                    >
                      <IconTrash className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <p
        role="status"
        className="px-1 text-[11px] font-mono studio-fg-secondary"
      >
        {message}
      </p>
    </div>
  );
}
