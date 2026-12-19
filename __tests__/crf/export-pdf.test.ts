// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import { fromPartial } from "@total-typescript/shoehorn";
import type jsPDF from "jspdf";
import type { jsPDFOptions } from "jspdf";
import {
  generateStudyPdf,
  generateFormPdf,
  generateStudyPdfArrayBuffer,
  processExportPdfWorkerRequest,
  registerExportPdfWorker,
  type ExportPdfWorkerRequest,
  type ExportPdfWorkerResponse,
  type ExportPdfWorkerTarget,
} from "@/lib/crf/export-pdf";
import { ONCOLOGY_RECIST_PRESET } from "@/lib/crf/presets";
import { StudyBranding } from "@/lib/crf/types";
import { createNearFooterSectionStudy } from "./pdf-export-fixtures";
import {
  createExportScopeStudy,
  EXPORT_SCOPE_SENTINELS,
} from "./export-scope-fixtures";

const pdfTextCalls = vi.hoisted(
  () =>
    [] as Array<{
      text: string;
      section: string;
      page: number;
      y: number;
    }>
);
const pdfCurrentSection = vi.hoisted(() => ({ title: "" }));
const pdfConstructorOptions = vi.hoisted(() => [] as Array<unknown>);
const pdfCompressOverride = vi.hoisted(() => ({
  value: undefined as boolean | undefined,
}));

vi.mock("jspdf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("jspdf")>();

  class InstrumentedJsPDF extends actual.default {
    constructor(options?: jsPDFOptions) {
      pdfConstructorOptions.push(options);
      const effectiveOptions =
        pdfCompressOverride.value !== undefined &&
        options &&
        typeof options === "object"
          ? { ...options, compress: pdfCompressOverride.value }
          : options;
      super(effectiveOptions);
      const originalText = this.text.bind(this);

      this.text = (...textArgs: Parameters<jsPDF["text"]>) => {
        const [content, , y] = textArgs;
        const text = Array.isArray(content) ? content.join("\n") : content;

        if (text.startsWith("Section: ")) {
          pdfCurrentSection.title = text;
        }
        if (text === "Appendix: CDISC SDTM Mapping Specification") {
          pdfCurrentSection.title = "SDTM Appendix";
        }
        if (
          text.startsWith("Section: ") ||
          text === "Question / Variable Prompt" ||
          (pdfCurrentSection.title === "SDTM Appendix" && text === "Domain") ||
          text.includes("Boundary footer safety field") ||
          text === "Appendix: CDISC SDTM Mapping Specification" ||
          text.includes("EXPORT_SCOPE_") ||
          text.includes("EXPSCOPE") ||
          text.includes("PAGINATION_TEST_") ||
          text.includes("TALL_CELL_START") ||
          text.includes("TALL_CELL_END")
        ) {
          pdfTextCalls.push({
            text,
            section: pdfCurrentSection.title,
            page: this.getCurrentPageInfo().pageNumber,
            y,
          });
        }

        return originalText(...textArgs);
      };
    }
  }

  return { ...actual, default: InstrumentedJsPDF };
});

// 1x1 transparent PNG Base64 for logo testing
const SAMPLE_BASE64_LOGO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function getPdfScopeSentinelText(location: "body" | "appendix"): string {
  return pdfTextCalls
    .filter(
      (call) =>
        (location === "appendix"
          ? call.section === "SDTM Appendix"
          : call.section !== "SDTM Appendix") &&
        (call.text.includes("EXPORT_SCOPE_") || call.text.includes("EXPSCOPE"))
    )
    .map((call) => call.text)
    .join("\n");
}

function expectPdfScopeSentinels(includedIndexes: number[]): void {
  const bodyText = getPdfScopeSentinelText("body");
  const appendixText = getPdfScopeSentinelText("appendix");
  const included = new Set(includedIndexes);

  EXPORT_SCOPE_SENTINELS.forEach((sentinel, index) => {
    if (included.has(index)) {
      expect(bodyText).toContain(sentinel.formName);
      expect(bodyText).toContain(sentinel.fieldLabel);
      expect(bodyText).toContain(sentinel.variableName);
      expect(appendixText).toContain(sentinel.fieldLabel);
      expect(appendixText).toContain(sentinel.variableName);
      return;
    }

    expect(bodyText).not.toContain(sentinel.formName);
    expect(bodyText).not.toContain(sentinel.fieldLabel);
    expect(bodyText).not.toContain(sentinel.variableName);
    expect(appendixText).not.toContain(sentinel.fieldLabel);
    expect(appendixText).not.toContain(sentinel.variableName);
  });
}

describe("CRF Studio - Direct PDF Exporter", () => {
  it("should generate a valid PDF document (Blob) for an entire study in blank mode", async () => {
    const blob = await generateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "all",
      includeTableOfContents: true,
      includeSdtmAppendix: true,
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it("should generate a valid PDF document (Blob) in annotated regulatory aCRF mode", async () => {
    const blob = await generateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "annotated",
      scope: "all",
      includeTableOfContents: true,
      includeSdtmAppendix: true,
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it("should generate a single form PDF document using generateFormPdf", async () => {
    const form = ONCOLOGY_RECIST_PRESET.forms[0];
    const blob = await generateFormPdf(form, ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
  });

  it("should apply custom sponsor branding and logo image to generated PDF document", async () => {
    const customBranding: StudyBranding = {
      organizationName: "Vanguard Therapeutics Corp",
      primaryColor: "#be123c",
      accentColor: "#e11d48",
      headerText: "CONFIDENTIAL • CLINICAL INVESTIGATION PLAN",
      footerText: "Institutional Review Board (IRB) Copy",
      confidentialityNotice:
        "Contains proprietary clinical investigation data.",
      logoBase64: SAMPLE_BASE64_LOGO,
      showPageNumbers: true,
      showTableOfContents: true,
    };

    const blob = await generateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "annotated",
      scope: "all",
      branding: customBranding,
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it("should limit selected forms and SDTM mappings to the selected IDs", async () => {
    const study = createExportScopeStudy();
    const selectedFormIds = [study.forms[0]!.id, study.forms[2]!.id];
    pdfTextCalls.length = 0;
    pdfCurrentSection.title = "";

    const blob = await generateStudyPdf(study, {
      mode: "blank",
      scope: "selected",
      selectedFormIds,
      includeTableOfContents: false,
      includeSdtmAppendix: true,
    });

    expect(blob.size).toBeGreaterThan(1000);
    expectPdfScopeSentinels([0, 2]);
  });

  it("should include only the requested form in a single-form PDF and its appendix", async () => {
    const study = createExportScopeStudy();
    pdfTextCalls.length = 0;
    pdfCurrentSection.title = "";

    const blob = await generateStudyPdf(study, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [study.forms[1]!.id],
      includeTableOfContents: false,
      includeSdtmAppendix: true,
    });

    expect(blob.size).toBeGreaterThan(1000);
    expectPdfScopeSentinels([1]);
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
          generateStudyPdf(ONCOLOGY_RECIST_PRESET, {
            mode: "blank",
            scope,
            selectedFormIds,
          })
        ).rejects.toThrow(RangeError);
      }

      if (scope === "single") {
        await expect(
          generateStudyPdf(ONCOLOGY_RECIST_PRESET, {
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
    "keeps a near-footer section heading with its table header in %s mode",
    async (mode) => {
      const study = createNearFooterSectionStudy();
      pdfTextCalls.length = 0;
      pdfCurrentSection.title = "";
      const blob = await generateStudyPdf(study, {
        mode,
        scope: "all",
        includeTableOfContents: false,
        includeSdtmAppendix: false,
      });
      expect(blob.size).toBeGreaterThan(1000);

      const headings = pdfTextCalls.filter((call) =>
        call.text.startsWith("Section: ")
      );
      const tableHeaders = pdfTextCalls.filter(
        (call) =>
          call.text === "Question / Variable Prompt" &&
          call.section === "Section: Near-footer boundary"
      );
      const fieldText = pdfTextCalls.find((call) =>
        call.text.includes("Boundary footer safety field")
      );
      expect(headings).toHaveLength(2);
      expect(tableHeaders).toHaveLength(1);
      expect(fieldText).toBeDefined();
      expect(headings[1]!.page).toBeGreaterThan(headings[0]!.page);
      expect(headings[1]!.page).toBe(tableHeaders[0]!.page);
      expect(headings[1]!.y).toBeLessThanOrEqual(297 - 14 - 40);
      expect(tableHeaders[0]!.y).toBeLessThan(297 - 15);
      expect(fieldText!.page).toBe(tableHeaders[0]!.page);
      expect(fieldText!.y).toBeLessThan(297 - 15);
    }
  );

  it("enables PDF stream compression and cuts output size substantially", async () => {
    pdfConstructorOptions.length = 0;

    const compressedBlob = await generateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "annotated",
      scope: "all",
      includeTableOfContents: true,
      includeSdtmAppendix: true,
    });

    expect(pdfConstructorOptions).toContainEqual(
      expect.objectContaining({ compress: true })
    );

    const bytes = new Uint8Array(await compressedBlob.arrayBuffer());
    const latin1 = Buffer.from(bytes).toString("latin1");
    expect(latin1.startsWith("%PDF-")).toBe(true);
    expect(latin1).toContain("/FlateDecode");

    pdfCompressOverride.value = false;
    let uncompressedBlob: Blob;
    try {
      uncompressedBlob = await generateStudyPdf(ONCOLOGY_RECIST_PRESET, {
        mode: "annotated",
        scope: "all",
        includeTableOfContents: true,
        includeSdtmAppendix: true,
      });
    } finally {
      pdfCompressOverride.value = undefined;
    }

    expect(compressedBlob.size).toBeLessThan(uncompressedBlob.size * 0.4);
  });

  it("degrades gracefully when branding.logoBase64 is corrupt", async () => {
    const blob = await generateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
      branding: {
        organizationName: "Corrupt Logo Sponsor",
        primaryColor: "#0284c7",
        accentColor: "#0ea5e9",
        headerText: "CONFIDENTIAL",
        footerText: "CRF Studio",
        logoBase64: "data:image/png;base64,NOT_VALID_PNG_DATA!!!",
        showPageNumbers: true,
        showTableOfContents: false,
      },
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
  });

  it("exports compressed PDF bytes as an ArrayBuffer via generateStudyPdfArrayBuffer", () => {
    const buffer = generateStudyPdfArrayBuffer(ONCOLOGY_RECIST_PRESET, {
      mode: "annotated",
      scope: "all",
      includeTableOfContents: true,
      includeSdtmAppendix: true,
    });

    expect(buffer).toBeInstanceOf(ArrayBuffer);
    expect(buffer.byteLength).toBeGreaterThan(1000);
    const header = Buffer.from(buffer, 0, 5).toString("ascii");
    expect(header).toBe("%PDF-");
  });

  it("handles worker requests with zero-copy ArrayBuffer transferables and structured RangeError replies", () => {
    const okResult = processExportPdfWorkerRequest({
      id: "pdf_worker_ok",
      study: ONCOLOGY_RECIST_PRESET,
      options: {
        mode: "blank",
        scope: "single",
        selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
      },
    });

    expect("buffer" in okResult.response).toBe(true);
    if ("buffer" in okResult.response) {
      expect(okResult.response.id).toBe("pdf_worker_ok");
      expect(okResult.response.buffer).toBeInstanceOf(ArrayBuffer);
      expect(okResult.response.buffer.byteLength).toBeGreaterThan(500);
      expect(okResult.transferables).toEqual([okResult.response.buffer]);
    }

    const errResult = processExportPdfWorkerRequest({
      id: "pdf_worker_err",
      study: ONCOLOGY_RECIST_PRESET,
      options: {
        mode: "blank",
        scope: "single",
        selectedFormIds: [],
      },
    });

    expect("errorMessage" in errResult.response).toBe(true);
    if ("errorMessage" in errResult.response) {
      expect(errResult.response.id).toBe("pdf_worker_err");
      expect(errResult.response.errorName).toBe("RangeError");
      expect(errResult.response.errorMessage).toContain("selectedFormIds");
    }
    expect(errResult.transferables).toEqual([]);
  });

  it("posts worker replies with transferables through registerExportPdfWorker", () => {
    const posted: Array<{
      message: ExportPdfWorkerResponse;
      transfer?: Transferable[];
    }> = [];
    const target: ExportPdfWorkerTarget = Object.assign(new EventTarget(), {
      postMessage: (
        message: ExportPdfWorkerResponse,
        transfer?: Transferable[]
      ) => {
        posted.push({ message, transfer });
      },
    });

    const unbind = registerExportPdfWorker(target);
    target.dispatchEvent(
      new MessageEvent("message", {
        data: {
          id: "pdf_target_1",
          study: ONCOLOGY_RECIST_PRESET,
          options: {
            mode: "blank",
            scope: "single",
            selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
          },
        } satisfies ExportPdfWorkerRequest,
      })
    );
    unbind();

    expect(posted).toHaveLength(1);
    const first = posted[0]!;
    expect("buffer" in first.message).toBe(true);
    if ("buffer" in first.message) {
      expect(first.message.id).toBe("pdf_target_1");
      expect(first.transfer).toEqual([first.message.buffer]);
    }
  });

  it("repeats section table headers across multi-page sections and stays clear of footers", async () => {
    const study = structuredClone(ONCOLOGY_RECIST_PRESET);
    const form = study.forms[0]!;
    const baseSection = form.sections[0]!;
    const baseField = baseSection.fields[0]!;

    form.sections = [
      {
        ...baseSection,
        title: "Multi-page clinical observations",
        fields: Array.from({ length: 30 }, (_, index) => ({
          ...baseField,
          id: `mp-field-${index}`,
          variableName: `MPVAR${index}`,
          label: `PAGINATION_TEST_FIELD_${index}`,
          description:
            "Detailed clinical observation prompt requiring multiple wrapped lines for pagination testing.",
        })),
      },
    ];
    study.forms = [form];

    pdfTextCalls.length = 0;
    pdfCurrentSection.title = "";

    const blob = await generateStudyPdf(study, {
      mode: "annotated",
      scope: "all",
      includeTableOfContents: false,
      includeSdtmAppendix: false,
    });

    expect(blob.size).toBeGreaterThan(1000);

    const sectionHeaders = pdfTextCalls.filter(
      (call) =>
        call.text === "Question / Variable Prompt" &&
        call.section === "Section: Multi-page clinical observations"
    );
    const fieldCalls = pdfTextCalls.filter((call) =>
      call.text.includes("PAGINATION_TEST_FIELD_")
    );

    expect(sectionHeaders.length).toBeGreaterThanOrEqual(2);
    const headerPages = new Set(sectionHeaders.map((call) => call.page));
    expect(headerPages.size).toBe(sectionHeaders.length);
    expect(fieldCalls).toHaveLength(30);

    for (const call of [...sectionHeaders, ...fieldCalls]) {
      expect(call.y).toBeGreaterThan(11);
      expect(call.y).toBeLessThan(297 - 15);
    }
  });

  it("repeats SDTM appendix headers across multiple pages", async () => {
    const study = structuredClone(ONCOLOGY_RECIST_PRESET);
    const form = study.forms[0]!;
    const baseSection = form.sections[0]!;
    const baseField = baseSection.fields[0]!;

    form.sections = [
      {
        ...baseSection,
        title: "Appendix scale section",
        fields: Array.from({ length: 85 }, (_, index) => ({
          ...baseField,
          id: `sdtm-field-${index}`,
          variableName: `SDTMVAR${index}`,
          label: `PAGINATION_TEST_SDTM_${index}`,
        })),
      },
    ];
    study.forms = [form];

    pdfTextCalls.length = 0;
    pdfCurrentSection.title = "";

    const blob = await generateStudyPdf(study, {
      mode: "annotated",
      scope: "all",
      includeTableOfContents: false,
      includeSdtmAppendix: true,
    });

    expect(blob.size).toBeGreaterThan(1000);

    const appendixHeaders = pdfTextCalls.filter(
      (call) => call.section === "SDTM Appendix" && call.text === "Domain"
    );
    const appendixRows = pdfTextCalls.filter(
      (call) =>
        call.section === "SDTM Appendix" &&
        call.text.includes("PAGINATION_TEST_SDTM_")
    );

    expect(appendixHeaders.length).toBeGreaterThanOrEqual(2);
    const appendixHeaderPages = new Set(
      appendixHeaders.map((call) => call.page)
    );
    expect(appendixHeaderPages.size).toBe(appendixHeaders.length);
    expect(appendixRows).toHaveLength(85);

    for (const call of [...appendixHeaders, ...appendixRows]) {
      expect(call.y).toBeGreaterThan(11);
      expect(call.y).toBeLessThan(297 - 15);
    }
  });

  it("renders empty sections with banner and table header without page overflow", async () => {
    const study = structuredClone(ONCOLOGY_RECIST_PRESET);
    const form = study.forms[0]!;
    const baseSection = form.sections[0]!;
    const baseField = baseSection.fields[0]!;

    form.sections = [
      {
        ...baseSection,
        id: "empty-sec",
        title: "Empty clinical section",
        fields: [],
      },
      {
        ...baseSection,
        id: "following-sec",
        title: "Following populated section",
        fields: [
          {
            ...baseField,
            id: "after-empty-field",
            label: "PAGINATION_TEST_AFTER_EMPTY",
          },
        ],
      },
    ];
    study.forms = [form];

    pdfTextCalls.length = 0;
    pdfCurrentSection.title = "";

    const blob = await generateStudyPdf(study, {
      mode: "blank",
      scope: "all",
      includeTableOfContents: false,
      includeSdtmAppendix: false,
    });

    expect(blob.size).toBeGreaterThan(500);

    const emptyBanner = pdfTextCalls.find(
      (call) => call.text === "Section: Empty clinical section"
    );
    const emptyHeader = pdfTextCalls.find(
      (call) =>
        call.text === "Question / Variable Prompt" &&
        call.section === "Section: Empty clinical section"
    );
    const followingField = pdfTextCalls.find((call) =>
      call.text.includes("PAGINATION_TEST_AFTER_EMPTY")
    );

    expect(emptyBanner).toBeDefined();
    expect(emptyHeader).toBeDefined();
    expect(followingField).toBeDefined();
    expect(emptyHeader!.page).toBe(emptyBanner!.page);
    expect(emptyHeader!.y).toBeLessThan(297 - 15);
    expect(followingField!.y).toBeLessThan(297 - 15);
  });

  it("splits a single very-tall wrapped cell across multiple pages without looping", async () => {
    const study = structuredClone(ONCOLOGY_RECIST_PRESET);
    const form = study.forms[0]!;
    const baseSection = form.sections[0]!;
    const baseField = baseSection.fields[0]!;

    const longBody = Array.from(
      { length: 120 },
      (_, idx) => `Line ${idx + 1}: clinical protocol narrative entry`
    ).join("\n");

    form.sections = [
      {
        ...baseSection,
        title: "Oversized cell section",
        fields: [
          {
            ...baseField,
            id: "tall-cell-field",
            variableName: "TALLVAR",
            label: "TALL_CELL_START",
            description: `${longBody}\nTALL_CELL_END`,
          },
        ],
      },
    ];
    study.forms = [form];

    pdfTextCalls.length = 0;
    pdfCurrentSection.title = "";

    const blob = await generateStudyPdf(study, {
      mode: "annotated",
      scope: "all",
      includeTableOfContents: false,
      includeSdtmAppendix: false,
    });

    expect(blob.size).toBeGreaterThan(1000);

    const startCall = pdfTextCalls.find((call) =>
      call.text.includes("TALL_CELL_START")
    );
    const endCall = pdfTextCalls.find((call) =>
      call.text.includes("TALL_CELL_END")
    );
    const headers = pdfTextCalls.filter(
      (call) =>
        call.text === "Question / Variable Prompt" &&
        call.section === "Section: Oversized cell section"
    );

    expect(startCall).toBeDefined();
    expect(endCall).toBeDefined();
    expect(endCall!.page).toBeGreaterThan(startCall!.page);
    expect(headers.length).toBeGreaterThanOrEqual(2);
    for (const call of [...headers, startCall!, endCall!]) {
      expect(call.y).toBeGreaterThan(11);
      expect(call.y).toBeLessThan(297 - 15);
    }
  });
});

class FakePdfWorker {
  static instances: FakePdfWorker[] = [];
  static throwOnConstruct = false;
  static failPostMessage = false;
  onmessage: ((event: MessageEvent<ExportPdfWorkerResponse>) => void) | null =
    null;
  onerror: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  requests: ExportPdfWorkerRequest[] = [];
  terminated = false;

  constructor() {
    if (FakePdfWorker.throwOnConstruct) {
      throw new Error("Worker startup blocked");
    }
    FakePdfWorker.instances.push(this);
  }

  postMessage(request: ExportPdfWorkerRequest) {
    if (FakePdfWorker.failPostMessage) {
      throw new Error("DataCloneError");
    }
    this.requests.push(request);
  }

  terminate() {
    this.terminated = true;
  }

  reply(response: ExportPdfWorkerResponse) {
    this.onmessage?.(
      fromPartial<MessageEvent<ExportPdfWorkerResponse>>({ data: response })
    );
  }
}

async function loadExportPdfModule() {
  vi.resetModules();
  return import("@/lib/crf/export-pdf");
}

describe("CRF Studio - PDF Web Worker dispatch and fallback", () => {
  afterEach(() => {
    FakePdfWorker.instances = [];
    FakePdfWorker.throwOnConstruct = false;
    FakePdfWorker.failPostMessage = false;
    vi.unstubAllGlobals();
  });

  it("dispatches browser exports to the worker and wraps the returned ArrayBuffer in a PDF Blob", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakePdfWorker);

    const { generateStudyPdf: workerGenerateStudyPdf } =
      await loadExportPdfModule();
    const pending = workerGenerateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
    });

    expect(FakePdfWorker.instances).toHaveLength(1);
    const worker = FakePdfWorker.instances[0]!;
    expect(worker.requests).toHaveLength(1);

    const req = worker.requests[0]!;
    const { response } = processExportPdfWorkerRequest(req);
    worker.reply(response);

    const blob = await pending;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe("application/pdf");
    if ("buffer" in response) {
      expect(blob.size).toBe(response.buffer.byteLength);
    }
    expect(worker.terminated).toBe(false);
  });

  it("reconstructs RangeError rejections from the worker without retiring it", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakePdfWorker);

    const { generateStudyPdf: workerGenerateStudyPdf } =
      await loadExportPdfModule();
    const pending = workerGenerateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [],
    });

    const worker = FakePdfWorker.instances[0]!;
    const { response } = processExportPdfWorkerRequest(worker.requests[0]!);
    worker.reply(response);

    await expect(pending).rejects.toThrow(RangeError);
    expect(worker.terminated).toBe(false);
  });

  it("falls back in-process when Worker is undefined in a browser-like environment", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", undefined);

    const { generateStudyPdf: fallbackGenerateStudyPdf } =
      await loadExportPdfModule();
    const blob = await fallbackGenerateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
  });

  it("falls back in-process when Worker construction throws", async () => {
    FakePdfWorker.throwOnConstruct = true;
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakePdfWorker);

    const { generateStudyPdf: fallbackGenerateStudyPdf } =
      await loadExportPdfModule();
    const blob = await fallbackGenerateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
  });

  it("falls back in-process when postMessage throws and retires the worker", async () => {
    FakePdfWorker.failPostMessage = true;
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakePdfWorker);

    const { generateStudyPdf: fallbackGenerateStudyPdf } =
      await loadExportPdfModule();
    const blob = await fallbackGenerateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [ONCOLOGY_RECIST_PRESET.forms[0]!.id],
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
    expect(FakePdfWorker.instances[0]!.terminated).toBe(true);
  });

  it("retires the worker on error, settles every in-flight request via fallback, and spawns a fresh worker next time", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", FakePdfWorker);

    const { generateStudyPdf: workerGenerateStudyPdf } =
      await loadExportPdfModule();
    const formId = ONCOLOGY_RECIST_PRESET.forms[0]!.id;

    const first = workerGenerateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [formId],
    });
    const second = workerGenerateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "annotated",
      scope: "single",
      selectedFormIds: [formId],
    });

    const crashed = FakePdfWorker.instances[0]!;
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
    const next = workerGenerateStudyPdf(ONCOLOGY_RECIST_PRESET, {
      mode: "blank",
      scope: "single",
      selectedFormIds: [formId],
    });
    expect(FakePdfWorker.instances).toHaveLength(2);
    const fresh = FakePdfWorker.instances[1]!;
    const { response } = processExportPdfWorkerRequest(fresh.requests[0]!);
    fresh.reply(response);

    const nextBlob = await next;
    expect(nextBlob).toBeInstanceOf(Blob);
    expect(nextBlob.type).toBe("application/pdf");
  });
});
