import { randomUUID } from "node:crypto";

const RUNNING = "running";
const COMPLETED = "completed";
const FAILED = "failed";
const CANCELLED = "cancelled";

function describeError(error) {
  if (!error) return null;
  const message = typeof error.message === "string" && error.message ? error.message : String(error);
  const body = { message };
  if (typeof error.code === "string" || Number.isInteger(error.code)) body.code = error.code;
  return body;
}

function snapshot(job) {
  return {
    id: job.id,
    kind: job.kind,
    status: job.status,
    progress: job.progress,
    result: job.result,
    error: job.error,
    started_at: job.started_at,
    updated_at: job.updated_at,
  };
}

/**
 * Tracks long running backend work so a surface can poll or cancel it.
 *
 * `start(kind, runFn)` returns an immediate snapshot and runs `runFn` with
 * `{ id, kind, signal, progress, notify }`. Every state change is published as a
 * `job.update` notification when a `notify` function is supplied.
 */
export function createJobRunner({ notify, ttlMs = 300000, cap = 100, eventMethod = "job.update" } = {}) {
  const jobs = new Map();
  const controllers = new Map();
  const finishedAt = new Map();

  function emit(job) {
    if (typeof notify !== "function") return;
    try {
      const pending = notify(eventMethod, snapshot(job));
      if (pending && typeof pending.catch === "function") pending.catch(() => {});
    } catch { /* notifications are best effort */ }
  }

  function settle(job, status, patch) {
    if (job.status !== RUNNING) return;
    job.status = status;
    job.updated_at = Date.now();
    if (patch.result !== undefined) job.result = patch.result;
    if (patch.error !== undefined) job.error = describeError(patch.error);
    controllers.delete(job.id);
    finishedAt.set(job.id, job.updated_at);
    emit(job);
    enforceCap();
  }

  function start(kind, runFn) {
    if (typeof kind !== "string" || !kind) throw new TypeError("start(kind, runFn) requires a job kind.");
    if (typeof runFn !== "function") throw new TypeError("start(kind, runFn) requires a run function.");
    const now = Date.now();
    const job = { id: randomUUID(), kind, status: RUNNING, progress: null, result: undefined, error: null, started_at: now, updated_at: now };
    jobs.set(job.id, job);
    const controller = new AbortController();
    controllers.set(job.id, controller);
    emit(job);
    const ctx = {
      id: job.id,
      kind,
      signal: controller.signal,
      progress(value) {
        if (job.status !== RUNNING) return;
        job.progress = value;
        job.updated_at = Date.now();
        emit(job);
      },
      notify(method, params) {
        return typeof notify === "function" ? notify(method, params) : undefined;
      },
    };
    let outcome;
    try { outcome = Promise.resolve(runFn(ctx)); }
    catch (error) { outcome = Promise.reject(error); }
    outcome.then(
      result => settle(job, COMPLETED, { result }),
      error => settle(job, controller.signal.aborted ? CANCELLED : FAILED, { error }),
    );
    prune();
    return snapshot(job);
  }

  function status(id) {
    const job = jobs.get(id);
    return job ? snapshot(job) : null;
  }

  function cancel(id) {
    if (id === undefined) {
      const cancelled = [];
      for (const [jobId, job] of jobs) if (job.status === RUNNING) cancelled.push(cancel(jobId));
      return cancelled;
    }
    const job = jobs.get(id);
    if (!job) return null;
    if (job.status === RUNNING) {
      controllers.get(id)?.abort(Object.assign(new Error("The job was cancelled."), { code: "aborted" }));
      settle(job, CANCELLED, {});
    }
    return snapshot(job);
  }

  function list() {
    return [...jobs.values()].sort((a, b) => a.started_at - b.started_at).map(snapshot);
  }

  function enforceCap() {
    if (jobs.size <= cap) return 0;
    let removed = 0;
    const finished = [...jobs.values()]
      .filter(job => job.status !== RUNNING)
      .sort((a, b) => (finishedAt.get(a.id) ?? a.updated_at) - (finishedAt.get(b.id) ?? b.updated_at));
    for (const job of finished) {
      if (jobs.size <= cap) break;
      jobs.delete(job.id);
      finishedAt.delete(job.id);
      removed += 1;
    }
    return removed;
  }

  function prune(now = Date.now()) {
    let removed = 0;
    for (const [id, job] of jobs) {
      if (job.status === RUNNING) continue;
      const ended = finishedAt.get(id) ?? job.updated_at;
      if (now - ended >= ttlMs) {
        jobs.delete(id);
        finishedAt.delete(id);
        removed += 1;
      }
    }
    return removed + enforceCap();
  }

  return { start, status, cancel, list, prune };
}
