/**
 * Shared Web Worker message bridge for `/platform` workers. Kept free of client
 * imports so no worker's import graph can reach the module that constructs it
 * (`ChunkCycleGuardPlugin`, #853). `WorkerScope` is typed locally so the
 * `webworker` lib does not leak into the DOM program.
 */

interface WorkerScope<TRequest, TResponse> {
  onmessage: ((message: MessageEvent<TRequest>) => void) | null;
  postMessage(response: TResponse): void;
}

type WorkerErrorResponse = {
  readonly id: number;
  readonly ok: false;
  readonly error: string;
};

/** Bridges incoming worker `onmessage` requests to `postMessage` replies. */
export function attachPlatformWorkerHost<
  TRequest extends { readonly id: number },
  TValue,
  TResponse,
>(
  handle: (request: TRequest) => Promise<TValue>,
  toResponse: (id: number, value: TValue) => TResponse,
  scope: WorkerScope<
    TRequest,
    TResponse | WorkerErrorResponse
  > = self as unknown as WorkerScope<TRequest, TResponse | WorkerErrorResponse>
): void {
  scope.onmessage = (message) => {
    const request = message.data;
    handle(request).then(
      (value) => scope.postMessage(toResponse(request.id, value)),
      (error: unknown) =>
        scope.postMessage({
          id: request.id,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        })
    );
  };
}
