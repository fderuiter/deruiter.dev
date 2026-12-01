/**
 * Portfolio dashboard worker. It imports the session, which imports the
 * engine through the public lib entry; it never imports the client that
 * constructs it (chunk cycle guard, #853).
 */
import { attachPlatformWorkerHost } from "../worker-host";
import { createPortfolioSession } from "./portfolio-session";
import type { PortfolioRequest, PortfolioResponse } from "./protocol";

const session = createPortfolioSession();

attachPlatformWorkerHost(
  (request: PortfolioRequest) => session.handle(request),
  (id, result): PortfolioResponse => ({ id, ok: true, result })
);
