import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkSurface } from "../scripts/check-surface.mjs";

const sdkRoot = fileURLToPath(new URL("../", import.meta.url));
const buildModuleUrl = pathToFileURL(join(sdkRoot, "build.mjs")).href;
const isWindows = process.platform === "win32";

async function fixture(run) {
  const directory = await mkdtemp(join(tmpdir(), "ponpoko-shebang-"));
  try { await run(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

async function writeBundle(directory, { backendSource, mode = 0o755, command = "backend.js" }) {
  await writeFile(join(directory, "surface.json"), JSON.stringify({
    id: "shebang-test",
    name: "Shebang Test",
    version: "1.0.0",
    entry: "index.html",
    contributes: [{ slot: "nav", title: "Shebang Test" }],
    backend: { command },
  }));
  await writeFile(join(directory, "index.html"), "<!doctype html><title>shebang</title>");
  const target = join(directory, command);
  await writeFile(target, backendSource);
  await chmod(target, mode);
}

function runBunBuildSurface(directory, options) {
  const script = `import { buildSurface } from ${JSON.stringify(buildModuleUrl)}; await buildSurface(${JSON.stringify(options)});`;
  execFileSync("bun", ["-e", script], { cwd: directory, stdio: "pipe" });
}

test("buildSurface prepends a bun shebang and marks JS backends executable", async () => {
  await fixture(async directory => {
    await writeFile(join(directory, "surface.json"), JSON.stringify({
      id: "shebang-build",
      name: "Shebang Build",
      version: "1.0.0",
      entry: "index.html",
      contributes: [{ slot: "nav", title: "Shebang Build" }],
      backend: { command: "backend.js" },
    }));
    await writeFile(join(directory, "index.html"), "<!doctype html><title>build</title><script type=\"module\" src=\"main.js\"></script>");
    await writeFile(join(directory, "main.ts"), "export const ready = true;\n");
    await writeFile(join(directory, "backend.ts"), "console.log('backend');\n");
    runBunBuildSurface(directory, { backends: ["backend.ts"] });
    const output = join(directory, ".ponpoko-build", "backend.js");
    const text = await readFile(output, "utf8");
    assert.ok(text.startsWith("#!/usr/bin/env bun\n"), text.slice(0, 40));
    assert.equal(text.split("\n").filter(line => line.startsWith("#!")).length, 1);
    if (!isWindows) assert.notEqual((await stat(output)).mode & 0o111, 0, "backend must be executable");
  });
});

test("buildSurface keeps an existing shebang without duplicating it", async () => {
  await fixture(async directory => {
    await writeFile(join(directory, "surface.json"), JSON.stringify({
      id: "shebang-existing",
      name: "Shebang Existing",
      version: "1.0.0",
      entry: "index.html",
      contributes: [{ slot: "nav", title: "Shebang Existing" }],
      backend: { command: "backend.js" },
    }));
    await writeFile(join(directory, "index.html"), "<!doctype html><title>build</title><script type=\"module\" src=\"main.js\"></script>");
    await writeFile(join(directory, "main.ts"), "export const ready = true;\n");
    await writeFile(join(directory, "backend.ts"), "#!/usr/bin/env bun\nconsole.log('backend');\n");
    runBunBuildSurface(directory, { backends: ["backend.ts"] });
    const text = await readFile(join(directory, ".ponpoko-build", "backend.js"), "utf8");
    assert.equal(text.split("\n").filter(line => line.startsWith("#!")).length, 1);
    assert.ok(text.startsWith("#!/usr/bin/env bun\n"));
  });
});

test("checkSurface rejects a JS backend without a shebang", async () => {
  await fixture(async directory => {
    await writeBundle(directory, { backendSource: "console.log('no shebang');\n" });
    await assert.rejects(checkSurface(directory), /missing a '#!' shebang/);
  });
});

test("checkSurface rejects a JS backend without an execute bit on Unix", { skip: isWindows }, async () => {
  await fixture(async directory => {
    await writeBundle(directory, { backendSource: "#!/usr/bin/env bun\nconsole.log('ok');\n", mode: 0o644 });
    await assert.rejects(checkSurface(directory), /not executable/);
  });
});

test("checkSurface accepts a JS backend with a shebang and execute bit", async () => {
  await fixture(async directory => {
    await writeBundle(directory, { backendSource: "#!/usr/bin/env bun\nconsole.log('ok');\n" });
    const report = await checkSurface(directory);
    assert.equal(report.status, "offline_contract_verified");
  });
});

test("checkSurface rejects non-standard AI modalities in ai-requests.json", async () => {
  await fixture(async directory => {
    await writeFile(join(directory, "surface.json"), JSON.stringify({
      id: "modality-test",
      name: "Modality Test",
      version: "1.0.0",
      entry: "index.html",
      contributes: [{ slot: "nav", title: "Modality Test" }],
      requires: { ai: 1 },
    }));
    await writeFile(join(directory, "index.html"), "<!doctype html><title>ai</title>");
    const { SCHEMA, CONTRACT } = await import(resolve(sdkRoot, "host-ai.mjs"));
    await writeFile(join(directory, "ai-contract.json"), JSON.stringify(SCHEMA));
    const sample = {
      ...SCHEMA.examples[0].input,
      request_id: "domain-io",
      io: { inputs: ["text", "resume_markdown"], outputs: ["job_posting"] },
    };
    await writeFile(join(directory, "ai-requests.json"), JSON.stringify([sample]));
    assert.equal(CONTRACT.version, 1);
    await assert.rejects(checkSurface(directory), /resume_markdown/);
  });
});

test("buildSurface auto-copies per-page CSS files alongside multi-page entries", async () => {
  await fixture(async directory => {
    await mkdir(join(directory, "pages", "overview"), { recursive: true });
    await writeFile(join(directory, "surface.json"), JSON.stringify({
      id: "page-css-test",
      name: "Page CSS Test",
      version: "1.0.0",
      entry: "pages/overview/index.html",
      contributes: [{ slot: "nav", title: "Page CSS Test" }],
      pages: [{ id: "overview", title: "Overview", entry: "pages/overview/index.html", status: "ready" }],
    }));
    await writeFile(
      join(directory, "pages", "overview", "index.html"),
      '<!doctype html><link rel="stylesheet" href="./page.css"><script type="module" src="./main.js"></script>\n',
    );
    await writeFile(join(directory, "pages", "overview", "page.css"), ".ov-card { display: flex; }\n");
    await writeFile(join(directory, "pages", "overview", "main.ts"), "console.log('overview');\n");
    execFileSync("bun", ["-e", `import { buildSurface } from ${JSON.stringify(buildModuleUrl)}; await buildSurface({ pages: [{ id: "overview", html: "pages/overview/index.html", entry: "pages/overview/main.ts" }] });`], {
      cwd: directory,
      stdio: "pipe",
    });
    const copied = await readFile(join(directory, ".ponpoko-build", "pages", "overview", "page.css"), "utf8");
    assert.match(copied, /\.ov-card/);
  });
});
