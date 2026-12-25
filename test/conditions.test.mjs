import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const sdkRoot = fileURLToPath(new URL("../", import.meta.url));
const conditions = await readFile(join(sdkRoot, "ui/conditions.css"), "utf8");
const bunBin = process.platform === "win32" ? "bun.exe" : "bun";

function extractAtRuleBlock(css, headerPattern) {
  const match = css.match(headerPattern);
  if (!match || match.index === undefined) return null;
  const start = match.index;
  const open = css.indexOf("{", start);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(start, i + 1);
    }
  }
  return css.slice(start);
}

test("conditions.css states the focus alias, the container root and both preference blocks", () => {
  assert.match(conditions, /--pp-focus:\s*var\(--pp-ring\)/);
  assert.match(conditions, /\.pp-app\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(conditions, /@container\s+pp-app\s*\(max-width:\s*56rem\)/);
  assert.match(conditions, /@container\s+pp-app\s*\(max-width:\s*40rem\)/);
  assert.match(conditions, /@media\s*\(prefers-contrast:\s*more\)/);
});

test("the forced-colors block paints only with system colours", () => {
  const forced = extractAtRuleBlock(conditions, /@media\s*\(\s*forced-colors\s*:\s*active\s*\)/);
  assert.ok(forced, "forced-colors block exists");
  assert.doesNotMatch(forced, /var\(--pp-/, "no palette variable inside forced-colors");
  for (const keyword of ["Highlight", "HighlightText", "CanvasText", "ButtonText", "FieldText", "GrayText"]) {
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
    execFileSync(bunBin, ["-e", script], { cwd: directory, stdio: "pipe", timeout: 30_000 });
    const staged = await readFile(join(directory, ".ponpoko-build/sdk-components.css"), "utf8");
    assert.match(staged, /--pp-focus:\s*var\(--pp-ring\)/);
    assert.match(staged, /container-type:\s*inline-size/);
    assert.match(staged, /@media\s*\(prefers-contrast:\s*more\)/);
    assert.match(staged, /@media\s*\(forced-colors:\s*active\)/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
