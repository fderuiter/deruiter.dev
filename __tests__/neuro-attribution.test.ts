// @vitest-environment node
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const ATTRIBUTION_PATH = path.join(ROOT, "public", "models", "ATTRIBUTION.md");
const NOTICE_PATH = path.join(ROOT, "NOTICE");
const ACKNOWLEDGMENTS_PATH = path.join(
  ROOT,
  "components",
  "acknowledgments",
  "AcknowledgmentsView.tsx"
);

const HISTORICAL_GLB_SHA256 =
  "075ded5b17a62da68b98e47237dd8fddfb5b0b004802570f2c98fe280a41c00e";
const HISTORICAL_OBJ_SHA256 =
  "b8050f596fa7d5124f39051165431cbdacdf50fba0171312bfa848f1e224f60b";

describe("NeuroRecon mesh attribution record (#3596)", () => {
  it("documents the procedural generator and distinguishes historical unverified binaries", () => {
    expect(fs.existsSync(ATTRIBUTION_PATH)).toBe(true);
    const content = fs.readFileSync(ATTRIBUTION_PATH, "utf8");

    // Current procedural generator path & license scope.
    expect(content).toContain("lib/neuro/mesh-generator.ts");
    expect(content).toContain("lib/neuro/internal/mesh-geometry.ts");
    expect(content).toContain("Apache-2.0");
    expect(content.toLowerCase()).toContain("no bundled reference scan");

    // Historical unverified binaries and inspected SHA-256 checksums.
    expect(content).toContain("brain-surface.glb");
    expect(content).toContain(HISTORICAL_GLB_SHA256);
    expect(content).toContain("brain.obj");
    expect(content).toContain(HISTORICAL_OBJ_SHA256);
    expect(content.toLowerCase()).toContain("unverified");
  });

  it("links the attribution record from NOTICE and the Acknowledgments page", () => {
    const notice = fs.readFileSync(NOTICE_PATH, "utf8");
    const acknowledgments = fs.readFileSync(ACKNOWLEDGMENTS_PATH, "utf8");

    expect(notice).toContain("public/models/ATTRIBUTION.md");
    expect(acknowledgments).toContain("/models/ATTRIBUTION.md");
  });

  it("retires the unverified binary meshes from public/models (#3598)", () => {
    expect(
      fs.existsSync(path.join(ROOT, "public", "models", "brain-surface.glb"))
    ).toBe(false);
    expect(
      fs.existsSync(path.join(ROOT, "public", "models", "brain.obj"))
    ).toBe(false);
  });
});
