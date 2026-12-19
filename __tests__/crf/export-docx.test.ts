// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import { fromPartial } from "@total-typescript/shoehorn";
import JSZip from "jszip";
import {
  generateStudyDocx,
  generateFormDocx,
  generateStudyDocxArrayBuffer,
  processExportDocxWorkerRequest,
  registerExportDocxWorker,
  type ExportDocxWorkerRequest,
  type ExportDocxWorkerResponse,
  type ExportDocxWorkerTarget,
  TABLE_WIDTH_DXA,
  STANDARD_COL_WIDTH_1,
  STANDARD_COL_WIDTH_2,
  ANNOTATED_COL_WIDTH_1,
  ANNOTATED_COL_WIDTH_2,
  ANNOTATED_COL_WIDTH_3,
  TOC_COL_WIDTH_1,
  TOC_COL_WIDTH_2,
  TOC_COL_WIDTH_3,
  TOC_COL_WIDTH_4,
  TOC_COL_WIDTH_5,
  SDTM_COL_WIDTH_1,
  SDTM_COL_WIDTH_2,
  SDTM_COL_WIDTH_3,
  SDTM_COL_WIDTH_4,
  SDTM_COL_WIDTH_5,
  SDTM_COL_WIDTH_6,
} from "@/lib/crf/export-docx";
import { ONCOLOGY_RECIST_PRESET, CNS_NEURO_PRESET } from "@/lib/crf/presets";
import { StudyBranding } from "@/lib/crf/types";
import {
  createExportScopeStudy,
  EXPORT_SCOPE_SENTINELS,
} from "./export-scope-fixtures";

// 1x1 transparent PNG Base64 for logo testing
const SAMPLE_BASE64_LOGO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const SDTM_APPENDIX_TITLE =
  "Appendix: CDISC SDTM Target Mapping Specifications";

async function getDocxDocumentXml(blob: Blob): Promise<string> {
  const zip = await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()));
  const documentXml = await zip.file("word/document.xml")?.async("string");

  if (!documentXml) {
    throw new Error("Generated DOCX is missing word/document.xml.");
  }

  return documentXml;
}

function getSdtmAppendixXml(documentXml: string): string {
  const appendixStart = documentXml.indexOf(SDTM_APPENDIX_TITLE);
  expect(appendixStart).toBeGreaterThanOrEqual(0);
  return documentXml.slice(appendixStart);
}

function expectDocxScopeSentinels(
  documentXml: string,
  appendixXml: string,
  includedIndexes: number[]
): void {
  const included = new Set(includedIndexes);

  EXPORT_SCOPE_SENTINELS.forEach((sentinel, index) => {
    if (included.has(index)) {
      expect(documentXml).toContain(sentinel.formName);
      expect(appendixXml).toContain(sentinel.fieldLabel);
      expect(appendixXml).toContain(sentinel.variableName);
      return;
    }

    expect(documentXml).not.toContain(sentinel.formName);
    expect(appendixXml).not.toContain(sentinel.fieldLabel);
    expect(appendixXml).not.toContain(sentinel.variableName);
  });
}

describe("CRF Studio - Microsoft Word (.docx) Exporter", () => {
  it("should use 9,360 DXA table width matching 1-inch margins on Letter paper", () => {
    expect(TABLE_WIDTH_DXA).toBe(9360);
  });

  it("should have proportional cell column widths summing to 9,360 DXA in standard and annotated modes", () => {
    expect(STANDARD_COL_WIDTH_1 + STANDARD_COL_WIDTH_2).toBe(TABLE_WIDTH_DXA);
    expect(
      ANNOTATED_COL_WIDTH_1 + ANNOTATED_COL_WIDTH_2 + ANNOTATED_COL_WIDTH_3
    ).toBe(TABLE_WIDTH_DXA);
    expect(
      TOC_COL_WIDTH_1 +
        TOC_COL_WIDTH_2 +
        TOC_COL_WIDTH_3 +
        TOC_COL_WIDTH_4 +
        TOC_COL_WIDTH_5
    ).toBe(TABLE_WIDTH_DXA);
    expect(
      SDTM_COL_WIDTH_1 +
        SDTM_COL_WIDTH_2 +
        SDTM_COL_WIDTH_3 +
        SDTM_COL_WIDTH_4 +
        SDTM_COL_WIDTH_5 +
        SDTM_COL_WIDTH_6
    ).toBe(TABLE_WIDTH_DXA);
  });

  it("should generate a valid Word document (.docx Blob) for an entire study in blank mode", async () => {
    const blob = await generateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "all",
      includeTableOfContents: true,
      includeSdtmAppendix: true,
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it("should generate a valid Word document (.docx Blob) in annotated regulatory aCRF mode", async () => {
    const blob = await generateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "annotated",
      scope: "all",
      includeTableOfContents: true,
      includeSdtmAppendix: true,
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it("should generate a single form Word document using generateFormDocx", async () => {
    const form = ONCOLOGY_RECIST_PRESET.forms[0];
    const blob = await generateFormDocx(form, ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
  });

  it("should apply custom sponsor branding and logo image to generated Word document", async () => {
    const customBranding: StudyBranding = {
      organizationName: "BioNexus Global Therapeutics",
      primaryColor: "#047857",
      accentColor: "#059669",
      headerText: "CONFIDENTIAL • PROTOCOL BNT-2026",
      footerText: "Investigator Master Copy",
      confidentialityNotice:
        "Proprietary clinical trial protocol documentation.",
      logoBase64: SAMPLE_BASE64_LOGO,
      showPageNumbers: true,
      showTableOfContents: true,
    };

    const blob = await generateStudyDocx(CNS_NEURO_PRESET, {
      mode: "annotated",
      scope: "all",
      branding: customBranding,
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(1000);

    const zip = await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()));
    const mediaFiles = Object.keys(zip.files).filter(
      (name) => name.startsWith("word/media/") && !zip.files[name].dir
    );
    expect(mediaFiles.length).toBeGreaterThan(0);
  });

  it("should export a selective subset of forms when scope is selected", async () => {
    const selectedIds = [
      ONCOLOGY_RECIST_PRESET.forms[0].id,
      ONCOLOGY_RECIST_PRESET.forms[1].id,
    ];
    const blob = await generateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "selected",
      selectedFormIds: selectedIds,
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it("should limit selected forms and SDTM mappings to the selected IDs", async () => {
    const study = createExportScopeStudy();
    const selectedFormIds = study.forms.slice(0, 2).map((form) => form.id);
    const blob = await generateStudyDocx(study, {
      mode: "blank",
      scope: "selected",
      selectedFormIds,
      includeSdtmAppendix: true,
    });

    const documentXml = await getDocxDocumentXml(blob);
    expectDocxScopeSentinels(
      documentXml,
      getSdtmAppendixXml(documentXml),
      [0, 1]
    );
  });

  it("should include only the requested form in a single-form DOCX and its appendix", async () => {
    const study = createExportScopeStudy();
    const blob = await generateStudyDocx(study, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [study.forms[1]!.id],
      includeSdtmAppendix: true,
    });

    const documentXml = await getDocxDocumentXml(blob);
    expectDocxScopeSentinels(documentXml, getSdtmAppendixXml(documentXml), [1]);
  });

  it.each(["single", "selected"] as const)(
    "should reject missing, empty, or unmatched IDs for %s scope",
    async (scope) => {
      const invalidSelections: Array<string[] | undefined> = [
        undefined,
        [],
        ["unmatched-form-id"],
      ];

      for (const selectedFormIds of invalidSelections) {
        await expect(
          generateStudyDocx(ONCOLOGY_RECIST_PRESET, {
            mode: "blank",
            scope,
            selectedFormIds,
          })
        ).rejects.toThrow(RangeError);
      }

      if (scope === "single") {
        await expect(
          generateStudyDocx(ONCOLOGY_RECIST_PRESET, {
            mode: "blank",
            scope,
            selectedFormIds: [
              "unmatched-form-id",
              ONCOLOGY_RECIST_PRESET.forms[0]!.id,
            ],
          })
        ).rejects.toThrow(
          "the first selectedFormIds entry must match a study form"
        );
      }
    }
  );

  it.each(["blank", "annotated"] as const)(
    "should emit table-level borders on data tables without per-cell borders in %s mode",
    async (mode) => {
      const blob = await generateStudyDocx(ONCOLOGY_RECIST_PRESET, {
        mode,
        scope: "all",
        includeTableOfContents: true,
        includeSdtmAppendix: true,
      });

      const documentXml = await getDocxDocumentXml(blob);
      const tables = documentXml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [];

      const totalSections = ONCOLOGY_RECIST_PRESET.forms.reduce(
        (sum, form) => sum + form.sections.length,
        0
      );
      // 1 TOC table + all section tables + 1 SDTM specification appendix table
      const expectedDataTableCount = 1 + totalSections + 1;

      const coverMetadataTable = tables.find((tableXml) =>
        tableXml.includes("Protocol Number:")
      );
      expect(coverMetadataTable).toBeDefined();
      expect(coverMetadataTable).not.toContain("CBD5E1");
      expect(
        coverMetadataTable?.match(/<w:tcBorders>[\s\S]*?<\/w:tcBorders>/g)
      ).toHaveLength(2);
      expect(coverMetadataTable).toContain('w:val="none"');

      const confidentialityTable = tables.find((tableXml) =>
        tableXml.includes("CONFIDENTIALITY STATEMENT")
      );
      expect(confidentialityTable).toBeDefined();
      expect(confidentialityTable).not.toContain("CBD5E1");
      expect(confidentialityTable).not.toContain("<w:tcBorders");

      const dataTables = tables.filter(
        (tableXml) =>
          tableXml !== coverMetadataTable && tableXml !== confidentialityTable
      );
      expect(dataTables).toHaveLength(expectedDataTableCount);

      for (const tableXml of dataTables) {
        const tblBordersMatch = tableXml.match(
          /<w:tblBorders>[\s\S]*?<\/w:tblBorders>/
        );
        expect(tblBordersMatch).not.toBeNull();
        const tblBordersXml = tblBordersMatch![0];

        for (const edge of [
          "top",
          "bottom",
          "left",
          "right",
          "insideH",
          "insideV",
        ]) {
          expect(tblBordersXml).toMatch(
            new RegExp(`<w:${edge}\\b[^>]*w:color="CBD5E1"`)
          );
        }

        expect(tableXml).not.toContain("<w:tcBorders");
      }

      // Only the two cover metadata cells should emit <w:tcBorders> across the entire document
      expect(
        documentXml.match(/<w:tcBorders>[\s\S]*?<\/w:tcBorders>/g)
      ).toHaveLength(2);
    }
  );

  it("exports DOCX bytes as an ArrayBuffer via generateStudyDocxArrayBuffer with OOXML parity", async () => {
    const options = {
      mode: "annotated" as const,
      scope: "all" as const,
      includeTableOfContents: true,
      includeSdtmAppendix: true,
    };
    const [buffer, blob] = await Promise.all([
      generateStudyDocxArrayBuffer(ONCOLOGY_RECIST_PRESET, options),
      generateStudyDocx(ONCOLOGY_RECIST_PRESET, options),
    ]);

    expect(buffer).toBeInstanceOf(ArrayBuffer);
    expect(buffer.byteLength).toBeGreaterThan(1000);
    const header = Buffer.from(buffer, 0, 2).toString("ascii");
    expect(header).toBe("PK");

    const bufferZip = await JSZip.loadAsync(new Uint8Array(buffer));
    const bufferDocumentXml = await bufferZip
      .file("word/document.xml")
      ?.async("string");
    const blobDocumentXml = await getDocxDocumentXml(blob);

    expect(bufferDocumentXml).toBeDefined();
    expect(bufferDocumentXml).toBe(blobDocumentXml);
  });

  it("handles worker requests with zero-copy ArrayBuffer transferables and structured RangeError replies", async () => {
    const okResult = await processExportDocxWorkerRequest({
      id: "docx_worker_ok",
      study: ONCOLOGY_RECIST_PRESET,
      options: {
        mode: "blank",
        scope: "single",
        selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
      },
    });

    expect("buffer" in okResult.response).toBe(true);
    if ("buffer" in okResult.response) {
      expect(okResult.response.id).toBe("docx_worker_ok");
      expect(okResult.response.buffer).toBeInstanceOf(ArrayBuffer);
      expect(okResult.response.buffer.byteLength).toBeGreaterThan(500);
      expect(okResult.transferables).toEqual([okResult.response.buffer]);
    }

    const errResult = await processExportDocxWorkerRequest({
      id: "docx_worker_err",
      study: ONCOLOGY_RECIST_PRESET,
      options: {
        mode: "blank",
        scope: "single",
        selectedFormIds: [],
      },
    });

    expect("errorMessage" in errResult.response).toBe(true);
    if ("errorMessage" in errResult.response) {
      expect(errResult.response.id).toBe("docx_worker_err");
      expect(errResult.response.errorName).toBe("RangeError");
      expect(errResult.response.errorMessage).toContain("selectedFormIds");
    }
    expect(errResult.transferables).toEqual([]);
  });

  it("posts worker replies with transferables through registerExportDocxWorker", async () => {
    const posted: Array<{
      message: ExportDocxWorkerResponse;
      transfer?: Transferable[];
    }> = [];
    let resolvePosted!: () => void;
    const postedPromise = new Promise<void>((resolve) => {
      resolvePosted = resolve;
    });

    const target: ExportDocxWorkerTarget = Object.assign(new EventTarget(), {
      postMessage: (
        message: ExportDocxWorkerResponse,
        transfer?: Transferable[]
      ) => {
        posted.push({ message, transfer });
        resolvePosted();
      },
    });

    const unbind = registerExportDocxWorker(target);
    target.dispatchEvent(
      new MessageEvent("message", {
        data: {
          id: "docx_target_1",
          study: ONCOLOGY_RECIST_PRESET,
          options: {
            mode: "blank",
            scope: "single",
            selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
          },
        } satisfies ExportDocxWorkerRequest,
      })
    );
    await postedPromise;
    unbind();

    expect(posted).toHaveLength(1);
    const first = posted[0]!;
    expect("buffer" in first.message).toBe(true);
    if ("buffer" in first.message) {
      expect(first.message.id).toBe("docx_target_1");
      expect(first.transfer).toEqual([first.message.buffer]);
    }
  });
});

const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

class FakeDocxWorker {
  static instances: FakeDocxWorker[] = [];
  static throwOnConstruct = false;
  static failPostMessage = false;
  onmessage: ((event: MessageEvent<ExportDocxWorkerResponse>) => void) | null =
    null;
  onerror: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  requests: ExportDocxWorkerRequest[] = [];
  terminated = false;

  constructor() {
    if (FakeDocxWorker.throwOnConstruct) {
      throw new Error("Worker startup blocked");
    }
    FakeDocxWorker.instances.push(this);
  }

  postMessage(request: ExportDocxWorkerRequest) {
    if (FakeDocxWorker.failPostMessage) {
      throw new Error("DataCloneError");
    }
    this.requests.push(request);
  }

  terminate() {
    this.terminated = true;
  }

  reply(response: ExportDocxWorkerResponse) {
    this.onmessage?.(
      fromPartial<MessageEvent<ExportDocxWorkerResponse>>({ data: response })
    );
  }
}

async function loadExportDocxModule() {
  vi.resetModules();
  return import("@/lib/crf/export-docx");
}

describe("CRF Studio - DOCX Web Worker dispatch and fallback", () => {
  afterEach(() => {
    FakeDocxWorker.instances = [];
    FakeDocxWorker.throwOnConstruct = false;
    FakeDocxWorker.failPostMessage = false;
    vi.unstubAllGlobals();
  });

  it("dispatches browser exports to the worker and wraps the returned ArrayBuffer in a DOCX Blob with OOXML parity", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakeDocxWorker);

    const options = {
      mode: "blank" as const,
      scope: "single" as const,
      selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
    };

    const { generateStudyDocx: workerGenerateStudyDocx } =
      await loadExportDocxModule();
    const pending = workerGenerateStudyDocx(ONCOLOGY_RECIST_PRESET, options);

    expect(FakeDocxWorker.instances).toHaveLength(1);
    const worker = FakeDocxWorker.instances[0]!;
    expect(worker.requests).toHaveLength(1);

    const req = worker.requests[0]!;
    const { response } = await processExportDocxWorkerRequest(req);
    worker.reply(response);

    const blob = await pending;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe(DOCX_MIME_TYPE);
    if ("buffer" in response) {
      expect(blob.size).toBe(response.buffer.byteLength);
    }
    expect(worker.terminated).toBe(false);

    // Compare OOXML document contents with Node/in-process generation.
    vi.unstubAllGlobals();
    const inProcessBlob = await generateStudyDocx(
      ONCOLOGY_RECIST_PRESET,
      options
    );
    expect(await getDocxDocumentXml(blob)).toBe(
      await getDocxDocumentXml(inProcessBlob)
    );
  });

  it("routes generateFormDocx through the worker in browser environments", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakeDocxWorker);

    const { generateFormDocx: workerGenerateFormDocx } =
      await loadExportDocxModule();
    const pending = workerGenerateFormDocx(
      ONCOLOGY_RECIST_PRESET.forms[0]!,
      ONCOLOGY_RECIST_PRESET,
      { mode: "blank" }
    );

    expect(FakeDocxWorker.instances).toHaveLength(1);
    const worker = FakeDocxWorker.instances[0]!;
    const { response } = await processExportDocxWorkerRequest(
      worker.requests[0]!
    );
    worker.reply(response);

    const blob = await pending;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe(DOCX_MIME_TYPE);
    expect(blob.size).toBeGreaterThan(500);
    expect(worker.terminated).toBe(false);
  });

  it("reconstructs RangeError and TypeError rejections from the worker without retiring it", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakeDocxWorker);

    const { generateStudyDocx: workerGenerateStudyDocx } =
      await loadExportDocxModule();
    const pendingRange = workerGenerateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [],
    });

    const worker = FakeDocxWorker.instances[0]!;
    const { response } = await processExportDocxWorkerRequest(
      worker.requests[0]!
    );
    worker.reply(response);

    await expect(pendingRange).rejects.toThrow(RangeError);
    expect(worker.terminated).toBe(false);

    const pendingType = workerGenerateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
    });

    expect(FakeDocxWorker.instances).toHaveLength(1);
    const typeReq = worker.requests[1]!;
    worker.reply({
      id: typeReq.id,
      errorName: "TypeError",
      errorMessage: "Invalid study payload",
    });

    await expect(pendingType).rejects.toThrow(TypeError);
    expect(worker.terminated).toBe(false);
  });

  it("falls back in-process when Worker is undefined in a browser-like environment", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", undefined);

    const { generateStudyDocx: fallbackGenerateStudyDocx } =
      await loadExportDocxModule();
    const blob = await fallbackGenerateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
  });

  it("falls back in-process when Worker construction throws", async () => {
    FakeDocxWorker.throwOnConstruct = true;
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakeDocxWorker);

    const { generateStudyDocx: fallbackGenerateStudyDocx } =
      await loadExportDocxModule();
    const blob = await fallbackGenerateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
  });

  it("falls back in-process when postMessage throws and retires the worker", async () => {
    FakeDocxWorker.failPostMessage = true;
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakeDocxWorker);

    const { generateStudyDocx: fallbackGenerateStudyDocx } =
      await loadExportDocxModule();
    const blob = await fallbackGenerateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
    expect(FakeDocxWorker.instances[0]!.terminated).toBe(true);
  });

  it("retires the worker on error, settles every in-flight request via fallback, and spawns a fresh worker next time", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakeDocxWorker);

    const { generateStudyDocx: workerGenerateStudyDocx } =
      await loadExportDocxModule();
    const formId = ONCOLOGY_RECIST_PRESET.forms[0]!.id;

    const first = workerGenerateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [formId],
    });
    const second = workerGenerateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "annotated",
      scope: "single",
      selectedFormIds: [formId],
    });

    const crashed = FakeDocxWorker.instances[0]!;
    expect(crashed.requests).toHaveLength(2);

    crashed.onerror?.(new Error("worker crashed"));

    const [a, b] = await Promise.all([first, second]);
    expect(a).toBeInstanceOf(Blob);
    expect(b).toBeInstanceOf(Blob);
    expect(a.size).toBeGreaterThan(500);
    expect(b.size).toBeGreaterThan(500);
    expect(crashed.terminated).toBe(true);

    // Late replies from the retired worker are ignored.
    expect(() =>
      crashed.reply({
        id: crashed.requests[0]!.id,
        buffer: new ArrayBuffer(8),
      })
    ).not.toThrow();

    // Subsequent call starts a fresh worker.
    const next = workerGenerateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [formId],
    });
    expect(FakeDocxWorker.instances).toHaveLength(2);
    const fresh = FakeDocxWorker.instances[1]!;
    const { response } = await processExportDocxWorkerRequest(
      fresh.requests[0]!
    );
    fresh.reply(response);

    const nextBlob = await next;
    expect(nextBlob).toBeInstanceOf(Blob);
    expect(nextBlob.type).toBe(DOCX_MIME_TYPE);
  });

  it("retires the worker on messageerror and settles in-flight requests via fallback", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakeDocxWorker);

    const { generateStudyDocx: workerGenerateStudyDocx } =
      await loadExportDocxModule();
    const formId = ONCOLOGY_RECIST_PRESET.forms[0]!.id;

    const pending = workerGenerateStudyDocx(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [formId],
    });

    const broken = FakeDocxWorker.instances[0]!;
    broken.onmessageerror?.(new Error("deserialization failed"));

    const blob = await pending;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
    expect(broken.terminated).toBe(true);
  });
});
