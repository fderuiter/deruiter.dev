/**
 * SQL workbench data worker. It imports the session, which imports the
 * platform through the public lib entry; it never imports the client that
 * constructs it (chunk cycle guard, #853).
 */
import { attachPlatformWorkerHost } from "../worker-host";
import { createSqlDataSession } from "./sql-data-session";
import type { SqlDataRequest, SqlDataResponse } from "./protocol";

const session = createSqlDataSession();

attachPlatformWorkerHost(
  (_request: SqlDataRequest) => session.load(),
  (id, load): SqlDataResponse => ({ id, ok: true, load })
);
