/**
 * Shared RPC client plumbing for clinical platform Web Workers. Manages lazy
 * worker creation, request ID correlation, hardened worker teardown, cached
 * main-thread fallback sessions, and `postMessage` failure handling.
 */

interface WorkerRequest {
  readonly id: number;
}

type SettledResponse<TResult> =
  | { readonly id: number; readonly ok: true; readonly result: TResult }
  | { readonly id: number; readonly ok: false; readonly error: string };

interface Waiter<TResult> {
  resolve(value: TResult): void;
  reject(error: Error): void;
}

interface WorkerRpcOptions<
  TRequest extends WorkerRequest,
  TResult,
  TResponse = SettledResponse<TResult>,
> {
  /** Constructs the route's Web Worker using a static `new Worker(new URL(...))`. */
  createWorker(): Worker;
  /** Loads the in-thread fallback session once when Workers are unavailable. */
  loadSession(): Promise<(request: TRequest) => Promise<TResult>>;
  /** Default error message when the worker fails without an event message. */
  workerErrorMessage: string;
  /** Error message used to reject pending requests when `dispose()` is called. */
  disposedErrorMessage: string;
  /**
   * Optional adapter for protocols whose success payload uses a field other
   * than `result` (such as `load` in `components/platform/sql/protocol.ts`).
   */
  parseResponse?(response: TResponse): SettledResponse<TResult>;
}

interface WorkerRpcClient<TRequest extends WorkerRequest, TResult> {
  /** Assigns the next request ID and dispatches to the worker or cached fallback. */
  send(buildRequest: (id: number) => TRequest): Promise<TResult>;
  /** Releases the worker and rejects every pending request. */
  dispose(): void;
}

function tryCreateWorker(factory: () => Worker): Worker | null {
  if (typeof Worker === "undefined") return null;
  try {
    return factory();
  } catch {
    return null;
  }
}

/** Creates a lazy worker RPC client with hardened teardown and fallback caching. */
export function createWorkerRpcClient<
  TRequest extends WorkerRequest,
  TResult,
  TResponse = SettledResponse<TResult>,
>(
  options: WorkerRpcOptions<TRequest, TResult, TResponse>
): WorkerRpcClient<TRequest, TResult> {
  let worker: Worker | null = null;
  let inThread: Promise<(request: TRequest) => Promise<TResult>> | null = null;
  let nextId = 1;
  const pending = new Map<number, Waiter<TResult>>();

  const parseResponse =
    options.parseResponse ??
    ((response: TResponse) => response as unknown as SettledResponse<TResult>);

  const rejectAll = (error: Error) => {
    // Clear first so a waiter that throws cannot leave others behind.
    const waiters = [...pending.values()];
    pending.clear();
    for (const waiter of waiters) waiter.reject(error);
  };

  /** Terminates the current worker, if any, and settles its waiters. */
  const release = (error: Error) => {
    const released = worker;
    worker = null;
    if (released) {
      released.onmessage = null;
      released.onerror = null;
      released.terminate();
    }
    rejectAll(error);
  };

  const ensureWorker = (): Worker | null => {
    if (worker) return worker;
    const created = tryCreateWorker(options.createWorker);
    if (!created) return null;
    worker = created;
    // A released worker may still deliver a message or error; only the
    // current one may settle waiters or tear the client down.
    created.onmessage = (message: MessageEvent<TResponse>) => {
      if (worker !== created) return;
      const settled = parseResponse(message.data);
      const waiter = pending.get(settled.id);
      if (!waiter) return;
      pending.delete(settled.id);
      if (settled.ok) waiter.resolve(settled.result);
      else waiter.reject(new Error(settled.error));
    };
    created.onerror = (event) => {
      event.preventDefault();
      if (worker !== created) return;
      release(new Error(event.message || options.workerErrorMessage));
    };
    return created;
  };

  const getInThreadSession = () => {
    inThread ??= options.loadSession().catch((error: unknown) => {
      inThread = null;
      throw error;
    });
    return inThread;
  };

  return {
    send(buildRequest) {
      const id = nextId++;
      const request = buildRequest(id);
      const target = ensureWorker();
      if (!target) {
        return getInThreadSession().then((handle) => handle(request));
      }
      return new Promise<TResult>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        try {
          target.postMessage(request);
        } catch (error) {
          pending.delete(id);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    dispose() {
      release(new Error(options.disposedErrorMessage));
    },
  };
}
