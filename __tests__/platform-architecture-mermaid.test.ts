// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import { launchChromiumWithFallback } from "../lib/dx/browser-launch";
import {
  ARCHITECTURE_NOTATIONS,
  ARCHITECTURE_VIEWS,
  architectureMermaid,
  architectureView,
} from "../lib/platform-architecture";

describe("platform architecture diagrams (#3558)", () => {
  it("renders every view and notation through the strict Mermaid engine", async () => {
    const sources = ARCHITECTURE_VIEWS.flatMap((view) =>
      ARCHITECTURE_NOTATIONS.map((notation) => ({
        id: `${view.id}-${notation.id}`,
        source: architectureMermaid(architectureView(view.id), notation.id),
      }))
    );
    const browser = await launchChromiumWithFallback();
    try {
      const page = await browser.newPage();
      await page.setContent("<!doctype html><html><body></body></html>");
      await page.addScriptTag({
        path: path.join(
          process.cwd(),
          "node_modules/mermaid/dist/mermaid.min.js"
        ),
      });
      const failures = await page.evaluate(async (diagrams) => {
        const mermaid = (
          window as unknown as { mermaid: typeof import("mermaid").default }
        ).mermaid;
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
        const failed: string[] = [];
        for (const diagram of diagrams) {
          try {
            const host = document.createElement("div");
            document.body.append(host);
            const { svg } = await mermaid.render(
              `architecture-${diagram.id}`,
              diagram.source,
              host
            );
            host.remove();
            if (!svg.includes("<svg")) failed.push(`${diagram.id}: no svg`);
          } catch (error) {
            failed.push(`${diagram.id}: ${String(error)}`);
          }
        }
        return failed;
      }, sources);
      expect(failures).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);
});
