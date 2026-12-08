import { test } from "node:test";
import assert from "node:assert/strict";
import { createTaskController, classifyTaskError, TaskError } from "../task.mjs";

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function fakeClient() {
  const handlers = new Set();
  return {
    onBackendEvent(handler) { handlers.add(handler); return () => handlers.delete(handler); },
    emit(event) { for (const handler of handlers) handler(event); },
    get size() { return handlers.size; },
  };
}

function lifecycle(event, extra = {}) {
  return { kind: "lifecycle", event, state: "dead", pid: 42, reason: "exit 1", event_id: `backend:${event}`, seq: 3, timestamp: 1, ...extra };
}

test("classifyTaskError maps Host codes onto retryable task kinds", () => {
  assert.equal(classifyTaskError(new TaskError("aborted", "stop")).kind, "cancelled");
  assert.equal(classifyTaskError(new TaskError("idle_timeout", "quiet")).kind, "stalled");
  assert.equal(classifyTaskError(new TaskError("timeout", "slow")).kind, "timeout");
  assert.equal(classifyTaskError(new TaskError("unknown_outcome", "maybe")).kind, "unknown_outcome");
  assert.equal(classifyTaskError(new TaskError("backend_dead", "gone")).kind, "unavailable");
  assert.equal(classifyTaskError(new TaskError("invalid_input", "bad")).kind, "error");
  const stalled = classifyTaskError(new TaskError("idle_timeout", "quiet"));
  assert.equal(stalled.retryable, true);
  assert.equal(classifyTaskError(new TaskError("invalid_input", "bad")).retryable, false);
  assert.equal(classifyTaskError({ code: "aborted", message: "x", request_id: "req-1" }).request_id, "req-1");
  assert.equal(classifyTaskError(undefined).message, "The task failed.");
});

test("run resolves the value, returns to idle and reports progress through onChange", async () => {
  const client = fakeClient();
  const controller = createTaskController(client, { stallMs: 5000, timeoutMs: 5000, tickMs: 10 });
  const seen = [];
  const off = controller.onChange(snapshot => seen.push(snapshot.state));
  try {
    assert.equal(controller.state, "idle");
    const value = await controller.run(async ({ signal, touch }) => {
      assert.equal(signal.aborted, false);
      touch();
      return "done";
    });
    assert.equal(value, "done");
    assert.equal(controller.state, "idle");
    assert.equal(controller.snapshot().result, "done");
    assert.deepEqual(seen, ["running", "idle"]);
  } finally { off(); controller.dispose(); }
});

test("the stall watchdog marks a quiet task stalled and a later touch resumes it", async () => {
  const controller = createTaskController(fakeClient(), { stallMs: 40, timeoutMs: 5000, tickMs: 10 });
  try {
    const running = controller.run(async ({ touch }) => {
      await sleep(90);
      assert.equal(controller.state, "stalled");
      touch();
      assert.equal(controller.state, "running");
      return "recovered";
    });
    assert.equal(await running, "recovered");
    assert.equal(controller.state, "idle");
  } finally { controller.dispose(); }
});

test("the overall deadline fails the task with a timeout and aborts its signal", async () => {
  const controller = createTaskController(fakeClient(), { stallMs: 5000, timeoutMs: 40, tickMs: 10 });
  try {
    let aborted = false;
    await assert.rejects(controller.run(async ({ signal }) => {
      signal.addEventListener("abort", () => { aborted = true; }, { once: true });
      await sleep(120);
      return "late";
    }), { code: "timeout" });
    assert.equal(aborted, true);
    assert.equal(controller.state, "error");
    assert.equal(controller.snapshot().error.kind, "timeout");
  } finally { controller.dispose(); }
});

test("backend lifecycle events fail a running task and detach on dispose", async () => {
  const client = fakeClient();
  const controller = createTaskController(client, { stallMs: 5000, timeoutMs: 5000, tickMs: 10 });
  try {
    const running = controller.run(async ({ signal }) => {
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new TaskError("aborted", "stopped")), { once: true }));
      return "unreachable";
    });
    await sleep(10);
    client.emit(lifecycle("dead"));
    await assert.rejects(running, { code: "backend_dead" });
    assert.equal(controller.state, "error");
    assert.equal(controller.snapshot().error.reason, "exit 1");
    assert.equal(client.size, 1);
  } finally { controller.dispose(); }
  assert.equal(client.size, 0);
});

test("a cancelled task reports the cancelled state instead of an error", async () => {
  const controller = createTaskController(fakeClient(), { stallMs: 5000, timeoutMs: 5000, tickMs: 10 });
  try {
    const running = controller.run(async ({ signal }) => {
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new TaskError("aborted", "stop")), { once: true }));
      return "unreachable";
    });
    await sleep(10);
    assert.deepEqual(await controller.cancel(), { cancelled: true });
    await assert.rejects(running, { code: "cancelled" });
    assert.equal(controller.state, "cancelled");
  } finally { controller.dispose(); }
});

test("runJob polls status to a terminal receipt and forwards the job id to cancel", async () => {
  const controller = createTaskController(fakeClient(), { stallMs: 5000, timeoutMs: 5000, tickMs: 10 });
  const polls = [];
  try {
    const receipt = await controller.runJob({
      start: async () => ({ job_id: "job-1" }),
      status: async id => {
        polls.push(id);
        return { status: polls.length < 3 ? "running" : "succeeded", job: { id } };
      },
      cancel: id => { polls.push(`cancel:${id}`); },
      pollMs: 5,
    });
    assert.equal(receipt.status, "succeeded");
    assert.deepEqual(polls, ["job-1", "job-1", "job-1"]);
    assert.equal(controller.state, "idle");
  } finally { controller.dispose(); }
});

test("runJob fails on a failed receipt and force-cancels optimistically when the backend never answers", async () => {
  const controller = createTaskController(fakeClient(), { stallMs: 5000, timeoutMs: 5000, cancelTimeoutMs: 20, tickMs: 10 });
  try {
    await assert.rejects(controller.runJob({
      start: async () => "job-2",
      status: async () => ({ status: "failed", error: { message: "disk full" } }),
      pollMs: 5,
    }), { code: "job_failed" });
    assert.equal(controller.state, "error");

    const running = controller.runJob({
      start: async () => "job-3",
      status: async () => ({ status: "running" }),
      cancel: () => new Promise(() => {}),
      pollMs: 5,
    });
    const settled = assert.rejects(running, { code: "cancelled" });
    await sleep(15);
    assert.deepEqual(await controller.cancel(), { cancelled: true, optimistic: true });
    await settled;
  } finally { controller.dispose(); }
});

test("runJob rejects without start and status and a second run is refused while busy", async () => {
  const controller = createTaskController(fakeClient(), { stallMs: 5000, timeoutMs: 5000, tickMs: 10 });
  try {
    await assert.rejects(controller.runJob({}), { code: "invalid_input" });
    const running = controller.run(async () => { await sleep(30); return 1; });
    await assert.rejects(controller.run(async () => 2), { code: "busy" });
    assert.equal(await running, 1);
  } finally { controller.dispose(); }
});

test("invalid controller durations are refused before any task starts", () => {
  for (const options of [{ stallMs: 0 }, { timeoutMs: -1 }, { cancelTimeoutMs: NaN }, { tickMs: Infinity }]) {
    assert.throws(() => createTaskController(fakeClient(), options), { code: "invalid_input" });
  }
});
