import { constants } from "node:fs";
import { readFile, open, realpath, lstat } from "node:fs/promises";
import { dirname, resolve, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { SCHEMA, CONTRACT, validateSchema } from "../host-ai.mjs";
import { checkHost } from "../surface.mjs";
import { checkSecrets } from "./secrets.mjs";

async function json(path) { return JSON.parse(await readFile(path, "utf8")); }

const windowsDevice = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;

export function checkBundlePath(value, field) {
  if (typeof value !== "string" || !value.trim() || /^\s/.test(value) || /[\\:\u0000-\u001f<>|?*"]/.test(value) ||
      value.split("/").some(part => !part || /^\s/.test(part) || /[.\s]$/.test(part) || windowsDevice.test(part))) {
    throw new Error(`Invalid relative path: ${field}`);
  }
}

export const ICON_MAX_BYTES = 32 * 1024;
export const ICON_MAX_EDGE = 256;
export const MAX_MANIFEST_PAGES = 32;
export const MAX_PAGE_SUMMARY_LEN = 240;
export const STANDARD_AI_MODALITIES = new Set(["text", "image", "audio", "video", "file"]);
const STANDARD_AI_MODALITY_LIST = '["text", "image", "audio", "video", "file"]';
const SCRIPT_BACKEND = /\.(?:js|mjs|cjs)$/i;

function checkStandardModalities(io, field) {
  if (!io || typeof io !== "object" || Array.isArray(io)) return;
  for (const key of ["inputs", "outputs"]) {
    const values = io[key];
    if (!Array.isArray(values)) continue;
    for (const value of values) {
      if (typeof value !== "string" || !STANDARD_AI_MODALITIES.has(value)) {
        throw new Error(`${field} uses non-standard AI modality '${value}'; use only ${STANDARD_AI_MODALITY_LIST} in io.inputs and io.outputs`);
      }
    }
  }
}

async function checkBackendScript(root, program) {
  const command = program?.command;
  if (typeof command !== "string" || !SCRIPT_BACKEND.test(command)) return;
  const path = await checkBundleNode(root, command, "backend.command");
  const info = await lstat(path);
  const head = Buffer.alloc(2);
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const { bytesRead } = await file.read(head, 0, head.length, 0);
    if (bytesRead < 2 || head.toString("utf8") !== "#!") {
      throw new Error(`backend script '${command}' is missing a '#!' shebang (for example '#!/usr/bin/env bun') — rebuild with buildSurface({ backends: [...] }) or add '#!/usr/bin/env bun' on line 1`);
    }
  } finally {
    await file.close();
  }
  if (process.platform !== "win32" && (info.mode & 0o111) === 0) {
    throw new Error(`backend script '${command}' is not executable — run 'chmod +x ${command}' or rebuild with buildSurface({ backends: [...] })`);
  }
}
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IHDR_TAG = Buffer.from("IHDR");
const IDAT_TAG = Buffer.from("IDAT");
const IEND_TAG = Buffer.from("IEND");

function crc32(bytes, start, end) {
  let value = 0xffffffff;
  for (let index = start; index < end; index += 1) {
    value ^= bytes[index];
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
    }
  }
  return (~value) >>> 0;
}

function pngChunksIntact(bytes) {
  let offset = 8;
  let sawIdat = false;
  let first = true;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const dataEnd = offset + 8 + length;
    if (dataEnd + 4 > bytes.length) return false;
    const kind = bytes.subarray(offset + 4, offset + 8);
    if (first) {
      if (length !== 13 || !kind.equals(IHDR_TAG)) return false;
      first = false;
    }
    const stored = bytes.readUInt32BE(dataEnd);
    if (stored !== crc32(bytes, offset + 4, dataEnd)) return false;
    if (kind.equals(IDAT_TAG) && length > 0) sawIdat = true;
    if (kind.equals(IEND_TAG)) return sawIdat && length === 0 && dataEnd + 4 === bytes.length;
    offset = dataEnd + 4;
  }
  return false;
}

const UNSAFE_SVG_RE = /<\s*(?:script|foreignobject|iframe|object|embed)\b|\bon[a-z]+\s*=|javascript\s*:/i;

export async function checkIcon(root, value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("contributes.icon must be a bundle-relative PNG or SVG path, or left out");
  const rel = value.trim();
  const lower = rel.toLowerCase();
  const isPng = lower.endsWith(".png");
  const isSvg = lower.endsWith(".svg");
  if (!isPng && !isSvg) throw new Error(`contributes.icon '${rel}' must name a PNG (.png) or SVG (.svg) file, or be left out`);
  const path = await checkBundleNode(root, rel, "contributes.icon");
  const bytes = await readFile(path);
  if (!bytes.length) throw new Error(`contributes.icon '${rel}' is an empty file`);
  if (bytes.length > ICON_MAX_BYTES) throw new Error(`contributes.icon '${rel}' is ${bytes.length} bytes — an icon may be at most ${ICON_MAX_BYTES} bytes`);
  if (isSvg) {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
    if (!/^(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b/i.test(text) || !/<\/svg>\s*$/i.test(text)) {
      throw new Error(`contributes.icon '${rel}' is not a valid SVG document`);
    }
    if (UNSAFE_SVG_RE.test(text)) {
      throw new Error(`contributes.icon '${rel}' contains disallowed active SVG content`);
    }
    return { rel, format: "svg", bytes: bytes.length };
  }
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_HEADER)) throw new Error(`contributes.icon '${rel}' is not a PNG image — its first bytes are not a PNG header`);
  if (bytes.readUInt32BE(8) !== 13 || !bytes.subarray(12, 16).equals(IHDR_TAG)) throw new Error(`contributes.icon '${rel}' has no readable PNG header`);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || width > ICON_MAX_EDGE || height > ICON_MAX_EDGE) throw new Error(`contributes.icon '${rel}' is ${width}×${height} pixels — an icon may be at most ${ICON_MAX_EDGE}×${ICON_MAX_EDGE}`);
  if (!pngChunksIntact(bytes)) throw new Error(`contributes.icon '${rel}' is a damaged PNG — a chunk is truncated, its checksum does not match, or the image data is missing`);
  return { rel, format: "png", width, height, bytes: bytes.length };
}

export async function checkBundleNode(root, value, field, { allowDirectory = false } = {}) {
  checkBundlePath(value, field);
  const parts = value.split("/");
  let path = root;
  for (const [index, part] of parts.entries()) {
    path = resolve(path, part);
    const entry = await lstat(path);
    const leaf = index === parts.length - 1;
    if (entry.isSymbolicLink() ||
        (leaf ? !(entry.isFile() || (allowDirectory && entry.isDirectory())) : !entry.isDirectory())) {
      throw new Error(`${field} leaves the bundle or is not an allowed regular file or directory`);
    }
  }
  return path;
}

export async function readBundleText(root, name, limit) {
  const path = await checkBundleNode(root, name, name);
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const info = await file.stat();
    if (!info.isFile()) throw new Error(`${name} must be a regular file`);
    if (info.size > limit) throw new Error(`${name} exceeds its size limit`);
    const bytes = Buffer.alloc(limit + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > limit) throw new Error(`${name} exceeds its size limit`);
    return bytes.subarray(0, length).toString("utf8");
  } finally {
    await file.close();
  }
}

async function bundleJson(root, name) {
  const text = await readBundleText(root, name, 256 * 1024);
  try { return JSON.parse(text); }
  catch { throw new Error(`${name} is not valid JSON`); }
}

function collectHtmlAssets(html) {
  const refs = [];
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    refs.push(match[1] ?? match[2] ?? match[3] ?? "");
  }
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    if (!/\brel\s*=\s*(?:"[^"]*\bstylesheet\b[^"]*"|'[^']*\bstylesheet\b[^']*'|stylesheet\b)/i.test(tag)) continue;
    const href = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (href) refs.push(href[1] ?? href[2] ?? href[3] ?? "");
  }
  for (const match of html.matchAll(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    refs.push(match[1] ?? match[2] ?? match[3] ?? "");
  }
  return refs;
}

async function checkEntryAssets(root, entryRel) {
  const entryPath = resolve(root, entryRel);
  const entryDir = dirname(entryPath);
  const html = await readBundleText(root, entryRel, 2 * 1024 * 1024);
  for (const raw of collectHtmlAssets(html)) {
    const trimmed = raw.trim();
    if (!trimmed || /^(?:#|\/\/|https?:|data:|blob:|mailto:|\$\{|{{)/i.test(trimmed)) continue;
    const clean = trimmed.split(/[?#]/, 1)[0].trim();
    if (!clean) continue;
    if (clean.startsWith("/__ponpoko/")) {
      let decoded = clean.slice("/__ponpoko/".length);
      try { decoded = decodeURIComponent(decoded); } catch {
        throw new Error(`Entry asset has malformed encoding: ${trimmed}`);
      }
      const hostSegments = decoded.split(/[\\/]/).filter(Boolean);
      if (hostSegments.some((segment) => segment === "." || segment === "..")) {
        throw new Error(`Entry asset leaves the bundle: ${trimmed}`);
      }
      continue;
    }
    if (clean === "/") {
      throw new Error(`Entry asset must name a file inside the bundle: ${trimmed}`);
    }
    const targetPath = clean.startsWith("/")
      ? resolve(root, clean.replace(/^\/+/, ""))
      : resolve(entryDir, clean);
    const rel = relative(root, targetPath);
    if (rel === ".." || rel.startsWith(`..${sep}`)) {
      throw new Error(`Entry asset leaves the bundle: ${trimmed}`);
    }
    try { await checkBundleNode(root, rel.split(sep).join("/"), "Entry asset"); }
    catch (error) {
      if (error.code === "ENOENT") {
        const tsHint = /\.(?:ts|tsx)$/i.test(clean)
          ? " (buildSurface compiles TypeScript entries to .js and copies HTML verbatim — reference ./main.js instead of .ts)"
          : "";
        throw new Error(`Missing local asset referenced in ${entryRel}: ${trimmed}${tsHint}`);
      }
      throw error;
    }
  }
}

function validateManifestPages(manifest) {
  if (manifest.pages === undefined) return [];
  if (!Array.isArray(manifest.pages)) throw new Error("Invalid manifest pages: must be an array");
  if (manifest.pages.length === 0) return [];
  if (manifest.pages.length > MAX_MANIFEST_PAGES) {
    throw new Error(`Invalid manifest pages: at most ${MAX_MANIFEST_PAGES} pages are allowed`);
  }
  const pageKeys = ["id", "title", "entry", "summary", "status"];
  const seenIds = new Set();
  const readyPages = [];
  for (const [index, page] of manifest.pages.entries()) {
    if (!page || typeof page !== "object" || Array.isArray(page)) {
      throw new Error(`Invalid manifest pages[${index}]: must be an object`);
    }
    for (const key of Object.keys(page)) {
      if (!pageKeys.includes(key)) throw new Error(`Unknown manifest pages[${index}] field: ${key}`);
    }
    if (typeof page.id !== "string" || page.id.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(page.id)) {
      throw new Error(`Invalid manifest pages[${index}].id`);
    }
    if (seenIds.has(page.id)) throw new Error(`Duplicate manifest page id: ${page.id}`);
    seenIds.add(page.id);
    if (typeof page.title !== "string" || !page.title.trim() || [...page.title.trim()].length > 120) {
      throw new Error(`Invalid manifest pages[${index}].title`);
    }
    if (page.summary !== undefined && (typeof page.summary !== "string" || [...page.summary].length > MAX_PAGE_SUMMARY_LEN)) {
      throw new Error(`Invalid manifest pages[${index}].summary`);
    }
    const status = page.status === undefined ? "ready" : page.status;
    if (status !== "ready" && status !== "unbuilt") {
      throw new Error(`Invalid manifest pages[${index}].status '${page.status}': must be 'ready' or 'unbuilt'`);
    }
    if (status === "ready") {
      if (typeof page.entry !== "string" || !page.entry.trim() || !page.entry.toLowerCase().endsWith(".html")) {
        throw new Error(`Ready page '${page.id}' entry must name an HTML file`);
      }
      checkBundlePath(page.entry, `pages[${index}].entry`);
      readyPages.push({ index, id: page.id, entry: page.entry });
    } else if (page.entry !== undefined) {
      if (typeof page.entry !== "string") {
        throw new Error(`Invalid manifest pages[${index}].entry`);
      }
      if (page.entry.length > 0) {
        checkBundlePath(page.entry, `pages[${index}].entry`);
        if (!page.entry.toLowerCase().endsWith(".html")) {
          throw new Error(`Unbuilt page '${page.id}' entry must name an HTML file`);
        }
      }
    }
  }
  if (!readyPages.length) throw new Error("manifest.pages must contain at least one ready page");
  if (readyPages[0].entry.trim() !== manifest.entry.trim()) {
    throw new Error(`First ready page entry '${readyPages[0].entry}' must match manifest.entry '${manifest.entry}'`);
  }
  return readyPages;
}

export async function checkSurface(directory, { hostHello } = {}) {
  const root = await realpath(directory);
  const manifest = await bundleJson(root, "surface.json");
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("surface.json must contain an object");
  const keys = ["id", "name", "version", "entry", "description", "features", "contributes", "backend", "methods", "cli", "requires", "sandbox", "pages"];
  for (const key of Object.keys(manifest)) if (!keys.includes(key)) throw new Error(`Unknown manifest field: ${key}`);
  if (typeof manifest.id !== "string" || manifest.id.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.id) || manifest.id === "surfaces") throw new Error("Invalid or reserved surface id");
  for (const [key, max] of [["name", 64], ["version", 32]]) {
    if (typeof manifest[key] !== "string" || !manifest[key].trim() || [...manifest[key].trim()].length > max) throw new Error(`Invalid manifest ${key}`);
  }
  if (manifest.description !== undefined && (typeof manifest.description !== "string" || [...manifest.description].length > 240)) throw new Error("Invalid manifest description");
  if (manifest.features !== undefined) {
    if (!Array.isArray(manifest.features) || manifest.features.length > 32 || manifest.features.some(f => typeof f !== "string" || !f.trim() || [...f.trim()].length > 160)) {
      throw new Error("Invalid manifest features: must be an array of up to 32 concise strings (1..160 chars)");
    }
  }
  if (manifest.sandbox !== undefined && manifest.sandbox !== null) {
    const sandbox = manifest.sandbox;
    if (typeof sandbox !== "object" || Array.isArray(sandbox)) throw new Error("Invalid manifest sandbox");
    for (const key of Object.keys(sandbox)) if (!["network", "filesystem"].includes(key)) throw new Error(`Unknown sandbox field: ${key}`);
    if (sandbox.network !== undefined && sandbox.network !== null && sandbox.network !== "none" && sandbox.network !== "external") throw new Error(`sandbox.network '${sandbox.network}' must be 'none' or 'external'`);
    if (sandbox.filesystem !== undefined && sandbox.filesystem !== null && sandbox.filesystem !== "data_only" && sandbox.filesystem !== "user") throw new Error(`sandbox.filesystem '${sandbox.filesystem}' must be 'data_only' or 'user'`);
  }
  if (!Array.isArray(manifest.contributes) || manifest.contributes.length !== 1 || manifest.contributes[0].slot !== "nav") throw new Error("A surface must contribute exactly one nav entry");
  const entry = manifest.contributes[0];
  if (Object.keys(entry).some(key => !["slot", "title", "icon"].includes(key)) || typeof entry.title !== "string" || !entry.title.trim() || [...entry.title.trim()].length > 64) throw new Error("Invalid nav contribution");
  if (entry.icon !== undefined) {
    if (typeof entry.icon !== "string") throw new Error("contributes.icon must be a bundle-relative PNG path, or left out");
    if (entry.icon.trim()) await checkIcon(root, entry.icon);
  }
  const paths = [["entry", manifest.entry]];
  if (typeof manifest.entry !== "string" || !manifest.entry.trim().toLowerCase().endsWith(".html")) throw new Error("entry must name an HTML file");
  for (const field of ["backend", "cli"]) {
    const program = manifest[field];
    if (program !== undefined && program !== null) {
      if (typeof program !== "object" || Object.keys(program).some(key => !["command", "args"].includes(key)) || (program.args !== undefined && (!Array.isArray(program.args) || program.args.some(arg => typeof arg !== "string")))) throw new Error(`Invalid ${field}`);
      paths.push([field, program.command]);
    }
  }
  if (manifest.cli && !manifest.backend) throw new Error("A CLI requires a backend");
  const methods = manifest.methods === undefined ? [] : manifest.methods;
  if (!Array.isArray(methods) || methods.length > 64 || new Set(methods).size !== methods.length || methods.some(method => typeof method !== "string" || method.length > 64 || !/^[a-z0-9][a-z0-9_]*(?:\.[a-z0-9][a-z0-9_]*){1,3}$/.test(method))) throw new Error("Invalid backend methods");
  if (methods.length && !manifest.backend) throw new Error("Declared methods require a backend");
  const readyPages = validateManifestPages(manifest);
  for (const [field, value] of paths) await checkBundleNode(root, value, field);
  if (manifest.backend) await checkBackendScript(root, manifest.backend);
  await checkEntryAssets(root, manifest.entry);
  for (const page of readyPages) {
    await checkBundleNode(root, page.entry, `pages[${page.index}].entry`);
    if (page.entry !== manifest.entry) await checkEntryAssets(root, page.entry);
  }
  let samples = 0;
  if (manifest.requires !== undefined && manifest.requires !== null) {
    if (typeof manifest.requires !== "object" || Array.isArray(manifest.requires) || Object.keys(manifest.requires).some(key => key !== "ai")) throw new Error("Unknown requires contract");
    if (manifest.requires.ai !== undefined && manifest.requires.ai !== null) {
      if (manifest.requires.ai !== CONTRACT.version) throw new Error("ai_contract_mismatch: unsupported AI version");
      const schema = await bundleJson(root, "ai-contract.json");
      if (!isDeepStrictEqual(schema, SCHEMA)) throw new Error("ai_contract_mismatch: schema differs from this SDK");
      const requests = await bundleJson(root, "ai-requests.json");
      if (manifest.id !== "example-lantern" && Array.isArray(requests) && requests.some(r => r?.request_id === "example-lantern")) {
        throw new Error("ai-requests.json still contains template 'example-lantern' request_id; replace it with fixtures for your surface.");
      }
      if (!Array.isArray(requests) || !requests.length || requests.length > 64) throw new Error("Provide 1 to 64 representative AI requests");
      for (const [index, request] of requests.entries()) {
        validateSchema(SCHEMA, SCHEMA.$defs.InferenceRequest, request);
        try { checkStandardModalities(request?.io, `ai-requests.json[${index}].io`); }
        catch (error) { throw new Error(`${error.message} (use only ${STANDARD_AI_MODALITY_LIST})`); }
      }
      samples = requests.length;
    }
  }
  await checkSecrets(root);
  const compatibility = hostHello ? checkHost(hostHello, { ai: manifest.requires?.ai != null }) : null;
  return { status: "offline_contract_verified", surface_id: manifest.id, samples, sdk_ai_contract: CONTRACT, host: compatibility ?? "unmeasured", host_evidence: compatibility ? "captured_descriptor_only" : "unmeasured", paid_requests: 0, inference: "unmeasured", visual: "unmeasured" };
}

export async function runCheck(args, usage) {
  try {
    if (!args[0] || args.length !== (args[1] === "--host-hello" ? 3 : 1)) throw new Error(usage);
    console.log(JSON.stringify(await checkSurface(args[0], { hostHello: args[2] ? await json(args[2]) : undefined }), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

const invoked = process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null);
if (invoked && import.meta.url === pathToFileURL(invoked).href) {
  await runCheck(process.argv.slice(2), "Usage: node scripts/check-surface.mjs <bundle> [--host-hello <captured-json>]");
}
