import { createInterface } from "node:readline";

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;
const REQUEST_CANCELLED = -32800;

function cancelledError() {
  return Object.assign(new Error("The request was cancelled."), { code: "aborted" });
}

function errorBody(error, signal) {
  if (signal?.aborted) return { code: REQUEST_CANCELLED, message: "Request cancelled." };
  const message = typeof error?.message === "string" && error.message ? error.message : "Internal error";
  if (Number.isInteger(error?.code)) return { code: error.code, message };
  const body = { code: INTERNAL_ERROR, message };
  if (typeof error?.code === "string") body.data = { code: error.code };
  return body;
}

/**
 * A tiny JSON-RPC 2.0 line server for surface backends.
 *
 * Lines are read from `input` (default stdin) and dispatched concurrently, so a
 * long running handler never blocks a later request. Every handler receives
 * `ctx = { id, method, signal, notify }`; `$/cancelRequest` aborts the matching
 * inflight controller. When the input stream closes the server drains pending
 * work before `done` resolves.
 */
export function createBackendServer(handlers = {}, options = {}) {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const inflight = new Map();
  const pending = new Set();
  let closed = false;
  let draining = null;
  let resolveDone;
  const done = new Promise(resolve => { resolveDone = resolve; });

  function send(message) {
    if (typeof output?.write !== "function") return Promise.resolve();
    const text = `${JSON.stringify(message)}\n`;
    if (output.write.length < 2) {
      output.write(text);
      return Promise.resolve();
    }
    return new Promise(resolve => {
      let settled = false;
      const finish = () => { if (!settled) { settled = true; resolve(); } };
      try { output.write(text, finish); } catch { finish(); }
    });
  }

  function notify(method, params) {
    if (typeof method !== "string" || !method) throw new TypeError("notify(method, params) requires a method name.");
    return send(params === undefined ? { jsonrpc: "2.0", method } : { jsonrpc: "2.0", method, params });
  }

  async function dispatch(line) {
    const text = line.trim();
    if (!text) return;
    let message;
    try { message = JSON.parse(text); }
    catch { await send({ jsonrpc: "2.0", id: null, error: { code: PARSE_ERROR, message: "Parse error" } }); return; }
    if (!message || typeof message !== "object" || Array.isArray(message)) {
      await send({ jsonrpc: "2.0", id: null, error: { code: INVALID_REQUEST, message: "Invalid Request" } });
      return;
    }
    const id = message.id ?? null;
    const notification = message.id === undefined || message.id === null;
    const method = message.method;
    if (typeof method !== "string" || !method) {
      if (!notification) await send({ jsonrpc: "2.0", id, error: { code: INVALID_REQUEST, message: "Invalid Request" } });
      return;
    }
    if (method === "$/cancelRequest") {
      const controller = inflight.get(message.params?.id);
      if (controller) controller.abort(cancelledError());
      return;
    }
    const handler = handlers[method];
    if (typeof handler !== "function") {
      if (!notification) await send({ jsonrpc: "2.0", id, error: { code: METHOD_NOT_FOUND, message: `Unknown method: ${method}` } });
      return;
    }
    const controller = new AbortController();
    if (!notification) inflight.set(id, controller);
    const ctx = { id, method, signal: controller.signal, notify };
    const task = (async () => {
      try {
        const result = await handler(message.params ?? {}, ctx);
        if (!notification) await send({ jsonrpc: "2.0", id, result: result === undefined ? null : result });
      } catch (error) {
        if (!notification) await send({ jsonrpc: "2.0", id, error: errorBody(error, controller.signal) });
      } finally {
        if (!notification) inflight.delete(id);
      }
    })();
    pending.add(task);
    task.then(() => pending.delete(task), () => pending.delete(task));
  }

  function drain() {
    if (draining) return draining;
    closed = true;
    draining = (async () => {
      while (pending.size > 0) await Promise.allSettled([...pending]);
      resolveDone();
      return done;
    })();
    return draining;
  }

  async function close() {
    closed = true;
    for (const controller of inflight.values()) controller.abort(cancelledError());
    reader.close();
    return drain();
  }

  const reader = createInterface({ input, crlfDelay: Infinity, terminal: false });
  reader.on("line", line => { void dispatch(line); });
  reader.on("close", () => { void drain(); });

  return {
    notify,
    close,
    done,
    get closed() { return closed; },
    get inflight() { return inflight.size; },
  };
}
