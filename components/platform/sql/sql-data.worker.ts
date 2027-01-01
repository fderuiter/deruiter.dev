/**
 * SQL workbench data worker. It imports the session, which imports the
 * platform through the public lib entry; it never imports the client that
 * constructs it (chunk cycle guard, #853). The worker scope is typed
 * locally so the webworker lib does not leak into the DOM program.
 */
import type { WorkbenchLoad } from "@/lib/clinical-platform/types";
import { bindWorkerHost } from "../worker-host";
import { createSqlDataSession } from "./sql-data-session";
import type {
  SqlDataRequest,
  SqlDataResponse,
  SqlSchemaResult,
} from "./protocol";

type SqlWorkerResult =
  | { readonly kind: "load"; readonly load: WorkbenchLoad }
  | { readonly kind: "schema"; readonly schema: SqlSchemaResult };

const session = createSqlDataSession();
bindWorkerHost<SqlDataRequest, SqlWorkerResult, SqlDataResponse>(
  async (request): Promise<SqlWorkerResult> => {
    if (request.type === "schema") {
      const schema = await session.schema!(request.study);
      return { kind: "schema", schema };
    }
    const load = await session.load(request.study);
    return { kind: "load", load };
  },
  (id, result): SqlDataResponse =>
    result.kind === "schema"
      ? { id, ok: true, schema: result.schema }
      : { id, ok: true, load: result.load }
);
