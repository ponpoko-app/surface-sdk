import test from "node:test";
import assert from "node:assert/strict";
import { Readable, Writable } from "node:stream";
import { createBackendServer } from "../backend-server.mjs";
import { inspectAiCapability, runBackendAi } from "../backend-ai.mjs";
import { createJobRunner } from "../backend-jobs.mjs";
import { createBackendServer as serverFromIndex, runBackendAi as aiFromIndex, inspectAiCapability as inspectFromIndex, createJobRunner as jobsFromIndex } from "../backend.mjs";

function harness(handlers, lines) {
  const messages = [];
  const output = new Writable({
    write(chunk, _encoding, callback) {
      for (const line of String(chunk).split("\n")) if (line.trim()) messages.push(JSON.parse(line));
      callback();
    },
  });
  const input = Readable.from(lines.map(line => `${line}\n`));
  const server = createBackendServer(handlers, { input, output });
  return { server, messages };
}

const rpc = (id, method, params) => JSON.stringify({ jsonrpc: "2.0", id, method, params });

test("backend index re-exports the backend surface", () => {
  assert.equal(serverFromIndex, createBackendServer);
  assert.equal(aiFromIndex, runBackendAi);
  assert.equal(inspectFromIndex, inspectAiCapability);
  assert.equal(jobsFromIndex, createJobRunner);
});

test("createBackendServer answers requests with JSON-RPC results", async () => {
  const seen = [];
  const { server, messages } = harness({
    echo: (params, ctx) => { seen.push({ params, id: ctx.id, method: ctx.method, aborted: ctx.signal.aborted }); return { echoed: params.value }; },
  }, [rpc(1, "echo", { value: "hi" })]);
  await server.done;
  assert.deepEqual(messages, [{ jsonrpc: "2.0", id: 1, result: { echoed: "hi" } }]);
  assert.deepEqual(seen, [{ params: { value: "hi" }, id: 1, method: "echo", aborted: false }]);
});

test("createBackendServer reports unknown methods and parse errors", async () => {
  const { server, messages } = harness({}, [rpc(7, "missing"), "{not json"]);
  await server.done;
  assert.equal(messages.length, 2);
  assert.equal(messages[0].id, 7);
  assert.equal(messages[0].error.code, -32601);
  assert.equal(messages[1].id, null);
  assert.equal(messages[1].error.code, -32700);
});

test("createBackendServer turns handler failures into error responses", async () => {
  const { server, messages } = harness({
    boom: () => { throw Object.assign(new Error("nope"), { code: "invalid_input" }); },
  }, [rpc(2, "boom")]);
  await server.done;
  assert.equal(messages[0].id, 2);
  assert.equal(messages[0].error.code, -32603);
  assert.equal(messages[0].error.message, "nope");
  assert.deepEqual(messages[0].error.data, { code: "invalid_input" });
});

test("createBackendServer aborts inflight work on $/cancelRequest", async () => {
  let aborted = false;
  const { server, messages } = harness({
    slow: (_params, ctx) => new Promise((_resolve, reject) => {
      ctx.signal.addEventListener("abort", () => { aborted = true; reject(ctx.signal.reason); }, { once: true });
    }),
  }, [rpc(3, "slow"), JSON.stringify({ jsonrpc: "2.0", method: "$/cancelRequest", params: { id: 3 } })]);
  await server.done;
  assert.equal(aborted, true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, 3);
  assert.equal(messages[0].error.code, -32800);
});

test("createBackendServer notifies without answering notifications", async () => {
  const calls = [];
  const { server, messages } = harness({ ping: params => { calls.push(params); } }, [JSON.stringify({ jsonrpc: "2.0", method: "ping", params: { n: 1 } })]);
  await server.done;
  assert.deepEqual(calls, [{ n: 1 }]);
  assert.deepEqual(messages, []);
});

test("createBackendServer.notify writes server initiated notifications", async () => {
  const { server, messages } = harness({}, []);
  await server.notify("job.update", { id: "a", status: "running" });
  await server.notify("ready");
  await server.done;
  assert.deepEqual(messages, [
    { jsonrpc: "2.0", method: "job.update", params: { id: "a", status: "running" } },
    { jsonrpc: "2.0", method: "ready" },
  ]);
  assert.throws(() => server.notify(""), TypeError);
});

test("createBackendServer drains pending work when input closes", async () => {
  const { server, messages } = harness({
    later: async () => { await new Promise(resolve => setTimeout(resolve, 20)); return "done"; },
  }, [rpc(4, "later")]);
  await server.done;
  assert.deepEqual(messages, [{ jsonrpc: "2.0", id: 4, result: "done" }]);
  assert.equal(server.closed, true);
  assert.equal(server.inflight, 0);
});

test("createBackendServer.close aborts inflight work and settles", async () => {
  let aborted = false;
  const { server } = harness({
    slow: (_params, ctx) => new Promise((_resolve, reject) => {
      ctx.signal.addEventListener("abort", () => { aborted = true; reject(ctx.signal.reason); }, { once: true });
    }),
  }, [rpc(5, "slow")]);
  await new Promise(resolve => setTimeout(resolve, 10));
  await server.close();
  assert.equal(aborted, true);
  assert.equal(server.closed, true);
});

const slots = {
  local: [{ provider_id: "local-1", model: "m", updated_at: 1, io: { inputs: ["text"], outputs: ["text"] } }],
  cloud: [
    { slot_id: "c1", alias_id: "a", pinned_alias_revision: null, enabled: true, position: 0, status: "active", reason: null, action: null, io: { inputs: ["image", "text"], outputs: ["text"] } },
    { slot_id: "c2", alias_id: "b", pinned_alias_revision: null, enabled: false, position: 1, status: "active", reason: null, action: null, io: { inputs: ["image"], outputs: ["text"] } },
    { slot_id: "c3", alias_id: "c", pinned_alias_revision: null, enabled: true, position: 2, status: "disabled", reason: null, action: null, io: { inputs: ["image"], outputs: ["text"] } },
  ],
  managed_by: null,
};

test("inspectAiCapability merges local and active cloud slots", async () => {
  const capability = await inspectAiCapability({ slots: async () => slots });
  assert.equal(capability.text, true);
  assert.equal(capability.vision, true);
  assert.deepEqual(capability.local, { text: true, vision: false });
  assert.deepEqual(capability.cloud, { text: true, vision: true });
  assert.deepEqual(capability.slots, { local: 1, cloud: 1 });
});

test("inspectAiCapability ignores disabled and inactive cloud slots", async () => {
  const capability = await inspectAiCapability({ slots: async () => ({ local: [], cloud: slots.cloud.slice(1) }) });
  assert.equal(capability.text, false);
  assert.equal(capability.vision, false);
  assert.deepEqual(capability.slots, { local: 0, cloud: 0 });
});

test("inspectAiCapability rejects a client without slots()", async () => {
  await assert.rejects(() => inspectAiCapability({}), { code: "invalid_input" });
});

function fakeAi({ statuses = [], onInvoke, onStatus, onStop } = {}) {
  const calls = { invoke: [], status: [], stop: [] };
  const queue = [...statuses];
  return {
    calls,
    async invoke(input, options) {
      calls.invoke.push({ input, signal: options?.signal });
      onInvoke?.(input);
      return { found: true, request_id: input.request_id, status: "running" };
    },
    async status(requestId, options) {
      calls.status.push({ requestId, signal: options?.signal });
      onStatus?.();
      return queue.length > 0 ? queue.shift() : { found: true, request_id: requestId, status: "running" };
    },
    async stop(requestId) {
      calls.stop.push(requestId);
      onStop?.();
      return { stopping: true };
    },
  };
}

const request = {
  request_id: "req-1",
  io: { inputs: ["text"], outputs: ["text"] },
  input: [{ type: "text", text: "hello" }],
  budget: { seconds: 30, output_bytes: 1024 },
};

test("runBackendAi polls until the receipt is terminal", async () => {
  const ai = fakeAi({ statuses: [{ found: true, request_id: "req-1", status: "running" }, { found: true, request_id: "req-1", status: "completed", result: { output: [] } }] });
  const phases = [];
  const receipt = await runBackendAi(ai, request, { pollMs: 1, onStatus: status => phases.push(status.phase) });
  assert.equal(receipt.status, "completed");
  assert.equal(ai.calls.invoke.length, 1);
  assert.equal(ai.calls.status.length, 2);
  assert.deepEqual(ai.calls.stop, []);
  assert.deepEqual(phases, ["invoked", "polled", "polled"]);
});

test("runBackendAi compacts the input when asked", async () => {
  const long = { ...request, input: Array.from({ length: 8 }, (_, index) => ({ type: "text", role: "user", text: `turn ${index} ${"x".repeat(400)}` })) };
  const ai = fakeAi({ statuses: [{ found: true, request_id: "req-1", status: "completed", result: { output: [] } }] });
  const phases = [];
  await runBackendAi(ai, long, { pollMs: 1, compact: { force: true, keep_recent: 1 }, onStatus: status => phases.push(status) });
  assert.equal(phases[0].phase, "compacted");
  assert.equal(phases[0].compaction.compacted, true);
  assert.ok(ai.calls.invoke[0].input.input.length < long.input.length);
});

test("runBackendAi stops the request when the caller aborts", async () => {
  const controller = new AbortController();
  const ai = fakeAi({ onStatus: () => controller.abort() });
  await assert.rejects(() => runBackendAi(ai, request, { pollMs: 1, signal: controller.signal }), { code: "aborted" });
  assert.deepEqual(ai.calls.stop, ["req-1"]);
});

test("runBackendAi stops the request when the time budget expires", async () => {
  const ai = fakeAi();
  await assert.rejects(
    () => runBackendAi(ai, { ...request, budget: { seconds: 1, output_bytes: 1024 } }, { pollMs: 20 }),
    { code: "timeout" },
  );
  assert.deepEqual(ai.calls.stop, ["req-1"]);
});

test("runBackendAi stops the request when polling fails early", async () => {
  const ai = fakeAi();
  ai.status = async () => { throw Object.assign(new Error("host gone"), { code: "host_unavailable" }); };
  await assert.rejects(() => runBackendAi(ai, request, { pollMs: 1 }), { code: "host_unavailable" });
  assert.deepEqual(ai.calls.stop, ["req-1"]);
});

test("runBackendAi rejects an already aborted signal without invoking", async () => {
  const controller = new AbortController();
  controller.abort();
  const ai = fakeAi();
  await assert.rejects(() => runBackendAi(ai, request, { signal: controller.signal }), { code: "aborted" });
  assert.equal(ai.calls.invoke.length, 0);
  assert.deepEqual(ai.calls.stop, []);
});

test("runBackendAi requires a request id", async () => {
  await assert.rejects(() => runBackendAi(fakeAi(), { ...request, request_id: "" }), { code: "invalid_input" });
});

test("createJobRunner reports lifecycle and emits job.update notifications", async () => {
  const events = [];
  const runner = createJobRunner({ notify: (method, params) => { events.push({ method, params }); } });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const started = runner.start("index", async ctx => {
    ctx.progress({ done: 1, total: 2 });
    await gate;
    return { ok: true };
  });
  assert.equal(started.status, "running");
  assert.equal(runner.status(started.id).kind, "index");
  release();
  await new Promise(resolve => setTimeout(resolve, 10));
  const finished = runner.status(started.id);
  assert.equal(finished.status, "completed");
  assert.deepEqual(finished.result, { ok: true });
  assert.deepEqual(events.map(event => event.method), ["job.update", "job.update", "job.update"]);
  assert.deepEqual(events.map(event => event.params.status), ["running", "running", "completed"]);
  assert.deepEqual(events[1].params.progress, { done: 1, total: 2 });
  assert.equal(runner.list().length, 1);
});

test("createJobRunner records failures and cancels running jobs", async () => {
  const runner = createJobRunner();
  const failed = runner.start("bad", async () => { throw Object.assign(new Error("kaput"), { code: "invalid_input" }); });
  await new Promise(resolve => setTimeout(resolve, 10));
  const failure = runner.status(failed.id);
  assert.equal(failure.status, "failed");
  assert.deepEqual(failure.error, { message: "kaput", code: "invalid_input" });

  let aborted = false;
  const running = runner.start("long", ctx => new Promise((_resolve, reject) => {
    ctx.signal.addEventListener("abort", () => { aborted = true; reject(ctx.signal.reason); }, { once: true });
  }));
  const cancelled = runner.cancel(running.id);
  assert.equal(cancelled.status, "cancelled");
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(aborted, true);
  assert.equal(runner.status(running.id).status, "cancelled");
  assert.equal(runner.cancel("missing"), null);
});

test("createJobRunner cancels every running job when no id is given", async () => {
  const runner = createJobRunner();
  const first = runner.start("a", ctx => new Promise((_resolve, reject) => ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason), { once: true })));
  const second = runner.start("b", ctx => new Promise((_resolve, reject) => ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason), { once: true })));
  const cancelled = runner.cancel();
  assert.deepEqual(cancelled.map(job => job.id).sort(), [first.id, second.id].sort());
  assert.ok(cancelled.every(job => job.status === "cancelled"));
});

test("createJobRunner prunes expired jobs and honours the cap", async () => {
  const runner = createJobRunner({ ttlMs: 0, cap: 2 });
  for (const kind of ["a", "b", "c"]) runner.start(kind, async () => kind);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(runner.list().length <= 2);
  const removed = runner.prune(Date.now() + 1000);
  assert.ok(removed >= 1);
  assert.deepEqual(runner.list(), []);
});

test("createJobRunner validates its arguments", () => {
  const runner = createJobRunner();
  assert.throws(() => runner.start("", async () => {}), TypeError);
  assert.throws(() => runner.start("kind", null), TypeError);
  assert.equal(runner.status("nope"), null);
});
