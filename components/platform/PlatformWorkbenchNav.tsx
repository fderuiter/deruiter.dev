import { IntentLink } from "@/components/ui/IntentLink";
import { CLINICAL_JOURNEY } from "@/lib/clinical-journey";
import { PLATFORM_TOOL_ITEMS } from "@/lib/navigation";

interface PlatformWorkbenchNavProps {
  /** The active platform route path (e.g. `/platform/sql`). */
  readonly path: string;
  readonly className?: string;
}

const STEP_FIVE = CLINICAL_JOURNEY.find((step) => step.id === "govern");

const LINK_BASE =
  "inline-flex min-h-9 items-center break-words border px-2.5 py-1.5 text-xs transition-colors pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400";

const LINK_INACTIVE =
  "border-white/[0.08] bg-[#0d0e11] text-slate-300 hover:border-amber-500/50 hover:text-white";

const LINK_ACTIVE =
  "border-amber-400/70 bg-amber-500/15 font-semibold text-amber-100";

/**
 * Compact sibling workbench switcher rendered across `/platform/*` sub-pages.
 * Driven from `PLATFORM_TOOL_ITEMS` so labels and routes stay in sync with
 * the site navigation taxonomy.
 */
export function PlatformWorkbenchNav({
  path,
  className = "",
}: PlatformWorkbenchNavProps) {
  const isHubActive = path === "/platform";

  return (
    <nav
      aria-label="Platform workbenches"
      className={`section-isolate min-w-0 border border-white/[0.08] bg-[#13151a] px-3 py-2.5 sm:px-4 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-amber-400">
          Platform workbenches
        </span>
        {STEP_FIVE && (
          <IntentLink
            href={STEP_FIVE.href}
            className="inline-flex min-h-6 items-center text-xs text-slate-300 underline decoration-zinc-600 underline-offset-4 hover:text-white pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          >
            ← Step 5 of {CLINICAL_JOURNEY.length}: {STEP_FIVE.title}
          </IntentLink>
        )}
      </div>
      <ul className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
        <li className="min-w-0">
          <IntentLink
            href="/platform"
            aria-current={isHubActive ? "page" : undefined}
            className={`${LINK_BASE} ${isHubActive ? LINK_ACTIVE : LINK_INACTIVE}`}
          >
            Platform hub
          </IntentLink>
        </li>
        {PLATFORM_TOOL_ITEMS.map((item) => {
          const isActive = path === item.href;
          return (
            <li key={item.id} className="min-w-0">
              <IntentLink
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`${LINK_BASE} ${isActive ? LINK_ACTIVE : LINK_INACTIVE}`}
              >
                {item.title}
              </IntentLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
