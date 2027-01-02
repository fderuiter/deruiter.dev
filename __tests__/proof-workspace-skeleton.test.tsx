// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ProofWorkspaceSkeleton } from "../app/proof/ProofWorkspaceSkeleton";

describe("ProofWorkspaceSkeleton (#589)", () => {
  afterEach(() => {
    cleanup();
  });

  it("disables the Share, Custom Studio, Export, and Field Manual toolbar buttons while the real workspace is still loading", () => {
    render(<ProofWorkspaceSkeleton />);

    // Regression: these buttons previously rendered as fully interactive,
    // focusable controls with no onClick/disabled state while the real
    // ProofWorkspaceClient (dynamically imported with ssr:false) was still
    // mounting -- a keyboard/screen-reader user tabbing during that window
    // reached buttons that silently did nothing, and FieldManualButton eagerly
    // bundled all 16 game manuals into the initial /proof payload.
    const shareBtn = screen.getByRole("button", { name: /share/i });
    const customStudioBtn = screen.getByRole("button", {
      name: /custom studio/i,
    });
    const exportBtn = screen.getByRole("button", { name: /export/i });
    const fieldManualBtn = screen.getByRole("button", {
      name: /open field manual for logical proof canvas/i,
    });

    for (const btn of [shareBtn, customStudioBtn, exportBtn, fieldManualBtn]) {
      expect((btn as HTMLButtonElement).disabled).toBe(true);
      expect(btn.getAttribute("aria-disabled")).toBe("true");
    }
  });

  it("does not import FieldManualButton so the skeleton stays lightweight", () => {
    const source = readFileSync(
      path.resolve(process.cwd(), "app/proof/ProofWorkspaceSkeleton.tsx"),
      "utf8"
    );
    expect(source).not.toContain("FieldManualButton");
  });
});
