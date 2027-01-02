// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { cruise, type IViolation } from "dependency-cruiser";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import type { IConfiguration } from "dependency-cruiser";

/**
 * The deep-module boundary rules in `.dependency-cruiser.cjs`, run against an
 * isolated fixture tree rather than the repository (#3613). Each fixture file
 * makes one import, so each expected violation names exactly one edge.
 */

const require = createRequire(import.meta.url);
const config: IConfiguration = require(
  path.resolve(process.cwd(), ".dependency-cruiser.cjs")
);

const FIXTURE: Record<string, string> = {
  "package.json": `${JSON.stringify(
    {
      name: "depcruise-fixture",
      private: true,
      dependencies: {
        "prod-dep": "^1.0.0",
      },
      devDependencies: {
        "dev-dep": "^1.0.0",
      },
    },
    null,
    2
  )}\n`,
  "node_modules/prod-dep/package.json":
    '{"name":"prod-dep","version":"1.0.0","main":"index.js"}\n',
  "node_modules/prod-dep/index.js": "module.exports = 1;\n",
  "node_modules/dev-dep/package.json":
    '{"name":"dev-dep","version":"1.0.0","main":"index.js"}\n',
  "node_modules/dev-dep/index.js": "module.exports = 2;\n",
  "node_modules/undeclared-pkg/package.json":
    '{"name":"undeclared-pkg","version":"1.0.0","main":"index.js"}\n',
  "node_modules/undeclared-pkg/index.js": "module.exports = 3;\n",
  // Two packages, each with a public entry point and a private internal.
  "lib/pkg/index.ts": 'export { impl } from "./internal/impl";\n',
  "lib/pkg/internal/impl.ts": "export const impl = 1;\n",
  "lib/pkg/internal/sibling.ts":
    'import { impl } from "./impl";\nexport const sibling = impl;\n',
  "lib/pkg/feature.ts":
    'import { impl } from "./internal/impl";\nexport const feature = impl;\n',
  "lib/other/index.ts": 'export { other } from "./internal/other";\n',
  "lib/other/internal/other.ts": "export const other = 2;\n",
  "lib/other/internal/reach.ts":
    'import { impl } from "../../pkg/internal/impl";\nexport const reach = impl;\n',
  "lib/other/through-entry.ts":
    'import { impl } from "../pkg/index";\nexport const through = impl;\n',
  // A root lib/ file belongs to no package.
  "lib/root-private.ts":
    'import { impl } from "./pkg/internal/impl";\nexport const rootPrivate = impl;\n',
  "lib/root-public.ts":
    'import { impl } from "./pkg/index";\nexport const rootPublic = impl;\n',
  "app/page-private.ts":
    'import { impl } from "../lib/pkg/internal/impl";\nexport const page = impl;\n',
  "app/page-public.ts":
    'import { impl } from "../lib/pkg/index";\nexport const page = impl;\n',
  "__tests__/private.test.ts":
    'import { impl } from "../lib/pkg/internal/impl";\nexport const t = impl;\n',
  "__tests__/public.test.ts":
    'import { impl } from "../lib/pkg/index";\nexport const t = impl;\n',
  // Pure randomization engine purity checks (#3998).
  "lib/study-workspace/index.ts":
    "export const ws = 1;\nexport type WsType = number;\n",
  "lib/study-workspace/repository.ts": "export const repo = 1;\n",
  "lib/study-workspace/design.ts": "export const designOp = 1;\n",
  "components/clinical/BadWorkspaceBarrelBar.tsx":
    'import { ws } from "../../lib/study-workspace/index";\nexport const bad = ws;\n',
  "components/clinical/GoodWorkspaceDepth2Bar.tsx":
    'import { repo } from "../../lib/study-workspace/repository";\nimport type { WsType } from "../../lib/study-workspace/index";\nexport async function load(): Promise<WsType> { const mod = await import("../../lib/study-workspace/index"); return mod.ws + repo; }\n',
  "components/study-workspace/BadStudyStudioBarrel.tsx":
    'import { ws } from "../../lib/study-workspace/index";\nexport const bad = ws;\n',
  "components/study-workspace/GoodStudyStudioDepth2.tsx":
    'import { designOp } from "../../lib/study-workspace/design";\nimport type { WsType } from "../../lib/study-workspace/index";\nexport async function load(): Promise<WsType> { const mod = await import("../../lib/study-workspace/index"); return mod.ws + designOp; }\n',
  "components/study-workspace/lineage-protocol.ts":
    "export const VERSION = 1;\nexport type LineageResponse = { ok: boolean };\n",
  "components/study-workspace/lineage-host.ts":
    'import { VERSION } from "./lineage-protocol";\nexport const createHost = () => VERSION;\nexport type HostType = number;\n',
  "components/study-workspace/BadStaticLineageHostClient.tsx":
    'import { createHost } from "./lineage-host";\nexport const bad = createHost;\n',
  "components/study-workspace/GoodLineageProtocolClient.tsx":
    'import { VERSION } from "./lineage-protocol";\nimport type { HostType } from "./lineage-host";\nexport async function load(): Promise<HostType> { const mod = await import("./lineage-host"); return mod.createHost() + VERSION; }\n',
  "components/study-workspace/lineage.worker.ts":
    'import { createHost } from "./lineage-host";\nimport type { LineageResponse } from "./lineage-protocol";\nexport const ok = (): LineageResponse => ({ ok: createHost() > 0 });\n',
  // Clinical platform focused depth-2 entrypoints vs monolithic barrel.
  "lib/clinical-platform/index.ts":
    "export const cpBarrel = 1;\nexport type CpType = number;\n",
  "lib/clinical-platform/internal/governance/contracts/constants.ts":
    'export const CLASSIFICATION_ORDER = Object.freeze(["public", "internal"] as const);\n',
  "lib/clinical-platform/internal/lineage/constants.ts":
    'export const LINEAGE_STAGES = Object.freeze(["collected", "report"] as const);\n',
  "lib/clinical-platform/internal/quality/assess.ts":
    'import type { SdType } from "../../../study-data/index";\nexport const assess = (x: SdType): SdType => x;\n',
  "lib/clinical-platform/internal/portfolio/pipeline.ts":
    "export const pipeline = 1;\n",
  "lib/clinical-platform/internal/warehouse/schema.ts":
    "export const warehouseSchema = 1;\n",
  "lib/clinical-platform/internal/bad-study-data-leak.ts":
    'import { sd } from "../../study-data/index";\nexport const leakedSd = sd;\n',
  "lib/clinical-platform/internal/bad-randomization-leak.ts":
    'import { pure } from "../../randomization/index";\nexport const leakedRand = pure;\n',
  "lib/clinical-platform/internal/bad-pipeline-leak.ts":
    'import { pipeline } from "./portfolio/pipeline";\nexport const leakedPipe = pipeline;\n',
  "lib/clinical-platform/internal/bad-warehouse-leak.ts":
    'import { warehouseSchema } from "./warehouse/schema";\nexport const leakedWarehouse = warehouseSchema;\n',
  "lib/clinical-platform/governance.ts":
    'import { CLASSIFICATION_ORDER } from "./internal/governance/contracts/constants";\nimport { assess } from "./internal/quality/assess";\nexport const cpGov = assess(CLASSIFICATION_ORDER.length);\n',
  "lib/clinical-platform/presets.ts":
    'export { LINEAGE_STAGES } from "./internal/lineage/constants";\n',
  "lib/clinical-platform/explore.ts":
    'export { leakedSd } from "./internal/bad-study-data-leak";\n',
  "lib/clinical-platform/reporting.ts":
    'export { leakedRand } from "./internal/bad-randomization-leak";\n',
  "lib/clinical-platform/strategy.ts":
    'export { leakedPipe } from "./internal/bad-pipeline-leak";\n',
  "lib/clinical-platform/lineage.ts":
    'export { leakedWarehouse } from "./internal/bad-warehouse-leak";\n',
  "components/platform/BadPlatformBarrel.tsx":
    'import { cpBarrel } from "../../lib/clinical-platform/index";\nexport const bad = cpBarrel;\n',
  "app/platform/strategy/BadStrategyBarrel.tsx":
    'import { cpBarrel } from "../../../lib/clinical-platform/index";\nexport const bad = cpBarrel;\n',
  "components/platform/GoodPlatformDepth2.tsx":
    'import { cpGov } from "../../lib/clinical-platform/governance";\nimport type { CpType } from "../../lib/clinical-platform/index";\nexport async function load(): Promise<CpType> { const mod = await import("../../lib/clinical-platform/index"); return mod.cpBarrel + cpGov; }\n',
  "components/platform/platform.worker.ts":
    'import { cpBarrel } from "../../lib/clinical-platform/index";\nexport const workerCp = cpBarrel;\n',
  "components/platform/operations-session.ts":
    'import { cpBarrel } from "../../lib/clinical-platform/index";\nexport const sessionCp = cpBarrel;\n',
  "components/platform/study-warehouse.ts":
    'import { cpBarrel } from "../../lib/clinical-platform/index";\nexport const warehouseCp = cpBarrel;\n',
  "app/platform/sql/page.tsx":
    'import { cpBarrel } from "../../../lib/clinical-platform/index";\nexport const pageCp = cpBarrel;\n',
  "lib/study-data/index.ts":
    "export const sd = 1;\nexport type SdType = number;\n",
  "lib/study-data/metadata.ts": "export const meta = 1;\n",
  "lib/clinical-study-context.ts":
    'import { sd } from "./study-data/index";\nexport const ctx = sd;\n',
  "components/study-data/BadBarrelClient.tsx":
    'import { sd } from "../../lib/study-data/index";\nexport const bad = sd;\n',
  "app/clinical/BadWorkspace.tsx":
    'import { sd } from "../../lib/study-data/index";\nexport const bad = sd;\n',
  "components/study-data/GoodDepth2Client.tsx":
    'import { meta } from "../../lib/study-data/metadata";\nimport type { SdType } from "../../lib/study-data/index";\nexport async function load(): Promise<SdType> { const mod = await import("../../lib/study-data/index"); return mod.sd + meta; }\n',
  "components/study-data/pipeline.worker.ts":
    'import { sd } from "../../lib/study-data/index";\nexport const workerSd = sd;\n',
  "components/study-data/pipeline-session.ts":
    'import { sd } from "../../lib/study-data/index";\nexport const sessionSd = sd;\n',
  "app/study-data/page.tsx":
    'import { sd } from "../../lib/study-data/index";\nexport const pageSd = sd;\n',
  // CRF focused depth-2 entrypoints vs monolithic barrel.
  "lib/crf/index.ts":
    "export const crfBarrel = 1;\nexport type CrfType = number;\n",
  "lib/crf/core.ts": "export const crfCore = 1;\n",
  "lib/crf/conformance.ts": "export const crfConformance = 1;\n",
  "components/crf/BadCrfBarrel.tsx":
    'import { crfBarrel } from "../../lib/crf/index";\nexport const bad = crfBarrel;\n',
  "app/clinical/BadCrfRoute.tsx":
    'import { crfBarrel } from "../../lib/crf/index";\nexport const bad = crfBarrel;\n',
  "hooks/useBadCrfBarrel.ts":
    'import { crfBarrel } from "../lib/crf/index";\nexport const bad = crfBarrel;\n',
  "lib/clinical-trial-chaos/bad-crf.ts":
    'import { crfBarrel } from "../crf/index";\nexport const bad = crfBarrel;\n',
  "components/crf/GoodCrfFocused.tsx":
    'import { crfCore } from "../../lib/crf/core";\nimport { crfConformance } from "../../lib/crf/conformance";\nexport const good = crfCore + crfConformance;\n',
  "scripts/crf-cli-ok.ts":
    'import { crfBarrel } from "../lib/crf/index";\nexport const ok = crfBarrel;\n',
  // Services focused depth-2 entrypoints vs central barrel.
  "lib/services/index.ts":
    'export * from "./telemetry";\nexport type ServiceEnvelope = { ok: boolean };\n',
  "lib/services/telemetry.ts": "export const recordTelemetry = () => true;\n",
  "app/api/bad-services-barrel.ts":
    'import { recordTelemetry } from "../../lib/services/index";\nexport const bad = recordTelemetry;\n',
  "lib/bad-services-barrel-lib.ts":
    'import { recordTelemetry } from "./services/index";\nexport const bad = recordTelemetry;\n',
  "app/api/good-services-domain.ts":
    'import { recordTelemetry } from "../../lib/services/telemetry";\nimport type { ServiceEnvelope } from "../../lib/services/index";\nexport const ok = (): ServiceEnvelope => ({ ok: recordTelemetry() });\n',
  "scripts/services-cli-ok.ts":
    'import { recordTelemetry } from "../lib/services/index";\nexport const ok = recordTelemetry;\n',
  "__tests__/services-barrel-ok.test.ts":
    'import { recordTelemetry } from "../lib/services/index";\nexport const ok = recordTelemetry;\n',
  // Arcade cabinet wrappers: depth-2 game leaves vs root game barrels.
  "lib/arcade/index.ts": "export const arcadeShell = 1;\n",
  "lib/sample-game/index.ts":
    "export const engine = 1;\nexport type GameSetup = { seed: number };\n",
  "lib/sample-game/tutorial.ts": "export const TUTORIAL = { id: 'sample' };\n",
  "components/arcade/BadGameBarrelClient.tsx":
    'import { engine } from "../../lib/sample-game/index";\nexport const bad = engine;\n',
  "components/arcade/GoodGameLeafClient.tsx":
    'import { arcadeShell } from "../../lib/arcade/index";\nimport { TUTORIAL } from "../../lib/sample-game/tutorial";\nimport type { GameSetup } from "../../lib/sample-game/index";\nexport async function load(): Promise<GameSetup> { const mod = await import("../../lib/sample-game/index"); return { seed: arcadeShell + mod.engine + TUTORIAL.id.length }; }\n',
  "components/providers/theme.ts": "export const theme = 1;\n",
  "components/randomization/randomization.worker.ts": "export const w = 1;\n",
  "lib/randomization/internal/pure.ts": "export const pure = 1;\n",
  "lib/randomization/index.ts": 'export { pure } from "./internal/pure";\n',
  "lib/randomization/internal/bad-workspace.ts":
    'import { ws } from "../../study-workspace/index";\nexport const x = ws;\n',
  "lib/randomization/internal/bad-study-data.ts":
    'import { sd } from "../../study-data/index";\nexport const x = sd;\n',
  "lib/randomization/internal/bad-app.ts":
    'import { page } from "../../../app/page-public";\nexport const x = page;\n',
  "lib/randomization/internal/bad-provider.ts":
    'import { theme } from "../../../components/providers/theme";\nexport const x = theme;\n',
  "lib/randomization/internal/bad-worker.ts":
    'import { w } from "../../../components/randomization/randomization.worker";\nexport const x = w;\n',
  // Manifest declaration and scope boundary checks.
  "app/uses-prod.ts": 'import prod from "prod-dep";\nexport const p = prod;\n',
  "app/uses-dev.ts": 'import dev from "dev-dep";\nexport const d = dev;\n',
  "app/uses-undeclared.ts":
    'import u from "undeclared-pkg";\nexport const x = u;\n',
  "app/uses-missing.ts":
    'import m from "./missing-local-module";\nexport const x = m;\n',
  "__tests__/uses-dev.test.ts":
    'import dev from "dev-dep";\nexport const d = dev;\n',
  "__tests__/uses-undeclared.test.ts":
    'import u from "undeclared-pkg";\nexport const x = u;\n',
  "scripts/uses-dev.ts": 'import dev from "dev-dep";\nexport const d = dev;\n',
  "config/uses-dev.mjs": 'import dev from "dev-dep";\nexport const d = dev;\n',
  "config/uses-undeclared.mjs":
    'import u from "undeclared-pkg";\nexport const x = u;\n',
  // Server-only privacy and moderation-server isolation from client-reachable modules.
  "lib/privacy.ts": "export const hashIp = () => 'hash';\n",
  "lib/moderation.ts": "export const validate = () => true;\n",
  "lib/moderation-server.ts":
    'import { hashIp } from "./privacy";\nimport { validate } from "./moderation";\nexport const limitReq = () => ({ hash: hashIp(), ok: validate() });\n',
  "lib/schemas.ts":
    'import { validate } from "./moderation";\nexport const schema = validate;\n',
  "lib/client-transitive-leak.ts":
    'import { limitReq } from "./moderation-server";\nexport const leaked = limitReq;\n',
  "components/BadPrivacyClient.tsx":
    'import { hashIp } from "../lib/privacy";\nexport const bad = hashIp;\n',
  "components/BadTransitiveClient.tsx":
    'import { leaked } from "../lib/client-transitive-leak";\nexport const bad = leaked;\n',
  "hooks/useBadModerationServer.ts":
    'import { limitReq } from "../lib/moderation-server";\nexport const bad = limitReq;\n',
  "components/GoodSchemaClient.tsx":
    'import { schema } from "../lib/schemas";\nexport const good = schema;\n',
  "app/api/good-server-route.ts":
    'import { limitReq } from "../../lib/moderation-server";\nexport const ok = limitReq;\n',
};

let fixtureDir = "";
let violations: IViolation[] = [];

function violationsFrom(file: string) {
  return violations
    .filter((v) => v.from === file)
    .map((v) => ({ rule: v.rule.name, to: v.to }));
}

beforeAll(async () => {
  fixtureDir = mkdtempSync(path.join(tmpdir(), "depcruise-boundaries-"));
  for (const [file, source] of Object.entries(FIXTURE)) {
    const target = path.join(fixtureDir, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, source);
  }
  const result = await cruise(
    ["lib", "app", "components", "hooks", "__tests__", "scripts", "config"],
    {
      baseDir: fixtureDir,
      validate: true,
      doNotFollow: config.options?.doNotFollow,
      enhancedResolveOptions: config.options?.enhancedResolveOptions,
      ruleSet: {
        forbidden: config.forbidden,
      },
    }
  );
  if (typeof result.output === "string") {
    throw new Error("dependency-cruiser returned a report, not a result");
  }
  violations = result.output.summary.violations;
});

afterAll(() => {
  if (fixtureDir) rmSync(fixtureDir, { recursive: true, force: true });
});

describe("deep-module boundary rules", () => {
  it("rejects a root lib/ file importing a package internal (#3613)", () => {
    expect(violationsFrom("lib/root-private.ts")).toEqual([
      {
        rule: "entrypoint-boundary-from-app",
        to: "lib/pkg/internal/impl.ts",
      },
    ]);
  });

  it("rejects app code importing a package internal", () => {
    expect(violationsFrom("app/page-private.ts")).toEqual([
      {
        rule: "entrypoint-boundary-from-app",
        to: "lib/pkg/internal/impl.ts",
      },
    ]);
  });

  it("rejects a test importing a package internal", () => {
    expect(
      violationsFrom("__tests__/private.test.ts").map((v) => v.rule)
    ).toContain("tests-through-entrypoints");
  });

  it("rejects one package reaching into another package's internals", () => {
    expect(violationsFrom("lib/other/internal/reach.ts")).toEqual([
      {
        rule: "entrypoint-boundary-across-packages",
        to: "lib/pkg/internal/impl.ts",
      },
    ]);
  });

  it("allows a package to import its own internals, from its root or a subfolder", () => {
    expect(violationsFrom("lib/pkg/index.ts")).toEqual([]);
    expect(violationsFrom("lib/pkg/feature.ts")).toEqual([]);
    expect(violationsFrom("lib/pkg/internal/sibling.ts")).toEqual([]);
  });

  it("allows every caller to import a package entry point", () => {
    for (const file of [
      "lib/root-public.ts",
      "lib/other/through-entry.ts",
      "app/page-public.ts",
      "__tests__/public.test.ts",
    ]) {
      expect(violationsFrom(file)).toEqual([]);
    }
  });

  it("keeps lib/randomization pure from routes, providers, workspace, study-data, and workers (#3998)", () => {
    expect(violationsFrom("lib/randomization/index.ts")).toEqual([]);
    expect(violationsFrom("lib/randomization/internal/pure.ts")).toEqual([]);

    for (const file of [
      "lib/randomization/internal/bad-workspace.ts",
      "lib/randomization/internal/bad-study-data.ts",
      "lib/randomization/internal/bad-app.ts",
      "lib/randomization/internal/bad-provider.ts",
      "lib/randomization/internal/bad-worker.ts",
    ]) {
      expect(violationsFrom(file).map((v) => v.rule)).toContain(
        "randomization-engine-purity"
      );
    }
  });

  it("rejects undeclared package imports across production, test, and config roots", () => {
    for (const file of [
      "app/uses-undeclared.ts",
      "__tests__/uses-undeclared.test.ts",
      "config/uses-undeclared.mjs",
    ]) {
      expect(violationsFrom(file).map((v) => v.rule)).toContain(
        "not-to-undeclared-dep"
      );
    }
  });

  it("rejects app/ importing from devDependencies while allowing __tests__, scripts, and config", () => {
    expect(violationsFrom("app/uses-prod.ts")).toEqual([]);
    expect(violationsFrom("app/uses-dev.ts").map((v) => v.rule)).toContain(
      "not-to-undeclared-dep"
    );
    expect(violationsFrom("__tests__/uses-dev.test.ts")).toEqual([]);
    expect(violationsFrom("scripts/uses-dev.ts")).toEqual([]);
    expect(violationsFrom("config/uses-dev.mjs")).toEqual([]);
  });

  it("blocks static runtime @/lib/study-data barrel imports in clinical context and client UI while allowing workers, pages, dynamic imports, and type-only imports", () => {
    for (const file of [
      "lib/clinical-study-context.ts",
      "components/study-data/BadBarrelClient.tsx",
      "app/clinical/BadWorkspace.tsx",
    ]) {
      expect(violationsFrom(file).map((v) => v.rule)).toContain(
        "no-study-data-barrel-in-client-ui"
      );
    }

    for (const file of [
      "components/study-data/GoodDepth2Client.tsx",
      "components/study-data/pipeline.worker.ts",
      "components/study-data/pipeline-session.ts",
      "app/study-data/page.tsx",
    ]) {
      expect(violationsFrom(file)).toEqual([]);
    }
  });

  it("blocks @/lib/crf barrel imports in app, components, hooks, and clinical-trial-chaos while allowing focused lib/crf/* entry points and scripts", () => {
    for (const file of [
      "components/crf/BadCrfBarrel.tsx",
      "app/clinical/BadCrfRoute.tsx",
      "hooks/useBadCrfBarrel.ts",
      "lib/clinical-trial-chaos/bad-crf.ts",
    ]) {
      expect(violationsFrom(file).map((v) => v.rule)).toContain(
        "no-crf-barrel-in-client-ui"
      );
    }

    for (const file of [
      "components/crf/GoodCrfFocused.tsx",
      "scripts/crf-cli-ok.ts",
    ]) {
      expect(violationsFrom(file)).toEqual([]);
    }
  });

  it("blocks static runtime @/lib/clinical-platform barrel imports in client UI while allowing depth-2 entry points, workers, sessions, study-warehouse, pages, dynamic imports, and type-only imports", () => {
    for (const file of [
      "components/platform/BadPlatformBarrel.tsx",
      "app/platform/strategy/BadStrategyBarrel.tsx",
    ]) {
      expect(violationsFrom(file).map((v) => v.rule)).toContain(
        "no-clinical-platform-barrel-in-client-ui"
      );
    }

    for (const file of [
      "components/platform/GoodPlatformDepth2.tsx",
      "components/platform/platform.worker.ts",
      "components/platform/operations-session.ts",
      "components/platform/study-warehouse.ts",
      "app/platform/sql/page.tsx",
    ]) {
      expect(violationsFrom(file)).toEqual([]);
    }
  });

  it("blocks depth-2 lib/clinical-platform entry points from transitively reaching study-data, randomization, portfolio pipeline, or warehouse schema while allowing leaf constants and type-only imports", () => {
    for (const file of [
      "lib/clinical-platform/explore.ts",
      "lib/clinical-platform/reporting.ts",
      "lib/clinical-platform/strategy.ts",
    ]) {
      expect(violationsFrom(file).map((v) => v.rule)).toContain(
        "no-heavy-pipeline-in-clinical-platform-depth2"
      );
    }

    expect(
      violationsFrom("lib/clinical-platform/lineage.ts").map((v) => v.rule)
    ).toContain("no-warehouse-schema-in-governance-lineage-depth2");

    for (const file of [
      "lib/clinical-platform/governance.ts",
      "lib/clinical-platform/presets.ts",
    ]) {
      expect(violationsFrom(file)).toEqual([]);
    }
  });

  it("blocks static runtime @/lib/study-workspace barrel imports in shared clinical bar and study-workspace modules while allowing depth-2 entry points, dynamic imports, and type-only imports", () => {
    for (const file of [
      "components/clinical/BadWorkspaceBarrelBar.tsx",
      "components/study-workspace/BadStudyStudioBarrel.tsx",
    ]) {
      expect(violationsFrom(file).map((v) => v.rule)).toContain(
        "no-study-workspace-barrel-in-shared-bar"
      );
    }

    for (const file of [
      "components/clinical/GoodWorkspaceDepth2Bar.tsx",
      "components/study-workspace/GoodStudyStudioDepth2.tsx",
    ]) {
      expect(violationsFrom(file)).toEqual([]);
    }
  });

  it("blocks static runtime imports of components/study-workspace/lineage-host.ts from client modules while allowing lineage.worker.ts, dynamic imports, and type-only imports", () => {
    expect(
      violationsFrom(
        "components/study-workspace/BadStaticLineageHostClient.tsx"
      ).map((v) => v.rule)
    ).toContain("no-lineage-host-static-import-in-client-ui");

    for (const file of [
      "components/study-workspace/GoodLineageProtocolClient.tsx",
      "components/study-workspace/lineage.worker.ts",
    ]) {
      expect(violationsFrom(file)).toEqual([]);
    }
  });

  it("blocks non-type @/lib/services barrel imports in app and lib while allowing depth-2 domain entry points, type-only imports, scripts, and tests", () => {
    for (const file of [
      "app/api/bad-services-barrel.ts",
      "lib/bad-services-barrel-lib.ts",
    ]) {
      expect(violationsFrom(file).map((v) => v.rule)).toContain(
        "no-services-barrel-in-app"
      );
    }

    for (const file of [
      "app/api/good-services-domain.ts",
      "scripts/services-cli-ok.ts",
      "__tests__/services-barrel-ok.test.ts",
    ]) {
      expect(violationsFrom(file)).toEqual([]);
    }
  });

  it("blocks static runtime root game barrel imports in lazy arcade cabinet wrappers while allowing depth-2 leaves, @/lib/arcade, type-only, and dynamic imports", () => {
    expect(
      violationsFrom("components/arcade/BadGameBarrelClient.tsx").map(
        (v) => v.rule
      )
    ).toContain("no-game-barrel-in-arcade-wrappers");

    expect(violationsFrom("components/arcade/GoodGameLeafClient.tsx")).toEqual(
      []
    );
  });

  it("blocks components, hooks, lib/schemas.ts, and lib/moderation.ts from reaching lib/privacy.ts or lib/moderation-server.ts directly or transitively", () => {
    for (const file of [
      "components/BadPrivacyClient.tsx",
      "components/BadTransitiveClient.tsx",
      "hooks/useBadModerationServer.ts",
    ]) {
      expect(violationsFrom(file).map((v) => v.rule)).toContain(
        "no-server-privacy-in-client-modules"
      );
    }

    for (const file of [
      "lib/moderation.ts",
      "lib/schemas.ts",
      "lib/moderation-server.ts",
      "components/GoodSchemaClient.tsx",
      "app/api/good-server-route.ts",
    ]) {
      expect(violationsFrom(file)).toEqual([]);
    }
  });

  it("rejects unresolvable module specifiers", () => {
    expect(violationsFrom("app/uses-missing.ts")).toEqual([
      {
        rule: "not-to-unresolvable",
        to: "./missing-local-module",
      },
    ]);
  });
});
