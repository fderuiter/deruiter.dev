"use client";

import { useId } from "react";
import type { RandomizationRequest } from "@/lib/randomization";
import { FIELD } from "./ui";

/** A ready Clinical Study Studio plan the page can allocate with. */
export interface AllocationPlanOption {
  readonly id: string;
  readonly name: string;
  readonly request: RandomizationRequest;
}

/** The chosen plan and the plan site picked for each synthetic site. */
export interface AllocationChoice {
  readonly planId: string;
  readonly sites: Readonly<Record<string, string>>;
}

/** The plan site a synthetic site starts with: the one coded as its SITEID. */
function defaultPlanSite(plan: RandomizationRequest, siteId: string): string {
  return plan.sites.find((site) => site.code === siteId)?.id ?? "";
}

/**
 * Chooses how eligible subjects get their arm (#4015): the pipeline's own
 * keyed allocation, or a ready randomization plan from the study's
 * Clinical Study Studio workspace. A plan's sites are simulation
 * assumptions, so each synthetic site is mapped to one by hand unless a
 * plan site is coded with its SITEID. Arms and strata are matched by the
 * worker, which refuses the run and says why when they don't match.
 */
export function AllocationPlanField({
  plans,
  siteIds,
  choice,
  onChange,
}: {
  readonly plans: readonly AllocationPlanOption[];
  readonly siteIds: readonly string[];
  readonly choice: AllocationChoice | null;
  readonly onChange: (choice: AllocationChoice | null) => void;
}) {
  const selectId = useId();
  const helpId = useId();
  const plan = plans.find((each) => each.id === choice?.planId) ?? null;

  return (
    <div className="min-w-0 sm:col-span-3">
      <label
        htmlFor={selectId}
        className="mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-slate-300"
      >
        Allocation
      </label>
      <select
        id={selectId}
        value={plan?.id ?? ""}
        onChange={(event) => {
          const next = plans.find((each) => each.id === event.target.value);
          onChange(
            next
              ? {
                  planId: next.id,
                  sites: Object.fromEntries(
                    siteIds.map((siteId) => [
                      siteId,
                      defaultPlanSite(next.request, siteId),
                    ])
                  ),
                }
              : null
          );
        }}
        aria-describedby={helpId}
        className={`${FIELD} font-sans sm:max-w-[26rem]`}
      >
        <option value="">The pipeline&apos;s keyed allocation</option>
        {plans.map((each) => (
          <option key={each.id} value={each.id}>
            Study Studio plan: {each.name}
          </option>
        ))}
      </select>
      <p id={helpId} className="mt-1 break-words text-xs text-slate-400">
        {plan
          ? "Eligible subjects get their arm from this plan, in screening order. Screen failures take no slot, and a subject the plan has no slot for is not enrolled."
          : "Leave this on the keyed allocation to keep runs exactly as they were."}
      </p>
      {plan && choice ? (
        <fieldset className="mt-3 min-w-0">
          <legend className="font-mono text-xs uppercase tracking-[0.14em] text-slate-300">
            Plan site for each synthetic site
          </legend>
          <div className="mt-2 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
            {siteIds.map((siteId) => (
              <SiteSelect
                key={siteId}
                siteId={siteId}
                plan={plan.request}
                value={choice.sites[siteId] ?? ""}
                onChange={(planSiteId) =>
                  onChange({
                    ...choice,
                    sites: { ...choice.sites, [siteId]: planSiteId },
                  })
                }
              />
            ))}
          </div>
        </fieldset>
      ) : null}
    </div>
  );
}

function SiteSelect({
  siteId,
  plan,
  value,
  onChange,
}: {
  readonly siteId: string;
  readonly plan: RandomizationRequest;
  readonly value: string;
  readonly onChange: (planSiteId: string) => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-xs text-slate-300">
        Site {siteId}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={value === "" ? true : undefined}
        className={`${FIELD} font-sans`}
      >
        <option value="">Choose a plan site</option>
        {plan.sites.map((site) => (
          <option key={site.id} value={site.id}>
            {site.code}: {site.label}
          </option>
        ))}
      </select>
    </div>
  );
}
