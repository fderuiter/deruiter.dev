/**
 * Operations dashboard worker. It imports the session, which imports the
 * engine through the public lib entry; it never imports the client that
 * constructs it (chunk cycle guard, #853).
 */
import { attachPlatformWorkerHost } from "../worker-host";
import { createOperationsSession } from "./operations-session";
import type { OperationsRequest, OperationsResponse } from "./protocol";

const session = createOperationsSession();

attachPlatformWorkerHost(
  (request: OperationsRequest) => session.handle(request),
  (id, result): OperationsResponse => ({ id, ok: true, result })
);
