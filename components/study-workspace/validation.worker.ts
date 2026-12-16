/**
 * Clinical Study Studio validation worker (#3405). It imports only the shared
 * validation host and protocol, which invoke `validateUsdmV4Document` and
 * `runStudyLensRules` through public `lib/` entry points. It never imports any
 * component, hook, or client that constructs the worker (chunk cycle guard,
 * AGENTS.md section 21, #853).
 */
import { createStudyValidationHost } from "./validation-host";
import type { StudyValidationResponse } from "./validation-protocol";

interface WorkerScope {
  onmessage: ((message: MessageEvent<unknown>) => void) | null;
  postMessage(response: StudyValidationResponse): void;
}

const scope = self as unknown as WorkerScope;
const host = createStudyValidationHost((response) =>
  scope.postMessage(response)
);

scope.onmessage = (message) => host.receive(message.data);
