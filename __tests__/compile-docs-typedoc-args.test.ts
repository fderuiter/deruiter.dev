// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const { execFileSyncMock } = vi.hoisted(() => ({ execFileSyncMock: vi.fn() }));

vi.mock("node:child_process", () => ({
  execFileSync: execFileSyncMock,
  default: { execFileSync: execFileSyncMock },
}));

// Regression coverage for #654 and OpenAPI/TypeDoc barrel governance:
// TypeDoc resolves explicit public barrel entry points from typedoc.json,
// disables source line links (--disableSources), and enforces identical strict
// warning flags locally and in CI.
describe("compile-docs TypeDoc invocation", () => {
  it("loads typedoc.json, disables source links, and enforces strict warnings by default", async () => {
    const { compileDocumentation } = await import("../scripts/compile-docs");
    execFileSyncMock.mockReset();

    compileDocumentation("/workspace", "docs");

    expect(execFileSyncMock).toHaveBeenCalledTimes(1);
    const [, cliArgs] = execFileSyncMock.mock.calls[0] as [string, string[]];

    expect(cliArgs).toContain("--options");
    expect(cliArgs).toContain("typedoc.json");
    expect(cliArgs).toContain("--disableSources");
    expect(cliArgs).toContain("--treatWarningsAsErrors");
    expect(cliArgs).toContain("--treatValidationWarningsAsErrors");
    expect(cliArgs).not.toContain("--sourceLinkTemplate");
    expect(cliArgs).not.toContain("--gitRevision");
    expect(cliArgs.slice(-2)).toEqual(["--out", "docs"]);
  });

  it("supports explicit strict: true and strict: false overrides", async () => {
    const { compileDocumentation } = await import("../scripts/compile-docs");
    execFileSyncMock.mockReset();

    compileDocumentation("/workspace", "out", { strict: false });
    compileDocumentation("/workspace", "out", { strict: true });

    const [[, relaxed], [, strict]] = execFileSyncMock.mock.calls as [
      [string, string[]],
      [string, string[]],
    ];
    expect(relaxed).toEqual(
      expect.arrayContaining([
        "--treatWarningsAsErrors",
        "false",
        "--treatValidationWarningsAsErrors",
        "false",
      ])
    );
    expect(strict).toContain("--treatWarningsAsErrors");
    expect(strict).toContain("--treatValidationWarningsAsErrors");
    expect(strict).not.toContain("false");
    expect(strict.slice(-2)).toEqual(["--out", "out"]);
  });

  it("configures typedoc.json with resolve strategy, readme: none, mermaid highlighting, and strict warnings", () => {
    const typedocConfigPath = path.resolve(__dirname, "..", "typedoc.json");
    const typedocConfig = JSON.parse(
      fs.readFileSync(typedocConfigPath, "utf8")
    ) as Record<string, unknown>;

    expect(typedocConfig.entryPointStrategy).toBe("resolve");
    expect(typedocConfig.readme).toBe("none");
    expect(typedocConfig.disableSources).toBe(true);
    expect(typedocConfig.treatWarningsAsErrors).toBe(true);
    expect(typedocConfig.treatValidationWarningsAsErrors).toBe(true);
    expect(typedocConfig.highlightLanguages).toContain("mermaid");
    expect(typedocConfig.entryPoints).toContain("lib/*/index.ts");
  });
});
