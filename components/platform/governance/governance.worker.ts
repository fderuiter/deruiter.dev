/**
 * Governance catalog and data quality worker. It imports the session, which
 * imports the platform through the public lib entry; it never imports the
 * client that constructs it (chunk cycle guard, #853).
 */
import { bindWorkerHost } from "../worker-host";
import { createGovernanceSession } from "./governance-session";
import type {
  GovernanceRequest,
  GovernanceResponse,
  GovernanceResult,
} from "./protocol";

const session = createGovernanceSession();
bindWorkerHost(
  (request: GovernanceRequest) => session.handle(request),
  (id, result: GovernanceResult): GovernanceResponse => ({
    id,
    ok: true,
    result,
  })
);
