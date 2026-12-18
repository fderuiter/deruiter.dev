// @vitest-environment node
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_BUDGETS,
  detectPhoneViewChunk,
  discoverPhoneViewModules,
  inspectBundleChunks,
  resolveChunkBudget,
} from "@/lib/dx";

function createIncompressibleJs(targetRawBytes: number, prefix = ""): string {
  // Base64 of random bytes compresses poorly, yielding predictable gzip sizes.
  const payload = crypto.randomBytes(targetRawBytes).toString("base64");
  return `${prefix}\nconst __PAYLOAD__ = "${payload}";\n`;
}

describe("bundle-guard per-view Arcade phone chunk budgets (#2366)", () => {
  const tempDirs: string[] = [];

  function makeTempWorkspace(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bundle-guard-phone-"));
    tempDirs.push(dir);
    fs.mkdirSync(path.join(dir, ".next", "static", "chunks"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(dir, ".next", "build-manifest.json"),
      JSON.stringify({
        rootMainFiles: ["static/chunks/main-app.js"],
        polyfillFiles: [],
        pages: {},
      }),
      "utf-8"
    );
    fs.writeFileSync(
      path.join(dir, ".next", "static", "chunks", "main-app.js"),
      "console.log('main');",
      "utf-8"
    );
    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces a 150 KB gzip default ceiling for phone view chunks and 400 KB for initial shared chunks", () => {
    expect(DEFAULT_BUDGETS.maxPhoneViewChunkGzip).toBe(150 * 1024);
    expect(DEFAULT_BUDGETS.maxInitialSharedGzip).toBe(400 * 1024);
  });

  it("discovers real phone view modules wired through components/<game>/views/PhoneView and defineGameViews", () => {
    const views = discoverPhoneViewModules(process.cwd());
    expect(views.some((v) => v.game === "retro-labyrinth")).toBe(true);
    const retro = views.find((v) => v.game === "retro-labyrinth");
    expect(retro?.viewName).toBe("retro-labyrinth/PhoneView");
  });

  it("detects phone view chunks while excluding initial, session, and engine chunks", () => {
    expect(
      detectPhoneViewChunk(
        "static/chunks/components_retro-labyrinth_views_PhoneView_tsx.abc123.js",
        "export function PhoneView() {}",
        false
      )
    ).toBe("retro-labyrinth/PhoneView");

    expect(
      detectPhoneViewChunk(
        "static/chunks/components_retro-labyrinth_views_PhoneView_tsx.abc123.js",
        "export function PhoneView() {}",
        true
      )
    ).toBeNull();

    expect(
      detectPhoneViewChunk(
        "static/chunks/RetroLabyrinthSession.abc123.js",
        "export function RetroLabyrinthCabinetSession() {}",
        false
      )
    ).toBeNull();

    expect(
      detectPhoneViewChunk(
        "static/chunks/lib_arcade_core_engine.abc123.js",
        "export class ArcadeEngine {}",
        false
      )
    ).toBeNull();

    const resolved = resolveChunkBudget(
      "static/chunks/991.abc123.js",
      "// components/patty-drive-thru/views/PhoneView.tsx\nexport default {}",
      false
    );
    expect(resolved.phoneViewName).toBe("patty-drive-thru/PhoneView");
    expect(resolved.budget).toBe(DEFAULT_BUDGETS.maxPhoneViewChunkGzip);
  });

  it("passes a phone view chunk under 150 KB gzip and fails an oversized one naming the offending view", () => {
    const root = makeTempWorkspace();
    const chunksDir = path.join(root, ".next", "static", "chunks");

    // Passing phone view chunk (~2 KB gzip)
    fs.writeFileSync(
      path.join(
        chunksDir,
        "components_retro-labyrinth_views_PhoneView_tsx.pass.js"
      ),
      "export function PhoneView() { return 'ok'; }",
      "utf-8"
    );

    const passReport = inspectBundleChunks(root);
    expect(passReport.violations).toEqual([]);
    expect(
      passReport.chunks.find((c) => c.phoneView === "retro-labyrinth/PhoneView")
    ).toBeDefined();

    // Oversized phone view chunk (> 150 KB gzip, < 350 KB global chunk ceiling)
    fs.writeFileSync(
      path.join(
        chunksDir,
        "components_patty-drive-thru_views_PhoneView_tsx.fail.js"
      ),
      createIncompressibleJs(175 * 1024),
      "utf-8"
    );

    // Large shared session chunk (~180 KB gzip) must NOT trigger the 150 KB phone view ceiling
    fs.writeFileSync(
      path.join(chunksDir, "PattyDriveThruSession.shared.js"),
      createIncompressibleJs(175 * 1024),
      "utf-8"
    );

    const failReport = inspectBundleChunks(root);
    expect(failReport.violations).toHaveLength(1);
    expect(failReport.violations[0]).toContain("patty-drive-thru/PhoneView");
    expect(failReport.violations[0]).toContain("150 kB");
  });

  it("detects hashed phone view chunks via react-loadable-manifest.json and sourcemaps", () => {
    const root = makeTempWorkspace();
    const chunksDir = path.join(root, ".next", "static", "chunks");

    fs.writeFileSync(
      path.join(root, ".next", "react-loadable-manifest.json"),
      JSON.stringify({
        "components/arcade/Client.tsx -> @/components/laser-loon/views/PhoneView":
          {
            id: 42,
            files: ["static/chunks/42.hashed.js"],
          },
      }),
      "utf-8"
    );
    fs.writeFileSync(
      path.join(chunksDir, "42.hashed.js"),
      createIncompressibleJs(175 * 1024),
      "utf-8"
    );

    fs.writeFileSync(
      path.join(chunksDir, "99.mapped.js"),
      createIncompressibleJs(175 * 1024),
      "utf-8"
    );
    fs.writeFileSync(
      path.join(chunksDir, "99.mapped.js.map"),
      JSON.stringify({
        version: 3,
        sources: [
          "webpack://_N_E/./components/trial-and-error/views/PhoneView.tsx",
        ],
      }),
      "utf-8"
    );

    const report = inspectBundleChunks(root);
    expect(report.violations).toHaveLength(2);
    expect(
      report.violations.some((v) => v.includes("laser-loon/PhoneView"))
    ).toBe(true);
    expect(
      report.violations.some((v) => v.includes("trial-and-error/PhoneView"))
    ).toBe(true);
  });
});
