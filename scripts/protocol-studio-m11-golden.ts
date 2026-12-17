/**
 * Regenerates the DEMO-301 ICH M11 narrative golden that
 * __tests__/protocol-studio-m11-sections.test.ts compares against,
 * formatted as Prettier formats the committed file.
 *
 *   npx tsx scripts/protocol-studio-m11-golden.ts
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as prettier from "prettier";
import { DEMO_301_USDM } from "../lib/study-data";
import {
  generateM11ProtocolSections,
  importUsdmStudy,
} from "../lib/study-workspace";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GOLDEN = "__tests__/fixtures/protocol-studio/demo-301-m11.json";

async function main(): Promise<void> {
  const imported = await importUsdmStudy({ document: DEMO_301_USDM });
  if (imported.status !== "ok") {
    throw new Error(`Failed to import DEMO-301 USDM: ${imported.status}`);
  }

  const generated = generateM11ProtocolSections(imported.workspace);
  const file = path.join(ROOT, GOLDEN);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const options = (await prettier.resolveConfig(file)) ?? {};
  fs.writeFileSync(
    file,
    await prettier.format(JSON.stringify(generated, null, 2), {
      ...options,
      filepath: file,
    })
  );
  console.log(`Wrote ${GOLDEN}`);
}

void main();
