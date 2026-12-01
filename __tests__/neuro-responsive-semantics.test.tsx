// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { SCENARIOS } from "@/lib/neuro";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("NeuroRecon narrow-screen and symbol regressions (#1224)", () => {
  it("QA cards are single-column below 480px", () => {
    const src = read("components/neuro/NeuroMetricsPanel.tsx");
    expect(src).toMatch(/grid-cols-1 min-\[480px\]:grid-cols-2/);
    expect(src).not.toMatch(/"grid grid-cols-2 /);
  });

  it("card headers wrap and cards allow shrinking", () => {
    const src = read("components/neuro/NeuroMetricsPanel.tsx");
    expect(src).toContain("flex-wrap");
    expect(src).toContain("min-w-0");
  });

  it("does not ship raw TeX delimiters in visitor-facing copy", () => {
    const texPattern =
      /\$[^$\n]*[\\^_][^$\n]*\$|\\\(|\\\)|\\leftrightarrow|\\chi/;
    for (const rel of [
      "components/neuro/NeuroFieldManual.tsx",
      "components/neuro/NeuroMetricsPanel.tsx",
    ]) {
      expect(read(rel), rel).not.toMatch(texPattern);
    }
    for (const sc of Object.values(SCENARIOS)) {
      const text = [sc.defectDescription, ...Object.values(sc.lore)].join(" ");
      expect(text, sc.id).not.toMatch(texPattern);
    }
  });

  it("keeps a single h1 in app/neuro/page.tsx and uses h2 for the scenario title in NeuroReconClient", () => {
    const pageSrc = read("app/neuro/page.tsx");
    const clientSrc = read("components/neuro/NeuroReconClient.tsx");
    expect(pageSrc.match(/<h1\b/g)).toHaveLength(1);
    expect(clientSrc.match(/<h1\b/g)).toBeNull();
    expect(clientSrc).toMatch(
      /<h2[^>]*>\s*\{currentScenario\.title\}\s*<\/h2>/
    );
  });

  it("renders mobile bottom tabs (Canvas, QA, ROI, Terminal) below 768px with 44px touch targets and safe-area inset", () => {
    const clientSrc = read("components/neuro/NeuroReconClient.tsx");
    expect(clientSrc).toContain('data-testid="neuro-mobile-tabs"');
    expect(clientSrc).toContain("md:hidden fixed inset-x-0 bottom-0");
    expect(clientSrc).toContain("env(safe-area-inset-bottom)");
    for (const label of ["Canvas", "QA", "ROI", "Terminal"]) {
      expect(clientSrc).toContain(`label: "${label}"`);
    }
  });
});
