import { delay } from "./wait.mjs";

const IDLE = new AbortController().signal;

function fail(code, message, details = {}) {
  return Object.assign(new Error(message), details, { code });
}

/**
 * Safely extracts concatenated text from an AI receipt's `output`.
 * Handles `output.parts` (`{ type: "text", text }` / `{ text }`), `output.text`
 * and a plain string output.
 */
export function extractAiText(receipt) {
  const output = receipt?.output ?? receipt?.result?.output ?? receipt?.result;
  if (typeof output === "string") return output;
  if (!output || typeof output !== "object") return "";
  if (typeof output.text === "string") return output.text;
  const parts = Array.isArray(output.parts) ? output.parts : Array.isArray(output) ? output : [];
  let text = "";
  for (const part of parts) {
    if (typeof part === "string") { text += part; continue; }
    if (!part || typeof part !== "object") continue;
    if (typeof part.type === "string" && part.type !== "text") continue;
    if (typeof part.text === "string") text += part.text;
  }
  return text;
}

/**
 * Parses JSON from model text. Strips optional markdown code fences and falls
 * back to the outermost `{...}` / `[...]` span. Throws `code: "ai_parse_error"`.
 */
export function parseAiJson(text) {
  const invalid = message => fail("ai_parse_error", message);
  if (typeof text !== "string") throw invalid("The AI response is not text.");
  let source = text.trim();
  const fenced = source.match(/^```[A-Za-z0-9_-]*\s*\n?([\s\S]*?)\n?```$/);
  if (fenced) source = fenced[1].trim();
  try { return JSON.parse(source); } catch { /* try the outermost span next */ }
  const first = source.search(/[{[]/);
  if (first !== -1) {
    const close = source[first] === "{" ? "}" : "]";
    const last = source.lastIndexOf(close);
    if (last > first) {
      try { return JSON.parse(source.slice(first, last + 1)); } catch { /* fall through */ }
    }
  }
  throw invalid("The AI response did not contain valid JSON.");
}

/**
 * Runs one Host AI request to a terminal receipt from a surface client or a
 * `HostAi` object. Polls while the receipt is `"queued"` or `"running"`,
 * respects `signal` and `request.budget.seconds`, and stops the request on
 * abort or timeout.
 */
export async function runHostAi(hostOrAi, request, options = {}) {
  const ai = hostOrAi?.ai ?? hostOrAi;
  if (!ai || typeof ai.invoke !== "function") throw fail("invalid_input", "runHostAi requires a Host AI client.");
  const requestId = request?.request_id;
  if (typeof requestId !== "string" || !requestId) throw fail("invalid_input", "runHostAi requires a request_id.");
  const { signal, pollMs = 250, onStatus } = options;
  const aborted = () => fail("aborted", "The request was cancelled.");
  const timedOut = () => fail("timeout", "The request exceeded its time budget.");
  if (signal?.aborted) throw aborted();
  const seconds = request.budget?.seconds;
  const deadline = typeof seconds === "number" && seconds > 0 ? Date.now() + seconds * 1000 : null;
  const check = () => {
    if (signal?.aborted) throw aborted();
    if (deadline !== null && Date.now() >= deadline) throw timedOut();
  };
  let started = false;
  let finished = false;
  try {
    check();
    started = true;
    let receipt = await ai.invoke(request, { signal });
    onStatus?.({ phase: "invoked", receipt });
    while (receipt?.found !== false && (receipt?.status === "running" || receipt?.status === "queued")) {
      check();
      const sleepMs = deadline === null ? pollMs : Math.min(pollMs, Math.max(0, deadline - Date.now()));
      if (sleepMs > 0) await delay(sleepMs, signal ?? IDLE);
      check();
      receipt = await ai.status(requestId, { signal });
      onStatus?.({ phase: "polled", receipt });
    }
    finished = true;
    if (!receipt || receipt.found === false) {
      throw fail("ai_failed", "The AI request returned no receipt.", { receipt });
    }
    if (receipt.status === "failed" || receipt.status === "cancelled") {
      const detail = receipt?.error?.message ?? receipt?.message ?? `The AI request ended as ${receipt.status}.`;
      throw fail("ai_failed", String(detail), { status: receipt.status, receipt });
    }
    return { receipt, text: extractAiText(receipt) };
  } catch (error) {
    if (started && !finished) {
      try { await ai.stop(requestId); } catch { /* the Host may already be gone */ }
    }
    throw error;
  }
}

/**
 * Builds Host AI `parts` from a user prompt and attachments, degrading image
 * attachments cleanly to a text note when `supportsImage` is false.
 */
export function buildAiInputWithAttachments({ text = "", attachments = [], supportsImage = false } = {}) {
  const parts = [];
  const omittedImages = [];
  const trimmed = String(text ?? "").trim();
  if (trimmed) parts.push({ type: "text", text: trimmed });
  for (const att of Array.isArray(attachments) ? attachments : []) {
    if (!att || typeof att !== "object") continue;
    if (att.kind === "text" && typeof att.text === "string") {
      parts.push({ type: "text", text: `--- File: ${att.name ?? "attachment"} ---\n${att.text}` });
    } else if (att.kind === "image" && typeof att.dataBase64 === "string") {
      if (supportsImage) {
        parts.push({ type: "image", mime: att.mime || "image/png", data_base64: att.dataBase64 });
      } else {
        const name = att.name ?? "image";
        omittedImages.push(name);
        parts.push({ type: "text", text: `[Attached image "${name}" omitted: active AI model is text-only]` });
      }
    }
  }
  return { parts, omittedImages };
}
