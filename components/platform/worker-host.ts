/**
 * Shared message-dispatch host for clinical platform Web Workers. Keeps the
 * worker scope typed locally so the webworker lib does not leak into the DOM
 * program, and never imports client or RPC modules (chunk cycle guard, #853).
 */

interface WorkerRequest {
  readonly id: number;
}

type DefaultWorkerResponse<TResult> =
  | { readonly id: number; readonly ok: true; readonly result: TResult }
  | { readonly id: number; readonly ok: false; readonly error: string };

interface WorkerScope<TRequest, TResponse> {
  onmessage: ((message: MessageEvent<TRequest>) => void) | null;
  postMessage(response: TResponse): void;
}

/**
 * Binds `self.onmessage` to an async session handler, posting success
 * responses and serializing thrown or rejected errors.
 */
export function bindWorkerHost<TRequest extends WorkerRequest, TResult>(
  handle: (request: TRequest) => Promise<TResult>
): void;
export function bindWorkerHost<
  TRequest extends WorkerRequest,
  TResult,
  TResponse,
>(
  handle: (request: TRequest) => Promise<TResult>,
  formatSuccess: (id: number, result: TResult) => TResponse
): void;
export function bindWorkerHost<
  TRequest extends WorkerRequest,
  TResult,
  TResponse = DefaultWorkerResponse<TResult>,
>(
  handle: (request: TRequest) => Promise<TResult>,
  formatSuccess?: (id: number, result: TResult) => TResponse
): void {
  const scope = self as unknown as WorkerScope<TRequest, TResponse>;

  const postError = (id: number, error: unknown) => {
    scope.postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    } as TResponse);
  };

  scope.onmessage = (message) => {
    const request = message.data;
    try {
      handle(request).then(
        (result) => {
          const response = formatSuccess
            ? formatSuccess(request.id, result)
            : ({ id: request.id, ok: true, result } as TResponse);
          scope.postMessage(response);
        },
        (error: unknown) => postError(request.id, error)
      );
    } catch (error: unknown) {
      postError(request.id, error);
    }
  };
}
