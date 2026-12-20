// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fromPartial } from "@total-typescript/shoehorn";
import { createEngineAdapter } from "@/components/protocol-drift/engine-adapter";
import { createProtocolDriftEngine } from "@/lib/protocol-drift";
import type {
  EngineRequest,
  EngineResponse,
} from "@/components/protocol-drift/engine-core";

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

class FakeEngineWorker {
  static last: FakeEngineWorker | null = null;
  onmessage: ((event: MessageEvent<EngineResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly posted: EngineRequest[] = [];
  terminated = false;

  constructor() {
    FakeEngineWorker.last = this;
  }

  postMessage(request: EngineRequest) {
    this.posted.push(request);
  }

  terminate() {
    this.terminated = true;
  }
}

afterEach(() => {
  FakeEngineWorker.last = null;
  vi.unstubAllGlobals();
});

describe("engine adapter", () => {
  it("runs the engine in-thread where Worker does not exist", async () => {
    const adapter = createEngineAdapter();
    expect(adapter.mode).toBe("in-thread");
    const reference = createProtocolDriftEngine({
      seed: 7,
      scenario: "tracer",
    });
    const first = await adapter.request({
      type: "INIT",
      seed: 7,
      scenario: "tracer",
    });
    reference.dispatch({ type: "INIT", seed: 7, scenario: "tracer" });
    const next = await adapter.request({ type: "ACCEPT_BRIEF" });
    reference.dispatch({ type: "ACCEPT_BRIEF" });
    expect(first.id).toBeLessThan(next.id);
    expect(next.view).toEqual(reference.view());
    expect(next.view.fsmState).toBe("DRAFT");
    adapter.dispose();
  });

  it("reports rejected commands as events instead of throwing", async () => {
    const adapter = createEngineAdapter();
    const res = await adapter.request({ type: "STEP_TICK" });
    expect(res.events.some((e) => e.type === "COMMAND_REJECTED")).toBe(true);
  });

  it("falls back to in-thread execution when the worker emits onerror before its first reply", async () => {
    vi.stubGlobal("Worker", FakeEngineWorker);
    const adapter = createEngineAdapter();
    expect(adapter.mode).toBe("worker");

    const initPromise = adapter.request({
      type: "INIT",
      seed: 7,
      scenario: "tracer",
    });
    const acceptPromise = adapter.request({ type: "ACCEPT_BRIEF" });
    const worker = FakeEngineWorker.last!;
    const preventDefault = vi.fn();
    worker.onerror!(
      fromPartial<ErrorEvent>({
        message: "Uncaught TypeError: importScripts blocked",
        preventDefault,
      })
    );

    const [initRes, acceptRes] = await Promise.all([
      initPromise,
      acceptPromise,
    ]);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(worker.terminated).toBe(true);
    expect(adapter.mode).toBe("in-thread");
    expect(initRes.id).toBeLessThan(acceptRes.id);
    expect(acceptRes.view.fsmState).toBe("DRAFT");
    adapter.dispose();
  });

  it("rejects pending commands when the worker crashes after already replying", async () => {
    vi.stubGlobal("Worker", FakeEngineWorker);
    const adapter = createEngineAdapter();
    const worker = FakeEngineWorker.last!;

    const firstPromise = adapter.request({
      type: "INIT",
      seed: 7,
      scenario: "tracer",
    });
    const reference = createProtocolDriftEngine({
      seed: 7,
      scenario: "tracer",
    });
    reference.dispatch({ type: "INIT", seed: 7, scenario: "tracer" });
    worker.onmessage!(
      fromPartial<MessageEvent<EngineResponse>>({
        data: { id: worker.posted[0].id, events: [], view: reference.view() },
      })
    );
    await expect(firstPromise).resolves.toBeDefined();

    const secondPromise = adapter.request({ type: "ACCEPT_BRIEF" });
    worker.onerror!(
      fromPartial<ErrorEvent>({
        message: "mid-run worker crash",
        preventDefault: vi.fn(),
      })
    );
    await expect(secondPromise).rejects.toThrow("mid-run worker crash");
    adapter.dispose();
  });
});

describe("worker import graph (chunk cycle guard, #853)", () => {
  it("the worker imports the engine core and lib, never the adapter that constructs it", () => {
    const worker = read("components/protocol-drift/engine.worker.ts");
    const imports = [...worker.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
    expect(imports).toEqual(["./engine-core"]);
    expect(worker).not.toMatch(/engine-adapter/);
    expect(worker).not.toMatch(/new Worker/);
  });

  it("the shared core imports only lib/protocol-drift and builds no Worker", () => {
    const core = read("components/protocol-drift/engine-core.ts");
    const imports = [...core.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
    expect(imports).toEqual(["@/lib/protocol-drift"]);
    expect(core).not.toMatch(/new Worker/);
  });

  it("only the adapter constructs the worker, with a literal URL", () => {
    const adapter = read("components/protocol-drift/engine-adapter.ts");
    expect(adapter).toContain(
      'new Worker(new URL("./engine.worker.ts", import.meta.url))'
    );
  });

  it("neither lib/protocol-drift nor the worker touches the DOM or Web Audio", () => {
    for (const file of [
      "components/protocol-drift/engine.worker.ts",
      "components/protocol-drift/engine-core.ts",
    ]) {
      expect(read(file)).not.toMatch(
        /\b(document|window|AudioContext|localStorage)\b/
      );
    }
  });
});
