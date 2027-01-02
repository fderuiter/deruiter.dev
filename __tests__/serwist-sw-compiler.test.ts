// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildServiceWorker } from "../scripts/build-sw";

describe("post-build Serwist service worker compiler (scripts/build-sw.ts)", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempWorkspace(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "build-sw-test-"));
    tempDirs.push(dir);
    return dir;
  }

  it("bundles sw.ts into public/sw.js with precache manifest exclusions and never emits public/sw.js.map", async () => {
    const root = makeTempWorkspace();
    const swSrc = path.join(root, "app", "sw.ts");
    const staticDir = path.join(root, ".next", "static");
    const publicDir = path.join(root, "public");

    fs.mkdirSync(path.dirname(swSrc), { recursive: true });
    fs.writeFileSync(
      swSrc,
      `declare const self: { __SW_MANIFEST?: Array<{ url: string; revision: string | null }> };
export const manifest = self.__SW_MANIFEST ?? [];
console.log("SW_MANIFEST_COUNT", manifest.length);
`
    );

    // Populate .next/static with included and excluded assets
    fs.mkdirSync(path.join(staticDir, "chunks"), { recursive: true });
    fs.mkdirSync(path.join(staticDir, "media"), { recursive: true });
    fs.writeFileSync(
      path.join(staticDir, "chunks", "app-shell.css"),
      "body { color: #f4f4f6; }"
    );
    fs.writeFileSync(
      path.join(staticDir, "chunks", "app-shell.js"),
      "console.log('chunk');"
    );
    fs.writeFileSync(
      path.join(staticDir, "chunks", "app-shell.js.map"),
      '{"version":3}'
    );
    fs.writeFileSync(
      path.join(staticDir, "chunks", "manifest-abc.js"),
      "self.__MANIFEST={};"
    );
    fs.writeFileSync(
      path.join(staticDir, "media", "inter-latin.woff2"),
      "font-bytes"
    );
    fs.writeFileSync(
      path.join(staticDir, "media", "duckdb-eh.abc123.wasm"),
      "wasm-bytes"
    );
    fs.writeFileSync(
      path.join(staticDir, "media", "duckdb-browser-eh.worker.abc123.js"),
      "worker-bytes"
    );
    fs.writeFileSync(
      path.join(staticDir, "media", "parquet.duckdb_extension.abc123.wasm"),
      "ext-bytes"
    );
    fs.writeFileSync(
      path.join(staticDir, "media", "json.duckdb_extension.abc123.wasm"),
      "ext-bytes"
    );

    // Populate public/ with included assets, excluded videos/, and a stale sw.js.map
    fs.mkdirSync(path.join(publicDir, "videos"), { recursive: true });
    fs.writeFileSync(path.join(publicDir, "favicon.ico"), "ico");
    fs.writeFileSync(path.join(publicDir, "videos", "trailer.mp4"), "video");
    fs.writeFileSync(path.join(publicDir, "sw.js.map"), "stale-map");

    const result = await buildServiceWorker({ rootDir: root });

    expect(result.swDest).toBe(path.join(publicDir, "sw.js"));
    expect(result.bytes).toBeGreaterThan(0);
    expect(fs.existsSync(result.swDest)).toBe(true);
    expect(fs.existsSync(path.join(publicDir, "sw.js.map"))).toBe(false);

    const output = fs.readFileSync(result.swDest, "utf8");
    expect(output).toContain("/_next/static/chunks/app-shell.css");
    expect(output).toContain("/_next/static/media/inter-latin.woff2");
    expect(output).toContain("/favicon.ico");

    // Excluded assets must never appear in the precache manifest
    expect(output).not.toContain("/videos/trailer.mp4");
    expect(output).not.toContain(".map");
    expect(output).not.toContain("manifest-abc.js");
    expect(output).not.toContain("duckdb-eh.abc123.wasm");
    expect(output).not.toContain("duckdb-browser-eh.worker.abc123.js");
    expect(output).not.toContain("parquet.duckdb_extension.abc123.wasm");
    expect(output).not.toContain("json.duckdb_extension.abc123.wasm");
  });
});
