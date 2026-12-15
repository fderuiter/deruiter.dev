/**
 * Connects /platform/governance to the governance worker when a non-default
 * workspace study is active. Default DEMO-301 R1 never instantiates the worker.
 */
import type { PlatformLineage } from "@/lib/clinical-platform";
import type { PlatformStudyInput } from "../study-context";
import { createWorkerRpcClient } from "../worker-rpc";
import { createTrustedWorker } from "@/lib/trusted-types";
import type {
  GovernanceContentPayload,
  GovernanceRequest,
  GovernanceResponse,
  GovernanceResult,
} from "./protocol";

interface GovernanceClient {
  governance(
    study?: PlatformStudyInput | null
  ): Promise<GovernanceContentPayload>;
  lineage(study?: PlatformStudyInput | null): Promise<PlatformLineage>;
  dispose(): void;
}

/** Creates the client. Nothing loads until the first request. */
export function createGovernanceClient(): GovernanceClient {
  const rpc = createWorkerRpcClient<
    GovernanceRequest,
    GovernanceResult,
    GovernanceResponse
  >({
    createWorker: () =>
      createTrustedWorker(new URL("./governance.worker.ts", import.meta.url)),
    loadSession: () =>
      import("./governance-session").then((module) => {
        const session = module.createGovernanceSession();
        return (request) => session.handle(request);
      }),
    workerErrorMessage: "The governance worker failed.",
    disposedErrorMessage: "The governance workspace was closed.",
  });

  return {
    governance(study) {
      return rpc.send((id) => ({
        id,
        type: "governance",
        ...(study ? { study } : {}),
      })) as Promise<GovernanceContentPayload>;
    },
    lineage(study) {
      return rpc.send((id) => ({
        id,
        type: "lineage",
        ...(study ? { study } : {}),
      })) as Promise<PlatformLineage>;
    },
    dispose() {
      rpc.dispose();
    },
  };
}
