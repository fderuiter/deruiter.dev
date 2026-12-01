/**
 * Self-service explorer worker. It imports the session, which imports the
 * engine through the public lib entry; it never imports the client that
 * constructs it (chunk cycle guard, #853).
 */
import { attachPlatformWorkerHost } from "../worker-host";
import { createExploreSession } from "./explore-session";
import type { ExploreRequest, ExploreResponse } from "./protocol";

const session = createExploreSession();

attachPlatformWorkerHost(
  (request: ExploreRequest) => session.handle(request),
  (id, result): ExploreResponse => ({ id, ok: true, result })
);
