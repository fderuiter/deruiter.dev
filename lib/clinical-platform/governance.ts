/**
 * Clinical Data Platform: main-thread governance helpers and constants.
 *
 * Focused depth-2 entry point for client governance UI components. Re-exports
 * only static governance definitions and search/facet helpers without importing
 * warehouse or portfolio generators.
 */
export { GOVERNANCE_POLICIES } from "./internal/governance/policies";
export {
  GOVERNANCE_DECISIONS,
  GOVERNANCE_DOMAINS,
  STEWARDSHIP_ROLES,
  stewardshipDomainOf,
  type StewardshipModel,
} from "./internal/governance/stewardship";
export {
  dataCatalogFacets,
  searchDataCatalog,
} from "./internal/governance/catalog";
export { searchBusinessGlossary } from "./internal/governance/glossary";
export { DATA_QUALITY_RULES } from "./internal/quality/assess";
