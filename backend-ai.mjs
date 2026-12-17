import { compactInputParts, resolveContextBudget } from "./host-ai.backend.mjs";
import { delay } from "./wait.mjs";

const TEXT = "text";
const IMAGE = "image";
const IDLE = new AbortController().signal;

function fail(code, message, details = {}) {
  return Object.assign(new Error(message), details, { code });
}

function supports(slot, input, output) {
  const io = slot?.io;
  if (!io || !Array.isArray(io.inputs) || !Array.isArray(io.outputs)) return false;
  return io.inputs.includes(input) && io.outputs.includes(output);
}

function capabilityOf(slots) {
  return {
    text: slots.some(slot => supports(slot, TEXT, TEXT)),
    vision: slots.some(slot => supports(slot, IMAGE, TEXT)),
  };
}

/**
 * Reports which modalities the Host can serve right now: local slots plus cloud
 * slots that are both enabled and active. Inspection never calls a model.
 */
export async function inspectAiCapability(ai, options = {}) {
  if (!ai || typeof ai.slots !== "function") throw fail("invalid_input", "inspectAiCapability requires a Host AI client.");
  const slots = await ai.slots(options);
  const local = Array.isArray(slots?.local) ? slots.local : [];
  const cloud = (Array.isArray(slots?.cloud) ? slots.cloud : [])
    .filter(slot => slot?.enabled === true && slot?.status === "active");
  const localCapability = capabilityOf(local);
  const cloudCapability = capabilityOf(cloud);
  return {
    text: localCapability.text || cloudCapability.text,
    vision: localCapability.vision || cloudCapability.vision,
    local: localCapability,
    cloud: cloudCapability,
    slots: { local: local.length, cloud: cloud.length },
  };
}

async function resolveBudget(ai, io, settings, signal) {
  if (typeof ai.contextBudget === "function") return ai.contextBudget(io, { ...settings, signal });
  if (typeof ai.slots !== "function") return {};
  return resolveContextBudget(await ai.slots({ signal }), io, settings);
}

/**
 * Runs one Host AI request to a terminal receipt.
 *
 * The input is optionally compacted with `compactInputParts`, the receipt is
 * polled with an abort-aware `delay`, and `ai.stop(requestId)` is guaranteed on
 * abort, time-budget expiry and any early exit from the caller.
 */
export async function runBackendAi(ai, request, options = {}) {
  if (!ai || typeof ai.invoke !== "function") throw fail("invalid_input", "runBackendAi requires a Host AI client.");
  const requestId = request?.request_id;
  if (typeof requestId !== "string" || !requestId) throw fail("invalid_input", "runBackendAi requires a request_id.");
  const { signal, pollMs = 250, compact = false, compactOptions = {}, onStatus } = options;
  const aborted = () => fail("aborted", "The request was cancelled.");
  const timedOut = () => fail("timeout", "The request exceeded its time budget.");
  if (signal?.aborted) throw aborted();
  const seconds = request.budget?.seconds;
  const deadline = typeof seconds === "number" && seconds > 0 ? Date.now() + seconds * 1000 : null;
  const check = () => {
    if (signal?.aborted) throw aborted();
    if (deadline !== null && Date.now() >= deadline) throw timedOut();
  };
  const compactSettings = compact === true ? {} : (compact && typeof compact === "object" ? compact : null);
  let started = false;
  let finished = false;
  try {
    let input = request.input;
    if (compactSettings) {
      const settings = { ...compactOptions, ...compactSettings };
      const budget = await resolveBudget(ai, request.io, settings, signal);
      const compaction = compactInputParts(input, budget, settings);
      input = compaction.input;
      onStatus?.({ phase: "compacted", compaction });
    }
    check();
    started = true;
    let receipt = await ai.invoke({ ...request, input }, { signal });
    onStatus?.({ phase: "invoked", receipt });
    while (receipt?.found !== false && (receipt?.status === "running" || receipt?.status === "queued")) {
      check();
      await delay(pollMs, signal ?? IDLE);
      check();
      receipt = await ai.status(requestId, { signal });
      onStatus?.({ phase: "polled", receipt });
    }
    finished = true;
    return receipt;
  } catch (error) {
    if (started && !finished) {
      try { await ai.stop(requestId); } catch { /* the Host may already be gone */ }
    }
    throw error;
  }
}
