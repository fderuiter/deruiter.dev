import { execFileSync } from "node:child_process";
import path from "node:path";

/**
 * Relative to the workspace root: where TypeDoc writes the reference markdown.
 * The folder is git-ignored; CI compiles it on every run instead (ADR 0023,
 * amended 2026-10-28).
 */
const API_REFERENCE_RELATIVE_PATH = path.join("docs", "reference", "api");

const typedocArguments = [
  "--no-install",
  "typedoc",
  "--options",
  "typedoc.json",
  "--disableSources",
];

export interface CompileDocumentationOptions {
  /**
   * Fail on any TypeDoc or validation warning, such as a `{@link}` to an
   * undocumented symbol. Defaults to `true` so local `npm run compile-docs`,
   * standalone `npx --no-install typedoc`, and `check-docs-drift` enforce
   * identical strictness.
   */
  strict?: boolean;
}

/** Compiles TypeDoc into the requested destination using `typedoc.json`. */
export function compileDocumentation(
  workspaceRoot: string,
  outputDirectory: string,
  { strict = true }: CompileDocumentationOptions = {}
): void {
  const npxCommand = process.platform === "win32" ? "npx.cmd" : "npx";
  const strictFlags = strict
    ? ["--treatWarningsAsErrors", "--treatValidationWarningsAsErrors"]
    : [
        "--treatWarningsAsErrors",
        "false",
        "--treatValidationWarningsAsErrors",
        "false",
      ];
  execFileSync(
    npxCommand,
    [...typedocArguments, ...strictFlags, "--out", outputDirectory],
    {
      cwd: workspaceRoot,
      stdio: "inherit",
      shell: process.platform === "win32",
    }
  );
}

if (require.main === module) {
  compileDocumentation(
    process.cwd(),
    path.join(process.cwd(), API_REFERENCE_RELATIVE_PATH),
    { strict: true }
  );
  console.log(
    `Compiled the API reference into ${API_REFERENCE_RELATIVE_PATH}.`
  );
}
