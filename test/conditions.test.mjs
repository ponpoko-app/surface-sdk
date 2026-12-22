import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const sdkRoot = fileURLToPath(new URL("../", import.meta.url));
const conditions = await readFile(join(sdkRoot, "ui/conditions.css"), "utf8");

test("conditions.css states the focus alias, the container root and both preference blocks", () => {
  assert.match(conditions, /--pp-focus:\s*var\(--pp-ring\)/);
  assert.match(conditions, /\.pp-app\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(conditions, /@container pp-app \(max-width: 56rem\)/);
  assert.match(conditions, /@container pp-app \(max-width: 40rem\)/);
  assert.match(conditions, /@media \(prefers-contrast: more\)/);
});

test("the forced-colors block paints only with system colours", () => {
  const start = conditions.indexOf("@media (forced-colors: active)");
  assert.ok(start >= 0, "forced-colors block exists");
  const forced = conditions.slice(start);
  assert.doesNotMatch(forced, /var\(--pp-/, "no palette variable inside forced-colors");
  for (const keyword of ["Highlight", "HighlightText", "CanvasText", "ButtonText", "GrayText"]) {
    assert.ok(forced.includes(keyword), `forced-colors names ${keyword}`);
  }
});

test("buildSurface stages the conditions rules into sdk-components.css", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ponpoko-conditions-"));
  try {
    await writeFile(
      join(directory, "surface.json"),
      JSON.stringify({
        id: "conditions-test",
        name: "Conditions Test",
        version: "1.0.0",
        entry: "index.html",
        contributes: [{ slot: "nav", title: "Conditions Test" }],
      }),
    );
    await writeFile(join(directory, "index.html"), "<!doctype html><title>conditions</title>");
    await writeFile(join(directory, "main.ts"), "export {};\n");
    const buildModuleUrl = pathToFileURL(join(sdkRoot, "build.mjs")).href;
    const script = `import { buildSurface } from ${JSON.stringify(buildModuleUrl)}; await buildSurface({ styles: ["tokens", "components"] });`;
    execFileSync("bun", ["-e", script], { cwd: directory, stdio: "pipe" });
    const staged = await readFile(join(directory, "dist/sdk-components.css"), "utf8");
    assert.match(staged, /--pp-focus: var\(--pp-ring\)/);
    assert.match(staged, /container-type: inline-size/);
    assert.match(staged, /@media \(prefers-contrast: more\)/);
    assert.match(staged, /@media \(forced-colors: active\)/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
