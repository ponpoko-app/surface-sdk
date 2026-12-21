import { lstat, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

function fail(code, message, details = {}) {
  return Object.assign(new Error(message), details, { code });
}

function normalizeExtension(extension) {
  const value = String(extension ?? "").trim().toLowerCase();
  if (!value) return "";
  return value.startsWith(".") ? value : `.${value}`;
}

/**
 * Resolves the surface data directory from `PONPOKO_DATA_DIR` (or the given
 * fallback), creates it when missing and returns the absolute path.
 */
export async function getSurfaceDataDir(fallbackDir) {
  const configured = process.env.PONPOKO_DATA_DIR?.trim();
  const base = configured || (typeof fallbackDir === "string" ? fallbackDir.trim() : "");
  if (!base) throw fail("invalid_folder", "No surface data directory is configured.");
  const dir = resolve(base);
  await mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Reads a local folder into memory with bounded size and file counts.
 * Skips symlinks, `.git` and `node_modules`.
 */
export async function scanLocalFolder(dirPath, options = {}) {
  const {
    extensions,
    recursive = false,
    maxFiles = 200,
    maxFileBytes = 512 * 1024,
    maxTotalBytes = 8 * 1024 * 1024,
  } = options;
  if (typeof dirPath !== "string" || !dirPath.trim()) throw fail("invalid_folder", "A folder path is required.");
  const dir = resolve(dirPath);
  let info;
  try { info = await stat(dir); } catch { throw fail("invalid_folder", `The folder does not exist: ${dirPath}`); }
  if (!info.isDirectory()) throw fail("invalid_folder", `Not a folder: ${dirPath}`);

  const allowed = Array.isArray(extensions) && extensions.length
    ? new Set(extensions.map(normalizeExtension).filter(Boolean))
    : null;

  const files = [];
  let skipped = 0;
  let truncated = false;
  let total = 0;
  const queue = [dir];

  while (queue.length && !truncated) {
    const current = queue.shift();
    let entries;
    try { entries = await readdir(current, { withFileTypes: true }); } catch { skipped += 1; continue; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") { skipped += 1; continue; }
      if (entry.isSymbolicLink()) { skipped += 1; continue; }
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        if (recursive) queue.push(full);
        continue;
      }
      if (!entry.isFile()) { skipped += 1; continue; }
      const ext = extname(entry.name).toLowerCase();
      if (allowed && !allowed.has(ext)) { skipped += 1; continue; }
      if (files.length >= maxFiles) { truncated = true; break; }
      let stats;
      try { stats = await stat(full); } catch { skipped += 1; continue; }
      if (stats.size > maxFileBytes) { skipped += 1; continue; }
      if (total + stats.size > maxTotalBytes) { truncated = true; break; }
      let content;
      try { content = await readFile(full, "utf8"); } catch { skipped += 1; continue; }
      const actualBytes = Buffer.byteLength(content, "utf8");
      if (actualBytes > maxFileBytes) { skipped += 1; continue; }
      if (total + actualBytes > maxTotalBytes) { truncated = true; break; }
      total += actualBytes;
      files.push({
        name: entry.name,
        relativePath: relative(dir, full).split(sep).join("/"),
        path: full,
        ext,
        bytes: actualBytes,
        modifiedAt: stats.mtimeMs,
        content,
      });
    }
  }

  return { dir, files, skipped, truncated };
}

/**
 * Writes UTF-8 text into an existing directory through a temp file + rename so
 * a partial write never replaces a previous export.
 */
export async function safeWriteExport(dirPath, filename, content, options = {}) {
  const { overwrite = true } = options;
  if (typeof dirPath !== "string" || !dirPath.trim()) throw fail("invalid_folder", "A folder path is required.");
  const dir = resolve(dirPath);
  let info;
  try { info = await stat(dir); } catch { throw fail("invalid_folder", `The folder does not exist: ${dirPath}`); }
  if (!info.isDirectory()) throw fail("invalid_folder", `Not a folder: ${dirPath}`);

  if (typeof filename !== "string" || !filename.trim()) throw fail("invalid_filename", "A filename is required.");
  if (/[\/\\\u0000-\u001f\u007f]/.test(filename) || filename.includes("..")) {
    throw fail("invalid_filename", "The filename must be a plain name inside the folder.");
  }
  const target = join(dir, filename);
  const rel = relative(dir, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw fail("invalid_filename", "The filename must stay inside the folder.");
  }

  const data = typeof content === "string" ? content : String(content ?? "");
  if (!overwrite) {
    try {
      await writeFile(target, data, { encoding: "utf8", flag: "wx" });
    } catch (error) {
      if (error?.code === "EEXIST") throw fail("file_exists", `The file already exists: ${filename}`);
      throw error;
    }
    return { path: target, bytes: Buffer.byteLength(data, "utf8"), filename };
  }

  const temp = join(dir, `.pp-export-${randomUUID()}.tmp`);
  await writeFile(temp, data, "utf8");
  try {
    await rename(temp, target);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
  return { path: target, bytes: Buffer.byteLength(data, "utf8"), filename };
}

const TEXT_ATTACHMENT_EXTS = new Set([
  ".txt", ".md", ".csv", ".json", ".ts", ".tsx", ".js", ".mjs", ".cjs",
  ".py", ".rs", ".html", ".css", ".xml", ".yaml", ".yml", ".toml", ".log",
]);
const IMAGE_ATTACHMENT_MIMES = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
]);

/**
 * Reads a user-selected attachment file safely (refuses symlinks and oversized files)
 * and returns either `{ kind: "text", ... }` or `{ kind: "image", dataBase64, ... }`.
 */
export async function readAttachmentFile(filePath, options = {}) {
  const { maxBytes = 4 * 1024 * 1024 } = options;
  if (typeof filePath !== "string" || !filePath.trim()) {
    throw fail("invalid_input", "A file path is required.");
  }
  const full = resolve(filePath);
  let linkInfo;
  try {
    linkInfo = await lstat(full);
  } catch (err) {
    const code = err?.code === "EACCES" ? "permission_denied" : "not_found";
    throw fail(code, code === "permission_denied" ? `Permission denied: ${filePath}` : `File not found: ${filePath}`);
  }
  if (linkInfo.isSymbolicLink()) throw fail("invalid_input", "Symlink attachments are not allowed.");
  if (!linkInfo.isFile()) throw fail("invalid_input", `Not a regular file: ${filePath}`);
  if (linkInfo.size > maxBytes) throw fail("file_too_large", `Attachment exceeds ${maxBytes} bytes.`);

  const ext = extname(full).toLowerCase();
  const name = basename(full);
  const imageMime = IMAGE_ATTACHMENT_MIMES.get(ext);
  if (!TEXT_ATTACHMENT_EXTS.has(ext) && !imageMime) {
    throw fail("unsupported_attachment", `Unsupported attachment type: ${ext || "(none)"}`);
  }

  let buf;
  try {
    buf = await readFile(full);
  } catch (err) {
    const code = err?.code === "ENOENT" ? "not_found" : err?.code === "EACCES" ? "permission_denied" : "io_error";
    throw fail(code, err instanceof Error ? err.message : `Failed to read attachment: ${filePath}`);
  }
  if (buf.length > maxBytes) throw fail("file_too_large", `Attachment exceeds ${maxBytes} bytes.`);

  if (TEXT_ATTACHMENT_EXTS.has(ext)) {
    const text = buf.toString("utf8");
    return { kind: "text", name, path: full, ext, mime: "text/plain", bytes: buf.length, text };
  }
  return { kind: "image", name, path: full, ext, mime: imageMime, bytes: buf.length, dataBase64: buf.toString("base64") };
}
