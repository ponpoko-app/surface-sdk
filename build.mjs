import { constants } from "node:fs";
import { execFile } from "node:child_process";
import { access, chmod, copyFile, cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { checkBundleNode, checkBundlePath, checkSurface, readBundleText } from "./scripts/check-surface.mjs";

const execFileAsync = promisify(execFile);
const sdkRoot = fileURLToPath(new URL(".", import.meta.url));
const stylesheets = { tokens: "tokens.css", components: "components.css", blueprints: "blueprints.css" };
const BLUEPRINT_IMPORT = "@import './blueprints.css';";

async function typecheckIfConfigured() {
  const cwd = process.cwd();
  const hasTsconfig = await stat(join(cwd, "tsconfig.json")).then(info => info.isFile(), () => false);
  const tscName = process.platform === "win32" ? "tsc.cmd" : "tsc";
  const tscBin = join(cwd, "node_modules", ".bin", tscName);
  const hasTsc = await stat(tscBin).then(info => info.isFile(), () => false);
  if (!hasTsconfig || !hasTsc) return;
  try {
    await execFileAsync(tscBin, ["--noEmit"], { cwd, encoding: "utf8", shell: process.platform === "win32" });
  } catch (error) {
    const output = `${error.stdout ?? ""}\n${error.stderr ?? ""}`.trim();
    throw new Error(output ? `TypeScript check failed:\n${output}` : `TypeScript check failed: ${error.message}`);
  }
}

async function checkSourceMonoliths() {
  const cwd = process.cwd();
  const countLines = async (file) => {
    const text = await readBundleText(cwd, file, 2 * 1024 * 1024);
    const trimmed = text.replace(/\r?\n$/, "");
    return trimmed.length === 0 ? 0 : trimmed.split(/\r?\n/).length;
  };
  for (const entryCandidate of ["main.ts", "src/main.ts"]) {
    const info = await stat(join(cwd, entryCandidate)).catch(() => null);
    if (info?.isFile()) {
      const lines = await countLines(entryCandidate);
      if (lines > 600) {
        throw new Error(`${entryCandidate} has ${lines} lines (limit 600): keep ${entryCandidate} as thin bootstrap/wiring and split views/state/logic into src/ modules.`);
      }
    }
  }
  const cssInfo = await stat(join(cwd, "surface.css")).catch(() => null);
  if (cssInfo?.isFile()) {
    const lines = await countLines("surface.css");
    if (lines > 1200) {
      throw new Error(`surface.css has ${lines} lines (hard cap 1200): reuse the SDK .pp-* classes and --pp-* tokens instead of duplicating base CSS.`);
    }
  }
  const srcInfo = await stat(join(cwd, "src")).catch(() => null);
  if (srcInfo?.isDirectory()) {
    const walk = async (dir, relBase) => {
      for (const ent of await readdir(dir, { withFileTypes: true })) {
        const rel = `${relBase}/${ent.name}`;
        if (ent.isDirectory()) await walk(join(dir, ent.name), rel);
        else if (ent.isFile() && ent.name.endsWith(".ts") && !ent.name.endsWith(".test.ts") && rel !== "src/main.ts") {
          const lines = await countLines(rel);
          if (lines > 800) {
            throw new Error(`${rel} has ${lines} lines (limit 800): split cohesive helpers/views into smaller modules.`);
          }
        }
      }
    };
    await walk(join(cwd, "src"), "src");
  }
  const pagesInfo = await stat(join(cwd, "pages")).catch(() => null);
  if (pagesInfo?.isDirectory()) {
    for (const ent of await readdir(join(cwd, "pages"), { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const pageEntry = `pages/${ent.name}/main.ts`;
      const info = await stat(join(cwd, pageEntry)).catch(() => null);
      if (info?.isFile()) {
        const lines = await countLines(pageEntry);
        if (lines > 600) {
          throw new Error(`${pageEntry} has ${lines} lines (limit 600): keep ${pageEntry} as thin bootstrap/wiring and split views/state/logic into src/ modules.`);
        }
      }
    }
  }
}

function normalizeBuildPages(pages) {
  if (!Array.isArray(pages)) throw new Error("buildSurface pages option must be an array");
  const seenIds = new Set();
  const seenHtml = new Set();
  const seenOuts = new Set();
  return pages.map((page, index) => {
    if (!page || typeof page !== "object" || Array.isArray(page)) {
      throw new Error(`Invalid buildSurface pages[${index}]: must be an object`);
    }
    if (typeof page.id !== "string" || !page.id.trim()) {
      throw new Error(`Invalid buildSurface pages[${index}].id`);
    }
    if (seenIds.has(page.id)) throw new Error(`Duplicate buildSurface page id: ${page.id}`);
    seenIds.add(page.id);
    checkBundlePath(page.html, `pages[${index}].html`);
    if (!page.html.trim().toLowerCase().endsWith(".html")) {
      throw new Error(`buildSurface page '${page.id}' html must name an HTML file`);
    }
    if (seenHtml.has(page.html)) throw new Error(`Duplicate buildSurface page html: ${page.html}`);
    seenHtml.add(page.html);
    checkBundlePath(page.entry, `pages[${index}].entry`);
    let out;
    if (page.out !== undefined) {
      checkBundlePath(page.out, `pages[${index}].out`);
      out = page.out;
    } else {
      const htmlDir = posix.dirname(page.html);
      out = htmlDir === "." ? "main.js" : posix.join(htmlDir, "main.js");
    }
    if (seenOuts.has(out)) throw new Error(`Duplicate buildSurface page output path: ${out}`);
    seenOuts.add(out);
    return { id: page.id, html: page.html, entry: page.entry, out };
  });
}

export async function buildSurface({ entry = "main.ts", assets = [], backends = [], executables = {}, styles = ["tokens", "components"], pages = [] } = {}) {
  const buildPages = normalizeBuildPages(pages);
  await typecheckIfConfigured();
  await checkSourceMonoliths();
  const manifestText = await readBundleText(process.cwd(), "surface.json", 256 * 1024);
  const manifest = JSON.parse(manifestText);
  if (manifest.requires?.ai != null) assets = [...assets, "ai-contract.json", "ai-requests.json"];
  const declaredIcon = typeof manifest.contributes?.[0]?.icon === "string" ? manifest.contributes[0].icon.trim() : "";
  if (declaredIcon) assets = [...assets, declaredIcon];

  if (await access(".ponpoko-scaffold.json").then(() => true, () => false)) assets = [...assets, ".ponpoko-scaffold.json"];
  if (await lstat("surface.css").catch(error => { if (error.code !== "ENOENT") throw error; })) assets = [...assets, "surface.css"];
  const stage = await mkdtemp(".ponpoko-stage-");
  try {
    const stagedManifest = join(stage, "surface.json");
    await writeFile(stagedManifest, manifestText);
    const assetPaths = buildPages.length > 0
      ? new Set([...buildPages.map(page => page.html), ...assets])
      : new Set(["index.html", ...assets]);
    for (const path of assetPaths) {
      if (path === "surface.json") continue;
      if (path !== ".ponpoko-scaffold.json" && !/^[a-z0-9_-][a-z0-9_.-]*(?:\/[a-z0-9_-][a-z0-9_.-]*)*$/i.test(path)) throw new Error(`Invalid build asset path: ${path}`);
      const source = await checkBundleNode(process.cwd(), path, "Build asset", { allowDirectory: true });
      const destination = join(stage, ...path.split("/"));
      await mkdir(dirname(destination), { recursive: true });
      await cp(source, destination, { recursive: true, verbatimSymlinks: true });
    }
    for (const style of new Set(styles)) {
      if (!Object.hasOwn(stylesheets, style)) throw new Error(`Unknown SDK stylesheet: ${style}`);
      const file = stylesheets[style];
      if (style === "components") {
        const componentsCss = await readFile(join(sdkRoot, "ui", file), "utf8");
        const blueprintsCss = await readFile(join(sdkRoot, "ui", stylesheets.blueprints), "utf8");
        const conditionsCss = await readFile(join(sdkRoot, "ui", "conditions.css"), "utf8");
        const stripped = componentsCss.replace(`${BLUEPRINT_IMPORT}\n`, "").replace(BLUEPRINT_IMPORT, "").trimStart();
        await writeFile(join(stage, `sdk-${file}`), `${stripped.trimEnd()}\n\n${blueprintsCss.trimEnd()}\n\n${conditionsCss}`);
      } else {
        await cp(join(sdkRoot, "ui", file), join(stage, `sdk-${file}`));
      }
    }
    await cp(join(sdkRoot, "LICENSE"), join(stage, "ponpoko-sdk-license.txt"), { force: false, errorOnExist: true });
    if (buildPages.length > 0) {
      for (const page of buildPages) {
        await checkBundleNode(process.cwd(), page.entry, `Page '${page.id}' entry`);
        const outDirRel = posix.dirname(page.out);
        const outName = posix.basename(page.out);
        const targetDir = outDirRel === "." ? stage : join(stage, ...outDirRel.split("/"));
        await mkdir(targetDir, { recursive: true });
        await bundle([page.entry], targetDir, "browser", outName);
      }
    } else {
      await bundle([entry], stage, "browser", "main.js");
    }
    if (backends.length) {
      const outputs = await bundle(backends, stage, "bun", "[name].js");
      await ensureBunShebang(outputs, stage);
    }
    for (const [kind, source] of Object.entries(executables)) {
      if (kind !== "backend" && kind !== "cli") throw new Error(`Unknown executable: ${kind}`);
      if (source === undefined) continue;
      await stageExecutable(stage, manifest[kind], kind, source);
    }
    if (Object.values(executables).some(source => source !== undefined)) {
      await writeFile(stagedManifest, JSON.stringify(manifest, null, 2) + "\n");
    }
    await checkSurface(stage);
    await replaceBuild(stage);
  } finally {
    await rm(stage, { force: true, recursive: true });
  }
}

async function stageExecutable(stage, program, kind, source) {
  const command = program?.command;
  checkBundlePath(command, `${kind}.command`);
  if (!(await lstat(source)).isFile()) throw new Error(`The ${kind} executable must be a regular file`);
  const extension = extname(source).toLowerCase();
  if (extension === ".exe" && extname(command).toLowerCase() !== ".exe") program.command = command + ".exe";
  const parts = program.command.split("/");
  const name = parts.pop();
  let directory = stage;
  for (const part of parts) {
    directory = join(directory, part);
    await mkdir(directory).catch(error => { if (error.code !== "EEXIST") throw error; });
    if (!(await lstat(directory)).isDirectory()) throw new Error(`Invalid executable directory: ${kind}.command`);
  }
  const output = join(directory, name);
  await copyFile(source, output, constants.COPYFILE_EXCL);
  if (process.platform !== "win32") await chmod(output, 0o755);
}

async function replaceBuild(stage) {
  const backup = await mkdtemp(".ponpoko-previous-");
  const previous = join(backup, ".ponpoko-build");
  let restoreFailed = false;
  try {
    const hadDist = await rename(".ponpoko-build", previous).then(() => true, error => {
      if (error.code === "ENOENT") return false;
      throw error;
    });
    try { await rename(stage, ".ponpoko-build"); }
    catch (error) {
      if (hadDist) {
        try { await rename(previous, ".ponpoko-build"); }
        catch (restoreError) {
          restoreFailed = true;
          throw new AggregateError([error, restoreError], `Could not restore .ponpoko-build. The previous bundle is at ${previous}.`);
        }
      }
      throw error;
    }
  } finally {
    if (!restoreFailed) await rm(backup, { force: true, recursive: true });
  }
}

async function bundle(entrypoints, outdir, target, naming) {
  const result = await Bun.build({ entrypoints, outdir, target, naming });
  if (!result.success) {
    const details = result.logs.map(log => log?.message || String(log)).filter(Boolean).join("\n");
    throw new AggregateError(result.logs, details ? `Surface build failed:\n${details}` : "Surface build failed");
  }
  return result.outputs ?? [];
}

async function ensureBunShebang(outputs, stage) {
  const candidates = new Set();
  for (const output of outputs) {
    const path = typeof output === "string" ? output : output?.path;
    if (typeof path === "string" && path) candidates.add(path);
  }
  if (!candidates.size) {
    for (const entry of await readdir(stage)) {
      if (/\.(?:js|mjs)$/i.test(entry)) candidates.add(join(stage, entry));
    }
  }
  for (const outFile of candidates) {
    if (!/\.(?:js|mjs)$/i.test(outFile)) continue;
    const info = await lstat(outFile).catch(() => null);
    if (!info?.isFile()) continue;
    const text = await readFile(outFile, "utf8");
    if (!text.startsWith("#!")) await writeFile(outFile, `#!/usr/bin/env bun\n${text}`);
    if (process.platform !== "win32") await chmod(outFile, 0o755);
  }
}
