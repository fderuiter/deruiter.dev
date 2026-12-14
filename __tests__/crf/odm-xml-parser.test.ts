// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import {
  importStudyFromCdiscOdmXml,
  mapOdmDataTypeToClinical,
  exportStudyToCdiscOdmXml,
  parseXmlDocument,
  getFirstChildText,
  getXmlTextContent,
  groupDirectChildElementsByLocalName,
} from "@/lib/crf";
import { ONCOLOGY_RECIST_PRESET } from "@/lib/crf/presets";

describe("CRF Studio - CDISC ODM-XML Parser & Deserializer", () => {
  it("maps ODM data types to ClinicalDataTypes correctly", () => {
    expect(mapOdmDataTypeToClinical("integer")).toBe("integer");
    expect(mapOdmDataTypeToClinical("float")).toBe("number");
    expect(mapOdmDataTypeToClinical("double")).toBe("number");
    expect(mapOdmDataTypeToClinical("date")).toBe("date");
    expect(mapOdmDataTypeToClinical("partialDate")).toBe("partial_date");
    expect(mapOdmDataTypeToClinical("time")).toBe("time");
    expect(mapOdmDataTypeToClinical("datetime")).toBe("datetime");
    expect(mapOdmDataTypeToClinical("boolean")).toBe("radio");
    expect(mapOdmDataTypeToClinical("text")).toBe("text");
  });

  it("parses serialized ODM XML study back into a valid StudyProtocol object", () => {
    const xml = exportStudyToCdiscOdmXml(ONCOLOGY_RECIST_PRESET);
    const parsed = importStudyFromCdiscOdmXml(xml);

    expect(parsed.protocolNumber).toBe(ONCOLOGY_RECIST_PRESET.protocolNumber);
    expect(parsed.forms.length).toBeGreaterThan(0);
    expect(parsed.visits.length).toBeGreaterThan(0);
    expect(parsed.provenance?.sourceFormat).toBe("CDISC ODM XML");
  });

  it("extracts forms, sections, fields, and codelists from ODM XML", () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<ODM xmlns="http://www.cdisc.org/ns/odm/v1.3" xmlns:def="http://www.cdisc.org/ns/def/v2.1" ODMVersion="1.3.2" CreationDateTime="2026-10-01T10:00:00Z">
  <Study OID="STUDY.DEMO_01">
    <GlobalVariables>
      <StudyName>Phase II Demo Study</StudyName>
      <StudyDescription>Phase II Clinical Protocol</StudyDescription>
      <ProtocolName>DEMO-01</ProtocolName>
    </GlobalVariables>
    <MetaDataVersion OID="MDV.1.0" Name="Protocol Definition Version 1.0">
      <Protocol>
        <StudyEventRef StudyEventOID="SE.VISIT1" OrderNumber="1" Mandatory="Yes"/>
      </Protocol>
      <StudyEventDef OID="SE.VISIT1" Name="Baseline Visit" Repeating="No" Type="Scheduled">
        <FormRef FormOID="FORM.DM" OrderNumber="1" Mandatory="Yes"/>
      </StudyEventDef>
      <FormDef OID="FORM.DM" Name="Demographics" Repeating="No">
        <ItemGroupRef ItemGroupOID="IG.DM.SEC1" OrderNumber="1" Mandatory="Yes"/>
      </FormDef>
      <ItemGroupDef OID="IG.DM.SEC1" Name="Subject Demographics" Repeating="No">
        <ItemRef ItemOID="IT.AGE" OrderNumber="1" Mandatory="Yes"/>
        <ItemRef ItemOID="IT.SEX" OrderNumber="2" Mandatory="No"/>
      </ItemGroupDef>
      <ItemDef OID="IT.AGE" Name="AGE" DataType="integer">
        <Description><TranslatedText xml:lang="en">Subject Age</TranslatedText></Description>
      </ItemDef>
      <ItemDef OID="IT.SEX" Name="SEX" DataType="text" CodeListOID="CL_SEX">
        <Description><TranslatedText xml:lang="en">Subject Sex</TranslatedText></Description>
      </ItemDef>
      <CodeList OID="CL_SEX" Name="Sex Codelist" DataType="text" def:NCICode="C66742">
        <CodeListItem CodedValue="M" def:NCICode="C20197">
          <Decode><TranslatedText xml:lang="en">Male</TranslatedText></Decode>
        </CodeListItem>
        <CodeListItem CodedValue="F" def:NCICode="C16576">
          <Decode><TranslatedText xml:lang="en">Female</TranslatedText></Decode>
        </CodeListItem>
      </CodeList>
      <AuditTrail>
        <AuditRecord ID="AUD_1">
          <UserRef UserOID="DM_USER"/>
          <UserRole>Data Manager</UserRole>
          <DateTimeStamp>2026-10-01T10:05:00Z</DateTimeStamp>
          <ActionType>FORM_CREATE</ActionType>
          <FormOID>FORM.DM</FormOID>
          <Details>Created Demographics Form</Details>
        </AuditRecord>
      </AuditTrail>
    </MetaDataVersion>
  </Study>
</ODM>`;

    const parsed = importStudyFromCdiscOdmXml(sampleXml);

    expect(parsed.protocolNumber).toBe("DEMO-01");
    expect(parsed.studyName).toBe("Phase II Demo Study");
    expect(parsed.phase).toBe("Phase II");

    // Forms
    expect(parsed.forms.length).toBe(1);
    const form = parsed.forms[0];
    expect(form.id).toBe("DM");
    expect(form.name).toBe("Demographics");
    expect(form.sections.length).toBe(1);

    // Fields
    const fields = form.sections[0].fields;
    expect(fields.length).toBe(2);
    expect(fields[0].variableName).toBe("AGE");
    expect(fields[0].dataType).toBe("integer");
    expect(fields[0].required).toBe(true);

    expect(fields[1].variableName).toBe("SEX");
    expect(fields[1].codelistId).toBe("CL_SEX");
    expect(fields[1].required).toBe(false);

    // Codelists
    expect(parsed.codelists.length).toBe(1);
    expect(parsed.codelists[0].id).toBe("CL_SEX");
    expect(parsed.codelists[0].options.length).toBe(2);
    expect(parsed.codelists[0].options[0].code).toBe("M");
    expect(parsed.codelists[0].options[0].label).toBe("Male");

    // Visits
    expect(parsed.visits.length).toBe(1);
    expect(parsed.visits[0].name).toBe("Baseline Visit");
    expect(parsed.visits[0].assignedFormIds).toContain("DM");

    // Audit Trail
    expect(parsed.auditTrail).toBeDefined();
    expect(parsed.auditTrail?.length).toBe(1);
    expect(parsed.auditTrail?.[0].changedBy).toBe("DM_USER");
  });

  it("throws actionable errors when XML structure or ODM root is invalid", () => {
    expect(() => importStudyFromCdiscOdmXml("")).toThrow("Empty XML payload");
    expect(() => importStudyFromCdiscOdmXml("<invalid>xml markup")).toThrow(
      "Invalid CDISC ODM XML structure"
    );
    expect(() => importStudyFromCdiscOdmXml("<root><child/></root>")).toThrow(
      "Missing root <ODM> element"
    );
    expect(() => importStudyFromCdiscOdmXml("<ODM/>")).toThrow(
      "Missing <Study> definition"
    );
  });

  it("handles UTF-8 BOM, comments, DOCTYPE headers, and character references", () => {
    const richXml = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/xsl" href="odm.xsl"?>
<!-- Preceding comment -->
<!DOCTYPE ODM SYSTEM "odm1-3-2.dtd" [<!-- internal subset without entities -->]>
<ODM xmlns='http://www.cdisc.org/ns/odm/v1.3' ODMVersion='1.3.2'>
  <Study OID='STUDY.CHARREF'>
    <GlobalVariables>
      <StudyName>Study &#65;&#x42; &amp;lt;literal&amp;gt; &apos;ok&apos;</StudyName>
      <StudyDescription>Desc</StudyDescription>
      <ProtocolName>PROTO-CHAR</ProtocolName>
    </GlobalVariables>
    <MetaDataVersion OID='MDV.1' Name='v1'/>
  </Study>
</ODM>`;

    const parsed = importStudyFromCdiscOdmXml(richXml);
    expect(parsed.protocolNumber).toBe("PROTO-CHAR");
    expect(parsed.studyName).toBe("Study AB &lt;literal&gt; 'ok'");
  });

  it("rejects ENTITY declarations, prototype-polluting attributes, and malformed XML constructs cleanly", () => {
    const cases: Array<[string, RegExp]> = [
      [
        `<!DOCTYPE ODM [<!ENTITY xxe "secret">]><ODM><Study OID="S1"/></ODM>`,
        /<!ENTITY> declarations are forbidden/,
      ],
      [`<!DOCTYPE><ODM/>`, /Malformed <!DOCTYPE> declaration/],
      [`<!DOCTYPE ODM ]><ODM/>`, /Unexpected "\]" in <!DOCTYPE>/],
      [`<!DOCTYPE ODM [><ODM/>`, /Unterminated <!DOCTYPE>/],
      [`<!ELEMENT ODM ANY><ODM/>`, /Expected XML name/],
      [`<?xml version="1.0"<ODM/>`, /Unterminated XML processing instruction/],
      [`<!-- unterminated <ODM/>`, /Unterminated XML comment/],
      [
        `<![CDATA[outside]]><ODM/>`,
        /CDATA section is not allowed outside root/,
      ],
      [`<ODM><![CDATA[unterminated</ODM>`, /Unterminated CDATA/],
      [`<ODM>bad ]]> text</ODM>`, /Unexpected "\]\]>" in XML character data/],
      [`stray<ODM/>`, /Unexpected text before root XML element/],
      [`<ODM/>trailing`, /Unexpected text outside root XML element/],
      [`<ODM/><ODM/>`, /Multiple root elements/],
      [`</ODM>`, /Unexpected closing tag/],
      [`<ODM><Study></ODM>`, /Mismatched XML closing tag/],
      [`<ODM></ODM attr>`, /Expected ">" in closing tag/],
      [`<:ODM/>`, /Invalid XML qualified name/],
      [`<a:b:c/>`, /Invalid XML qualified name/],
      [`<123/>`, /Expected XML name/],
      [`<ODM a="1"b="2"/>`, /Expected whitespace between attributes/],
      [`<ODM a="1" a="2"/>`, /Duplicate XML attribute "a"/],
      [`<ODM __proto__="x"/>`, /Disallowed attribute name "__proto__"/],
      [`<ODM constructor="x"/>`, /Disallowed attribute name "constructor"/],
      [`<ODM prototype="x"/>`, /Disallowed attribute name "prototype"/],
      [`<ODM a/>`, /Expected "=" after attribute/],
      [`<ODM a=1/>`, /Expected quoted value for attribute/],
      [`<ODM a="unterminated/>`, /Unterminated attribute/],
      [`<ODM a="bad<val"/>`, /Unescaped "<" in attribute/],
      [`<ODM `, /Unterminated opening tag/],
      [`<ODM>&unterminated</ODM>`, /Invalid or undeclared XML entity/],
      [`<ODM>&bogus;</ODM>`, /Invalid or undeclared XML entity/],
      [`<ODM>&#xZZ;</ODM>`, /Invalid or undeclared XML entity/],
      [`<ODM>&#abc;</ODM>`, /Invalid or undeclared XML entity/],
      [`<ODM>&#xD800;</ODM>`, /Invalid XML numeric character reference/],
      [`<ODM>&#0;</ODM>`, /Invalid XML numeric character reference/],
      [`<!-- only comment -->`, /Empty XML document/],
    ];

    for (const [payload, pattern] of cases) {
      expect(() => importStudyFromCdiscOdmXml(payload), payload).toThrow(
        pattern
      );
    }
  });

  it("parses Unicode XML names, non-ASCII whitespace, and preserves mixed-content whitespace text nodes", () => {
    const unicodeXml = `<!DOCTYPE\u00a0ODM><Élement\u00a0ns:café·id\u00a0=\u00a0"v1"\u00a0Ωmega="ok">  <Child·1>hello</Child·1>  <Child·2>world</Child·2>  </Élement\u00a0>`;
    const doc = parseXmlDocument(unicodeXml);

    expect(doc.root.tagName).toBe("Élement");
    expect(doc.root.localName).toBe("Élement");
    expect(doc.root.attributes["ns:café·id"]).toBe("v1");
    expect(doc.root.attributes["Ωmega"]).toBe("ok");
    expect(getXmlTextContent(doc.root)).toBe("  hello  world  ");

    const grouped = groupDirectChildElementsByLocalName(doc.root);
    expect(grouped.get("child·1")?.length).toBe(1);
    expect(grouped.get("child·2")?.length).toBe(1);
    expect(grouped.size).toBe(2);
  });

  it("rejects invalid qualified names with exact XmlParseError messages", () => {
    const invalidNames: Array<[string, string]> = [
      [`<:ODM/>`, 'Invalid XML qualified name ":ODM"'],
      [`<ODM:/>`, 'Invalid XML qualified name "ODM:"'],
      [`<:/>`, 'Invalid XML qualified name ":"'],
      [`<a:b:c/>`, 'Invalid XML qualified name "a:b:c"'],
      [`<ODM :attr="1"/>`, 'Invalid XML qualified name ":attr"'],
      [`<ODM attr:="1"/>`, 'Invalid XML qualified name "attr:"'],
      [`<ODM a:b:c="1"/>`, 'Invalid XML qualified name "a:b:c"'],
      [`<123/>`, "Expected XML name at offset 1"],
    ];

    for (const [payload, expectedMessage] of invalidNames) {
      expect(() => parseXmlDocument(payload), payload).toThrow(expectedMessage);
    }
  });

  it("resolves getFirstChildText in pre-order document order", () => {
    const doc = parseXmlDocument(
      `<Root><Wrapper><Target>  first nested  </Target></Wrapper><Target>second sibling</Target></Root>`
    );
    expect(getFirstChildText(doc.root, "target")).toBe("first nested");
    expect(getFirstChildText(doc.root, "missing")).toBe("");
  });

  it("resolves repeating-table parent fields with first-match semantics on duplicate field IDs", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ODM xmlns="http://www.cdisc.org/ns/odm/v1.3" ODMVersion="1.3.2">
  <Study OID="STUDY.TABLE_DUP">
    <GlobalVariables>
      <StudyName>Repeating Table Study</StudyName>
      <StudyDescription>Phase III Study</StudyDescription>
      <ProtocolName>TBL-01</ProtocolName>
    </GlobalVariables>
    <MetaDataVersion OID="MDV.1.0" Name="Version 1.0">
      <StudyEventDef OID="SE.V1" Name="Visit 1" Repeating="No" Type="Scheduled">
        <FormRef FormOID="FORM.AE" OrderNumber="1" Mandatory="Yes"/>
      </StudyEventDef>
      <FormDef OID="FORM.AE" Name="Adverse Events" Repeating="No">
        <ItemGroupRef ItemGroupOID="IG.AE.SEC1" OrderNumber="1" Mandatory="Yes"/>
        <ItemGroupRef ItemGroupOID="IG.AE.SEC2" OrderNumber="2" Mandatory="Yes"/>
        <ItemGroupRef ItemGroupOID="IG.AE.TBL1" OrderNumber="3" Mandatory="No"/>
      </FormDef>
      <ItemGroupDef OID="IG.AE.SEC1" Name="Section 1" Repeating="No">
        <ItemRef ItemOID="IT.AE.TBL_FIRST" OrderNumber="1" Mandatory="No"/>
      </ItemGroupDef>
      <ItemGroupDef OID="IG.AE.SEC2" Name="Section 2" Repeating="No">
        <ItemRef ItemOID="IT.AE.TBL_SECOND" OrderNumber="1" Mandatory="No"/>
      </ItemGroupDef>
      <ItemGroupDef OID="IG.AE.TBL1" Name="Table Columns" Repeating="Yes">
        <Alias Context="crfs:parentTableFieldId" Name="fld_dup_table"/>
        <ItemRef ItemOID="IT.AE.COL_TERM" OrderNumber="1" Mandatory="Yes"/>
      </ItemGroupDef>
      <ItemDef OID="IT.AE.TBL_FIRST" Name="AE_TABLE_1" DataType="text">
        <Description><TranslatedText xml:lang="en">First Table</TranslatedText></Description>
        <Alias Context="crfs:fieldId" Name="fld_dup_table"/>
        <Alias Context="crfs:dataType" Name="repeating_table"/>
      </ItemDef>
      <ItemDef OID="IT.AE.TBL_SECOND" Name="AE_TABLE_2" DataType="text">
        <Description><TranslatedText xml:lang="en">Second Table</TranslatedText></Description>
        <Alias Context="crfs:fieldId" Name="fld_dup_table"/>
        <Alias Context="crfs:dataType" Name="repeating_table"/>
      </ItemDef>
      <ItemDef OID="IT.AE.COL_TERM" Name="AETERM" DataType="text">
        <Description><TranslatedText xml:lang="en">AE Term</TranslatedText></Description>
        <Alias Context="crfs:fieldId" Name="fld_col_term"/>
      </ItemDef>
    </MetaDataVersion>
  </Study>
</ODM>`;

    const parsed = importStudyFromCdiscOdmXml(xml);
    expect(parsed.forms).toHaveLength(1);
    expect(parsed.forms[0].sections).toHaveLength(2);

    const firstField = parsed.forms[0].sections[0].fields[0];
    const secondField = parsed.forms[0].sections[1].fields[0];
    expect(firstField.id).toBe("fld_dup_table");
    expect(secondField.id).toBe("fld_dup_table");
    expect(firstField.repeatingColumns).toHaveLength(1);
    expect(firstField.repeatingColumns?.[0].variableName).toBe("AETERM");
    expect(secondField.repeatingColumns).toBeUndefined();
  });

  it("discovers AuditRecord entries across direct children and wrapper containers in document order", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ODM xmlns="http://www.cdisc.org/ns/odm/v1.3" ODMVersion="1.3.2">
  <Study OID="STUDY.AUD">
    <GlobalVariables>
      <StudyName>Audit Study</StudyName>
      <StudyDescription>Phase I Study</StudyDescription>
      <ProtocolName>AUD-01</ProtocolName>
    </GlobalVariables>
    <MetaDataVersion OID="MDV.1.0" Name="Version 1.0">
      <AuditRecord ID="AUD_DIRECT">
        <UserRef UserOID="U1"/>
        <Details>Direct</Details>
      </AuditRecord>
      <AuditTrail>
        <AuditRecord ID="AUD_TRAIL">
          <UserRef UserOID="U2"/>
          <Details>Trail</Details>
        </AuditRecord>
      </AuditTrail>
      <AuditRecords>
        <AuditRecord ID="AUD_RECORDS">
          <UserRef UserOID="U3"/>
          <Details>Records</Details>
        </AuditRecord>
      </AuditRecords>
      <CustomAuditWrapper>
        <AuditRecord ID="AUD_CUSTOM">
          <UserRef UserOID="U4"/>
          <Details>Custom</Details>
        </AuditRecord>
      </CustomAuditWrapper>
    </MetaDataVersion>
  </Study>
</ODM>`;

    const parsed = importStudyFromCdiscOdmXml(xml);
    expect(parsed.auditTrail?.map((entry) => entry.id)).toEqual([
      "AUD_DIRECT",
      "AUD_TRAIL",
      "AUD_RECORDS",
      "AUD_CUSTOM",
    ]);
  });

  it("produces equivalent StudyProtocol output across repeated ODM-XML round-trips", () => {
    const xml1 = exportStudyToCdiscOdmXml(ONCOLOGY_RECIST_PRESET);
    const parsed1 = importStudyFromCdiscOdmXml(xml1);
    const xml2 = exportStudyToCdiscOdmXml(parsed1);
    const parsed2 = importStudyFromCdiscOdmXml(xml2);

    expect(parsed2).toEqual(parsed1);
    expect(xml2).toBe(xml1);
  });
});
