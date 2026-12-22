import { BROKER_CHANNEL, PROTOCOL_VERSION, READY_CONTROL, HELLO_CONTROL, PALETTE_CONTROL, DROP_CONTROL, isNamespace, isOperation } from "./protocol.mjs";
import { CONTRACT, createHostAi, uncertainAiOperation, resolveContextBudget, estimateInputTokens, compactInputParts } from "./host-ai.mjs";
import { abortable, delay } from "./wait.mjs";

export { resolveContextBudget, estimateInputTokens, compactInputParts };
export { createTaskController, classifyTaskError, TaskError, TASK_STATES } from "./task.mjs";
export { mountSurface, createLocalStorageAdapter } from "./mount.mjs";
export { runHostAi, extractAiText, parseAiJson, buildAiInputWithAttachments } from "./ai-helpers.mjs";

export const BACKEND_EVENT_TYPES = Object.freeze(["backend.notification", "backend.restarted", "backend.stopped", "backend.dead"]);
const BACKEND_EVENTS = new Set(BACKEND_EVENT_TYPES);
const BACKEND_CANCEL = "host.surface.backend.cancel";
const CONTEXT_CONTROL = "ponpoko.host.context";
const HANDOFF_CONTROL = "ponpoko.host.handoff";
const PAGE_OPERATIONS = new Set(["page.context.get", "page.context.set", "page.navigate"]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function newRequestId() {
  return globalThis.crypto?.randomUUID?.() ?? `sdk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export class HostError extends Error {
  constructor(code, message, { retryable = false, request_id, cursor, snapshot, cloud_request_id, retry } = {}) {
    super(message);
    this.name = "HostError";
    Object.assign(this, { code, retryable, request_id, cursor, snapshot, cloud_request_id, retry });
  }
}

export function checkHost(hello, { ai = false } = {}) {
  if (hello?.protocol !== PROTOCOL_VERSION) throw new HostError("protocol_mismatch", "The running Host uses a different surface protocol.");
  if (ai && (hello.contracts?.ai?.version !== CONTRACT.version || hello.contracts?.ai?.schema_sha256 !== CONTRACT.schema_sha256)) {
    throw new HostError("ai_contract_mismatch", "Use the SDK matching the running Host AI contract.");
  }
  return { protocol: PROTOCOL_VERSION, ai: ai ? CONTRACT : null, paid_requests: 0, inference: "unmeasured" };
}

export function parentTransport(frame = globalThis.window) {
  if (!frame || frame.parent === frame) throw new HostError("host_unavailable", "Open the installed surface inside Ponpoko.");
  return {
    post: value => frame.parent.postMessage(value, "*"),
    subscribe(handler) {
      const listener = event => { if (event.source === frame.parent) handler(event.data); };
      frame.addEventListener("message", listener);
      return () => frame.removeEventListener("message", listener);
    },
  };
}

const PICK_MODES = Object.freeze({
  folder: Object.freeze({ mode: "open", directory: true }),
  file: Object.freeze({ mode: "open", directory: false }),
  save: Object.freeze({ mode: "save", directory: false }),
});

function pickPayload(options, fallback) {
  const source = options && typeof options === "object" && !Array.isArray(options) ? options : {};
  const requested = typeof source.mode === "string" ? source.mode : fallback;
  let normalized;
  if (requested === "open") {
    normalized = {
      mode: "open",
      directory: typeof source.directory === "boolean" ? source.directory : fallback === "folder",
    };
  } else if (PICK_MODES[requested]) {
    normalized = PICK_MODES[requested];
  } else {
    normalized = PICK_MODES[fallback];
  }
  const { mode: _mode, directory: _directory, ...rest } = source;
  if (
    (typeof rest.defaultPath !== "string" || !rest.defaultPath.trim()) &&
    typeof rest.name === "string" &&
    rest.name.trim()
  ) {
    rest.defaultPath = rest.name.trim();
  }
  return { ...rest, ...normalized };
}

const READS = new Set([
  "host.platform.protocol.info", "host.platform.preferences.list", "host.platform.providers.list",
  "host.work.list", "host.work.get", "host.work.events.subscribe", "host.work.events.unsubscribe",
  "host.platform.storage.get",
  "host.surface.page.context.get",
]);

export function createSurfaceClient({ view = new URLSearchParams(globalThis.location ? globalThis.location.search : "").get("view"), transport, timeoutMs = 65000 } = {}) {
  if (typeof view !== "string" || !view.trim()) throw new HostError("stale_view", "The surface URL has no Host view token.");
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647) throw new HostError("invalid_input", "timeoutMs must fit a positive timer duration.");
  transport ??= parentTransport();
  const pending = new Map();
  const palettes = new Set();
  const drops = new Set();
  const pageContexts = new Set();
  const pageHandoffs = new Set();
  const events = new Set();
  const backendEvents = new Set();
  const lifetime = new AbortController();
  let hello = null;
  let palette = null;
  let appearance;
  let lastHandoff = null;
  let unsubscribe;
  let waiting = null;

  function finishReady(error) {
    if (!waiting) return;
    clearTimeout(waiting.timer);
    clearInterval(waiting.repeat);
    if (error) waiting.reject(error);
    else waiting.resolve(hello);
    waiting = null;
  }

  function ready() {
    if (lifetime.signal.aborted) return Promise.reject(new HostError("host_unavailable", "This surface client was disposed."));
    if (hello) return Promise.resolve(hello);
    if (waiting) return waiting.promise;
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    function announce() {
      try { transport.post({ channel: BROKER_CHANNEL, view, control: READY_CONTROL }); }
      catch (error) { finishReady(new HostError("host_unavailable", String(error))); }
    }
    const timer = setTimeout(() => finishReady(new HostError("host_unavailable", "The Host did not complete the handshake.", { retryable: true })), Math.min(timeoutMs, 6000));
    waiting = { promise, resolve, reject, timer, repeat: setInterval(announce, 250) };
    try {
      unsubscribe ??= transport.subscribe(receive);
      announce();
    } catch (error) { finishReady(new HostError("host_unavailable", String(error))); }
    return promise;
  }

  function receive(message) {
    if (lifetime.signal.aborted || !message || message.channel !== BROKER_CHANNEL || message.view !== view) return;
    if (message.control === HELLO_CONTROL) {
      try { checkHost(message); hello = message; finishReady(); }
      catch (error) { finishReady(error); }
    } else if (message.control === PALETTE_CONTROL && message.tokens && typeof message.tokens === "object") {
      palette = Object.fromEntries(Object.entries(message.tokens).filter(([, value]) => typeof value === "string"));
      appearance = message.appearance;
      for (const handler of palettes) handler(palette, appearance);
    } else if (message.control === DROP_CONTROL && Array.isArray(message.paths)) {
      const paths = message.paths.filter(path => typeof path === "string" && path);
      for (const handler of drops) handler(paths);
    } else if (message.control === CONTEXT_CONTROL && (isPlainObject(message.context) || message.context === null)) {
      const source = isPlainObject(message.context) ? message.context : {};
      for (const handler of pageContexts) handler({ ...source });
    } else if (message.control === HANDOFF_CONTROL) {
      const pageId =
        typeof message.page_id === "string" && message.page_id
          ? message.page_id
          : typeof message.pageId === "string" && message.pageId
            ? message.pageId
            : typeof message.handoff?.page_id === "string" && message.handoff.page_id
              ? message.handoff.page_id
              : typeof message.handoff?.pageId === "string" && message.handoff.pageId
                ? message.handoff.pageId
                : null;
      if (pageId) {
        const rawParams = message.params !== undefined ? message.params : message.handoff?.params;
        const params = isPlainObject(rawParams) ? { ...rawParams } : {};
        lastHandoff = { pageId, params };
        for (const handler of pageHandoffs) handler({ pageId, params: { ...params } });
      }
    } else if (typeof message.request_id === "string" && typeof message.ok === "boolean") {
      const held = pending.get(message.request_id);
      if (!held) return;
      held.release();
      if (message.ok) held.resolve(message.result);
      else if (held.needsConfirmation && message.error?.code === "host_unavailable") held.abandon("host_unavailable", message.error.message || "The Host did not confirm the response.");
      else held.reject(new HostError(message.error?.code ?? "host_unavailable", message.error?.message ?? "Host request failed.", { ...message.error, request_id: held.identity }));
    } else if (typeof message.event_id === "string" && Number.isSafeInteger(message.seq) && message.type === "providers-changed") {
      for (const handler of events) handler(message);
    } else if (typeof message.event_id === "string" && Number.isSafeInteger(message.seq) && BACKEND_EVENTS.has(message.type)) {
      const event = backendEvent(message);
      if (event) for (const handler of backendEvents) handler(event);
    }
  }

  function backendEvent(message) {
    const base = { event_id: message.event_id, seq: message.seq, timestamp: message.timestamp };
    if (message.type === "backend.notification") {
      const method = typeof message.method === "string" ? message.method : message.payload?.method;
      if (typeof method !== "string" || !method) return null;
      const params = message.method !== undefined ? message.params : message.payload?.params;
      return { kind: "notification", method, params, ...base };
    }
    const event = message.event ?? message.payload?.event ?? message.type.slice("backend.".length);
    if (event !== "restarted" && event !== "stopped" && event !== "dead") return null;
    const state = message.state ?? message.payload?.state;
    const pid = message.pid ?? message.payload?.pid;
    const reason = message.reason ?? message.payload?.reason;
    return { kind: "lifecycle", event, state, pid, reason, ...base };
  }

  async function call(namespace, operation, payload = {}, { signal, timeoutMs: waitMs, requestId, onAbort } = {}) {
    if (!isNamespace(namespace) || !(isOperation(namespace, operation) || (namespace === "host.surface" && PAGE_OPERATIONS.has(operation)))) {
      throw new HostError("unknown_operation", "This operation is not in the SDK contract.");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new HostError("invalid_input", "Payload must be an object.");
    const cancelled = () => new HostError("aborted", "The request was cancelled.");
    if (signal?.aborted) throw cancelled();
    const host = await abortable(ready(), signal, cancelled);
    if (lifetime.signal.aborted) throw new HostError("host_unavailable", "This surface client was disposed.");
    if (signal?.aborted) throw cancelled();
    const door = `${namespace}.${operation}`;
    if (host.doors && !host.doors.includes(door)) throw new HostError("unknown_operation", `The running Host does not offer ${door}.`);
    const request_id = requestId ?? newRequestId();
    const ai = door === "host.platform.ai.request";
    const identity = ai ? payload.input?.request_id ?? payload.request_id ?? request_id : request_id;
    const uncertain = !(READS.has(door) || (ai && !uncertainAiOperation(payload.operation)));
    const needsConfirmation = ai || door === "host.platform.storage.set" || door === "host.platform.storage.remove";
    return new Promise((resolve, reject) => {
      function release() {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        pending.delete(request_id);
      }
      function abandon(code, message) {
        release();
        reject(new HostError(uncertain ? "unknown_outcome" : code, uncertain ? `${message} Inspect the original request before repeating.` : message, {
          request_id: identity,
          retryable: !uncertain && code === "host_unavailable",
        }));
      }
      function cancel() {
        onAbort?.();
        abandon("aborted", "The SDK stopped waiting for the Host response.");
      }
      const timer = setTimeout(() => abandon("host_unavailable", "The Host response was not confirmed."), waitMs ?? timeoutMs);
      pending.set(request_id, { resolve, reject, release, abandon, identity, needsConfirmation });
      signal?.addEventListener("abort", cancel, { once: true });
      try { transport.post({ channel: BROKER_CHANNEL, view, request_id, namespace, operation, payload }); }
      catch { abandon("host_unavailable", "The request could not reach the Host."); }
    });
  }

  const checkCompatibility = async options => checkHost(await ready(), options);
  const ai = createHostAi(async (payload, options) => {
    const cancelled = () => new HostError("aborted", "The request was cancelled.");
    if (options?.signal?.aborted) throw cancelled();
    await abortable(checkCompatibility({ ai: payload.operation !== "contract" }), options?.signal, cancelled);
    return call("host.platform", "ai.request", payload, options);
  });

  function followSignal(signal) {
    return signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
  }

  async function* workEvents(work_id, { after = 0, signal, intervalMs = 750 } = {}) {
    signal = followSignal(signal);
    while (!signal.aborted) {
      const page = await call("host.work", "events.subscribe", { work_id, after }, { signal });
      after = page.cursor;
      yield page;
      if (page.exhausted) await delay(intervalMs, signal);
    }
  }

  async function* inferenceEvents(requestId, { after = 0, signal, intervalMs = 500 } = {}) {
    signal = followSignal(signal);
    while (!signal.aborted) {
      const receipt = await ai.status(requestId, { signal });
      if (!receipt.found) throw new HostError("not_found", "This surface has no inference receipt with that ID.", { request_id: requestId });
      const page = await ai.events(requestId, after, { signal });
      after = page.cursor;
      for (const event of page.events) yield event;
      if (page.events.length === 128) continue;
      if (receipt.status !== "running") return receipt;
      await delay(intervalMs, signal);
    }
  }

  function cancelBackend(requestId) {
    try { transport.post({ channel: BROKER_CHANNEL, view, request_id: newRequestId(), namespace: "host.surface", operation: "backend.cancel", payload: { request_id: requestId } }); }
    catch { /* fire-and-forget: the Host may already be gone */ }
  }

  function backendCall(method, params = {}, { signal, timeoutMs: backendTimeoutMs, idleTimeoutMs } = {}) {
    const payload = { method, params };
    if (Number.isFinite(backendTimeoutMs) && backendTimeoutMs > 0) payload.timeout_ms = backendTimeoutMs;
    if (Number.isFinite(idleTimeoutMs) && idleTimeoutMs > 0) payload.idle_timeout_ms = idleTimeoutMs;
    const request_id = newRequestId();
    const extended = Math.max(
      Number.isFinite(backendTimeoutMs) && backendTimeoutMs > 0 ? backendTimeoutMs + 5000 : 0,
      Number.isFinite(idleTimeoutMs) && idleTimeoutMs > 0 ? idleTimeoutMs + 5000 : 0,
    );
    const waitMs = Math.min(2147483647, Math.max(timeoutMs, extended));
    return call("host.surface", "backend.call", payload, {
      signal,
      timeoutMs: waitMs,
      requestId: request_id,
      onAbort: () => { if (hello?.doors?.includes(BACKEND_CANCEL)) cancelBackend(request_id); },
    });
  }

  async function pick(kind, options, callOptions) {
    const result = await call("host.surface", "tool.file", pickPayload(options, kind), callOptions);
    const path = typeof result?.path === "string" && result.path ? result.path : null;
    return { path, canceled: path === null };
  }

  const pages = Object.freeze({
    async getContext(callOptions) {
      const result = await call("host.surface", "page.context.get", {}, callOptions);
      return {
        context: isPlainObject(result?.context) ? { ...result.context } : {},
        pageId: typeof result?.pageId === "string" && result.pageId ? result.pageId : null,
        params: isPlainObject(result?.params) ? { ...result.params } : null,
      };
    },
    async setContext(patch, options = {}, callOptions) {
      if (!isPlainObject(patch)) throw new HostError("invalid_input", "Context patch must be a plain object.");
      const clonedPatch = { ...patch };
      const payload = options?.replace !== undefined ? { patch: clonedPatch, replace: Boolean(options.replace) } : { patch: clonedPatch };
      const requestOptions = callOptions ?? (isPlainObject(options) ? {
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        requestId: options.requestId,
        onAbort: options.onAbort,
      } : undefined);
      const result = await call("host.surface", "page.context.set", payload, requestOptions);
      return isPlainObject(result) ? { ...result } : {};
    },
    async navigate(pageId, params, callOptions) {
      if (typeof pageId !== "string" || !pageId.trim()) throw new HostError("invalid_input", "pageId must be a non-empty string.");
      if (params !== undefined && !isPlainObject(params)) throw new HostError("invalid_input", "Navigation params must be a plain object.");
      const target = pageId.trim();
      const payload = params === undefined ? { pageId: target } : { pageId: target, params: { ...params } };
      const priorHandoff = lastHandoff;
      const result = await call("host.surface", "page.navigate", payload, callOptions);
      if (lastHandoff === priorHandoff) lastHandoff = null;
      return {
        ok: Boolean(result?.ok),
        pageId: typeof result?.pageId === "string" && result.pageId ? result.pageId : target,
      };
    },
    onContextChange(handler) {
      if (lifetime.signal.aborted) return () => {};
      pageContexts.add(handler);
      return () => pageContexts.delete(handler);
    },
    onHandoff(handler) {
      if (lifetime.signal.aborted) return () => {};
      try {
        if (lastHandoff) handler({ pageId: lastHandoff.pageId, params: { ...lastHandoff.params } });
      } finally {
        pageHandoffs.add(handler);
      }
      return () => pageHandoffs.delete(handler);
    },
  });

  return Object.freeze({
    ready, call, ai, pages, workEvents, inferenceEvents,
    pickFile: (options, callOptions) => pick("file", options, callOptions),
    pickFolder: (options, callOptions) => pick("folder", options, callOptions),
    saveFile: (options, callOptions) => pick("save", options, callOptions),
    research: Object.freeze({ search: (input, options) => call("host.platform", "research.search", input, options) }),
    backend: (method, params = {}, options = {}) => backendCall(method, params, options),
    checkCompatibility,
    onPalette(handler) { palettes.add(handler); if (palette) handler(palette, appearance); return () => palettes.delete(handler); },
    onDrop(handler) { drops.add(handler); return () => drops.delete(handler); },
    onEvent(handler) { events.add(handler); return () => events.delete(handler); },
    onBackendEvent(handler) { backendEvents.add(handler); return () => backendEvents.delete(handler); },
    dispose() {
      lifetime.abort();
      unsubscribe?.();
      unsubscribe = undefined;
      finishReady(new HostError("host_unavailable", "Surface closed during handshake."));
      for (const held of pending.values()) held.abandon("host_unavailable", "Surface closed before the Host response was confirmed.");
      palettes.clear(); drops.clear(); pageContexts.clear(); pageHandoffs.clear(); events.clear(); backendEvents.clear(); hello = null; palette = null; appearance = undefined; lastHandoff = null;
    },
  });
}
