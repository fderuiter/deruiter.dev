"use client";

import { useId, useState } from "react";
import {
  RANDOMIZATION_CODE_CAPABILITIES,
  RANDOMIZATION_CODE_LANGUAGES,
  RANDOMIZATION_DYNAMIC_PLAN_ISSUE_TEXT,
  checkDynamicPlanSupport,
  decideRandomizationCodeExport,
  type RandomizationArtifact,
  type RandomizationCodeLanguage,
  type RandomizationCodeMode,
  type RandomizationCodeRefusal,
  type RandomizationExportGate,
  type RandomizationExportStudy,
  type RandomizationRequest,
} from "@/lib/randomization";
import { copyToClipboard } from "@/lib/clipboard";
import { downloadFile } from "@/lib/download";
import { useAnnouncer } from "@/components/providers/A11yProvider";
import { BUTTON } from "./RandomizationStageEditors";
import { ScrollableRegion } from "@/components/ui/ScrollableRegion";

/** Why the code actions are unavailable, in words. */
function refusalText(code: RandomizationCodeRefusal): string {
  switch (code) {
    case "EXPLORATION_EXPORT_BLOCKED":
      return "An exploration can't be exported as code. Promote it to a plan for this study first.";
    case "FULL_DISCLOSURE_REQUIRED":
      return "Scripts carry every treatment assignment. Unmask the treatment column to export them.";
    case "FULL_DISCLOSURE_NOT_ACKNOWLEDGED":
      return "Acknowledge full treatment disclosure above to export scripts.";
    case "USE_NOTICE_REQUIRED":
      return "Acknowledge the use notice before exporting scripts.";
    case "CODE_MODE_NOT_QUALIFIED":
      return "This mode isn't qualified for this language. Choose static.";
    case "DYNAMIC_PLAN_UNSUPPORTED":
      return "This plan has no dynamic script. Choose static.";
    case "ARTIFACT_NOT_REPRODUCIBLE":
      return "The engine doesn't reproduce these rows from the plan, so no dynamic script was written. Run the plan again, or choose static.";
    case "UNREPRESENTABLE_TEXT":
      return "A value holds a character no script language can store exactly, so no script was written.";
    case "VALUE_TOO_LONG_FOR_SAS":
      return "A value is longer than SAS can hold in one variable, so no SAS script was written.";
    default:
      return "This export isn't available.";
  }
}

const EVIDENCE_TEXT = {
  "executed-when-runtime-present":
    "The repository's tests run this script and its companion test whenever the runtime is installed.",
  "syntax-only":
    "Syntax only: the structure is tested, but the licensed runtime has not run it.",
} as const;

const MODE_LABEL = {
  static: "Static",
  dynamic: "Dynamic",
  both: "Static and dynamic",
} as const;

/**
 * Static R, Python, SAS and Stata scripts of the reviewed artifact
 * (#4012), and the dynamic Python block script where the plan supports it
 * (#4013). The preview, the clipboard and the ZIP all come from one
 * prepared script, so they hold the same characters. The generators and
 * JSZip load only when a script is asked for.
 */
export function CodeExportPanel({
  runKey,
  request,
  gate,
  study,
  prepareArtifact,
}: {
  /** Changes with every run, so a preview never outlives its artifact. */
  readonly runKey: number;
  /** The frozen request of the run, for the dynamic plan check. */
  readonly request: RandomizationRequest;
  readonly gate: RandomizationExportGate;
  readonly study: RandomizationExportStudy;
  readonly prepareArtifact: () => Promise<RandomizationArtifact | null>;
}) {
  const { announce } = useAnnouncer();
  const id = useId();
  const [language, setLanguage] = useState<RandomizationCodeLanguage>("python");
  const [chosenMode, setMode] = useState<RandomizationCodeMode>("static");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{
    readonly runKey: number;
    readonly language: RandomizationCodeLanguage;
    readonly mode: RandomizationCodeMode;
    readonly script: string;
    readonly scriptFile: string;
  } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const capability = RANDOMIZATION_CODE_CAPABILITIES[language];
  const planIssues = checkDynamicPlanSupport(request);
  const modeOffered = (entry: RandomizationCodeMode) =>
    entry === "static" ||
    (capability.modes[entry].available && planIssues.length === 0);
  // A language or plan without a dynamic script falls back to static.
  const mode: RandomizationCodeMode = modeOffered(chosenMode)
    ? chosenMode
    : "static";
  const modeNote = (entry: "dynamic" | "both") => {
    const status = capability.modes[entry];
    if (!status.available) return status.reason;
    if (planIssues.length > 0) {
      return planIssues
        .map((issue) => RANDOMIZATION_DYNAMIC_PLAN_ISSUE_TEXT[issue])
        .join(" ");
    }
    return status.scope;
  };
  const decision = decideRandomizationCodeExport({
    language,
    mode,
    gate,
    request,
  });
  const shown =
    preview &&
    preview.runKey === runKey &&
    preview.language === language &&
    preview.mode === mode
      ? preview
      : null;

  const prepare = async () => {
    const artifact = await prepareArtifact();
    if (!artifact) return null;
    const code = await import("@/lib/randomization/code-generation");
    return { artifact, code };
  };

  const withBusy = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch {
      setProblem("The script could not be built.");
      announce("The script could not be built.", "assertive");
    } finally {
      setBusy(false);
    }
  };

  const scriptFor = async () => {
    if (shown) return shown;
    const loaded = await prepare();
    if (!loaded) return null;
    const prepared = loaded.code.prepareRandomizationCode({
      artifact: loaded.artifact,
      study,
      gate,
      language,
      mode,
    });
    if (!prepared.allowed) {
      setProblem(refusalText(prepared.code));
      announce(refusalText(prepared.code), "assertive");
      return null;
    }
    const next = {
      runKey,
      language,
      mode,
      script: prepared.script,
      scriptFile: prepared.scriptFile,
    };
    setPreview(next);
    return next;
  };

  const showCode = () =>
    withBusy(async () => {
      const next = await scriptFor();
      if (next) announce(`Showing ${next.scriptFile}.`);
    });

  const copyCode = () =>
    withBusy(async () => {
      const next = await scriptFor();
      if (!next) return;
      await copyToClipboard(next.script);
      announce(`Copied ${next.scriptFile} to the clipboard.`);
    });

  const downloadPackage = () =>
    withBusy(async () => {
      const loaded = await prepare();
      if (!loaded) return;
      const prepared = await loaded.code.prepareRandomizationCodePackage({
        artifact: loaded.artifact,
        study,
        gate,
        language,
        mode,
      });
      if (!prepared.allowed) {
        setProblem(refusalText(prepared.code));
        announce(refusalText(prepared.code), "assertive");
        return;
      }
      downloadFile(prepared.content, prepared.filename, {
        mimeType: prepared.mimeType,
      });
      announce(`Downloaded ${prepared.filename}.`);
    });

  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="min-w-0 space-y-3 rounded border border-white/[0.08] p-3"
    >
      <h5 id={`${id}-heading`} className="text-sm font-semibold text-slate-100">
        Code export
      </h5>
      <p className="text-sm text-slate-400">
        A static script holds the reviewed rows as literal data. A dynamic
        script recomputes them from the seed and checks its output against the
        same rows. Each package has a companion test, the exact test_data.csv
        and a manifest.
      </p>
      <fieldset className="min-w-0">
        <legend className="text-sm text-slate-200">Language</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {RANDOMIZATION_CODE_LANGUAGES.map((entry) => (
            <label
              key={entry}
              className="flex min-h-12 items-center gap-2 rounded border border-white/[0.08] px-3 text-sm text-slate-200"
            >
              <input
                type="radio"
                name={`${id}-language`}
                className="h-5 w-5"
                checked={language === entry}
                onChange={() => {
                  setLanguage(entry);
                  setProblem(null);
                }}
              />
              {RANDOMIZATION_CODE_CAPABILITIES[entry].label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="text-sm text-slate-200">Mode</legend>
        <div className="mt-1 space-y-1">
          <label className="flex min-h-12 items-center gap-2 text-sm text-slate-200">
            <input
              type="radio"
              name={`${id}-mode`}
              className="h-5 w-5"
              checked={mode === "static"}
              onChange={() => {
                setMode("static");
                setProblem(null);
              }}
            />
            {MODE_LABEL.static}
          </label>
          {(["dynamic", "both"] as const).map((entry) => {
            const offered = modeOffered(entry);
            return (
              <div key={entry} className="min-w-0">
                <label
                  className={`flex min-h-12 items-center gap-2 text-sm ${offered ? "text-slate-200" : "text-slate-400"}`}
                >
                  <input
                    type="radio"
                    name={`${id}-mode`}
                    className="h-5 w-5"
                    checked={mode === entry}
                    disabled={!offered}
                    aria-describedby={`${id}-${entry}-note`}
                    onChange={() => {
                      setMode(entry);
                      setProblem(null);
                    }}
                  />
                  {MODE_LABEL[entry]}
                  {offered ? "" : " (unavailable)"}
                </label>
                <p
                  id={`${id}-${entry}-note`}
                  className="text-xs text-slate-400"
                >
                  {modeNote(entry)}
                </p>
              </div>
            );
          })}
        </div>
      </fieldset>
      <p className="text-sm text-slate-300">
        {capability.label}: {capability.runtime}, {capability.dependencies}.{" "}
        {EVIDENCE_TEXT[capability.modes.static.evidence]}
      </p>
      {capability.limitations.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-slate-400">
          {capability.limitations.map((limitation) => (
            <li key={limitation}>{limitation}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${BUTTON} min-w-12`}
          disabled={!decision.allowed || busy}
          onClick={() => void showCode()}
        >
          Show code
        </button>
        <button
          type="button"
          className={`${BUTTON} min-w-12`}
          disabled={!decision.allowed || busy}
          onClick={() => void copyCode()}
        >
          Copy code
        </button>
        <button
          type="button"
          className={`${BUTTON} min-w-12`}
          disabled={!decision.allowed || busy}
          onClick={() => void downloadPackage()}
        >
          Download {capability.label} package (ZIP)
        </button>
      </div>
      {!decision.allowed && (
        <p className="text-sm text-slate-400">{refusalText(decision.code)}</p>
      )}
      {problem && (
        <p role="alert" className="text-sm text-amber-200">
          {problem}
        </p>
      )}
      {shown && (
        <ScrollableRegion
          as="pre"
          aria-label={`${shown.scriptFile} preview`}
          className="max-h-80 min-w-0 overflow-auto rounded border border-white/[0.08] bg-[#0d0e11] p-3 font-mono text-xs text-slate-200"
        >
          {shown.script}
        </ScrollableRegion>
      )}
    </section>
  );
}
