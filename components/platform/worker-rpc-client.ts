/**
 * Shared Web Worker RPC client for `/platform` engines. Each route supplies its
 * own static `new Worker(new URL(..., import.meta.url))` factory so bundlers
 * keep per-route worker chunks separate (ADR 0066, #853), plus its main-thread
 * fallback loader, response value reader, and route-specific error messages.
 */

interface Waiter<TValue> {
  resolve(value: TValue): void;
  reject(error: Error): void;
}

type PlatformWorkerFailure = {
  readonly id: number;
  readonly ok: false;
  readonly error: string;
};

type PlatformWorkerResponse =
  { readonly id: number; readonly ok: true } | PlatformWorkerFailure;

type PlatformWorkerSuccess<TResponse extends PlatformWorkerResponse> = Extract<
  TResponse,
  { readonly ok: true }
>;

interface PlatformWorkerClientOptions<
  TRequest extends { readonly id: number },
  TResponse extends PlatformWorkerResponse,
  TValue,
> {
  readonly createWorker: () => Worker | null;
  readonly runInThread: (request: TRequest) => Promise<TValue>;
  readonly readValue: (response: PlatformWorkerSuccess<TResponse>) => TValue;
  readonly workerErrorMessage: string;
  readonly closedErrorMessage: string;
}

interface PlatformWorkerClient<
  TRequest extends { readonly id: number },
  TValue,
> {
  request(buildRequest: (id: number) => TRequest): Promise<TValue>;
  dispose(): void;
}

/** Creates a lazy worker RPC client with main-thread fallback. */
export function createPlatformWorkerClient<
  TRequest extends { readonly id: number },
  TResponse extends PlatformWorkerResponse,
  TValue,
>(
  options: PlatformWorkerClientOptions<TRequest, TResponse, TValue>
): PlatformWorkerClient<TRequest, TValue> {
  let worker: Worker | null = null;
  let nextId = 1;
  const pending = new Map<number, Waiter<TValue>>();

  const rejectAll = (error: Error) => {
    for (const waiter of pending.values()) waiter.reject(error);
    pending.clear();
  };

  const startWorker = (): Worker | null => {
    if (typeof Worker === "undefined") return null;
    try {
      return options.createWorker();
    } catch {
      return null;
    }
  };

  const ensureWorker = (): Worker | null => {
    if (worker) return worker;
    worker = startWorker();
    if (!worker) return null;
    worker.onmessage = (
      message: MessageEvent<
        PlatformWorkerSuccess<TResponse> | PlatformWorkerFailure
      >
    ) => {
      const waiter = pending.get(message.data.id);
      if (!waiter) return;
      pending.delete(message.data.id);
      if (message.data.ok) waiter.resolve(options.readValue(message.data));
      else waiter.reject(new Error(message.data.error));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      rejectAll(new Error(event.message || options.workerErrorMessage));
      worker?.terminate();
      worker = null;
    };
    return worker;
  };

  return {
    request(buildRequest) {
      const message = buildRequest(nextId++);
      const target = ensureWorker();
      if (!target) {
        return options.runInThread(message);
      }
      return new Promise<TValue>((resolve, reject) => {
        pending.set(message.id, { resolve, reject });
        target.postMessage(message);
      });
    },
    dispose() {
      worker?.terminate();
      worker = null;
      rejectAll(new Error(options.closedErrorMessage));
    },
  };
}
