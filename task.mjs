import { delay } from "./wait.mjs";

export const TASK_STATES = Object.freeze(["idle", "running", "stalled", "error", "cancelled"]);

const CANCELLED_CODES = new Set(["aborted", "cancelled", "canceled"]);
const STALLED_CODES = new Set(["stalled", "idle_timeout", "idle_timeout_exceeded"]);
const TIMEOUT_CODES = new Set(["timeout", "timed_out", "deadline_exceeded"]);
const UNKNOWN_CODES = new Set(["unknown_outcome"]);
const UNAVAILABLE_CODES = new Set([
  "host_unavailable", "backend_dead", "backend_stopped", "backend_restarted", "backend_unavailable",
]);
const TERMINAL_OK = new Set(["succeeded", "completed", "complete", "done", "ok"]);
const TERMINAL_FAILED = new Set(["failed", "error", "errored"]);
const TERMINAL_CANCELLED = new Set(["cancelled", "canceled"]);

export class TaskError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "TaskError";
    Object.assign(this, { code, ...details });
  }
}

export function classifyTaskError(error) {
  const code = typeof error?.code === "string" && error.code ? error.code : null;
  const message = typeof error?.message === "string" && error.message ? error.message : "The task failed.";
  let kind = "error";
  if (code && CANCELLED_CODES.has(code)) kind = "cancelled";
  else if (code && STALLED_CODES.has(code)) kind = "stalled";
  else if (code && TIMEOUT_CODES.has(code)) kind = "timeout";
  else if (code && UNKNOWN_CODES.has(code)) kind = "unknown_outcome";
  else if (code && UNAVAILABLE_CODES.has(code)) kind = "unavailable";
  else if (error?.name === "AbortError") kind = "cancelled";
  const retryable = kind === "stalled" || kind === "timeout" || kind === "unavailable" || error?.retryable === true;
  return {
    kind,
    code,
    message,
    retryable,
    request_id: typeof error?.request_id === "string" ? error.request_id : undefined,
    reason: typeof error?.reason === "string" ? error.reason : undefined,
  };
}

function positive(name, value) {
  if (!Number.isFinite(value) || value < 1) throw new TaskError("invalid_input", `${name} must be a positive duration.`);
  return value;
}

export function createTaskController(client, options = {}) {
  const stallMs = positive("stallMs", options.stallMs ?? 22000);
  const timeoutMs = positive("timeoutMs", options.timeoutMs ?? 120000);
  const cancelTimeoutMs = positive("cancelTimeoutMs", options.cancelTimeoutMs ?? 3000);
  const tickMs = positive("tickMs", options.tickMs ?? 500);

  const listeners = new Set();
  let state = "idle";
  let failure = null;
  let result;
  let startedAt = null;
  let lastActivity = null;
  let current = null;

  function snapshot() {
    return {
      state,
      error: failure,
      result,
      startedAt,
      lastActivity,
      elapsedMs: startedAt === null ? 0 : Date.now() - startedAt,
    };
  }

  function setState(next) {
    if (state === next) return;
    state = next;
    const view = snapshot();
    for (const handler of listeners) { try { handler(view); } catch { /* a listener must not break the task */ } }
  }

  function touch() {
    lastActivity = Date.now();
    if (state === "stalled") setState("running");
  }

  function fail(code, message, details) {
    failure = classifyTaskError(new TaskError(code, message, details));
    current?.controller.abort();
    setState("error");
    return failure;
  }

  function check() {
    if (state !== "running" && state !== "stalled") return;
    const now = Date.now();
    if (startedAt !== null && now - startedAt >= timeoutMs) {
      fail("timeout", "The task exceeded its time limit.");
      return;
    }
    if (state === "running" && lastActivity !== null && now - lastActivity >= stallMs) setState("stalled");
  }

  const offLifecycle = typeof client?.onBackendEvent === "function"
    ? client.onBackendEvent(event => {
        if (event?.kind !== "lifecycle") return;
        if (state !== "running" && state !== "stalled") return;
        fail(`backend_${event.event}`, `The surface backend ${event.event}.`, { reason: event.reason });
      })
    : null;

  async function run(fn) {
    if (typeof fn !== "function") throw new TaskError("invalid_input", "run(fn) needs a function.");
    if (state === "running" || state === "stalled") throw new TaskError("busy", "This controller already has a running task.");
    const controller = new AbortController();
    const task = { controller, cancel: null };
    current = task;
    failure = null;
    result = undefined;
    startedAt = Date.now();
    lastActivity = startedAt;
    setState("running");
    const watchdog = setInterval(check, tickMs);
    watchdog.unref?.();
    try {
      const value = await fn({ signal: controller.signal, touch });
      if (controller.signal.aborted) throw new TaskError("cancelled", "The task was cancelled.");
      result = value;
      setState("idle");
      return value;
    } catch (cause) {
      if (state === "error" && failure) {
        throw new TaskError(failure.code ?? "error", failure.message, { kind: failure.kind, retryable: failure.retryable });
      }
      if (state === "cancelled") throw new TaskError("cancelled", "The task was cancelled.");
      const classified = classifyTaskError(cause);
      failure = classified;
      setState(classified.kind === "cancelled" ? "cancelled" : "error");
      throw cause instanceof Error ? cause : new TaskError(classified.code ?? "error", classified.message);
    } finally {
      clearInterval(watchdog);
      if (current === task) current = null;
    }
  }

  async function cancel() {
    const task = current;
    if (!task) return { cancelled: false };
    task.controller.abort();
    setState("cancelled");
    const remote = task.cancel;
    if (typeof remote !== "function") return { cancelled: true };
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(remote).then(() => ({ cancelled: true }), () => ({ cancelled: true })),
        new Promise(resolve => { timer = setTimeout(() => resolve({ cancelled: true, optimistic: true }), cancelTimeoutMs); }),
      ]);
    } finally { clearTimeout(timer); }
  }

  async function runJob({ start, status, cancel: cancelJob, pollMs = 1000, eventMethod } = {}) {
    if (typeof start !== "function" || typeof status !== "function") {
      throw new TaskError("invalid_input", "runJob needs start and status functions.");
    }
    return run(async ({ signal, touch: beat }) => {
      const off = typeof eventMethod === "string" && typeof client?.onBackendEvent === "function"
        ? client.onBackendEvent(event => { if (event?.kind === "notification" && event.method === eventMethod) beat(); })
        : null;
      try {
        const started = await start({ signal, touch: beat });
        const jobId = typeof started === "string"
          ? started
          : started?.job_id ?? started?.job?.id ?? started?.id;
        if (typeof jobId !== "string" || !jobId) throw new TaskError("invalid_input", "start() must return a job id.");
        if (current) current.cancel = typeof cancelJob === "function" ? () => cancelJob(jobId) : null;
        for (;;) {
          if (signal.aborted) throw new TaskError("cancelled", "The task was cancelled.");
          const receipt = await status(jobId, { signal, touch: beat });
          beat();
          const phase = receipt?.status ?? receipt?.job?.status;
          if (TERMINAL_OK.has(phase)) return receipt;
          if (TERMINAL_FAILED.has(phase)) throw new TaskError("job_failed", receipt?.error?.message ?? "The job failed.", { job_id: jobId, receipt });
          if (TERMINAL_CANCELLED.has(phase)) throw new TaskError("cancelled", "The job was cancelled.", { job_id: jobId, receipt });
          await delay(pollMs, signal);
        }
      } finally { off?.(); }
    });
  }

  return Object.freeze({
    get state() { return state; },
    snapshot,
    run,
    runJob,
    cancel,
    touch,
    onChange(handler) { listeners.add(handler); return () => listeners.delete(handler); },
    dispose() {
      offLifecycle?.();
      listeners.clear();
      current?.controller.abort();
      current = null;
      state = "idle";
      failure = null;
      result = undefined;
      startedAt = null;
      lastActivity = null;
    },
  });
}
