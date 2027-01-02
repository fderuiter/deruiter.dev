/**
 * Clinical Study Studio endpoint lineage worker. It imports only the shared
 * lineage host, which invokes `prepareStudyHandoff`, `runPipeline`,
 * `buildTlfOutputs`, and `createLineageIndex` through public `lib/` entry
 * points. It never imports any component, hook, or client that constructs
 * the worker (chunk cycle guard, AGENTS.md section 21, #853).
 */
import { createStudyLineageHost } from "./lineage-host";
import type { StudyLineageResponse } from "./lineage-protocol";

interface WorkerScope {
  onmessage: ((message: MessageEvent<unknown>) => void) | null;
  postMessage(response: StudyLineageResponse): void;
}

const scope = self as unknown as WorkerScope;
const host = createStudyLineageHost((response) => scope.postMessage(response));

scope.onmessage = (message) => host.receive(message.data);
