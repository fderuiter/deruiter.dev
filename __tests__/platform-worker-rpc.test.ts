import { afterEach, describe, expect, it, vi } from "vitest";
import { fromAny, fromPartial } from "@total-typescript/shoehorn";
import { bindWorkerHost } from "@/components/platform/worker-host";
import { createWorkerRpcClient } from "@/components/platform/worker-rpc";
import { createSqlDataClient } from "@/components/platform/sql/sql-data-client";
import * as sqlDataSession from "@/components/platform/sql/sql-data-session";

interface TestRequest {
  readonly id: number;
  readonly value: string;
}

type TestResponse =
  | { readonly id: number; readonly ok: true; readonly result: string }
  | { readonly id: number; readonly ok: false; readonly error: string };

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((message: MessageEvent<TestResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly posted: TestRequest[] = [];
  readonly lifecycle: string[] = [];
  terminated = false;
  postMessageError: unknown = null;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: TestRequest) {
    if (this.postMessageError !== null) {
      throw this.postMessageError;
    }
    this.posted.push(message);
  }

  terminate() {
    this.lifecycle.push(
      `terminate(onmessage=${this.onmessage === null ? "null" : "set"},onerror=${this.onerror === null ? "null" : "set"})`
    );
    this.terminated = true;
  }
}

afterEach(() => {
  FakeWorker.instances = [];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("bindWorkerHost", () => {
  it("posts default success responses and serializes rejected and thrown errors", async () => {
    const posted: unknown[] = [];
    const scope = {
      onmessage: null as ((message: MessageEvent<TestRequest>) => void) | null,
      postMessage: (response: unknown) => {
        posted.push(response);
      },
    };
    vi.stubGlobal("self", scope);

    bindWorkerHost(async (request: TestRequest) => {
      if (request.value === "reject-error") {
        throw new Error("boom");
      }
      if (request.value === "reject-string") {
        throw "raw failure";
      }
      return `echo:${request.value}`;
    });

    expect(scope.onmessage).toBeTypeOf("function");

    scope.onmessage!({
      data: { id: 1, value: "ok" },
    } as MessageEvent<TestRequest>);
    scope.onmessage!({
      data: { id: 2, value: "reject-error" },
    } as MessageEvent<TestRequest>);
    scope.onmessage!({
      data: { id: 3, value: "reject-string" },
    } as MessageEvent<TestRequest>);

    await vi.waitFor(() => {
      expect(posted).toHaveLength(3);
    });

    expect(posted).toEqual([
      { id: 1, ok: true, result: "echo:ok" },
      { id: 2, ok: false, error: "boom" },
      { id: 3, ok: false, error: "raw failure" },
    ]);
  });

  it("supports a custom success response formatter for protocol adapters", async () => {
    const posted: unknown[] = [];
    const scope = {
      onmessage: null as ((message: MessageEvent<TestRequest>) => void) | null,
      postMessage: (response: unknown) => {
        posted.push(response);
      },
    };
    vi.stubGlobal("self", scope);

    bindWorkerHost(
      async (request: TestRequest) => request.value.toUpperCase(),
      (id, load) => ({ id, ok: true as const, load })
    );

    scope.onmessage!({
      data: { id: 7, value: "warehouse" },
    } as MessageEvent<TestRequest>);

    await vi.waitFor(() => {
      expect(posted).toHaveLength(1);
    });

    expect(posted).toEqual([{ id: 7, ok: true, load: "WAREHOUSE" }]);
  });

  it("serializes synchronous throws from the handler", () => {
    const posted: unknown[] = [];
    const scope = {
      onmessage: null as ((message: MessageEvent<TestRequest>) => void) | null,
      postMessage: (response: unknown) => {
        posted.push(response);
      },
    };
    vi.stubGlobal("self", scope);

    bindWorkerHost((_request: TestRequest) => {
      throw new Error("sync boom");
    });

    scope.onmessage!({
      data: { id: 9, value: "x" },
    } as MessageEvent<TestRequest>);

    expect(posted).toEqual([{ id: 9, ok: false, error: "sync boom" }]);
  });
});

describe("createWorkerRpcClient", () => {
  it("detaches onmessage and onerror before calling terminate() on dispose and worker error", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const client = createWorkerRpcClient<TestRequest, string, TestResponse>({
      createWorker: () => fromAny<Worker, FakeWorker>(new FakeWorker()),
      loadSession: async () => async () => "fallback",
      workerErrorMessage: "worker failed",
      disposedErrorMessage: "client closed",
    });

    const first = client.send((id) => ({ id, value: "a" }));
    const worker1 = FakeWorker.instances[0];
    client.dispose();

    await expect(first).rejects.toThrow("client closed");
    expect(worker1.terminated).toBe(true);
    expect(worker1.lifecycle).toEqual([
      "terminate(onmessage=null,onerror=null)",
    ]);

    const warm = client.send((id) => ({ id, value: "warm" }));
    const worker2 = FakeWorker.instances[1];
    worker2.onmessage!({
      data: { id: worker2.posted[0].id, ok: true, result: "warm-ok" },
    } as MessageEvent<TestResponse>);
    await expect(warm).resolves.toBe("warm-ok");

    const second = client.send((id) => ({ id, value: "b" }));
    const preventDefault = vi.fn();
    worker2.onerror!(fromPartial<ErrorEvent>({ message: "", preventDefault }));

    await expect(second).rejects.toThrow("worker failed");
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(worker2.terminated).toBe(true);
    expect(worker2.lifecycle).toEqual([
      "terminate(onmessage=null,onerror=null)",
    ]);
  });

  it("falls back to the in-thread session when the worker errors before its first response", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const inThreadHandler = vi.fn(
      async (req: TestRequest) => `in-thread:${req.value}`
    );
    const loadSession = vi.fn(async () => inThreadHandler);
    const client = createWorkerRpcClient<TestRequest, string, TestResponse>({
      createWorker: () => fromAny<Worker, FakeWorker>(new FakeWorker()),
      loadSession,
      workerErrorMessage: "worker failed",
      disposedErrorMessage: "client closed",
    });

    const first = client.send((id) => ({ id, value: "alpha" }));
    const second = client.send((id) => ({ id, value: "beta" }));
    const worker = FakeWorker.instances[0];
    const preventDefault = vi.fn();
    worker.onerror!(
      fromPartial<ErrorEvent>({
        message: "Uncaught TypeError: importScripts requires TrustedScriptURL",
        preventDefault,
      })
    );

    await expect(first).resolves.toBe("in-thread:alpha");
    await expect(second).resolves.toBe("in-thread:beta");
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(worker.terminated).toBe(true);
    expect(loadSession).toHaveBeenCalledTimes(1);

    // Subsequent calls go directly to the cached in-thread session without spawning another worker.
    const third = await client.send((id) => ({ id, value: "gamma" }));
    expect(third).toBe("in-thread:gamma");
    expect(FakeWorker.instances).toHaveLength(1);
    client.dispose();
  });

  it("ignores stale messages and errors delivered from a released worker", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const client = createWorkerRpcClient<TestRequest, string, TestResponse>({
      createWorker: () => fromAny<Worker, FakeWorker>(new FakeWorker()),
      loadSession: async () => async () => "fallback",
      workerErrorMessage: "worker failed",
      disposedErrorMessage: "client closed",
    });

    const staleReq = client.send((id) => ({ id, value: "old" }));
    const oldWorker = FakeWorker.instances[0];
    const oldOnMessage = oldWorker.onmessage!;
    const oldOnError = oldWorker.onerror!;

    client.dispose();
    await expect(staleReq).rejects.toThrow("client closed");

    const freshReq = client.send((id) => ({ id, value: "new" }));
    const newWorker = FakeWorker.instances[1];
    const freshId = newWorker.posted[0].id;

    // Even if a released worker invokes its previously captured handlers,
    // the client ignores them and leaves the active worker untouched.
    oldOnMessage({
      data: { id: freshId, ok: true, result: "stale-hijack" },
    } as MessageEvent<TestResponse>);
    oldOnError(
      fromPartial<ErrorEvent>({
        message: "stale-crash",
        preventDefault: vi.fn(),
      })
    );

    expect(newWorker.terminated).toBe(false);

    newWorker.onmessage!({
      data: { id: freshId, ok: true, result: "fresh-answer" },
    } as MessageEvent<TestResponse>);
    await expect(freshReq).resolves.toBe("fresh-answer");
    client.dispose();
  });

  it("catches postMessage errors, removes the pending waiter, and stays usable", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const client = createWorkerRpcClient<TestRequest, string, TestResponse>({
      createWorker: () => fromAny<Worker, FakeWorker>(new FakeWorker()),
      loadSession: async () => async () => "fallback",
      workerErrorMessage: "worker failed",
      disposedErrorMessage: "client closed",
    });

    const okFirst = client.send((id) => ({ id, value: "init" }));
    const worker = FakeWorker.instances[0];
    worker.onmessage!({
      data: { id: 1, ok: true, result: "init-ok" },
    } as MessageEvent<TestResponse>);
    await expect(okFirst).resolves.toBe("init-ok");

    worker.postMessageError = new Error("DataCloneError");
    const failed = client.send((id) => ({ id, value: "bad" }));
    await expect(failed).rejects.toThrow("DataCloneError");

    // A non-Error thrown value is wrapped in an Error as well.
    worker.postMessageError = "raw postMessage throw";
    const failedString = client.send((id) => ({ id, value: "bad2" }));
    await expect(failedString).rejects.toThrow("raw postMessage throw");

    // Subsequent requests still work cleanly on the same worker.
    worker.postMessageError = null;
    const recovered = client.send((id) => ({ id, value: "good" }));
    const lastPosted = worker.posted[worker.posted.length - 1];
    worker.onmessage!({
      data: { id: lastPosted.id, ok: true, result: "recovered" },
    } as MessageEvent<TestResponse>);
    await expect(recovered).resolves.toBe("recovered");
    client.dispose();
  });
});

describe("createSqlDataClient fallback session caching", () => {
  it("caches the in-thread fallback session across repeated load() calls", async () => {
    vi.stubGlobal("Worker", undefined);
    const fakeLoad = { ddl: "CREATE TABLE t();", files: [], settings: [] };
    const loadSpy = vi.fn(async () => fakeLoad);
    const sessionSpy = vi
      .spyOn(sqlDataSession, "createSqlDataSession")
      .mockReturnValue({ load: loadSpy });

    const client = createSqlDataClient();
    const first = await client.load();
    const second = await client.load();

    expect(first).toBe(fakeLoad);
    expect(second).toBe(fakeLoad);
    expect(sessionSpy).toHaveBeenCalledTimes(1);
    expect(loadSpy).toHaveBeenCalledTimes(2);
    client.dispose();
  });
});
