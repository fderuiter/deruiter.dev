// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectVariables,
  crawlProduct,
  linkHrefs,
  adamProductPaths,
  MAX_LIBRARY_CALLS,
  serializeMetadata,
} from "../scripts/cdisc-library-adam";

// Hand-written in the shape of CDISC Library responses: names and codes
// only, no CDISC text.
const products = {
  _links: {
    self: { href: "/mdr/products" },
    "data-analysis": {
      _links: {
        adam: [
          { href: "/mdr/adam/adam-2-1", title: "x" },
          { href: "/mdr/adam/adamig-1-2", title: "x" },
          { href: "/mdr/adam/adamig-1-3", title: "x" },
          { href: "/mdr/adam/adam-occds-1-0", title: "x" },
          { href: "/mdr/adam/adam-occds-1-1", title: "x" },
        ],
      },
    },
  },
};

const embedded = {
  _links: { self: { href: "/mdr/adam/adamig-1-3" } },
  dataStructures: [
    {
      name: "ADSL",
      analysisVariableSets: [
        {
          name: "Identifier",
          analysisVariables: [
            {
              name: "STUDYID",
              core: "Req",
              simpleDatatype: "Char",
              _links: { self: { href: "/x" } },
            },
            {
              name: "SEX",
              core: "Req",
              simpleDatatype: "Char",
              _links: {
                codelist: [
                  { href: "/mdr/root/ct/sdtmct/codelists/C66731" },
                  { href: "/mdr/root/ct/sdtmct/codelists/C66731" },
                ],
              },
            },
          ],
        },
      ],
    },
    {
      name: "BDS",
      analysisVariableSets: [
        {
          name: "Analysis Parameter",
          analysisVariables: [
            { name: "PARAMCD", core: "Req", simpleDatatype: "Char" },
            { name: "BASE", core: "Cond", simpleDatatype: "Num" },
          ],
        },
      ],
    },
  ],
};

describe("CDISC Library ADaM metadata (#2992 step 7)", () => {
  it("collects every link href", () => {
    expect(linkHrefs(products)).toContain("/mdr/adam/adam-occds-1-0");
  });

  it("builds the pinned products' paths without spending a call", () => {
    expect(adamProductPaths({ adamig: "1.3", occds: "1.0" })).toEqual({
      adamig: "/mdr/adam/adamig-1-3",
      occds: "/mdr/adam/adam-occds-1-0",
    });
  });

  it("fits a sync within a free key's five calls a day", () => {
    expect(MAX_LIBRARY_CALLS).toBeLessThan(5);
    expect(MAX_LIBRARY_CALLS % 2).toBe(0);
  });

  it("reads variables by structure from an embedded product", () => {
    const found = collectVariables(embedded);
    expect([...found.keys()]).toEqual(["ADSL", "BDS"]);
    expect(found.get("ADSL")).toEqual([
      { name: "STUDYID", core: "Req", dataType: "Char", codelists: [] },
      { name: "SEX", core: "Req", dataType: "Char", codelists: ["C66731"] },
    ]);
    expect(found.get("BDS")?.map((v) => `${v.name}:${v.core}`)).toEqual([
      "PARAMCD:Req",
      "BASE:Cond",
    ]);
  });

  it("follows links when the product does not embed its variables", async () => {
    const pages: Record<string, unknown> = {
      "/mdr/adam/adam-occds-1-0": {
        _links: {
          dataStructures: [
            { href: "/mdr/adam/adam-occds-1-0/datastructures/OCCDS" },
          ],
          elsewhere: { href: "/mdr/root/ct/sdtmct/codelists/C66731" },
        },
      },
      "/mdr/adam/adam-occds-1-0/datastructures/OCCDS": {
        _links: {
          analysisVariables: [
            {
              href: "/mdr/adam/adam-occds-1-0/datastructures/OCCDS/variables/AEDECOD",
            },
            {
              href: "/mdr/adam/adam-occds-1-0/datastructures/OCCDS/variables/TRTEMFL",
            },
          ],
        },
      },
      "/mdr/adam/adam-occds-1-0/datastructures/OCCDS/variables/AEDECOD": {
        name: "AEDECOD",
        core: "Req",
        simpleDatatype: "Char",
        _links: {
          self: {
            href: "/mdr/adam/adam-occds-1-0/datastructures/OCCDS/variables/AEDECOD",
          },
        },
      },
      "/mdr/adam/adam-occds-1-0/datastructures/OCCDS/variables/TRTEMFL": {
        name: "TRTEMFL",
        core: "Cond",
        _links: {
          parentDatastructure: {
            href: "/mdr/adam/adam-occds-1-0/datastructures/OCCDS",
          },
        },
      },
    };
    const requested: string[] = [];
    const found = await crawlProduct(
      async (href) => {
        requested.push(href);
        return pages[href];
      },
      "/mdr/adam/adam-occds-1-0",
      4
    );
    expect(found.get("OCCDS")?.map((v) => `${v.name}:${v.core}`)).toEqual([
      "AEDECOD:Req",
      "TRTEMFL:Cond",
    ]);
    expect(requested).not.toContain("/mdr/root/ct/sdtmct/codelists/C66731");
    expect(requested).toHaveLength(4);
  });

  it("stops one request after the product when the product embeds everything", async () => {
    let calls = 0;
    await crawlProduct(async () => {
      calls += 1;
      return embedded;
    }, "/mdr/adam/adamig-1-3");
    expect(calls).toBe(1);
  });

  it("refuses to crawl without bound", async () => {
    let n = 0;
    await expect(
      crawlProduct(
        async () => ({ _links: { next: { href: `/p/x/${(n += 1)}` } } }),
        "/p/x",
        5
      )
    ).rejects.toThrow("Stopped after 5 requests");
  });

  it("serializes deterministically, with no labels or descriptions", () => {
    const structures = collectVariables(embedded);
    const text = serializeMetadata(
      { occds: "/mdr/adam/adam-occds-1-0", adamig: "/mdr/adam/adamig-1-3" },
      new Map([...structures].reverse())
    );
    expect(text).toBe(
      serializeMetadata(
        { adamig: "/mdr/adam/adamig-1-3", occds: "/mdr/adam/adam-occds-1-0" },
        structures
      )
    );
    const parsed = JSON.parse(text);
    expect(Object.keys(parsed.structures)).toEqual(["ADSL", "BDS"]);
    expect(Object.keys(parsed.products)).toEqual(["adamig", "occds"]);
    expect(text).not.toMatch(/"(label|description|definition)"/);
  });
});

describe("CDISC Library sync workflow", () => {
  const workflow = fs.readFileSync(
    path.resolve(process.cwd(), ".github/workflows/cdisc-library-sync.yml"),
    "utf8"
  );

  it("runs on demand only, never on a schedule, a pull request or a push", () => {
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).not.toMatch(/^\s{2}schedule:/m);
    expect(workflow).not.toMatch(
      /^\s{2}(pull_request|pull_request_target|push):/m
    );
    expect(workflow).toMatch(/timeout-minutes: \d+/);
    expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
  });

  it("isolates CDISC_LIBRARY_API_KEY to the sync step and the GitHub App key to token minting", () => {
    expect(workflow).not.toContain("actions: write");
    const uses = workflow.match(/secrets\.[A-Z_]+/g) ?? [];
    expect(uses).toEqual([
      "secrets.CDISC_LIBRARY_API_KEY",
      "secrets.BOT_PR_APP_PRIVATE_KEY",
    ]);
    const steps = workflow.split(/\n\s+- name: /);
    const keySteps = steps.filter((step) =>
      step.includes("secrets.CDISC_LIBRARY_API_KEY")
    );
    expect(keySteps).toHaveLength(1);
    expect(keySteps[0]).toContain("scripts/cdisc-library-adam.ts sync");
    expect(keySteps[0]).not.toContain("BOT_PR_APP_PRIVATE_KEY");
    // GitHub's default run shell has no pipefail, so `sync | tee` would
    // report success when the sync fails.
    expect(keySteps[0]).toContain("shell: bash");

    const appSteps = steps.filter((step) =>
      step.includes("secrets.BOT_PR_APP_PRIVATE_KEY")
    );
    expect(appSteps).toHaveLength(1);
    expect(appSteps[0]).toMatch(
      /uses:\s*actions\/create-github-app-token@[a-f0-9]{40}/
    );
    expect(appSteps[0]).not.toContain("CDISC_LIBRARY_API_KEY");
  });

  it("records the metadata through the shared bot pull request script with a GitHub App token", () => {
    expect(workflow).toContain(
      "GH_TOKEN: ${{ steps.app-token.outputs.token || github.token }}"
    );
    expect(workflow).toMatch(
      /scripts\/open-bot-pr\.sh chore\/cdisc-library-sync- [^]*adam-library-metadata\.json/
    );
  });
});
