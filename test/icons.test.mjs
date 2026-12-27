import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import * as Icons from "../ui/icons.mjs";

const sdkRoot = fileURLToPath(new URL("../", import.meta.url));
const iconsModuleUrl = pathToFileURL(join(sdkRoot, "ui/icons.mjs")).href;

test("Lucide icon pack exports full catalog with aliases and safe SVG rendering", () => {
  const iconKeys = Object.keys(Icons).filter((key) => key !== "renderIcon" && key !== "renderIconSvg");
  assert.ok(iconKeys.length >= 2500, `Expected full Lucide pack (>= 2500), got ${iconKeys.length}`);
  assert.equal(Icons.Close, Icons.X);
  assert.equal(Icons.Add, Icons.Plus);
  assert.equal(Icons.Remove, Icons.Trash2);
  assert.ok(typeof Icons.Delete === "string" && Icons.Delete.length > 0);
  assert.equal(Icons.Refresh, Icons.RefreshCw);
  assert.equal(Icons.More, Icons.Ellipsis);
  assert.ok(typeof Icons.Sidebar === "string" && Icons.Sidebar.length > 0);

  const svg = Icons.renderIconSvg(Icons.PanelLeft, { size: 18, strokeWidth: 1.5, className: "nav-ico" });
  assert.match(svg, /^<svg\b[^>]*width="18"[^>]*height="18"[^>]*stroke="currentColor"[^>]*stroke-width="1\.5"[^>]*class="pp-icon nav-ico"[^>]*aria-hidden="true">/);
  assert.ok(svg.includes("<rect"));
  assert.ok(svg.endsWith("</svg>"));

  const labeled = Icons.renderIconSvg(Icons.Plus, { label: 'Add "item"' });
  assert.ok(labeled.includes('role="img" aria-label="Add &quot;item&quot;"'));
  assert.equal(labeled.includes("aria-hidden"), false);
});

test("Bun.build tree-shakes @ponpoko-app/surface-sdk/icons to only imported icons", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ponpoko-icons-shake-"));
  try {
    const entry = join(dir, "entry.ts");
    const out = join(dir, "out.js");
    await writeFile(
      entry,
      `import { renderIconSvg, PanelLeft, Plus, Trash2 } from ${JSON.stringify(iconsModuleUrl)};\nconsole.log(renderIconSvg(PanelLeft), renderIconSvg(Plus), renderIconSvg(Trash2));\n`,
    );
    execFileSync("bun", ["build", entry, "--outfile", out, "--target=browser", "--minify"], {
      cwd: dir,
      stdio: "pipe",
    });
    const bundled = await readFile(out, "utf8");
    assert.ok(bundled.length < 4096, `Expected tree-shaken bundle < 4 KB, got ${bundled.length} bytes`);
    assert.equal(bundled.includes("Candlestick"), false, "unused icons must be tree-shaken out");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
