/**
 * @vitest-environment jsdom
 */

import { fromPartial } from "@total-typescript/shoehorn";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachPlatformWorkerHost } from "@/components/platform/worker-host";
import { createPlatformWorkerClient } from "@/components/platform/worker-rpc-client";

interface DemoRequest {
  readonly id: number;
  readonly query: string;
}

type DemoResponse =
  | { readonly id: number; readonly ok: true; readonly payload: string }
  | { readonly id: number; readonly ok: false; readonly error: string };

class MockWorker {
  static instances: MockWorker[] = [];
  onmessage: ((message: MessageEvent<DemoResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  posted: DemoRequest[] = [];
  terminated = false;

  constructor() {
    MockWorker.instances.push(this);
  }

  postMessage(message: DemoRequest) {
    this.posted.push(message);
  }

  terminate() {
    this.terminated = true;
  }
}

afterEach(() => {
  MockWorker.instances = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("createPlatformWorkerClient", () => {
  it("reuses one worker, assigns sequential ids, settles out-of-order replies, and ignores unknown ids", async () => {
    vi.stubGlobal("Worker", MockWorker);
    const runInThread = vi.fn();
    const client = createPlatformWorkerClient<
      DemoRequest,
      DemoResponse,
      string
    >({
      createWorker: () => fromPartial<Worker>(new MockWorker()),
      runInThread,
      readValue: (response) => response.payload,
      workerErrorMessage: "Worker crashed.",
      closedErrorMessage: "Client closed.",
    });

    const first = client.request((id) => ({ id, query: "alpha" }));
    const second = client.request((id) => ({ id, query: "beta" }));

    expect(MockWorker.instances).toHaveLength(1);
    const worker = MockWorker.instances[0]!;
    expect(worker.posted).toEqual([
      { id: 1, query: "alpha" },
      { id: 2, query: "beta" },
    ]);

    worker.onmessage!(
      new MessageEvent<DemoResponse>("message", {
        data: { id: 999, ok: true, payload: "stray" },
      })
    );
    worker.onmessage!(
      new MessageEvent<DemoResponse>("message", {
        data: { id: 2, ok: true, payload: "BETA" },
      })
    );
    worker.onmessage!(
      new MessageEvent<DemoResponse>("message", {
        data: { id: 1, ok: true, payload: "ALPHA" },
      })
    );

    await expect(second).resolves.toBe("BETA");
    await expect(first).resolves.toBe("ALPHA");
    expect(runInThread).not.toHaveBeenCalled();

    client.dispose();
    expect(worker.terminated).toBe(true);
  });

  it("falls back to runInThread when Worker is undefined, returns null, or throws on construction", async () => {
    const seen: DemoRequest[] = [];
    const runInThread = vi.fn(async (request: DemoRequest) => {
      seen.push(request);
      return `fallback:${request.id}:${request.query}`;
    });

    vi.stubGlobal("Worker", undefined);
    const missingGlobal = createPlatformWorkerClient<
      DemoRequest,
      DemoResponse,
      string
    >({
      createWorker: () => {
        throw new Error("should not be called when Worker is undefined");
      },
      runInThread,
      readValue: (response) => response.payload,
      workerErrorMessage: "Worker crashed.",
      closedErrorMessage: "Client closed.",
    });
    await expect(
      missingGlobal.request((id) => ({ id, query: "no-global" }))
    ).resolves.toBe("fallback:1:no-global");
    missingGlobal.dispose();

    vi.stubGlobal("Worker", MockWorker);
    const throwingFactory = createPlatformWorkerClient<
      DemoRequest,
      DemoResponse,
      string
    >({
      createWorker: () => {
        throw new Error("SecurityError");
      },
      runInThread,
      readValue: (response) => response.payload,
      workerErrorMessage: "Worker crashed.",
      closedErrorMessage: "Client closed.",
    });
    await expect(
      throwingFactory.request((id) => ({ id, query: "blocked" }))
    ).resolves.toBe("fallback:1:blocked");

    const nullFactory = createPlatformWorkerClient<
      DemoRequest,
      DemoResponse,
      string
    >({
      createWorker: () => null,
      runInThread,
      readValue: (response) => response.payload,
      workerErrorMessage: "Worker crashed.",
      closedErrorMessage: "Client closed.",
    });
    await expect(
      nullFactory.request((id) => ({ id, query: "null-worker" }))
    ).resolves.toBe("fallback:1:null-worker");

    expect(seen).toEqual([
      { id: 1, query: "no-global" },
      { id: 1, query: "blocked" },
      { id: 1, query: "null-worker" },
    ]);
  });

  it("rejects failed responses, handles onerror messages and fallbacks, and resets the worker", async () => {
    vi.stubGlobal("Worker", MockWorker);
    const client = createPlatformWorkerClient<
      DemoRequest,
      DemoResponse,
      string
    >({
      createWorker: () => fromPartial<Worker>(new MockWorker()),
      runInThread: async () => "unused",
      readValue: (response) => response.payload,
      workerErrorMessage: "Default worker error.",
      closedErrorMessage: "Default closed error.",
    });

    const repliedError = client.request((id) => ({ id, query: "bad" }));
    const firstWorker = MockWorker.instances[0]!;
    firstWorker.onmessage!(
      new MessageEvent<DemoResponse>("message", {
        data: { id: 1, ok: false, error: "query failed" },
      })
    );
    await expect(repliedError).rejects.toThrow("query failed");

    const crashedWithDetail = client.request((id) => ({ id, query: "crash1" }));
    const crashedEvent = new ErrorEvent("error", {
      message: "Out of memory",
      cancelable: true,
    });
    firstWorker.onerror!(crashedEvent);
    expect(crashedEvent.defaultPrevented).toBe(true);
    expect(firstWorker.terminated).toBe(true);
    await expect(crashedWithDetail).rejects.toThrow("Out of memory");

    const crashedWithFallback = client.request((id) => ({
      id,
      query: "crash2",
    }));
    expect(MockWorker.instances).toHaveLength(2);
    const secondWorker = MockWorker.instances[1]!;
    secondWorker.onerror!(
      new ErrorEvent("error", { message: "", cancelable: true })
    );
    await expect(crashedWithFallback).rejects.toThrow("Default worker error.");
    expect(secondWorker.terminated).toBe(true);

    const closedPending = client.request((id) => ({ id, query: "closing" }));
    expect(MockWorker.instances).toHaveLength(3);
    client.dispose();
    await expect(closedPending).rejects.toThrow("Default closed error.");
    expect(MockWorker.instances[2]!.terminated).toBe(true);
  });
});

describe("attachPlatformWorkerHost", () => {
  it("posts formatted ok replies and formats Error and non-Error rejections", async () => {
    const posted: DemoResponse[] = [];
    const scope = {
      onmessage: null as ((message: MessageEvent<DemoRequest>) => void) | null,
      postMessage(response: DemoResponse) {
        posted.push(response);
      },
    };

    attachPlatformWorkerHost(
      async (request: DemoRequest) => {
        if (request.query === "throw-error") {
          throw new Error("boom");
        }
        if (request.query === "throw-string") {
          throw "plain failure";
        }
        return request.query.toUpperCase();
      },
      (id, payload): DemoResponse => ({ id, ok: true, payload }),
      scope
    );

    scope.onmessage!(
      new MessageEvent<DemoRequest>("message", {
        data: { id: 1, query: "ok-case" },
      })
    );
    scope.onmessage!(
      new MessageEvent<DemoRequest>("message", {
        data: { id: 2, query: "throw-error" },
      })
    );
    scope.onmessage!(
      new MessageEvent<DemoRequest>("message", {
        data: { id: 3, query: "throw-string" },
      })
    );

    await vi.waitFor(() => {
      expect(posted).toEqual([
        { id: 1, ok: true, payload: "OK-CASE" },
        { id: 2, ok: false, error: "boom" },
        { id: 3, ok: false, error: "plain failure" },
      ]);
    });
  });

  it("attaches to global self when no scope argument is passed", async () => {
    const posted: DemoResponse[] = [];
    const fakeSelf = {
      onmessage: null as ((message: MessageEvent<DemoRequest>) => void) | null,
      postMessage(response: DemoResponse) {
        posted.push(response);
      },
    };
    vi.stubGlobal("self", fakeSelf);

    attachPlatformWorkerHost(
      async (request: DemoRequest) => `self:${request.query}`,
      (id, payload): DemoResponse => ({ id, ok: true, payload })
    );

    fakeSelf.onmessage!(
      new MessageEvent<DemoRequest>("message", {
        data: { id: 7, query: "ping" },
      })
    );

    await vi.waitFor(() => {
      expect(posted).toEqual([{ id: 7, ok: true, payload: "self:ping" }]);
    });
  });
});

describe("platform worker entrypoints", () => {
  it("wires explore, operations, portfolio, and sql-data workers to attachPlatformWorkerHost", async () => {
    vi.resetModules();
    const exploreHandle = vi.fn(async () => ({ rows: ["explore-ok"] }));
    const operationsHandle = vi.fn(async () => ({ sections: ["ops-ok"] }));
    const portfolioHandle = vi.fn(async () => ({ studies: ["port-ok"] }));
    const sqlLoad = vi.fn(async () => ({
      ddl: "CREATE TABLE t(x INT);",
      files: [],
      settings: [],
    }));

    vi.doMock("@/components/platform/explore/explore-session", () => ({
      createExploreSession: () => ({ handle: exploreHandle }),
    }));
    vi.doMock("@/components/platform/operations/operations-session", () => ({
      createOperationsSession: () => ({ handle: operationsHandle }),
    }));
    vi.doMock("@/components/platform/portfolio/portfolio-session", () => ({
      createPortfolioSession: () => ({ handle: portfolioHandle }),
    }));
    vi.doMock("@/components/platform/sql/sql-data-session", () => ({
      createSqlDataSession: () => ({ load: sqlLoad }),
    }));

    const runWorker = async (
      loadModule: () => Promise<unknown>,
      request: Record<string, unknown>
    ) => {
      const posted: unknown[] = [];
      const fakeSelf = {
        onmessage: null as
          ((message: MessageEvent<Record<string, unknown>>) => void) | null,
        postMessage(response: unknown) {
          posted.push(response);
        },
      };
      vi.stubGlobal("self", fakeSelf);
      await loadModule();
      fakeSelf.onmessage!(new MessageEvent("message", { data: request }));
      await vi.waitFor(() => expect(posted).toHaveLength(1));
      return posted[0];
    };

    await expect(
      runWorker(() => import("@/components/platform/explore/explore.worker"), {
        id: 11,
        type: "explore",
      })
    ).resolves.toEqual({ id: 11, ok: true, result: { rows: ["explore-ok"] } });

    await expect(
      runWorker(
        () => import("@/components/platform/operations/operations.worker"),
        { id: 12, type: "dashboard", scope: {} }
      )
    ).resolves.toEqual({
      id: 12,
      ok: true,
      result: { sections: ["ops-ok"] },
    });

    await expect(
      runWorker(
        () => import("@/components/platform/portfolio/portfolio.worker"),
        { id: 13, type: "dashboard" }
      )
    ).resolves.toEqual({
      id: 13,
      ok: true,
      result: { studies: ["port-ok"] },
    });

    await expect(
      runWorker(() => import("@/components/platform/sql/sql-data.worker"), {
        id: 14,
        type: "load",
      })
    ).resolves.toEqual({
      id: 14,
      ok: true,
      load: { ddl: "CREATE TABLE t(x INT);", files: [], settings: [] },
    });

    vi.doUnmock("@/components/platform/explore/explore-session");
    vi.doUnmock("@/components/platform/operations/operations-session");
    vi.doUnmock("@/components/platform/portfolio/portfolio-session");
    vi.doUnmock("@/components/platform/sql/sql-data-session");
    vi.resetModules();
  });
});
