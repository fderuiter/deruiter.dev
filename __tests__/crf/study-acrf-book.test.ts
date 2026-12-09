// @vitest-environment node
import { describe, it, expect } from "vitest";
import { JSDOM } from "jsdom";
import {
  detectAndParseStudyFile,
  generateAcrfHtml,
  generateStudyAcrfBookHtml,
  generateSdtmMappingMatrix,
  type StudyProtocol,
} from "@/lib/crf";
import {
  ONCOLOGY_RECIST_PRESET,
  CLINICAL_INSTRUMENTS_PRESET,
  STUDY_PRESETS,
} from "@/lib/crf/presets";

const VALID_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("Annotated CRF (aCRF) Submission Suite & Clinical Presets", () => {
  it("should generate a valid single-form aCRF HTML document", () => {
    const form = ONCOLOGY_RECIST_PRESET.forms[0];
    const html = generateAcrfHtml(form, ONCOLOGY_RECIST_PRESET);

    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("SUBMISSION aCRF");
    expect(html).toContain(form.name.replace(/&/g, "&amp;"));
    expect(html).toContain("DM.BRTHYR");
  });

  it("should generate a complete multi-page Study aCRF Book with Table of Contents", () => {
    const html = generateStudyAcrfBookHtml(ONCOLOGY_RECIST_PRESET);

    expect(html).toContain(
      "REGULATORY SUBMISSION ANNOTATED CASE REPORT FORM BOOK (aCRF)"
    );
    expect(html).toContain("Table of Contents &amp; SDTM Domain Index");
    expect(html).toContain(ONCOLOGY_RECIST_PRESET.protocolNumber);

    // Verify all forms are included in book (HTML-escaped)
    ONCOLOGY_RECIST_PRESET.forms.forEach((f) => {
      expect(html).toContain(f.name.replace(/&/g, "&amp;"));
    });
  });

  it("should extract a complete SDTM mapping matrix with proper origin tags", () => {
    const matrix = generateSdtmMappingMatrix(ONCOLOGY_RECIST_PRESET);
    expect(matrix.length).toBeGreaterThan(5);

    const crfField = matrix.find((m) => m.origin === "CRF");
    expect(crfField).toBeDefined();

    // Check for derived fields if any
    const derivedField = matrix.find((m) => m.origin === "Derived");
    if (derivedField) {
      expect(derivedField.dataType).toBe("calculated");
    }
  });

  it("should properly load CLINICAL_INSTRUMENTS_PRESET with PHQ-9, ECG QTc, and SAE forms", () => {
    expect(CLINICAL_INSTRUMENTS_PRESET.forms.length).toBe(3);
    const phq9 = CLINICAL_INSTRUMENTS_PRESET.forms.find(
      (f) => f.id === "form_phq9"
    );
    const ecg = CLINICAL_INSTRUMENTS_PRESET.forms.find(
      (f) => f.id === "form_ecg_cardio"
    );
    const sae = CLINICAL_INSTRUMENTS_PRESET.forms.find(
      (f) => f.id === "form_sae_expedited"
    );

    expect(phq9).toBeDefined();
    expect(ecg).toBeDefined();
    expect(sae).toBeDefined();

    // Verify preset is registered in catalog
    const registered = STUDY_PRESETS.find(
      (p) => p.id === "clinical_instruments"
    );
    expect(registered).toBeDefined();
  });

  it("escapes inert HTML tags across study, form, field, option, and branding fields", () => {
    const cloned: StudyProtocol = structuredClone(ONCOLOGY_RECIST_PRESET);
    cloned.studyName = '<b data-canary="study">Study & Name</b>';
    cloned.protocolNumber = 'PROTO-<i data-canary="proto">1</i>';
    cloned.sponsor = 'Sponsor "A" & <u data-canary="sponsor">B</u>';
    cloned.phase = "Phase <b>II</b>";
    cloned.version = "1.0<mark>beta</mark>";
    cloned.therapeuticArea = 'Oncology & <em data-canary="ta">Heme</em>';
    cloned.branding = {
      organizationName: '<em data-canary="org">Org &amp; Co</em>',
      primaryColor: "#1e3a8a",
      accentColor: "#059669",
      tableHeaderColor: "#0f172a",
      confidentialityNotice: '<strong data-canary="conf">Secret</strong>',
      footerText: '<span data-canary="footer">Footer & Note</span>',
      logoBase64: VALID_PNG_DATA_URI,
      showPageNumbers: true,
      showTableOfContents: true,
    };

    const form = cloned.forms[0];
    form.name = 'Demographics & <span data-canary="form">Info</span>';
    form.description = '<div data-canary="form-desc">Form Desc</div>';
    form.domain = 'DM<b data-canary="domain">X</b>';
    form.version = '2<i data-canary="fver">.1</i>';
    form.sections[0].title = '<h3 data-canary="sec">Section & Title</h3>';

    form.sections[0].fields = [
      {
        id: "f_text",
        variableName: "LABVAL",
        label: 'Creatinine <= 5 mg/dL & <span data-canary="f1">Alert</span>',
        description: 'Range: < 10 & > 0 <b data-canary="d1">note</b>',
        dataType: "text",
        required: true,
        columnSpan: 6,
        placeholder: 'Enter <value> "here"',
        unit: "mg/dL & <units>",
        cdashMetadata: {
          domain: "LB",
          sdtmVariable: "LBORRES",
          cdashLabel: "Lab Result",
          core: "HR",
          acrfAnnotation: 'LB.LBORRES <b data-canary="sdtm">TAG</b>',
        },
      },
      {
        id: "f_radio",
        variableName: "SEXO",
        label: "Radio Choice",
        dataType: "radio",
        required: false,
        columnSpan: 6,
        customOptions: [
          {
            code: 'C<1>"A"',
            label: 'Option <b data-canary="opt">One</b> & Two',
            order: 1,
          },
        ],
      },
      {
        id: "f_check",
        variableName: "CHK",
        label: "Checkbox Choice",
        dataType: "checkbox",
        required: false,
        columnSpan: 6,
        customOptions: [
          {
            code: "K'1'",
            label: 'Check <i data-canary="chk">Item</i>',
            order: 1,
          },
        ],
      },
      {
        id: "f_calc",
        variableName: "BMI",
        label: "Calculated BMI",
        dataType: "calculated",
        required: false,
        columnSpan: 12,
        calculationFormula: 'WEIGHT / (HEIGHT ^ 2) <b data-canary="calc">X</b>',
      },
    ];

    const singleHtml = generateAcrfHtml(form, cloned, { mode: "annotated" });
    const bookHtml = generateStudyAcrfBookHtml(cloned, { mode: "annotated" });

    for (const html of [singleHtml, bookHtml]) {
      expect(html).toContain('http-equiv="Content-Security-Policy"');
      expect(html).toContain("script-src 'none'");
      expect(html).toContain(
        "&lt;b data-canary=&quot;study&quot;&gt;Study &amp; Name&lt;/b&gt;"
      );
      expect(html).toContain(
        "&lt;em data-canary=&quot;org&quot;&gt;Org &amp;amp; Co&lt;/em&gt;"
      );
      expect(html).toContain(
        "Creatinine &lt;= 5 mg/dL &amp; &lt;span data-canary=&quot;f1&quot;&gt;Alert&lt;/span&gt;"
      );

      const dom = new JSDOM();
      dom.window.document.write(html);
      dom.window.document.close();
      expect(dom.window.document.querySelectorAll("[data-canary]").length).toBe(
        0
      );
      // Plain clinical operators render legibly as text without double-escaping
      expect(dom.window.document.body.textContent).toContain(
        "Creatinine <= 5 mg/dL &"
      );
    }

    // Single-form specific fields (options, formula, placeholder, unit)
    expect(singleHtml).toContain(
      "Option &lt;b data-canary=&quot;opt&quot;&gt;One&lt;/b&gt; &amp; Two"
    );
    expect(singleHtml).toContain("[C&lt;1&gt;&quot;A&quot;]");
    expect(singleHtml).toContain("[K&#39;1&#39;]");
    expect(singleHtml).toContain(
      "WEIGHT / (HEIGHT ^ 2) &lt;b data-canary=&quot;calc&quot;&gt;X&lt;/b&gt;"
    );
    expect(singleHtml).toContain(
      "Enter &lt;value&gt; &quot;here&quot; (mg/dL &amp; &lt;units&gt;)"
    );
  });

  it("handles missing optional strings without emitting literal 'undefined'", () => {
    const cloned: StudyProtocol = structuredClone(ONCOLOGY_RECIST_PRESET);
    cloned.branding = {
      organizationName: "Test Org",
      primaryColor: "#0284c7",
      accentColor: "#0ea5e9",
      tableHeaderColor: "#0f172a",
      confidentialityNotice: undefined,
      logoBase64: undefined,
      showPageNumbers: true,
      showTableOfContents: true,
    };

    const form = cloned.forms[0];
    form.description = undefined as unknown as string;
    form.sections[0].fields = [
      {
        id: "f_minimal",
        variableName: "MINVAL",
        label: "Minimal Field",
        dataType: "text",
        required: false,
        columnSpan: undefined as unknown as number,
      },
    ];

    const singleHtml = generateAcrfHtml(form, cloned);
    const bookHtml = generateStudyAcrfBookHtml(cloned);

    expect(singleHtml).not.toContain("undefined");
    expect(bookHtml).not.toContain("undefined");
    expect(singleHtml).toContain("grid-column: span 12;");
    expect(bookHtml).toContain("grid-column: span 12;");
  });

  it("validates CSS hex colors, clamps columnSpan to 1..12, and allowlists raster logo URIs", () => {
    const cloned: StudyProtocol = structuredClone(ONCOLOGY_RECIST_PRESET);
    const form = cloned.forms[0];
    form.sections[0].fields = [
      {
        id: "f_low",
        variableName: "LOW",
        label: "Low Span",
        dataType: "text",
        required: false,
        columnSpan: -4 as unknown as number,
      },
      {
        id: "f_high",
        variableName: "HIGH",
        label: "High Span",
        dataType: "text",
        required: false,
        columnSpan: 99 as unknown as number,
      },
      {
        id: "f_inject",
        variableName: "INJ",
        label: "Injected Span",
        dataType: "text",
        required: false,
        columnSpan: "6; background: red" as unknown as number,
      },
    ];

    const invalidColorAndLogo = {
      organizationName: "Org",
      primaryColor: "red; background-image: url(https://evil.example/x)",
      accentColor: "expression(alert(1))",
      tableHeaderColor: "#0f172a",
      logoBase64: "data:image/svg+xml;base64,PHN2Zy8+",
      showPageNumbers: true,
      showTableOfContents: true,
    };

    const singleHtml = generateAcrfHtml(form, cloned, {
      branding: invalidColorAndLogo,
    });
    const bookHtml = generateStudyAcrfBookHtml(cloned, {
      branding: invalidColorAndLogo,
    });

    for (const html of [singleHtml, bookHtml]) {
      expect(html).not.toContain("background-image");
      expect(html).not.toContain("expression(");
      expect(html).toContain("#0284c7");
      expect(html).toContain("#0ea5e9");
      expect(html).not.toContain("<img");
      expect(html).toContain("grid-column: span 1;");
      expect(html).toContain("grid-column: span 12;");
      expect(html).not.toContain("background: red");
    }

    // Valid 3-digit hex and valid raster logo are preserved
    const validBranding = {
      organizationName: "Org",
      primaryColor: "#0af",
      accentColor: "#10b981",
      tableHeaderColor: "#0f172a",
      logoBase64: VALID_PNG_DATA_URI,
      showPageNumbers: true,
      showTableOfContents: true,
    };
    const validSingleHtml = generateAcrfHtml(form, cloned, {
      branding: validBranding,
    });
    const validBookHtml = generateStudyAcrfBookHtml(cloned, {
      branding: validBranding,
    });

    for (const html of [validSingleHtml, validBookHtml]) {
      expect(html).toContain("#0af");
      expect(html).toContain("#10b981");
      expect(html).toContain(`<img src="${VALID_PNG_DATA_URI}"`);
    }

    // Other malformed logo URIs are also omitted
    for (const badLogo of [
      "javascript:alert(1)",
      "https://example.com/logo.png",
      'data:image/png;base64,AAA" onerror="alert(1)',
      "data:image/png;base64,",
    ]) {
      const html = generateAcrfHtml(form, cloned, {
        branding: { ...validBranding, logoBase64: badLogo },
      });
      expect(html).not.toContain("<img");
    }
  });

  it("prevents live DOM element injection through detectAndParseStudyFile -> aCRF HTML generation", () => {
    const STUDY_MARKER = '<b data-canary="acrf-study">STUDY_CANARY</b>';
    const FIELD_MARKER = '<span data-canary="acrf-field">FIELD_CANARY</span>';
    const ORG_MARKER = '<em data-canary="acrf-org">ORG_CANARY</em>';

    const cloned: StudyProtocol = structuredClone(ONCOLOGY_RECIST_PRESET);
    cloned.studyName = STUDY_MARKER;
    cloned.forms[0].sections[0].fields[0].label = FIELD_MARKER;
    cloned.branding = {
      organizationName: ORG_MARKER,
      primaryColor: "#0284c7",
      accentColor: "#0ea5e9",
      tableHeaderColor: "#0f172a",
      showPageNumbers: true,
      showTableOfContents: true,
    };

    const rawJson = JSON.stringify(cloned);
    const parsed = detectAndParseStudyFile(
      rawJson,
      "untrusted-study.json",
      rawJson.length
    );

    const singleHtml = generateAcrfHtml(parsed.study.forms[0], parsed.study, {
      mode: "annotated",
    });
    const bookHtml = generateStudyAcrfBookHtml(parsed.study, {
      mode: "annotated",
    });

    for (const html of [singleHtml, bookHtml]) {
      const dom = new JSDOM();
      const doc = dom.window.document;
      doc.write(html);
      doc.close();

      expect(doc.querySelector('[data-canary="acrf-study"]')).toBeNull();
      expect(doc.querySelector('[data-canary="acrf-field"]')).toBeNull();
      expect(doc.querySelector('[data-canary="acrf-org"]')).toBeNull();
    }
  });
});
