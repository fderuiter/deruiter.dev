/**
 * Messages between the /platform/sql page and its data worker. The worker
 * builds the synthetic portfolio's warehouse and answers with the gold
 * tables as CSV plus the statements that load them, which the page hands to
 * the SQL engine. It runs only after the visitor starts the engine.
 */
import type {
  WorkbenchLoad,
  WorkbenchQuery,
  WorkbenchTable,
} from "@/lib/clinical-platform/types";
import type { PlatformStudyInput } from "../study-context";

/** Updated schema and queries for a non-default active workspace study. */
export interface SqlSchemaResult {
  readonly tables: readonly WorkbenchTable[];
  readonly queries: readonly WorkbenchQuery[];
}

/** A request for the warehouse load or schema metadata. */
export type SqlDataRequest =
  | {
      readonly id: number;
      readonly type: "load";
      readonly study?: PlatformStudyInput | null;
    }
  | {
      readonly id: number;
      readonly type: "schema";
      readonly study?: PlatformStudyInput | null;
    };

/** The worker's answer to one request. */
export type SqlDataResponse =
  | { readonly id: number; readonly ok: true; readonly load: WorkbenchLoad }
  | { readonly id: number; readonly ok: true; readonly schema: SqlSchemaResult }
  | { readonly id: number; readonly ok: false; readonly error: string };
