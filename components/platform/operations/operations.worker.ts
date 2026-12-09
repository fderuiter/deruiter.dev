/**
 * Operations dashboard worker. It imports the session, which imports the
 * engine through the public lib entry; it never imports the client that
 * constructs it (chunk cycle guard, #853). The worker scope is typed locally
 * so the webworker lib does not leak into the DOM program.
 */
import { bindWorkerHost } from "../worker-host";
import { createOperationsSession } from "./operations-session";
import type { OperationsRequest } from "./protocol";

const session = createOperationsSession();
bindWorkerHost((request: OperationsRequest) => session.handle(request));
