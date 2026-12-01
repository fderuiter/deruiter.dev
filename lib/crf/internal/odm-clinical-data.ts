import type {
  AuditTrailEntry,
  CRFField,
  CRFForm,
  CRFSection,
  EDCQuery,
  EdcSimulationState,
  ElectronicSignature,
  StudyVisit,
} from "../types";
import { escapeXml } from "../../utils";
import type { ParsedSimulationCell } from "./simulation-records";
import {
  DEFAULT_REPEAT_KEY,
  buildRepeatScopeKey,
  buildSimulationCellKey,
  normalizeRepeatKey,
  sortRepeatKeys,
} from "./repeat-keys";
import {
  type XmlElementNode,
  getDirectChildElements,
  getFirstChildText,
  getXmlAttribute,
  getXmlTextContent,
  queryElementsByLocalName,
} from "./codecs/xml-parser";

interface OdmPreparedFieldRef {
  field: CRFField;
  itemOid: string;
}

interface OdmPreparedItemGroupRef {
  igOid: string;
  sectionId?: string;
  isRepeating: boolean;
  isTableGroup?: boolean;
  parentTableFieldId?: string;
  fields: OdmPreparedFieldRef[];
}

interface OdmPreparedFormRef {
  form: CRFForm;
  formOid: string;
  itemGroups: OdmPreparedItemGroupRef[];
}

interface OdmPreparedVisitRef {
  visit: StudyVisit;
  oid: string;
}

export interface SerializeOdmClinicalDataParams {
  studyOid: string;
  metaOid: string;
  creationDateTime: string;
  usedXmlIds: Set<string>;
  visitEntries: OdmPreparedVisitRef[];
  formEntries: OdmPreparedFormRef[];
  simSubjects: string[];
  parsedCells: ParsedSimulationCell[];
  simAudits: AuditTrailEntry[];
  simSignatures: ElectronicSignature[];
  simQueries: EDCQuery[];
  simLockedForms: NonNullable<EdcSimulationState["lockedForms"]>;
  simSdvMap: NonNullable<EdcSimulationState["sdvMap"]>;
  simRepeatInstances?: EdcSimulationState["repeatInstances"];
  simActiveRepeatKeys?: EdcSimulationState["activeRepeatKeys"];
  simRetiredRepeatKeys?: EdcSimulationState["retiredRepeatKeys"];
}

/**
 * Normalizes a timestamp into a deterministic `xs:dateTime` value without
 * consulting the system wall clock.
 */
export function normalizeOdmDateTime(
  value: string | undefined,
  fallback = "1970-01-01T00:00:00Z"
): string {
  const trimmed = (value || "").trim();
  if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      trimmed
    )
  ) {
    return trimmed;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(trimmed)) {
    return `${trimmed}Z`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    return trimmed.replace(
      /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(Z|[+-]\d{2}:\d{2})$/,
      "$1:00$2"
    );
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00Z`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00Z`;
  }
  return fallback;
}

function allocateXmlNcNameId(
  prefix: string,
  rawId: string | undefined,
  usedIds: Set<string>
): string {
  const cleaned = (rawId || "")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/^[^A-Za-z_]+/, "");
  const base = cleaned
    ? cleaned.toUpperCase().startsWith(`${prefix}_`)
      ? cleaned
      : `${prefix}_${cleaned}`
    : `${prefix}_1`;
  let candidate = base;
  let seq = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}_${seq++}`;
  }
  usedIds.add(candidate);
  return candidate;
}

function mapRoleToOdmUserType(
  role?: string
): "Sponsor" | "Investigator" | "Lab" | "Other" {
  switch (role) {
    case "Principal Investigator":
    case "Site Coordinator":
      return "Investigator";
    case "CRA Monitor":
    case "Data Manager":
    case "Biostatistician":
    case "Medical Monitor":
    case "Clinical Reviewer":
      return "Sponsor";
    default:
      return "Other";
  }
}

/**
 * Serializes `<AdminData>` and `<ClinicalData>` sections for CDISC ODM-XML v1.3.2,
 * preserving `FormRepeatKey` and `ItemGroupRepeatKey` attributes on repeating records.
 */
export function serializeOdmAdminAndClinicalData(
  params: SerializeOdmClinicalDataParams
): string {
  const {
    studyOid,
    metaOid,
    creationDateTime,
    usedXmlIds,
    visitEntries,
    formEntries,
    simSubjects,
    parsedCells,
    simAudits,
    simSignatures,
    simQueries,
    simLockedForms,
    simSdvMap,
    simRepeatInstances,
    simActiveRepeatKeys,
    simRetiredRepeatKeys,
  } = params;

  let xml = "";

  const adminUsers = new Map<
    string,
    {
      oid: string;
      displayName: string;
      role: string;
      userType: "Sponsor" | "Investigator" | "Lab" | "Other";
    }
  >();
  const ensureAdminUser = (name: string, role?: string): string => {
    const displayName = (name || "Clinical User").trim() || "Clinical User";
    const cleanRole = (role || "System").trim() || "System";
    const key = `${displayName}|||${cleanRole}`;
    const existing = adminUsers.get(key);
    if (existing) return existing.oid;
    const oid = `USR.${adminUsers.size + 1}`;
    adminUsers.set(key, {
      oid,
      displayName,
      role: cleanRole,
      userType: mapRoleToOdmUserType(cleanRole),
    });
    return oid;
  };

  const sigDefs = new Map<string, string>();
  const ensureSigDef = (meaning: string): string => {
    const cleanMeaning =
      (meaning || "Investigator Approval").trim() || "Investigator Approval";
    const existing = sigDefs.get(cleanMeaning);
    if (existing) return existing;
    const oid = `SIGDEF.${sigDefs.size + 1}`;
    sigDefs.set(cleanMeaning, oid);
    return oid;
  };

  simAudits.forEach((entry) => {
    if (!entry || typeof entry !== "object") return;
    ensureAdminUser(entry.changedBy || "System", entry.userRole);
  });
  simSignatures.forEach((sig) => {
    if (!sig || typeof sig !== "object") return;
    ensureAdminUser(sig.signedBy || "Investigator", sig.userRole);
    ensureSigDef(sig.meaning);
  });
  simQueries.forEach((q) => {
    if (!q || typeof q !== "object") return;
    if (q.raisedBy) ensureAdminUser(q.raisedBy, "System");
    if (q.respondedBy) ensureAdminUser(q.respondedBy, "Site Coordinator");
    if (q.resolvedBy) ensureAdminUser(q.resolvedBy, "CRA Monitor");
  });

  const locationOid = "LOC.SITE_001";
  const effectiveDate = creationDateTime.slice(0, 10);

  // 1. <AdminData> (sequence: User*, Location*, SignatureDef*)
  xml += `  <AdminData StudyOID="${escapeXml(studyOid)}">\n`;
  adminUsers.forEach((u) => {
    xml += `    <User OID="${escapeXml(u.oid)}" UserType="${u.userType}">\n`;
    xml += `      <DisplayName>${escapeXml(u.displayName)}</DisplayName>\n`;
    xml += `      <FullName>${escapeXml(u.displayName)}</FullName>\n`;
    xml += `      <Organization>${escapeXml(u.role)}</Organization>\n`;
    xml += `    </User>\n`;
  });
  xml += `    <Location OID="${locationOid}" Name="Simulated Clinical Site 001" LocationType="Site">\n`;
  xml += `      <MetaDataVersionRef StudyOID="${escapeXml(studyOid)}" MetaDataVersionOID="${escapeXml(metaOid)}" EffectiveDate="${escapeXml(effectiveDate)}"/>\n`;
  xml += `    </Location>\n`;
  sigDefs.forEach((oid, meaning) => {
    xml += `    <SignatureDef OID="${escapeXml(oid)}" Methodology="Electronic">\n`;
    xml += `      <Meaning>${escapeXml(meaning)}</Meaning>\n`;
    xml += `      <LegalReason>Simulated electronic signature reference in CRF Studio (not a validated system)</LegalReason>\n`;
    xml += `    </SignatureDef>\n`;
  });
  xml += `  </AdminData>\n`;

  // Index captured values by `${subjectId}:::${visitId}:::${formRepeatKey}:::${itemGroupRepeatKey}:::${fieldId}`
  const cellValueMap = new Map<string, string | number | boolean | null>();
  const cellsBySubjectVisit = new Map<string, ParsedSimulationCell[]>();
  parsedCells.forEach((c) => {
    const frk = normalizeRepeatKey(c.formRepeatKey);
    const igrk = normalizeRepeatKey(c.itemGroupRepeatKey);
    cellValueMap.set(
      `${c.subjectId}:::${c.visitId}:::${frk}:::${igrk}:::${c.fieldId}`,
      c.value
    );
    const svKey = `${c.subjectId}:::${c.visitId}`;
    const list = cellsBySubjectVisit.get(svKey);
    if (list) {
      list.push(c);
    } else {
      cellsBySubjectVisit.set(svKey, [c]);
    }
  });

  // Count how many forms declare each field.id so shared field IDs prefer forms scheduled at the visit
  const fieldIdFormCount = new Map<string, number>();
  formEntries.forEach(({ itemGroups }) => {
    itemGroups.forEach(({ fields }) => {
      fields.forEach(({ field }) => {
        fieldIdFormCount.set(
          field.id,
          (fieldIdFormCount.get(field.id) ?? 0) + 1
        );
      });
    });
  });

  // 2. <ClinicalData> (sequence: SubjectData*, AuditRecords*, Signatures*, Annotations*)
  xml += `  <ClinicalData StudyOID="${escapeXml(studyOid)}" MetaDataVersionOID="${escapeXml(metaOid)}">\n`;

  simSubjects.forEach((subjectId) => {
    xml += `    <SubjectData SubjectKey="${escapeXml(subjectId)}">\n`;
    xml += `      <SiteRef LocationOID="${locationOid}"/>\n`;

    visitEntries.forEach(({ visit, oid: visitOid }) => {
      let studyEventXml = "";
      const scheduledFormIds = new Set<string>(
        Array.isArray(visit.assignedFormIds) ? visit.assignedFormIds : []
      );
      if (
        visit.armFormAssignments &&
        typeof visit.armFormAssignments === "object"
      ) {
        Object.values(visit.armFormAssignments).forEach((armForms) => {
          if (Array.isArray(armForms)) {
            armForms.forEach((fId) => scheduledFormIds.add(fId));
          }
        });
      }

      const svCells =
        cellsBySubjectVisit.get(`${subjectId}:::${visit.id}`) || [];

      formEntries.forEach(({ form, formOid, itemGroups }) => {
        const formFieldSet = new Set<string>();
        itemGroups.forEach(({ fields }) => {
          fields.forEach(({ field }) => {
            if (
              (fieldIdFormCount.get(field.id) ?? 0) > 1 &&
              scheduledFormIds.size > 0 &&
              !scheduledFormIds.has(form.id)
            ) {
              return;
            }
            formFieldSet.add(field.id);
          });
        });

        const discoveredFrks: string[] = [];
        for (const cell of svCells) {
          if (formFieldSet.has(cell.fieldId)) {
            discoveredFrks.push(normalizeRepeatKey(cell.formRepeatKey));
          }
        }
        const orderedFrks = sortRepeatKeys(discoveredFrks);
        if (orderedFrks.length === 0) return;

        const hasExplicitFormRepeats = Boolean(
          simRepeatInstances?.[
            buildRepeatScopeKey({
              scope: "form",
              subjectId,
              visitId: visit.id,
              formId: form.id,
            })
          ]?.length
        );

        for (const frk of orderedFrks) {
          let formDataXml = "";

          itemGroups.forEach(({ igOid, sectionId, isTableGroup, fields }) => {
            const igFieldSet = new Set<string>();
            fields.forEach(({ field }) => {
              if (formFieldSet.has(field.id)) {
                igFieldSet.add(field.id);
              }
            });

            const discoveredIgrks: string[] = [];
            for (const cell of svCells) {
              if (
                igFieldSet.has(cell.fieldId) &&
                normalizeRepeatKey(cell.formRepeatKey) === frk
              ) {
                discoveredIgrks.push(
                  normalizeRepeatKey(cell.itemGroupRepeatKey)
                );
              }
            }
            const orderedIgrks = sortRepeatKeys(discoveredIgrks);
            const hasExplicitSectionRepeats = Boolean(
              sectionId &&
              simRepeatInstances?.[
                buildRepeatScopeKey({
                  scope: "section",
                  subjectId,
                  visitId: visit.id,
                  formId: form.id,
                  formRepeatKey: frk,
                  sectionId,
                })
              ]?.length
            );

            for (const igrk of orderedIgrks) {
              let itemGroupXml = "";
              fields.forEach(({ field, itemOid }) => {
                if (!igFieldSet.has(field.id)) return;
                const mapKey = `${subjectId}:::${visit.id}:::${frk}:::${igrk}:::${field.id}`;
                if (!cellValueMap.has(mapKey)) return;
                const val = cellValueMap.get(mapKey);

                if (val === null || val === "") {
                  itemGroupXml += `            <ItemData ItemOID="${escapeXml(itemOid)}" IsNull="Yes"/>\n`;
                } else {
                  const strVal =
                    typeof val === "object" ? JSON.stringify(val) : String(val);
                  itemGroupXml += `            <ItemData ItemOID="${escapeXml(itemOid)}" Value="${escapeXml(strVal)}"/>\n`;
                }
              });

              if (itemGroupXml) {
                const emitIgRepeatAttr =
                  Boolean(isTableGroup) ||
                  orderedIgrks.length > 1 ||
                  igrk !== DEFAULT_REPEAT_KEY ||
                  hasExplicitSectionRepeats;
                const igRepeatAttr = emitIgRepeatAttr
                  ? ` ItemGroupRepeatKey="${escapeXml(igrk)}"`
                  : "";
                formDataXml += `          <ItemGroupData ItemGroupOID="${escapeXml(igOid)}"${igRepeatAttr}>\n${itemGroupXml}          </ItemGroupData>\n`;
              }
            }
          });

          if (formDataXml) {
            const emitFormRepeatAttr =
              orderedFrks.length > 1 ||
              frk !== DEFAULT_REPEAT_KEY ||
              hasExplicitFormRepeats;
            const formRepeatAttr = emitFormRepeatAttr
              ? ` FormRepeatKey="${escapeXml(frk)}"`
              : "";
            studyEventXml += `        <FormData FormOID="${escapeXml(formOid)}"${formRepeatAttr}>\n${formDataXml}        </FormData>\n`;
          }
        }
      });

      if (studyEventXml) {
        xml += `      <StudyEventData StudyEventOID="${escapeXml(visitOid)}">\n${studyEventXml}      </StudyEventData>\n`;
      }
    });

    xml += `    </SubjectData>\n`;
  });

  if (simAudits.length > 0) {
    xml += `    <AuditRecords>\n`;
    simAudits.forEach((entry) => {
      if (!entry || typeof entry !== "object") return;
      const audXmlId = allocateXmlNcNameId("AUD", entry.id, usedXmlIds);
      const userOid = ensureAdminUser(
        entry.changedBy || "System",
        entry.userRole
      );
      const isoTs = normalizeOdmDateTime(entry.timestamp, creationDateTime);
      const sourcePayload = `urn:crf-studio:audit:${JSON.stringify({
        id: entry.id,
        subjectId: entry.subjectId,
        formId: entry.formId,
        fieldId: entry.fieldId,
        fieldName: entry.fieldName,
        ...(entry.formRepeatKey ? { formRepeatKey: entry.formRepeatKey } : {}),
        ...(entry.itemGroupRepeatKey
          ? { itemGroupRepeatKey: entry.itemGroupRepeatKey }
          : {}),
        previousValue:
          entry.previousValue === undefined ? null : entry.previousValue,
        newValue: entry.newValue === undefined ? null : entry.newValue,
        actionType: entry.actionType,
        targetId: entry.targetId,
        targetType: entry.targetType,
      })}`;
      xml += `      <AuditRecord ID="${escapeXml(audXmlId)}" EditPoint="DataManagement">\n`;
      xml += `        <UserRef UserOID="${escapeXml(userOid)}"/>\n`;
      xml += `        <LocationRef LocationOID="${locationOid}"/>\n`;
      xml += `        <DateTimeStamp>${escapeXml(isoTs)}</DateTimeStamp>\n`;
      xml += `        <ReasonForChange>${escapeXml(entry.reasonForChange || "Recorded in EDC simulation")}</ReasonForChange>\n`;
      xml += `        <SourceID>${escapeXml(sourcePayload)}</SourceID>\n`;
      xml += `      </AuditRecord>\n`;
    });
    xml += `    </AuditRecords>\n`;
  }

  if (simSignatures.length > 0) {
    xml += `    <Signatures>\n`;
    simSignatures.forEach((sig) => {
      if (!sig || typeof sig !== "object") return;
      const sigXmlId = allocateXmlNcNameId("SIG", sig.id, usedXmlIds);
      const userOid = ensureAdminUser(
        sig.signedBy || "Investigator",
        sig.userRole
      );
      const sigDefOid = ensureSigDef(sig.meaning);
      const isoTs = normalizeOdmDateTime(sig.timestamp, creationDateTime);
      const manifestPayload = `urn:crf-studio:simulated-signature:${JSON.stringify(
        {
          id: sig.id,
          subjectId: sig.subjectId,
          visitId: sig.visitId,
          formId: sig.formId,
          digest: sig.digest,
          note: "Simulated signature reference token (not a validated system)",
        }
      )}`;
      xml += `      <Signature ID="${escapeXml(sigXmlId)}">\n`;
      xml += `        <UserRef UserOID="${escapeXml(userOid)}"/>\n`;
      xml += `        <LocationRef LocationOID="${locationOid}"/>\n`;
      xml += `        <SignatureRef SignatureOID="${escapeXml(sigDefOid)}"/>\n`;
      xml += `        <DateTimeStamp>${escapeXml(isoTs)}</DateTimeStamp>\n`;
      xml += `        <CryptoBindingManifest>${escapeXml(manifestPayload)}</CryptoBindingManifest>\n`;
      xml += `      </Signature>\n`;
    });
    xml += `    </Signatures>\n`;
  }

  const hasRepeatState =
    Boolean(simRepeatInstances && Object.keys(simRepeatInstances).length > 0) ||
    Boolean(
      simActiveRepeatKeys && Object.keys(simActiveRepeatKeys).length > 0
    ) ||
    Boolean(
      simRetiredRepeatKeys && Object.keys(simRetiredRepeatKeys).length > 0
    );
  const hasStatePayload =
    Object.keys(simLockedForms).length > 0 ||
    Object.keys(simSdvMap).length > 0 ||
    hasRepeatState;
  const hasExtraState = simQueries.length > 0 || hasStatePayload;

  if (hasExtraState) {
    xml += `    <Annotations>\n`;
    let seqNum = 1;
    simQueries.forEach((q) => {
      if (!q || typeof q !== "object") return;
      const annId = allocateXmlNcNameId("ANN", q.id, usedXmlIds);
      const commentPayload = `urn:crf-studio:query:${JSON.stringify(q)}`;
      xml += `      <Annotation SeqNum="${seqNum++}" ID="${escapeXml(annId)}">\n`;
      xml += `        <Comment SponsorOrSite="Sponsor">${escapeXml(commentPayload)}</Comment>\n`;
      xml += `      </Annotation>\n`;
    });
    if (hasStatePayload) {
      const stateAnnId = allocateXmlNcNameId("ANN", "STATE_1", usedXmlIds);
      const statePayload = `urn:crf-studio:state:${JSON.stringify({
        lockedForms: simLockedForms,
        sdvMap: simSdvMap,
        ...(simRepeatInstances && Object.keys(simRepeatInstances).length > 0
          ? { repeatInstances: simRepeatInstances }
          : {}),
        ...(simActiveRepeatKeys && Object.keys(simActiveRepeatKeys).length > 0
          ? { activeRepeatKeys: simActiveRepeatKeys }
          : {}),
        ...(simRetiredRepeatKeys && Object.keys(simRetiredRepeatKeys).length > 0
          ? { retiredRepeatKeys: simRetiredRepeatKeys }
          : {}),
      })}`;
      xml += `      <Annotation SeqNum="${seqNum++}" ID="${escapeXml(stateAnnId)}">\n`;
      xml += `        <Comment SponsorOrSite="Site">${escapeXml(statePayload)}</Comment>\n`;
      xml += `      </Annotation>\n`;
    }
    xml += `    </Annotations>\n`;
  }

  xml += `  </ClinicalData>\n`;
  return xml;
}

export function extractLocalFieldIdFromItemOid(
  itemOid: string,
  formId?: string
): string {
  if (formId && itemOid.startsWith(`IT.${formId}.`)) {
    const suffix = itemOid.slice(`IT.${formId}.`.length);
    return `fld_${suffix}`;
  }
  return itemOid.replace(/^IT\./, "fld_");
}

function coerceClinicalItemValue(
  raw: string,
  isNull: boolean,
  field?: CRFField
): string | number | boolean | null {
  if (isNull) return null;
  if (!field) return raw;
  if (
    field.dataType === "integer" ||
    field.dataType === "number" ||
    field.dataType === "calculated" ||
    field.dataType === "vas_scale" ||
    field.dataType === "nrs_scale"
  ) {
    if (raw !== "") {
      const num = Number(raw);
      if (Number.isFinite(num)) return num;
    }
  }
  if (field.dataType === "checkbox" && (raw === "true" || raw === "false")) {
    return raw === "true";
  }
  return raw;
}

function normalizeSignatureMeaning(
  raw: string | undefined
): ElectronicSignature["meaning"] {
  if (
    raw === "Author" ||
    raw === "Investigator Approval" ||
    raw === "Data Lock" ||
    raw === "Monitor Verification"
  ) {
    return raw;
  }
  return "Investigator Approval";
}

function findFieldInFormOrColumns(
  form: CRFForm | undefined,
  targetId: string | undefined,
  varCandidate: string
): CRFField | undefined {
  if (!form) return undefined;
  for (const sec of form.sections || []) {
    for (const fld of sec.fields || []) {
      if (fld.id === targetId || fld.variableName === varCandidate) {
        return fld;
      }
      for (const col of fld.repeatingColumns || []) {
        if (col && (col.id === targetId || col.variableName === varCandidate)) {
          return col;
        }
      }
    }
  }
  return undefined;
}

export interface ParseOdmClinicalDataContext {
  odmEl: XmlElementNode;
  creationDateTime: string;
  visits: StudyVisit[];
  visitMap: Map<string, StudyVisit>;
  forms: CRFForm[];
  formMap: Map<string, CRFForm>;
  sectionMap: Map<string, { section: CRFSection }>;
  itemDefMap: Map<string, { field: CRFField }>;
}

/**
 * Deserializes `<AdminData>` and `<ClinicalData>` elements from a CDISC ODM-XML v1.3.2 document
 * into `EdcSimulationState`, preserving `FormRepeatKey` and `ItemGroupRepeatKey` addressing.
 */
export function parseOdmAdminAndClinicalData(
  ctx: ParseOdmClinicalDataContext
): EdcSimulationState | undefined {
  const {
    odmEl,
    creationDateTime,
    visits,
    visitMap,
    forms,
    formMap,
    sectionMap,
    itemDefMap,
  } = ctx;

  const adminUsers = new Map<
    string,
    { displayName: string; userRole?: string }
  >();
  const adminSigDefs = new Map<string, string>();
  const adminDataEls = getDirectChildElements(odmEl, "AdminData");

  adminDataEls.forEach((adminEl) => {
    getDirectChildElements(adminEl, "User").forEach((userEl) => {
      const uOid = getXmlAttribute(userEl, "OID");
      if (!uOid) return;
      const displayName =
        getFirstChildText(userEl, "DisplayName") ||
        getFirstChildText(userEl, "FullName") ||
        getFirstChildText(userEl, "LoginName") ||
        uOid;
      const org = getFirstChildText(userEl, "Organization") || undefined;
      adminUsers.set(uOid, { displayName, userRole: org });
    });

    getDirectChildElements(adminEl, "SignatureDef").forEach((sdEl) => {
      const sdOid = getXmlAttribute(sdEl, "OID");
      if (!sdOid) return;
      const meaning =
        getFirstChildText(sdEl, "Meaning") || "Investigator Approval";
      adminSigDefs.set(sdOid, meaning);
    });
  });

  const clinicalDataEls = getDirectChildElements(odmEl, "ClinicalData");
  if (clinicalDataEls.length === 0) {
    return undefined;
  }

  const availableSubjects: string[] = [];
  const seenSubjects = new Set<string>();
  const formValues: Record<string, string | number | boolean | null> = {};
  const auditLog: AuditTrailEntry[] = [];
  const signatures: ElectronicSignature[] = [];
  const queries: EDCQuery[] = [];
  let lockedForms: NonNullable<EdcSimulationState["lockedForms"]> = {};
  let sdvMap: NonNullable<EdcSimulationState["sdvMap"]> = {};
  let repeatInstances: EdcSimulationState["repeatInstances"];
  let activeRepeatKeys: EdcSimulationState["activeRepeatKeys"];
  let retiredRepeatKeys: EdcSimulationState["retiredRepeatKeys"];

  const addSubject = (subj?: string) => {
    const trimmed = subj?.trim();
    if (trimmed && !seenSubjects.has(trimmed)) {
      seenSubjects.add(trimmed);
      availableSubjects.push(trimmed);
    }
  };

  const parseSignatureEl = (
    sigEl: XmlElementNode,
    idx: number,
    fallbackCtx?: { subjectId?: string; visitId?: string; formId?: string }
  ) => {
    const rawId = getXmlAttribute(sigEl, "ID") || `sig_${idx + 1}`;
    const userRefEl = queryElementsByLocalName(sigEl, "UserRef")[0];
    const userOid = (userRefEl && getXmlAttribute(userRefEl, "UserOID")) || "";
    const sigRefEl = queryElementsByLocalName(sigEl, "SignatureRef")[0];
    const sigDefOid =
      (sigRefEl && getXmlAttribute(sigRefEl, "SignatureOID")) || "";
    const userInfo = adminUsers.get(userOid);
    const meaning = normalizeSignatureMeaning(
      adminSigDefs.get(sigDefOid) || sigDefOid || undefined
    );
    const ts = getFirstChildText(sigEl, "DateTimeStamp") || creationDateTime;
    const manifest = getFirstChildText(sigEl, "CryptoBindingManifest");

    const prefix = "urn:crf-studio:simulated-signature:";
    if (manifest.startsWith(prefix)) {
      try {
        const parsed = JSON.parse(
          manifest.slice(prefix.length)
        ) as Partial<ElectronicSignature>;
        const subj = parsed.subjectId || fallbackCtx?.subjectId || "001-101";
        addSubject(subj);
        signatures.push({
          id: parsed.id || rawId,
          subjectId: subj,
          visitId:
            parsed.visitId || fallbackCtx?.visitId || visits[0]?.id || "vis_1",
          formId:
            parsed.formId || fallbackCtx?.formId || forms[0]?.id || "form_1",
          signedBy: userInfo?.displayName || userOid || "Investigator",
          userRole: userInfo?.userRole || "Principal Investigator",
          timestamp: ts,
          meaning,
          digest: parsed.digest || `sim_${idx + 1}`,
        });
        return;
      } catch {
        // Fall through to plain ODM signature handling
      }
    }

    const subj = fallbackCtx?.subjectId || availableSubjects[0] || "001-101";
    addSubject(subj);
    signatures.push({
      id: rawId,
      subjectId: subj,
      visitId: fallbackCtx?.visitId || visits[0]?.id || "vis_1",
      formId: fallbackCtx?.formId || forms[0]?.id || "form_1",
      signedBy: userInfo?.displayName || userOid || "Investigator",
      userRole: userInfo?.userRole || "Principal Investigator",
      timestamp: ts,
      meaning,
      digest: manifest || `sim_${idx + 1}`,
    });
  };

  const parseAuditEl = (
    recEl: XmlElementNode,
    idx: number,
    fallbackCtx?: {
      subjectId?: string;
      formId?: string;
      fieldId?: string;
      fieldName?: string;
      formRepeatKey?: string;
      itemGroupRepeatKey?: string;
    }
  ) => {
    const rawId = getXmlAttribute(recEl, "ID") || `aud_${idx + 1}`;
    const userRefEl = queryElementsByLocalName(recEl, "UserRef")[0];
    const userOid = (userRefEl && getXmlAttribute(userRefEl, "UserOID")) || "";
    const userInfo = adminUsers.get(userOid);
    const ts = getFirstChildText(recEl, "DateTimeStamp") || creationDateTime;
    const reason = getFirstChildText(recEl, "ReasonForChange") || undefined;
    const sourceId = getFirstChildText(recEl, "SourceID");

    const prefix = "urn:crf-studio:audit:";
    if (sourceId.startsWith(prefix)) {
      try {
        const parsed = JSON.parse(
          sourceId.slice(prefix.length)
        ) as Partial<AuditTrailEntry>;
        if (parsed.subjectId) addSubject(parsed.subjectId);
        const frk = parsed.formRepeatKey || fallbackCtx?.formRepeatKey;
        const igrk =
          parsed.itemGroupRepeatKey || fallbackCtx?.itemGroupRepeatKey;
        auditLog.push({
          id: parsed.id || rawId,
          timestamp: ts,
          changedBy: userInfo?.displayName || userOid || "System",
          userRole: userInfo?.userRole,
          subjectId: parsed.subjectId || fallbackCtx?.subjectId,
          formId: parsed.formId || fallbackCtx?.formId,
          fieldId: parsed.fieldId || fallbackCtx?.fieldId,
          fieldName: parsed.fieldName || fallbackCtx?.fieldName,
          ...(frk && frk !== DEFAULT_REPEAT_KEY ? { formRepeatKey: frk } : {}),
          ...(igrk && igrk !== DEFAULT_REPEAT_KEY
            ? { itemGroupRepeatKey: igrk }
            : {}),
          previousValue:
            parsed.previousValue === undefined ? null : parsed.previousValue,
          newValue: parsed.newValue === undefined ? null : parsed.newValue,
          actionType: parsed.actionType,
          targetId: parsed.targetId,
          targetType: parsed.targetType,
          reasonForChange: reason,
        });
        return;
      } catch {
        // Fall through to plain ODM AuditRecord handling
      }
    }

    if (fallbackCtx?.subjectId) addSubject(fallbackCtx.subjectId);
    auditLog.push({
      id: rawId,
      timestamp: ts,
      changedBy: userInfo?.displayName || userOid || "System",
      userRole: userInfo?.userRole,
      subjectId: fallbackCtx?.subjectId,
      formId: fallbackCtx?.formId,
      fieldId: fallbackCtx?.fieldId,
      fieldName: fallbackCtx?.fieldName,
      ...(fallbackCtx?.formRepeatKey &&
      fallbackCtx.formRepeatKey !== DEFAULT_REPEAT_KEY
        ? { formRepeatKey: fallbackCtx.formRepeatKey }
        : {}),
      ...(fallbackCtx?.itemGroupRepeatKey &&
      fallbackCtx.itemGroupRepeatKey !== DEFAULT_REPEAT_KEY
        ? { itemGroupRepeatKey: fallbackCtx.itemGroupRepeatKey }
        : {}),
      previousValue: null,
      newValue: sourceId || null,
      reasonForChange: reason,
    });
  };

  clinicalDataEls.forEach((cdEl) => {
    getDirectChildElements(cdEl, "SubjectData").forEach((subjEl) => {
      const subjectKey = getXmlAttribute(subjEl, "SubjectKey");
      if (!subjectKey) return;
      addSubject(subjectKey);

      getDirectChildElements(subjEl, "StudyEventData").forEach((seDataEl) => {
        const seOid = getXmlAttribute(seDataEl, "StudyEventOID") || "";
        const visit =
          visitMap.get(seOid) ||
          visits.find((v) => v.oid === seOid || v.id === seOid);
        const visitId =
          visit?.id ||
          seOid.replace(/^SE\./, "").toLowerCase() ||
          visits[0]?.id ||
          "vis_1";

        getDirectChildElements(seDataEl, "FormData").forEach((fDataEl) => {
          const fOid = getXmlAttribute(fDataEl, "FormOID") || "";
          const formRepeatKey = normalizeRepeatKey(
            getXmlAttribute(fDataEl, "FormRepeatKey")
          );
          const form =
            formMap.get(fOid) ||
            forms.find((f) => `FORM.${f.id}` === fOid || f.id === fOid);
          const formId = form?.id || fOid.replace(/^FORM\./, "");

          getDirectChildElements(fDataEl, "Signature").forEach(
            (inlineSigEl, sIdx) => {
              parseSignatureEl(inlineSigEl, signatures.length + sIdx, {
                subjectId: subjectKey,
                visitId,
                formId,
              });
            }
          );

          getDirectChildElements(fDataEl, "ItemGroupData").forEach(
            (igDataEl) => {
              const igOid = getXmlAttribute(igDataEl, "ItemGroupOID") || "";
              const itemGroupRepeatKey = normalizeRepeatKey(
                getXmlAttribute(igDataEl, "ItemGroupRepeatKey")
              );
              const secEntry = sectionMap.get(igOid);

              igDataEl.children.forEach((childNode) => {
                if (childNode.kind !== "element") return;
                const localLower = childNode.localName.toLowerCase();
                if (!localLower.startsWith("itemdata")) return;
                const itemOid = getXmlAttribute(childNode, "ItemOID");
                if (!itemOid) return;

                const defEntry = itemDefMap.get(itemOid);
                const varCandidate =
                  formId && itemOid.startsWith(`IT.${formId}.`)
                    ? itemOid.slice(`IT.${formId}.`.length)
                    : itemOid.replace(/^IT\./, "");
                const fieldInSection = secEntry?.section.fields.find(
                  (f) =>
                    f.id === defEntry?.field.id ||
                    f.variableName === varCandidate
                );
                const fieldInForm = findFieldInFormOrColumns(
                  form,
                  defEntry?.field.id,
                  varCandidate
                );
                const matchedField =
                  fieldInSection || fieldInForm || defEntry?.field;
                const fieldId =
                  matchedField?.id ||
                  extractLocalFieldIdFromItemOid(itemOid, formId);

                const isNull = getXmlAttribute(childNode, "IsNull") === "Yes";
                const attrVal = getXmlAttribute(childNode, "Value");
                const rawVal =
                  attrVal !== undefined
                    ? attrVal
                    : getXmlTextContent(childNode).trim();

                const cellKey = buildSimulationCellKey(
                  subjectKey,
                  visitId,
                  fieldId,
                  formRepeatKey,
                  itemGroupRepeatKey
                );
                formValues[cellKey] = coerceClinicalItemValue(
                  rawVal,
                  isNull,
                  matchedField
                );

                getDirectChildElements(childNode, "AuditRecord").forEach(
                  (inlineAud, aIdx) => {
                    parseAuditEl(inlineAud, auditLog.length + aIdx, {
                      subjectId: subjectKey,
                      formId,
                      fieldId,
                      fieldName: matchedField?.variableName || fieldId,
                      formRepeatKey,
                      itemGroupRepeatKey,
                    });
                  }
                );
              });
            }
          );
        });
      });
    });

    getDirectChildElements(cdEl, "AuditRecords").forEach((arGroup) => {
      getDirectChildElements(arGroup, "AuditRecord").forEach((recEl, idx) => {
        parseAuditEl(recEl, idx);
      });
    });

    getDirectChildElements(cdEl, "Signatures").forEach((sigGroup) => {
      getDirectChildElements(sigGroup, "Signature").forEach((sigEl, idx) => {
        parseSignatureEl(sigEl, idx);
      });
    });

    getDirectChildElements(cdEl, "Annotations").forEach((annGroup) => {
      getDirectChildElements(annGroup, "Annotation").forEach((annEl) => {
        const comment = getFirstChildText(annEl, "Comment");
        const queryPrefix = "urn:crf-studio:query:";
        const statePrefix = "urn:crf-studio:state:";
        if (comment.startsWith(queryPrefix)) {
          try {
            const parsedQuery = JSON.parse(
              comment.slice(queryPrefix.length)
            ) as EDCQuery;
            if (parsedQuery && parsedQuery.id) {
              addSubject(parsedQuery.subjectId);
              queries.push(parsedQuery);
            }
          } catch {
            // Ignore non-JSON comments
          }
        } else if (comment.startsWith(statePrefix)) {
          try {
            const parsedState = JSON.parse(
              comment.slice(statePrefix.length)
            ) as Pick<
              EdcSimulationState,
              | "lockedForms"
              | "sdvMap"
              | "repeatInstances"
              | "activeRepeatKeys"
              | "retiredRepeatKeys"
            >;
            if (
              parsedState.lockedForms &&
              typeof parsedState.lockedForms === "object"
            ) {
              lockedForms = { ...lockedForms, ...parsedState.lockedForms };
            }
            if (parsedState.sdvMap && typeof parsedState.sdvMap === "object") {
              sdvMap = { ...sdvMap, ...parsedState.sdvMap };
            }
            if (
              parsedState.repeatInstances &&
              typeof parsedState.repeatInstances === "object"
            ) {
              repeatInstances = {
                ...(repeatInstances || {}),
                ...parsedState.repeatInstances,
              };
            }
            if (
              parsedState.activeRepeatKeys &&
              typeof parsedState.activeRepeatKeys === "object"
            ) {
              activeRepeatKeys = {
                ...(activeRepeatKeys || {}),
                ...parsedState.activeRepeatKeys,
              };
            }
            if (
              parsedState.retiredRepeatKeys &&
              typeof parsedState.retiredRepeatKeys === "object"
            ) {
              retiredRepeatKeys = {
                ...(retiredRepeatKeys || {}),
                ...parsedState.retiredRepeatKeys,
              };
            }
          } catch {
            // Ignore non-JSON state comments
          }
        }
      });
    });
  });

  return {
    availableSubjects,
    formValues,
    auditLog,
    signatures,
    queries,
    lockedForms,
    sdvMap,
    ...(repeatInstances && Object.keys(repeatInstances).length > 0
      ? { repeatInstances }
      : {}),
    ...(activeRepeatKeys && Object.keys(activeRepeatKeys).length > 0
      ? { activeRepeatKeys }
      : {}),
    ...(retiredRepeatKeys && Object.keys(retiredRepeatKeys).length > 0
      ? { retiredRepeatKeys }
      : {}),
  };
}
