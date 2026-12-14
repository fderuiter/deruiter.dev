/**
 * CDISC ODM-XML v1.3.2 Deserializer and Parser (ODM v2.0 namespaces are out of scope)
 * Pure, runtime-agnostic XML parser converting CDISC ODM-XML v1.3.2 documents
 * (including `<AdminData>` and `<ClinicalData>`) into CRF Studio StudyProtocol
 * models identically in Node.js and browser environments via `./codecs/xml-parser`.
 */

import {
  CLINICAL_STANDARDS_PROFILE,
  standardCitation,
} from "@/lib/clinical-standards";
import {
  StudyProtocol,
  CRFForm,
  CRFSection,
  CRFField,
  StudyVisit,
  CodelistDefinition,
  CodelistOption,
  AuditTrailEntry,
  ClinicalDataType,
  EditCheckRule,
} from "../types";
import {
  extractLocalFieldIdFromItemOid,
  parseOdmAdminAndClinicalData,
} from "./odm-clinical-data";
import {
  XmlElementNode,
  parseXmlDocument,
  getXmlAttribute,
  getXmlTextContent,
  getDirectChildElements,
  groupDirectChildElementsByLocalName,
  queryElementsByLocalName,
  getFirstChildText,
} from "./codecs/xml-parser";

const ODM_METADATA_DEFINITION_TAGS = new Set([
  "protocol",
  "codelist",
  "methoddef",
  "conditiondef",
  "itemdef",
  "itemgroupdef",
  "formdef",
  "studyeventdef",
]);

const VALID_ODM_VISIT_TYPES = new Set<StudyVisit["visitType"]>([
  "Scheduled",
  "Unscheduled",
  "Common",
]);

const VALID_CLINICAL_DATA_TYPES = new Set<ClinicalDataType>([
  "text",
  "textarea",
  "number",
  "integer",
  "date",
  "partial_date",
  "precision_date",
  "time",
  "datetime",
  "radio",
  "checkbox",
  "single_select",
  "multi_select",
  "calculated",
  "vas_scale",
  "nrs_scale",
  "repeating_table",
]);

/**
 * Maps CDISC ODM DataType to CRF Studio ClinicalDataType
 */
export function mapOdmDataTypeToClinical(odmType: string): ClinicalDataType {
  const normalized = (odmType || "").toLowerCase();
  switch (normalized) {
    case "integer":
      return "integer";
    case "float":
    case "double":
    case "decimal":
    case "number":
      return "number";
    case "date":
      return "date";
    case "partialdate":
    case "partial_date":
      return "partial_date";
    case "time":
      return "time";
    case "datetime":
      return "datetime";
    case "boolean":
      return "radio";
    default:
      return "text";
  }
}

/**
 * Reads direct `<Alias>` children of an element into a context-keyed map.
 */
function readDirectAliases(el: XmlElementNode): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const child of getDirectChildElements(el, "Alias")) {
    const ctx = getXmlAttribute(child, "Context");
    const name = getXmlAttribute(child, "Name");
    if (ctx && name !== undefined) {
      aliases.set(ctx, name);
    }
  }
  return aliases;
}

/**
 * The NCI C-code on a `<CodeList>` or `<CodeListItem>`: the Define-XML 2.1
 * `<Alias>` (`Context="nci:ExtCodeID"`), or the `def:NCICode` attribute earlier
 * CRF Studio exports wrote. Only the element's own `<Alias>` children count.
 */
function nciCodeOf(el: XmlElementNode): string | undefined {
  const aliases = readDirectAliases(el);
  return (
    aliases.get("nci:ExtCodeID") ||
    getXmlAttribute(el, "def:NCICode") ||
    getXmlAttribute(el, "NCICode") ||
    undefined
  );
}

function safeJsonParseRecord(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore invalid JSON alias payloads
  }
  return {};
}

/**
 * Parses a CDISC ODM-XML v1.3.2 string into a StudyProtocol using a pure
 * XML parser without browser `DOMParser` or wall-clock dependencies.
 */
export function importStudyFromCdiscOdmXml(xmlContent: string): StudyProtocol {
  if (!xmlContent || typeof xmlContent !== "string" || !xmlContent.trim()) {
    throw new Error("Invalid CDISC ODM XML: Empty XML payload");
  }

  let xmlDoc: ReturnType<typeof parseXmlDocument>;
  try {
    xmlDoc = parseXmlDocument(xmlContent);
  } catch (err: unknown) {
    throw new Error(
      `Invalid CDISC ODM XML structure: ${(err as Error).message}`
    );
  }

  const odmEl =
    xmlDoc.root.localName.toLowerCase() === "odm"
      ? xmlDoc.root
      : queryElementsByLocalName(xmlDoc, "ODM")[0];
  if (!odmEl) {
    throw new Error("Invalid CDISC ODM XML: Missing root <ODM> element");
  }

  const odmNamespace = getXmlAttribute(odmEl, "xmlns") || "";
  const odmVersion =
    getXmlAttribute(odmEl, "ODMVersion") || CLINICAL_STANDARDS_PROFILE.ODM;
  if (odmVersion.startsWith("2.") || odmNamespace.includes("/odm/v2")) {
    throw new Error(
      `Unsupported CDISC ODM version "${odmVersion}": only ${standardCitation("ODM")} is supported`
    );
  }

  const creationDateTime =
    getXmlAttribute(odmEl, "CreationDateTime") || "1970-01-01T00:00:00.000Z";

  const studyEls = queryElementsByLocalName(odmEl, "Study");
  if (studyEls.length === 0) {
    throw new Error("Invalid CDISC ODM XML: Missing <Study> definition");
  }
  const studyEl = studyEls[0];
  const studyOid = getXmlAttribute(studyEl, "OID") || "STUDY01";

  // GlobalVariables
  const globalVars = getDirectChildElements(studyEl, "GlobalVariables");
  let studyName = "";
  let protocolNumber = "";
  let studyDescription = "";

  if (globalVars.length > 0) {
    studyName = getFirstChildText(globalVars[0], "StudyName");
    protocolNumber = getFirstChildText(globalVars[0], "ProtocolName");
    studyDescription = getFirstChildText(globalVars[0], "StudyDescription");
  }

  if (!protocolNumber) {
    protocolNumber = studyOid.replace(/^STUDY\./, "") || "STUDY01";
  }
  if (!studyName) {
    studyName = protocolNumber;
  }

  // BasicDefinitions -> MeasurementUnit
  const measurementUnitMap = new Map<string, string>();
  for (const basicDef of getDirectChildElements(studyEl, "BasicDefinitions")) {
    for (const muEl of getDirectChildElements(basicDef, "MeasurementUnit")) {
      const muOid = getXmlAttribute(muEl, "OID");
      if (!muOid) continue;
      const symbolTexts = queryElementsByLocalName(muEl, "TranslatedText");
      const symbol =
        (symbolTexts.length > 0
          ? getXmlTextContent(symbolTexts[0]).trim()
          : "") ||
        getXmlAttribute(muEl, "Name") ||
        muOid.replace(/^MU\./, "");
      measurementUnitMap.set(muOid, symbol);
    }
  }

  // MetaDataVersion
  const metaVerEls = getDirectChildElements(studyEl, "MetaDataVersion");
  const metaVerEl = metaVerEls.length > 0 ? metaVerEls[0] : studyEl;
  const metaVerChildren = groupDirectChildElementsByLocalName(metaVerEl);
  const version =
    getXmlAttribute(metaVerEl, "Name")?.replace(/.*Version\s*/i, "") ||
    getXmlAttribute(metaVerEl, "OID")?.replace(/^MDV\./, "") ||
    "1.0";

  // Protocol-level crfs:studyMeta Alias
  const protocolEls = metaVerChildren.get("protocol") ?? [];
  const protocolAliases =
    protocolEls.length > 0
      ? readDirectAliases(protocolEls[0])
      : new Map<string, string>();
  const studyMeta = safeJsonParseRecord(protocolAliases.get("crfs:studyMeta"));

  // Infer phase from studyMeta or studyDescription
  let phase: StudyProtocol["phase"] = "Phase III";
  if (
    typeof studyMeta.phase === "string" &&
    [
      "Phase I",
      "Phase I/II",
      "Phase II",
      "Phase III",
      "Phase IV",
      "Registry",
    ].includes(studyMeta.phase)
  ) {
    phase = studyMeta.phase as StudyProtocol["phase"];
  } else if (/\bphase\s*i\/ii\b/i.test(studyDescription)) phase = "Phase I/II";
  else if (/\bphase\s*iii\b/i.test(studyDescription)) phase = "Phase III";
  else if (/\bphase\s*ii\b/i.test(studyDescription)) phase = "Phase II";
  else if (/\bphase\s*iv\b/i.test(studyDescription)) phase = "Phase IV";
  else if (/\bphase\s*i\b/i.test(studyDescription)) phase = "Phase I";
  else if (/registry/i.test(studyDescription)) phase = "Registry";

  // CodeLists
  const codelists: CodelistDefinition[] = [];
  const codelistMap = new Map<string, CodelistDefinition>();
  const inlineFieldCodelistIds = new Set<string>();
  const codeListEls = metaVerChildren.get("codelist") ?? [];

  codeListEls.forEach((clEl) => {
    const clOid = getXmlAttribute(clEl, "OID");
    if (!clOid) return;
    const clName = getXmlAttribute(clEl, "Name") || clOid;
    let clNciAlias: string | undefined;
    const options: CodelistOption[] = [];

    for (const child of clEl.children) {
      if (child.kind !== "element") continue;
      const local = child.localName.toLowerCase();
      if (local === "alias") {
        if (getXmlAttribute(child, "Context") === "nci:ExtCodeID") {
          const aliasName = getXmlAttribute(child, "Name");
          if (aliasName !== undefined) {
            clNciAlias = aliasName;
          }
        }
      } else if (local === "codelistitem") {
        const idx = options.length;
        const code = getXmlAttribute(child, "CodedValue") || String(idx + 1);
        const label = getFirstChildText(child, "TranslatedText") || code;
        const optNci = nciCodeOf(child);
        options.push({
          code,
          label,
          nciCode: optNci,
          order: idx + 1,
        });
      }
    }

    const nciCode =
      clNciAlias ||
      getXmlAttribute(clEl, "def:NCICode") ||
      getXmlAttribute(clEl, "NCICode") ||
      undefined;

    const codelistDef: CodelistDefinition = {
      id: clOid,
      name: clName,
      nciCodelistCode: nciCode,
      options,
      isStandard: Boolean(nciCode),
    };
    codelists.push(codelistDef);
    codelistMap.set(clOid, codelistDef);
  });

  // MethodDefs
  const methodDefMap = new Map<
    string,
    { formula: string; targetItemOid?: string; name: string }
  >();
  for (const methEl of metaVerChildren.get("methoddef") ?? []) {
    const mOid = getXmlAttribute(methEl, "OID");
    if (!mOid) continue;
    const mName = getXmlAttribute(methEl, "Name") || mOid;
    let formalEl: XmlElementNode | undefined;
    let targetItemOid: string | undefined;
    for (const child of methEl.children) {
      if (child.kind !== "element") continue;
      const local = child.localName.toLowerCase();
      if (local === "formalexpression" && !formalEl) {
        formalEl = child;
      } else if (local === "alias") {
        if (getXmlAttribute(child, "Context") === "crfs:targetItem") {
          const aliasName = getXmlAttribute(child, "Name");
          if (aliasName !== undefined) {
            targetItemOid = aliasName;
          }
        }
      }
    }
    const formula = formalEl ? getXmlTextContent(formalEl).trim() : "";
    if (formula) {
      methodDefMap.set(mOid, {
        formula,
        targetItemOid,
        name: mName,
      });
    }
  }

  // ConditionDefs
  interface ParsedConditionDef {
    oid: string;
    name: string;
    description: string;
    expression: string;
    formId?: string;
    ruleAst?: EditCheckRule;
  }
  const conditionDefMap = new Map<string, ParsedConditionDef>();
  for (const condEl of metaVerChildren.get("conditiondef") ?? []) {
    const cOid = getXmlAttribute(condEl, "OID");
    if (!cOid) continue;
    const cName = getXmlAttribute(condEl, "Name") || cOid;
    let descEl: XmlElementNode | undefined;
    let formalEl: XmlElementNode | undefined;
    let rawRuleAst: string | undefined;
    let formId: string | undefined;
    for (const child of condEl.children) {
      if (child.kind !== "element") continue;
      const local = child.localName.toLowerCase();
      if (local === "description" && !descEl) {
        descEl = child;
      } else if (local === "formalexpression" && !formalEl) {
        formalEl = child;
      } else if (local === "alias") {
        const ctx = getXmlAttribute(child, "Context");
        const aliasName = getXmlAttribute(child, "Name");
        if (aliasName !== undefined) {
          if (ctx === "crfs:ruleAst") {
            rawRuleAst = aliasName;
          } else if (ctx === "crfs:formId") {
            formId = aliasName;
          }
        }
      }
    }
    const description =
      (descEl ? getFirstChildText(descEl, "TranslatedText") : "") || cName;
    const expression = formalEl ? getXmlTextContent(formalEl).trim() : "";
    let ruleAst: EditCheckRule | undefined;
    if (rawRuleAst) {
      try {
        const parsed = JSON.parse(rawRuleAst) as EditCheckRule;
        if (
          parsed &&
          typeof parsed === "object" &&
          typeof parsed.id === "string"
        ) {
          ruleAst = parsed;
        }
      } catch {
        // Ignore malformed ruleAst JSON
      }
    }
    conditionDefMap.set(cOid, {
      oid: cOid,
      name: cName,
      description,
      expression,
      formId,
      ruleAst,
    });
  }

  // ItemDefs (Fields)
  interface ParsedItemDef {
    field: CRFField;
    formId?: string;
    codelistId?: string;
    hasInlineCustomOptions?: boolean;
    parentTableFieldId?: string;
  }
  const itemDefMap = new Map<string, ParsedItemDef>();
  const itemDefEls = metaVerChildren.get("itemdef") ?? [];

  itemDefEls.forEach((itemEl) => {
    const itemOid = getXmlAttribute(itemEl, "OID");
    if (!itemOid) return;
    const aliases = new Map<string, string>();
    let codeListRefEl: XmlElementNode | undefined;
    let descEl: XmlElementNode | undefined;
    let questionEl: XmlElementNode | undefined;
    const resolvedUnits: string[] = [];
    let minValue: number | undefined;
    let maxValue: number | undefined;

    for (const child of itemEl.children) {
      if (child.kind !== "element") continue;
      const local = child.localName.toLowerCase();
      if (local === "alias") {
        const ctx = getXmlAttribute(child, "Context");
        const aliasName = getXmlAttribute(child, "Name");
        if (ctx && aliasName !== undefined) {
          aliases.set(ctx, aliasName);
        }
      } else if (local === "codelistref" && !codeListRefEl) {
        codeListRefEl = child;
      } else if (local === "description" && !descEl) {
        descEl = child;
      } else if (local === "question" && !questionEl) {
        questionEl = child;
      } else if (local === "measurementunitref") {
        const muOid = getXmlAttribute(child, "MeasurementUnitOID");
        if (!muOid) continue;
        const u = measurementUnitMap.get(muOid) || muOid.replace(/^MU\./, "");
        if (u && !resolvedUnits.includes(u)) {
          resolvedUnits.push(u);
        }
      } else if (local === "rangecheck") {
        const comparator = (
          getXmlAttribute(child, "Comparator") || ""
        ).toUpperCase();
        const checkValText = getFirstChildText(child, "CheckValue");
        const parsedBound = Number(checkValText);
        if (!checkValText || !Number.isFinite(parsedBound)) continue;
        if (comparator === "GE" || comparator === "GT") {
          minValue = parsedBound;
        } else if (comparator === "LE" || comparator === "LT") {
          maxValue = parsedBound;
        }
      }
    }

    const formIdHint = aliases.get("crfs:formId");
    const fieldMeta = safeJsonParseRecord(aliases.get("crfs:fieldMeta"));

    const name =
      getXmlAttribute(itemEl, "Name") ||
      (formIdHint && itemOid.startsWith(`IT.${formIdHint}.`)
        ? itemOid.slice(`IT.${formIdHint}.`.length)
        : itemOid.replace(/^IT\./, ""));
    const odmDataType = getXmlAttribute(itemEl, "DataType") || "text";

    const codelistOid =
      (codeListRefEl
        ? getXmlAttribute(codeListRefEl, "CodeListOID")
        : undefined) ||
      getXmlAttribute(itemEl, "CodeListOID") ||
      undefined;

    const label =
      (descEl
        ? getFirstChildText(descEl, "TranslatedText")
        : getFirstChildText(itemEl, "TranslatedText")) || name;

    const questionText = questionEl
      ? getFirstChildText(questionEl, "TranslatedText") || undefined
      : undefined;

    const aliasDataType = aliases.get("crfs:dataType") as
      ClinicalDataType | undefined;
    let dataType: ClinicalDataType =
      aliasDataType && VALID_CLINICAL_DATA_TYPES.has(aliasDataType)
        ? aliasDataType
        : mapOdmDataTypeToClinical(odmDataType);
    if (!aliasDataType && codelistOid && dataType === "text") {
      dataType = "single_select";
    }

    const cleanVarName = name || itemOid.replace(/^IT\./, "");
    const fieldId =
      aliases.get("crfs:fieldId") ||
      aliases.get("crf-studio:fieldId") ||
      extractLocalFieldIdFromItemOid(itemOid, formIdHint);

    const hasInlineCustomOptions = Boolean(fieldMeta.hasInlineCustomOptions);
    let effectiveCodelistId = codelistOid;
    let customOptions: CodelistOption[] | undefined;
    if (hasInlineCustomOptions && codelistOid && codelistMap.has(codelistOid)) {
      customOptions = codelistMap.get(codelistOid)!.options;
      inlineFieldCodelistIds.add(codelistOid);
      effectiveCodelistId = undefined;
    }

    const sdtmAnnotation = aliases.get("SDTM");
    const cdashMetadata =
      (fieldMeta.cdashMetadata as CRFField["cdashMetadata"]) ||
      (sdtmAnnotation
        ? {
            domain: "",
            cdashVariable: cleanVarName,
            sdtmVariable: cleanVarName,
            cdashLabel: label || cleanVarName,
            questionText: questionText || label || cleanVarName,
            core: "O" as const,
            dataCategory: "Findings" as const,
            acrfAnnotation: sdtmAnnotation,
          }
        : undefined);

    const unit =
      (typeof fieldMeta.unit === "string" ? fieldMeta.unit : undefined) ??
      resolvedUnits[0];
    const unitOptions =
      (Array.isArray(fieldMeta.unitOptions)
        ? (fieldMeta.unitOptions as string[])
        : undefined) ?? (resolvedUnits.length > 1 ? resolvedUnits : undefined);

    const field: CRFField = {
      id: fieldId,
      variableName: cleanVarName,
      label: label || cleanVarName,
      ...(questionText && questionText !== (label || cleanVarName)
        ? { questionText }
        : {}),
      dataType,
      columnSpan:
        typeof fieldMeta.columnSpan === "number"
          ? (fieldMeta.columnSpan as CRFField["columnSpan"])
          : 6,
      required: false,
      ...(effectiveCodelistId ? { codelistId: effectiveCodelistId } : {}),
      ...(customOptions ? { customOptions } : {}),
      ...(unit !== undefined ? { unit } : {}),
      ...(unitOptions !== undefined ? { unitOptions } : {}),
      ...(minValue !== undefined ? { minValue } : {}),
      ...(maxValue !== undefined ? { maxValue } : {}),
      ...(typeof fieldMeta.precision === "number"
        ? { precision: fieldMeta.precision }
        : {}),
      ...(typeof fieldMeta.placeholder === "string"
        ? { placeholder: fieldMeta.placeholder }
        : {}),
      ...(typeof fieldMeta.helpText === "string"
        ? { helpText: fieldMeta.helpText }
        : {}),
      ...(typeof fieldMeta.description === "string"
        ? { description: fieldMeta.description }
        : {}),
      ...(fieldMeta.defaultValue !== undefined
        ? {
            defaultValue: fieldMeta.defaultValue as string | number | boolean,
          }
        : {}),
      ...(cdashMetadata ? { cdashMetadata } : {}),
      ...(typeof fieldMeta.sdvVerified === "boolean"
        ? { sdvVerified: fieldMeta.sdvVerified }
        : {}),
      ...(Array.isArray(fieldMeta.repeatingColumns)
        ? {
            repeatingColumns:
              fieldMeta.repeatingColumns as CRFField["repeatingColumns"],
          }
        : {}),
    };

    itemDefMap.set(itemOid, {
      field,
      formId: formIdHint,
      codelistId: effectiveCodelistId,
      hasInlineCustomOptions,
      parentTableFieldId: aliases.get("crfs:parentTableFieldId"),
    });
  });

  // Remove synthesized inline field codelists from study-level codelists
  const finalCodelists = codelists.filter(
    (cl) => !inlineFieldCodelistIds.has(cl.id)
  );

  // ItemGroupDefs (Sections & Table Groups)
  interface ParsedSectionEntry {
    section: CRFSection;
    synthesizedRules: EditCheckRule[];
    parentTableFieldId?: string;
  }
  const sectionMap = new Map<string, ParsedSectionEntry>();
  const itemGroupDefEls = metaVerChildren.get("itemgroupdef") ?? [];

  itemGroupDefEls.forEach((igEl) => {
    const igOid = getXmlAttribute(igEl, "OID");
    if (!igOid) return;
    const title = getXmlAttribute(igEl, "Name") || igOid;
    const isRepeating = getXmlAttribute(igEl, "Repeating") === "Yes";
    const igAliases = new Map<string, string>();
    let descEl: XmlElementNode | undefined;
    const itemRefs: XmlElementNode[] = [];

    for (const child of igEl.children) {
      if (child.kind !== "element") continue;
      const local = child.localName.toLowerCase();
      if (local === "alias") {
        const ctx = getXmlAttribute(child, "Context");
        const aliasName = getXmlAttribute(child, "Name");
        if (ctx && aliasName !== undefined) {
          igAliases.set(ctx, aliasName);
        }
      } else if (local === "description" && !descEl) {
        descEl = child;
      } else if (local === "itemref") {
        itemRefs.push(child);
      }
    }

    const description = descEl
      ? getFirstChildText(descEl, "TranslatedText") || undefined
      : undefined;
    const fields: CRFField[] = [];
    const synthesizedRules: EditCheckRule[] = [];

    itemRefs.forEach((itemRef) => {
      const itemOid = getXmlAttribute(itemRef, "ItemOID");
      if (!itemOid) return;
      const mandatory = getXmlAttribute(itemRef, "Mandatory") === "Yes";
      const methodOid = getXmlAttribute(itemRef, "MethodOID");
      const condOid = getXmlAttribute(
        itemRef,
        "CollectionExceptionConditionOID"
      );
      const itemDef = itemDefMap.get(itemOid);

      let fieldCopy: CRFField;
      if (itemDef) {
        fieldCopy = {
          ...itemDef.field,
          required: mandatory,
        };
      } else {
        const cleanVar = itemOid.replace(/^IT\./, "");
        fieldCopy = {
          id: `fld_${cleanVar.toLowerCase()}`,
          variableName: cleanVar,
          label: cleanVar,
          dataType: "text",
          columnSpan: 6,
          required: mandatory,
        };
      }

      if (methodOid && methodDefMap.has(methodOid)) {
        const meth = methodDefMap.get(methodOid)!;
        if (!methodOid.startsWith("METH.RULE.")) {
          fieldCopy.calculationFormula = meth.formula;
          if (fieldCopy.dataType === "number") {
            fieldCopy.dataType = "calculated";
          }
        }
      }

      if (condOid && conditionDefMap.has(condOid)) {
        const cond = conditionDefMap.get(condOid)!;
        if (!cond.ruleAst) {
          synthesizedRules.push({
            id: cond.oid.replace(/[^A-Za-z0-9_-]/g, "_"),
            name: cond.name,
            description: cond.description,
            triggerFieldIds: [],
            actionType: "show_field",
            targetFieldId: fieldCopy.id,
            conditions: [],
            logicalOperator: "AND",
            ...(cond.expression
              ? {
                  unsupportedExpression: {
                    raw: cond.expression,
                    reason: "Unparsed ODM ConditionDef FormalExpression",
                  },
                }
              : {}),
          });
        }
      }

      fields.push(fieldCopy);
    });

    const cleanSecId =
      igAliases.get("crfs:sectionId") ||
      igAliases.get("crf-studio:sectionId") ||
      igOid.replace(/^IG\.[^.]+\./, "sec_").replace(/^IG\./, "sec_");
    const repeatMaxStr = igAliases.get("crfs:repeatMax");
    const repeatMax =
      repeatMaxStr !== undefined && Number.isFinite(Number(repeatMaxStr))
        ? Number(repeatMaxStr)
        : undefined;

    sectionMap.set(igOid, {
      section: {
        id: cleanSecId,
        title,
        ...(description ? { description } : {}),
        isRepeating,
        ...(repeatMax !== undefined ? { repeatMax } : {}),
        fields,
      },
      synthesizedRules,
      parentTableFieldId: igAliases.get("crfs:parentTableFieldId"),
    });
  });

  // Group ConditionDefs carrying crfs:ruleAst by formId
  const rulesByFormId = new Map<string, EditCheckRule[]>();
  conditionDefMap.forEach((cond) => {
    if (cond.ruleAst && cond.formId) {
      const list = rulesByFormId.get(cond.formId) || [];
      list.push(cond.ruleAst);
      rulesByFormId.set(cond.formId, list);
    }
  });

  // FormDefs (Forms)
  const formMap = new Map<string, CRFForm>();
  const formDefEls = metaVerChildren.get("formdef") ?? [];

  formDefEls.forEach((formEl) => {
    const formOid = getXmlAttribute(formEl, "OID");
    if (!formOid) return;
    const formName = getXmlAttribute(formEl, "Name") || formOid;
    const isLogForm = getXmlAttribute(formEl, "Repeating") === "Yes";
    const formAliases = new Map<string, string>();
    let descEl: XmlElementNode | undefined;
    const igRefs: XmlElementNode[] = [];

    for (const child of formEl.children) {
      if (child.kind !== "element") continue;
      const local = child.localName.toLowerCase();
      if (local === "alias") {
        const ctx = getXmlAttribute(child, "Context");
        const aliasName = getXmlAttribute(child, "Name");
        if (ctx && aliasName !== undefined) {
          formAliases.set(ctx, aliasName);
        }
      } else if (local === "description" && !descEl) {
        descEl = child;
      } else if (local === "itemgroupref") {
        igRefs.push(child);
      }
    }

    const parsedDesc = descEl
      ? getFirstChildText(descEl, "TranslatedText")
      : "";
    const sections: CRFSection[] = [];
    const fieldsById = new Map<string, CRFField>();
    const extraRules: EditCheckRule[] = [];
    let domain = formAliases.get("crfs:domain") || "GENERAL";

    igRefs.forEach((igRef) => {
      const igOid = getXmlAttribute(igRef, "ItemGroupOID");
      if (!igOid) return;
      const entry = sectionMap.get(igOid);

      if (!formAliases.has("crfs:domain")) {
        const parts = igOid.split(".");
        if (parts.length >= 3 && parts[0] === "IG") {
          domain = parts[1];
        }
      }

      if (entry) {
        if (entry.parentTableFieldId) {
          const parentField = fieldsById.get(entry.parentTableFieldId);
          if (parentField && !parentField.repeatingColumns?.length) {
            parentField.repeatingColumns = entry.section.fields.map((f) => ({
              ...f,
            }));
          }
          extraRules.push(...entry.synthesizedRules);
          return;
        }
        // Clone fields when a shared ItemGroupDef is referenced across multiple forms
        const clonedFields = entry.section.fields.map((f) => {
          const cloned = { ...f };
          if (!fieldsById.has(cloned.id)) {
            fieldsById.set(cloned.id, cloned);
          }
          return cloned;
        });
        sections.push({
          ...entry.section,
          fields: clonedFields,
        });
        extraRules.push(...entry.synthesizedRules);
      }
    });

    const cleanFormId = formOid.replace(/^FORM\./, "");
    const formRules = [
      ...(rulesByFormId.get(cleanFormId) || []),
      ...extraRules,
    ];

    formMap.set(formOid, {
      id: cleanFormId,
      name: formName,
      domain,
      description: parsedDesc || `${formName} eCRF Form`,
      version: formAliases.get("crfs:version") || "1.0",
      sections,
      rules: formRules,
      isLogForm,
    });
  });

  let forms = Array.from(formMap.values());

  // Fallback for standalone ODM snippets that declare <ItemDef> without <FormDef>
  if (forms.length === 0 && itemDefMap.size > 0) {
    forms = [
      {
        id: "form_odm_default",
        name: `${studyName} Form`,
        domain: "GENERAL",
        description: `${studyName} eCRF Form`,
        version,
        isLogForm: false,
        rules: [],
        sections: [
          {
            id: "sec_default",
            title: "General",
            fields: Array.from(itemDefMap.values())
              .filter((entry) => !entry.parentTableFieldId)
              .map((entry) => ({
                ...entry.field,
              })),
          },
        ],
      },
    ];
  }

  // StudyEventDefs (Visits)
  const visitMap = new Map<string, StudyVisit>();
  const studyEventDefEls = metaVerChildren.get("studyeventdef") ?? [];

  studyEventDefEls.forEach((seEl, idx) => {
    const seOid = getXmlAttribute(seEl, "OID");
    if (!seOid) return;
    const vName = getXmlAttribute(seEl, "Name") || seOid;
    const rawType = getXmlAttribute(seEl, "Type");
    if (
      rawType !== undefined &&
      !VALID_ODM_VISIT_TYPES.has(rawType as StudyVisit["visitType"])
    ) {
      throw new Error(
        `Invalid CDISC ODM StudyEventDef Type "${rawType}" on "${seOid}". Expected "Scheduled", "Unscheduled", or "Common".`
      );
    }
    const vType: StudyVisit["visitType"] =
      (rawType as StudyVisit["visitType"]) || "Scheduled";
    const isRepeating = getXmlAttribute(seEl, "Repeating") === "Yes";
    const seAliases = new Map<string, string>();
    const assignedFormIds: string[] = [];

    for (const child of seEl.children) {
      if (child.kind !== "element") continue;
      const local = child.localName.toLowerCase();
      if (local === "alias") {
        const ctx = getXmlAttribute(child, "Context");
        const aliasName = getXmlAttribute(child, "Name");
        if (ctx && aliasName !== undefined) {
          seAliases.set(ctx, aliasName);
        }
      } else if (local === "formref") {
        const fOid = getXmlAttribute(child, "FormOID");
        if (!fOid) continue;
        const cleanFId = fOid.replace(/^FORM\./, "");
        if (!assignedFormIds.includes(cleanFId)) {
          assignedFormIds.push(cleanFId);
        }
      }
    }

    const visitMeta = safeJsonParseRecord(seAliases.get("crfs:visitMeta"));

    const cleanVisitId =
      seAliases.get("crfs:visitId") ||
      seAliases.get("crf-studio:visitId") ||
      seOid.replace(/^SE\./, "").toLowerCase() ||
      `vis_${idx + 1}`;

    const parseAliasInt = (key: string, fallback: number): number => {
      const raw = seAliases.get(key);
      if (raw === undefined) return fallback;
      const n = Number(raw);
      return Number.isFinite(n) ? n : fallback;
    };

    const repeatMaxRaw = seAliases.get("crfs:repeatMax");
    const repeatMax =
      repeatMaxRaw !== undefined && Number.isFinite(Number(repeatMaxRaw))
        ? Number(repeatMaxRaw)
        : undefined;

    visitMap.set(seOid, {
      id: cleanVisitId,
      oid: seOid,
      name: vName,
      visitType: vType,
      targetDay: parseAliasInt("crfs:targetDay", idx * 7),
      windowBefore: parseAliasInt("crfs:windowBefore", 0),
      windowAfter: parseAliasInt("crfs:windowAfter", 0),
      assignedFormIds,
      isRepeating,
      ...(repeatMax !== undefined ? { repeatMax } : {}),
      ...(typeof visitMeta.epochId === "string"
        ? { epochId: visitMeta.epochId }
        : {}),
      ...(visitMeta.armFormAssignments
        ? {
            armFormAssignments:
              visitMeta.armFormAssignments as StudyVisit["armFormAssignments"],
          }
        : {}),
    });
  });

  let visits = Array.from(visitMap.values());

  if (visits.length === 0) {
    const allFormIds = forms.map((f) => f.id);
    visits = [
      {
        id: "vis_screening",
        oid: "SE.SCREENING",
        name: "Screening Visit",
        visitType: "Scheduled",
        targetDay: 0,
        windowBefore: 0,
        windowAfter: 0,
        assignedFormIds: allFormIds,
      },
    ];
  }

  // Design-Change Audit Trail (inside MetaDataVersion)
  const auditTrail: AuditTrailEntry[] = [];
  const auditRecordEls: XmlElementNode[] = [];
  const auditContainerTags: string[] = [];
  for (const tag of metaVerChildren.keys()) {
    if (tag === "auditrecord" || !ODM_METADATA_DEFINITION_TAGS.has(tag)) {
      auditContainerTags.push(tag);
    }
  }
  if (auditContainerTags.length === 1) {
    const onlyTag = auditContainerTags[0];
    const elements = metaVerChildren.get(onlyTag)!;
    if (onlyTag === "auditrecord") {
      auditRecordEls.push(...elements);
    } else {
      for (const container of elements) {
        auditRecordEls.push(
          ...queryElementsByLocalName(container, "AuditRecord")
        );
      }
    }
  } else if (auditContainerTags.length > 1) {
    for (const child of metaVerEl.children) {
      if (child.kind !== "element") continue;
      const local = child.localName.toLowerCase();
      if (local === "auditrecord") {
        auditRecordEls.push(child);
      } else if (!ODM_METADATA_DEFINITION_TAGS.has(local)) {
        auditRecordEls.push(...queryElementsByLocalName(child, "AuditRecord"));
      }
    }
  }

  auditRecordEls.forEach((recEl, idx) => {
    const recId = getXmlAttribute(recEl, "ID") || `audit_${idx + 1}`;
    const userRef = getDirectChildElements(recEl, "UserRef");
    const changedBy =
      userRef.length > 0
        ? getXmlAttribute(userRef[0], "UserOID") || "System"
        : "System";
    const userRole = getFirstChildText(recEl, "UserRole") || undefined;
    const timestamp =
      getFirstChildText(recEl, "DateTimeStamp") || creationDateTime;
    const actionType = getFirstChildText(recEl, "ActionType") || undefined;
    const targetId = getFirstChildText(recEl, "TargetID") || undefined;
    const formId = getFirstChildText(recEl, "FormOID") || undefined;
    const fieldId = getFirstChildText(recEl, "ItemOID") || undefined;
    const prevVal = getFirstChildText(recEl, "PreviousValue") || undefined;
    const newVal = getFirstChildText(recEl, "NewValue") || undefined;
    const reasonForChange =
      getFirstChildText(recEl, "ReasonForChange") || undefined;
    const diagnosticId = getFirstChildText(recEl, "DiagnosticID") || undefined;
    const details = getFirstChildText(recEl, "Details") || undefined;

    auditTrail.push({
      id: recId,
      timestamp,
      changedBy,
      userRole,
      actionType,
      targetId,
      formId,
      fieldId,
      previousValue: prevVal,
      newValue: newVal,
      reasonForChange,
      diagnosticId,
      details,
    });
  });

  // AdminData & ClinicalData -> study.simulationState
  const parsedSimulationState = parseOdmAdminAndClinicalData({
    odmEl,
    creationDateTime,
    visits,
    visitMap,
    forms,
    formMap,
    sectionMap,
    itemDefMap,
  });

  const effectiveSimulationState =
    parsedSimulationState ??
    (studyMeta.simulationState as StudyProtocol["simulationState"]);

  return {
    id:
      typeof studyMeta.id === "string" && studyMeta.id
        ? studyMeta.id
        : `study_${protocolNumber.toLowerCase().replace(/[^a-z0-9]/g, "_")}`,
    protocolNumber,
    ...(typeof studyMeta.protocolId === "string"
      ? { protocolId: studyMeta.protocolId }
      : {}),
    studyName,
    phase,
    sponsor:
      typeof studyMeta.sponsor === "string" && studyMeta.sponsor
        ? studyMeta.sponsor
        : "Sponsor",
    therapeuticArea:
      typeof studyMeta.therapeuticArea === "string" && studyMeta.therapeuticArea
        ? studyMeta.therapeuticArea
        : "General",
    version,
    lastModified:
      typeof studyMeta.lastModified === "string" && studyMeta.lastModified
        ? studyMeta.lastModified
        : creationDateTime,
    forms,
    visits,
    codelists: finalCodelists,
    auditTrail,
    ...(Array.isArray(studyMeta.arms)
      ? { arms: studyMeta.arms as StudyProtocol["arms"] }
      : {}),
    ...(Array.isArray(studyMeta.epochs)
      ? { epochs: studyMeta.epochs as StudyProtocol["epochs"] }
      : {}),
    ...(Array.isArray(studyMeta.cohorts)
      ? { cohorts: studyMeta.cohorts as StudyProtocol["cohorts"] }
      : {}),
    ...(Array.isArray(studyMeta.biomedicalConcepts)
      ? {
          biomedicalConcepts:
            studyMeta.biomedicalConcepts as StudyProtocol["biomedicalConcepts"],
        }
      : {}),
    ...(studyMeta.branding
      ? { branding: studyMeta.branding as StudyProtocol["branding"] }
      : {}),
    ...(Array.isArray(studyMeta.reviewThreads)
      ? {
          reviewThreads:
            studyMeta.reviewThreads as StudyProtocol["reviewThreads"],
        }
      : {}),
    ...(Array.isArray(studyMeta.testScenarios)
      ? {
          testScenarios:
            studyMeta.testScenarios as StudyProtocol["testScenarios"],
        }
      : {}),
    ...(effectiveSimulationState
      ? { simulationState: effectiveSimulationState }
      : {}),
    provenance: {
      sourceFormat: "CDISC ODM XML",
      sourceVersion: version,
      importedBy: "Unverified Session",
    },
  };
}
