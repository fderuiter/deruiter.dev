"use client";

import { useId, useState, type FormEvent } from "react";
import {
  STUDY_AGE_UNITS,
  STUDY_SEX_TYPES,
  updateStudyPopulation,
} from "@/lib/study-workspace/narrative";
import type {
  StudyPopulationChanges,
  StudyPopulationView,
} from "@/lib/study-workspace/types";
import type { StudyApplyFn } from "./StudyDesignGrid";

const BUTTON =
  "min-h-12 rounded border border-white/[0.08] bg-[#0d0e11] px-3 py-1.5 text-sm text-[#f4f4f6] hover:border-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]";
const FIELD =
  "min-h-12 min-w-0 max-w-full rounded border border-white/[0.08] bg-[#0d0e11] px-2.5 py-1.5 text-sm text-[#f4f4f6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400";
const TEXTAREA =
  "min-h-20 min-w-0 max-w-full rounded border border-white/[0.08] bg-[#0d0e11] px-2.5 py-2 text-sm text-[#f4f4f6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400";
const MONO = "font-[family-name:var(--font-geist-mono)] tabular-nums";

function formatAgeSummary(population: StudyPopulationView): string {
  const age = population.plannedAge;
  if (!age) return "Not specified";
  const minText = age.minValue === null ? "?" : String(age.minValue);
  const maxText = age.maxValue === null ? "?" : String(age.maxValue);
  const unitText = age.unit
    ? `${age.unit.decode} (${age.unit.code})`
    : "Missing unit";
  const approxText = age.isApproximate ? " (approximate)" : "";
  return `${minText} to ${maxText} ${unitText}${approxText}`;
}

/**
 * Keyboard-accessible card for inspecting and editing `StudyDesignPopulation`
 * metadata (name, description, planned sex, planned age range, and
 * healthy-subject inclusion) via undoable RFC 6902 patches.
 */
export function StudyPopulationCard({
  population,
  apply,
}: {
  readonly population: StudyPopulationView | null;
  readonly apply: StudyApplyFn;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(population?.name ?? "Study population");
  const [description, setDescription] = useState(population?.description ?? "");
  const [includesHealthySubjects, setIncludesHealthySubjects] = useState(
    population?.includesHealthySubjects ?? false
  );
  const [sexCodes, setSexCodes] = useState<string[]>(
    population?.plannedSex.map((term) => term.code) ?? []
  );
  const [minAge, setMinAge] = useState(
    population?.plannedAge?.minValue !== null &&
      population?.plannedAge?.minValue !== undefined
      ? String(population.plannedAge.minValue)
      : ""
  );
  const [maxAge, setMaxAge] = useState(
    population?.plannedAge?.maxValue !== null &&
      population?.plannedAge?.maxValue !== undefined
      ? String(population.plannedAge.maxValue)
      : ""
  );
  const [ageUnitCode, setAgeUnitCode] = useState(
    population?.plannedAge?.unit?.code ?? STUDY_AGE_UNITS[0].code
  );
  const [isApproximate, setIsApproximate] = useState(
    population?.plannedAge?.isApproximate ?? false
  );
  const [error, setError] = useState<string | null>(null);

  const headingId = useId();
  const nameId = useId();
  const descId = useId();
  const minAgeId = useId();
  const maxAgeId = useId();
  const unitId = useId();
  const approxId = useId();
  const healthyId = useId();
  const errorId = useId();

  const openEditor = () => {
    setName(population?.name ?? "Study population");
    setDescription(population?.description ?? "");
    setIncludesHealthySubjects(population?.includesHealthySubjects ?? false);
    setSexCodes(population?.plannedSex.map((term) => term.code) ?? []);
    setMinAge(
      population?.plannedAge?.minValue !== null &&
        population?.plannedAge?.minValue !== undefined
        ? String(population.plannedAge.minValue)
        : ""
    );
    setMaxAge(
      population?.plannedAge?.maxValue !== null &&
        population?.plannedAge?.maxValue !== undefined
        ? String(population.plannedAge.maxValue)
        : ""
    );
    setAgeUnitCode(
      population?.plannedAge?.unit?.code ?? STUDY_AGE_UNITS[0].code
    );
    setIsApproximate(population?.plannedAge?.isApproximate ?? false);
    setError(null);
    setEditing(true);
  };

  const toggleSexCode = (code: string) => {
    setSexCodes((prev) =>
      prev.includes(code)
        ? prev.filter((item) => item !== code)
        : [...prev, code]
    );
  };

  const handleSave = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("A study population needs a name.");
      return;
    }

    const minTrimmed = minAge.trim();
    const maxTrimmed = maxAge.trim();
    let plannedAge: StudyPopulationChanges["plannedAge"] = null;

    if (minTrimmed !== "" || maxTrimmed !== "") {
      if (minTrimmed === "" || maxTrimmed === "") {
        setError(
          "Enter both minimum and maximum age, or leave both blank to clear the age range."
        );
        return;
      }
      const parsedMin = Number(minTrimmed);
      const parsedMax = Number(maxTrimmed);
      if (
        !Number.isFinite(parsedMin) ||
        !Number.isFinite(parsedMax) ||
        parsedMin < 0 ||
        parsedMax < 0
      ) {
        setError("Planned age bounds must be valid non-negative numbers.");
        return;
      }
      if (parsedMin > parsedMax) {
        setError("Planned minimum age cannot exceed maximum age.");
        return;
      }
      plannedAge = {
        minValue: parsedMin,
        maxValue: parsedMax,
        unitCode: ageUnitCode,
        isApproximate,
      };
    }

    const changes: StudyPopulationChanges = {
      name,
      description,
      includesHealthySubjects,
      plannedSexCodes: sexCodes,
      plannedAge,
    };

    if (apply((w) => updateStudyPopulation(w, changes))) {
      setError(null);
      setEditing(false);
    }
  };

  return (
    <section aria-labelledby={headingId} className="@container space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id={headingId} className="text-lg font-semibold">
          Study population
        </h3>
        <button
          type="button"
          aria-expanded={editing}
          className={BUTTON}
          onClick={() => (editing ? setEditing(false) : openEditor())}
        >
          {editing
            ? "Close population editor"
            : population
              ? "Edit population"
              : "Define population"}
        </button>
      </div>

      <article
        aria-labelledby={headingId}
        className="min-w-0 space-y-4 rounded-lg border border-white/[0.08] bg-[#13151a] p-4"
      >
        {!population ? (
          <p className="text-sm text-amber-300">
            This study design has no StudyDesignPopulation record yet. Define
            one to record target sex, age range, and healthy-subject status.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="min-w-0 space-y-1">
              <h4 className="break-words text-base font-semibold text-[#f4f4f6]">
                {population.name || "Unnamed study population"}
              </h4>
              {population.description.trim() ? (
                <p className="break-words text-sm leading-relaxed text-slate-300">
                  {population.description}
                </p>
              ) : (
                <p className="text-sm text-slate-400">
                  No population description recorded.
                </p>
              )}
            </div>

            <dl className="grid gap-3 @md:grid-cols-3">
              <div className="min-w-0 rounded border border-white/[0.06] bg-[#0d0e11] p-3">
                <dt className="text-xs font-medium text-slate-400">
                  Planned sex
                </dt>
                <dd className="mt-1 flex flex-wrap gap-1.5 text-sm text-[#f4f4f6]">
                  {population.plannedSex.length > 0 ? (
                    population.plannedSex.map((term) => (
                      <span
                        key={term.code}
                        className={`${MONO} rounded border border-white/[0.08] bg-[#13151a] px-2 py-0.5 text-xs text-slate-200`}
                      >
                        {term.decode} ({term.code})
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-400">Not specified</span>
                  )}
                </dd>
              </div>

              <div className="min-w-0 rounded border border-white/[0.06] bg-[#0d0e11] p-3">
                <dt className="text-xs font-medium text-slate-400">
                  Planned age range
                </dt>
                <dd
                  className={`${MONO} mt-1 break-words text-sm text-[#f4f4f6]`}
                >
                  {formatAgeSummary(population)}
                </dd>
              </div>

              <div className="min-w-0 rounded border border-white/[0.06] bg-[#0d0e11] p-3">
                <dt className="text-xs font-medium text-slate-400">
                  Healthy subjects
                </dt>
                <dd className="mt-1 text-sm text-[#f4f4f6]">
                  <span
                    className={`${MONO} inline-block rounded px-2 py-0.5 text-xs ${
                      population.includesHealthySubjects
                        ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : "border border-white/[0.08] bg-[#13151a] text-slate-300"
                    }`}
                  >
                    {population.includesHealthySubjects
                      ? "Included (Yes)"
                      : "Excluded (No)"}
                  </span>
                </dd>
              </div>
            </dl>
          </div>
        )}

        {editing && (
          <form
            aria-label="Edit study population"
            aria-describedby={error ? errorId : undefined}
            className="space-y-4 border-t border-white/[0.08] pt-4"
            onSubmit={handleSave}
          >
            {error && (
              <p
                id={errorId}
                role="alert"
                className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200"
              >
                {error}
              </p>
            )}

            <div className="grid gap-3">
              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor={nameId}
                  className="text-xs font-medium text-slate-300"
                >
                  Population name
                </label>
                <input
                  id={nameId}
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className={FIELD}
                />
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor={descId}
                  className="text-xs font-medium text-slate-300"
                >
                  Population description
                </label>
                <textarea
                  id={descId}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  className={TEXTAREA}
                />
              </div>
            </div>

            <fieldset className="space-y-2 rounded border border-white/[0.06] bg-[#0d0e11] p-3">
              <legend className="px-1 text-xs font-medium text-slate-300">
                Planned sex (CDISC C66731)
              </legend>
              <div className="flex flex-wrap gap-3">
                {STUDY_SEX_TYPES.map((term) => {
                  const checked = sexCodes.includes(term.code);
                  return (
                    <label
                      key={term.code}
                      className="flex min-h-12 cursor-pointer items-center gap-2 rounded border border-white/[0.08] bg-[#13151a] px-3 py-1.5 text-sm text-[#f4f4f6] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-amber-400"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSexCode(term.code)}
                        className="h-4 w-4 accent-amber-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                      />
                      <span>
                        {term.decode} ({term.code})
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="space-y-3 rounded border border-white/[0.06] bg-[#0d0e11] p-3">
              <legend className="px-1 text-xs font-medium text-slate-300">
                Planned age range
              </legend>
              <div className="grid gap-3 @sm:grid-cols-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <label
                    htmlFor={minAgeId}
                    className="text-xs font-medium text-slate-300"
                  >
                    Minimum age
                  </label>
                  <input
                    id={minAgeId}
                    type="number"
                    min="0"
                    step="any"
                    value={minAge}
                    onChange={(event) => setMinAge(event.target.value)}
                    className={FIELD}
                  />
                </div>

                <div className="flex min-w-0 flex-col gap-1">
                  <label
                    htmlFor={maxAgeId}
                    className="text-xs font-medium text-slate-300"
                  >
                    Maximum age
                  </label>
                  <input
                    id={maxAgeId}
                    type="number"
                    min="0"
                    step="any"
                    value={maxAge}
                    onChange={(event) => setMaxAge(event.target.value)}
                    className={FIELD}
                  />
                </div>

                <div className="flex min-w-0 flex-col gap-1">
                  <label
                    htmlFor={unitId}
                    className="text-xs font-medium text-slate-300"
                  >
                    Age unit
                  </label>
                  <select
                    id={unitId}
                    value={ageUnitCode}
                    onChange={(event) => setAgeUnitCode(event.target.value)}
                    className={FIELD}
                  >
                    {STUDY_AGE_UNITS.map((unit) => (
                      <option key={unit.code} value={unit.code}>
                        {unit.decode} ({unit.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label
                htmlFor={approxId}
                className="inline-flex min-h-12 cursor-pointer items-center gap-2 text-sm text-slate-300"
              >
                <input
                  id={approxId}
                  type="checkbox"
                  checked={isApproximate}
                  onChange={(event) => setIsApproximate(event.target.checked)}
                  className="h-4 w-4 accent-amber-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                />
                <span>Age range is approximate</span>
              </label>
            </fieldset>

            <div>
              <label
                htmlFor={healthyId}
                className="inline-flex min-h-12 cursor-pointer items-center gap-2 text-sm text-[#f4f4f6]"
              >
                <input
                  id={healthyId}
                  type="checkbox"
                  checked={includesHealthySubjects}
                  onChange={(event) =>
                    setIncludesHealthySubjects(event.target.checked)
                  }
                  className="h-4 w-4 accent-amber-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                />
                <span>Includes healthy subjects</span>
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="submit" className={`min-h-12 ${BUTTON}`}>
                Save population
              </button>
              <button
                type="button"
                className={`min-h-12 ${BUTTON}`}
                onClick={() => {
                  setError(null);
                  setEditing(false);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </article>
    </section>
  );
}
