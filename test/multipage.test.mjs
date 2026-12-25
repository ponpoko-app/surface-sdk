import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createSurfaceClient, HostError } from "../surface.mjs";
import { CONTRACT } from "../host-ai.mjs";
import { checkSurface } from "../scripts/check-surface.mjs";

const sdkRoot = fileURLToPath(new URL("../", import.meta.url));
const buildModuleUrl = pathToFileURL(join(sdkRoot, "build.mjs")).href;
const channel = "ponpoko.surface.v1";
const view = "active";
const hello = { control: "ponpoko.host.hello", protocol: 1, contracts: { ai: CONTRACT } };

async function fixture(run) {
  const directory = await mkdtemp(join(tmpdir(), "ponpoko-multipage-"));
  try { await run(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

const bunBin = process.platform === "win32" ? "bun.exe" : "bun";

function runBunBuildSurface(directory, options) {
  const script = `import { buildSurface } from ${JSON.stringify(buildModuleUrl)}; await buildSurface(${JSON.stringify(options)});`;
  execFileSync(bunBin, ["-e", script], { cwd: directory, stdio: "pipe", timeout: 30_000 });
}

function setupClient(handler = () => {}) {
  let receive;
  const requests = [];
  function deliver(message) { receive?.({ channel, view, ...message }); }
  const client = createSurfaceClient({
    view,
    timeoutMs: 1000,
    transport: {
      subscribe(listener) { receive = listener; return () => { receive = undefined; }; },
      post(message) {
        if (message.control === "ponpoko.surface.ready") { deliver(hello); return; }
        requests.push(message);
        handler(message, result => deliver({ request_id: message.request_id, ok: true, result }));
      },
    },
  });
  return { client, deliver, requests };
}

async function writeValidMultiPageBundle(directory) {
  await mkdir(join(directory, "pages", "research"), { recursive: true });
  await mkdir(join(directory, "pages", "compare"), { recursive: true });
  await writeFile(join(directory, "pages", "research", "index.html"), '<!doctype html><title>Research</title><script type="module" src="./main.js"></script>\n');
  await writeFile(join(directory, "pages", "research", "main.js"), 'console.log("research");\n');
  await writeFile(join(directory, "pages", "compare", "index.html"), '<!doctype html><title>Compare</title><script type="module" src="./main.js"></script>\n');
  await writeFile(join(directory, "pages", "compare", "main.js"), 'console.log("compare");\n');
  const manifest = {
    id: "deal-workspace",
    name: "Deal Workspace",
    version: "1.0.0",
    entry: "pages/research/index.html",
    contributes: [{ slot: "nav", title: "Deal Workspace" }],
    pages: [
      { id: "research", title: "Research", entry: "pages/research/index.html", summary: "Gather sources", status: "ready" },
      { id: "compare", title: "Compare", entry: "pages/compare/index.html" },
      { id: "memo-draft", title: "Memo Draft", status: "unbuilt", summary: "Planned page" },
      { id: "archive", title: "Archive", entry: "", status: "unbuilt" },
    ],
  };
  await writeFile(join(directory, "surface.json"), JSON.stringify(manifest, null, 2));
  return manifest;
}

test("checkSurface accepts valid multi-page surface.json with ready and unbuilt pages", async () => {
  await fixture(async directory => {
    await writeValidMultiPageBundle(directory);
    const report = await checkSurface(directory);
    assert.equal(report.status, "offline_contract_verified");
    assert.equal(report.surface_id, "deal-workspace");
  });
});

test("checkSurface rejects invalid page ids, unknown fields, duplicate ids, and all-unbuilt pages", async () => {
  await fixture(async directory => {
    const manifest = await writeValidMultiPageBundle(directory);
    const writeManifest = pages => writeFile(join(directory, "surface.json"), JSON.stringify({ ...manifest, pages }));

    await writeManifest("not-an-array");
    await assert.rejects(checkSurface(directory), /must be an array/);

    await writeManifest([{ id: "Bad_ID", title: "Bad", entry: "pages/research/index.html" }]);
    await assert.rejects(checkSurface(directory), /pages\[0\]\.id/);

    await writeManifest([{ id: "a".repeat(65), title: "Long", entry: "pages/research/index.html" }]);
    await assert.rejects(checkSurface(directory), /pages\[0\]\.id/);

    await writeManifest([
      { id: "research", title: "Research", entry: "pages/research/index.html" },
      { id: "research", title: "Duplicate", entry: "pages/compare/index.html" },
    ]);
    await assert.rejects(checkSurface(directory), /Duplicate manifest page id: research/);

    await writeManifest([{ id: "research", title: "Research", entry: "pages/research/index.html", extra: true }]);
    await assert.rejects(checkSurface(directory), /Unknown manifest pages\[0\] field: extra/);

    await writeManifest([{ id: "research", title: "   ", entry: "pages/research/index.html" }]);
    await assert.rejects(checkSurface(directory), /pages\[0\]\.title/);

    await writeManifest([{ id: "research", title: "x".repeat(121), entry: "pages/research/index.html" }]);
    await assert.rejects(checkSurface(directory), /pages\[0\]\.title/);

    await writeManifest([{ id: "research", title: "Research", entry: "pages/research/index.html", status: "draft" }]);
    await assert.rejects(checkSurface(directory), /must be 'ready' or 'unbuilt'/);

    await writeManifest([{ id: "planned", title: "Planned", status: "unbuilt" }]);
    await assert.rejects(checkSurface(directory), /at least one ready page/);
  });
});

test("checkSurface rejects mismatched first ready entry, missing ready HTML, and missing secondary page assets", async () => {
  await fixture(async directory => {
    const manifest = await writeValidMultiPageBundle(directory);

    await writeFile(join(directory, "surface.json"), JSON.stringify({
      ...manifest,
      pages: [
        { id: "planned-first", title: "Planned First", status: "unbuilt" },
        { id: "compare", title: "Compare", entry: "pages/compare/index.html", status: "ready" },
      ],
    }));
    await assert.rejects(checkSurface(directory), /First ready page entry/);

    await writeFile(join(directory, "surface.json"), JSON.stringify({
      ...manifest,
      pages: [
        { id: "research", title: "Research", entry: "pages/research/index.html", status: "ready" },
        { id: "missing", title: "Missing", entry: "pages/missing/index.html", status: "ready" },
      ],
    }));
    await assert.rejects(checkSurface(directory), /ENOENT|Missing|pages\/missing/);

    await writeFile(join(directory, "surface.json"), JSON.stringify(manifest));
    await writeFile(join(directory, "pages", "compare", "index.html"), '<!doctype html><script type="module" src="./absent.js"></script>');
    await assert.rejects(checkSurface(directory), /absent\.js/);
  });
});

test("buildSurface({ pages }) builds isolated per-page bundles without root index.html and passes checkSurface", async () => {
  await fixture(async directory => {
    await mkdir(join(directory, "src"), { recursive: true });
    await mkdir(join(directory, "pages", "research"), { recursive: true });
    await mkdir(join(directory, "pages", "compare"), { recursive: true });

    await writeFile(join(directory, "surface.json"), JSON.stringify({
      id: "multi-build-surface",
      name: "Multi Build",
      version: "1.0.0",
      entry: "pages/research/index.html",
      contributes: [{ slot: "nav", title: "Multi Build" }],
      pages: [
        { id: "research", title: "Research", entry: "pages/research/index.html", status: "ready" },
        { id: "compare", title: "Compare", entry: "pages/compare/index.html", status: "ready" },
        { id: "report", title: "Report", status: "unbuilt" },
      ],
    }, null, 2));

    await writeFile(join(directory, "src", "shared.ts"), 'export function formatTag(label: string) { return `[tag:${label}]`; }\n');
    await writeFile(join(directory, "pages", "research", "index.html"), '<!doctype html><link rel="stylesheet" href="../../sdk-tokens.css"><script type="module" src="./main.js"></script>\n');
    await writeFile(join(directory, "pages", "research", "main.ts"), 'import { formatTag } from "../../src/shared.ts";\nconsole.log("RESEARCH_ONLY_MARKER", formatTag("research"));\n');
    await writeFile(join(directory, "pages", "compare", "index.html"), '<!doctype html><link rel="stylesheet" href="../../sdk-tokens.css"><script type="module" src="./bundle.js"></script>\n');
    await writeFile(join(directory, "pages", "compare", "main.ts"), 'import { formatTag } from "../../src/shared.ts";\nconsole.log("COMPARE_ONLY_MARKER", formatTag("compare"));\n');

    runBunBuildSurface(directory, {
      styles: ["tokens"],
      pages: [
        { id: "research", html: "pages/research/index.html", entry: "pages/research/main.ts" },
        { id: "compare", html: "pages/compare/index.html", entry: "pages/compare/main.ts", out: "pages/compare/bundle.js" },
      ],
    });

    const researchJs = await readFile(join(directory, ".ponpoko-build", "pages", "research", "main.js"), "utf8");
    const compareJs = await readFile(join(directory, ".ponpoko-build", "pages", "compare", "bundle.js"), "utf8");
    assert.match(researchJs, /RESEARCH_ONLY_MARKER/);
    assert.doesNotMatch(researchJs, /COMPARE_ONLY_MARKER/);
    assert.match(compareJs, /COMPARE_ONLY_MARKER/);
    assert.doesNotMatch(compareJs, /RESEARCH_ONLY_MARKER/);

    const report = await checkSurface(join(directory, ".ponpoko-build"));
    assert.equal(report.status, "offline_contract_verified");
    assert.equal(report.surface_id, "multi-build-surface");

    const oversized = `${"export const line = 1;\n".repeat(601)}`;
    await writeFile(join(directory, "pages", "research", "main.ts"), oversized);
    assert.throws(() => runBunBuildSurface(directory, {
      styles: ["tokens"],
      pages: [
        { id: "research", html: "pages/research/index.html", entry: "pages/research/main.ts" },
        { id: "compare", html: "pages/compare/index.html", entry: "pages/compare/main.ts", out: "pages/compare/bundle.js" },
      ],
    }), /pages\/research\/main\.ts has 601 lines \(limit 600\)/);
  });
});

test("createSurfaceClient pages.getContext, setContext, and navigate dispatch host.surface operations", async () => {
  let storedContext = { topic: "energy" };
  const { client, requests } = setupClient((request, send) => {
    if (request.operation === "page.context.get") {
      send({ context: storedContext, pageId: "research", params: { filter: "recent" } });
    } else if (request.operation === "page.context.set") {
      storedContext = request.payload.replace ? { ...request.payload.patch } : { ...storedContext, ...request.payload.patch };
      send(storedContext);
    } else if (request.operation === "page.navigate") {
      send({ ok: true, pageId: request.payload.pageId });
    }
  });
  try {
    const initial = await client.pages.getContext();
    assert.deepEqual(initial, { context: { topic: "energy" }, pageId: "research", params: { filter: "recent" } });
    assert.equal(requests[0].namespace, "host.surface");
    assert.equal(requests[0].operation, "page.context.get");

    const merged = await client.pages.setContext({ region: "apac" });
    assert.deepEqual(merged, { topic: "energy", region: "apac" });
    assert.equal(requests[1].operation, "page.context.set");
    assert.deepEqual(requests[1].payload, { patch: { region: "apac" } });

    const replaced = await client.pages.setContext({ solo: true }, { replace: true });
    assert.deepEqual(replaced, { solo: true });
    assert.deepEqual(requests[2].payload, { patch: { solo: true }, replace: true });

    const nav = await client.pages.navigate("compare", { ids: ["a", "b"] });
    assert.deepEqual(nav, { ok: true, pageId: "compare" });
    assert.equal(requests[3].namespace, "host.surface");
    assert.equal(requests[3].operation, "page.navigate");
    assert.deepEqual(requests[3].payload, { pageId: "compare", params: { ids: ["a", "b"] } });

    const navNoParams = await client.pages.navigate("research");
    assert.deepEqual(navNoParams, { ok: true, pageId: "research" });
    assert.deepEqual(requests[4].payload, { pageId: "research" });

    await assert.rejects(client.pages.setContext(null), error => error instanceof HostError && error.code === "invalid_input");
    await assert.rejects(client.pages.navigate("  "), error => error instanceof HostError && error.code === "invalid_input");
    await assert.rejects(client.pages.navigate("compare", "bad"), error => error instanceof HostError && error.code === "invalid_input");
  } finally {
    client.dispose();
  }
});

test("createSurfaceClient pages.onContextChange and pages.onHandoff listen on ponpoko.surface.v1 and detach cleanly", async () => {
  const { client, deliver } = setupClient();
  try {
    await client.ready();
    const contexts = [];
    const handoffs = [];
    const offContext = client.pages.onContextChange(context => contexts.push(context));
    const offHandoff = client.pages.onHandoff(handoff => handoffs.push(handoff));

    deliver({ view: "wrong", control: "ponpoko.host.context", context: { ignore: true } });
    deliver({ control: "ponpoko.host.context", context: "invalid" });
    deliver({ control: "ponpoko.host.context", context: { dealId: "d-1", stage: "review" } });

    deliver({ view: "wrong", control: "ponpoko.host.handoff", pageId: "compare", params: { ignore: true } });
    deliver({ control: "ponpoko.host.handoff", pageId: "compare", params: { dealId: "d-1" } });
    deliver({ control: "ponpoko.host.handoff", pageId: "research" });

    offContext();
    offHandoff();

    deliver({ control: "ponpoko.host.context", context: { dealId: "d-2" } });
    deliver({ control: "ponpoko.host.handoff", pageId: "archive", params: {} });

    assert.deepEqual(contexts, [{ dealId: "d-1", stage: "review" }]);
    assert.deepEqual(handoffs, [
      { pageId: "compare", params: { dealId: "d-1" } },
      { pageId: "research", params: {} },
    ]);
  } finally {
    client.dispose();
  }
});

test("createSurfaceClient pages.onHandoff reads Host snake_case page_id and replays buffered handoff to late subscribers", async () => {
  const { client, deliver } = setupClient();
  try {
    await client.ready();
    // Host sends snake_case page_id immediately after READY_CONTROL, before surface calls onHandoff()
    deliver({ control: "ponpoko.host.handoff", page_id: "compare", params: { dealId: "d-99", tab: "pricing" } });

    const late = [];
    const offLate = client.pages.onHandoff(handoff => late.push(handoff));
    assert.deepEqual(late, [{ pageId: "compare", params: { dealId: "d-99", tab: "pricing" } }]);

    // Subsequent nested snake_case handoff also reaches active subscribers and updates buffer
    deliver({ control: "ponpoko.host.handoff", handoff: { page_id: "research", params: { q: "solar" } } });
    assert.deepEqual(late, [
      { pageId: "compare", params: { dealId: "d-99", tab: "pricing" } },
      { pageId: "research", params: { q: "solar" } },
    ]);

    const secondLate = [];
    const offSecond = client.pages.onHandoff(handoff => secondLate.push(handoff));
    assert.deepEqual(secondLate, [{ pageId: "research", params: { q: "solar" } }]);

    offLate();
    offSecond();
  } finally {
    client.dispose();
  }
});

test("checkSurface enforces page count/summary limits, unbuilt entry rules, leading whitespace, and root-relative/host assets", async () => {
  await fixture(async directory => {
    const manifest = await writeValidMultiPageBundle(directory);
    await writeFile(join(directory, "sdk-tokens.css"), ":root { --ok: 1; }\n");

    // Root-relative bundle asset (/sdk-tokens.css) and Host-served /__ponpoko/ asset inside a nested page
    await writeFile(
      join(directory, "pages", "research", "index.html"),
      '<!doctype html><link rel="stylesheet" href="/sdk-tokens.css"><img src="/__ponpoko/ponpoko-loading.svg"><script type="module" src="./main.js"></script>\n',
    );
    const okReport = await checkSurface(directory);
    assert.equal(okReport.status, "offline_contract_verified");

    // Missing root-relative asset still fails cleanly
    await writeFile(
      join(directory, "pages", "research", "index.html"),
      '<!doctype html><link rel="stylesheet" href="/missing-root.css"><script type="module" src="./main.js"></script>\n',
    );
    await assert.rejects(checkSurface(directory), /missing-root\.css/);

    // Restore valid research HTML
    await writeFile(
      join(directory, "pages", "research", "index.html"),
      '<!doctype html><link rel="stylesheet" href="/sdk-tokens.css"><script type="module" src="./main.js"></script>\n',
    );

    const writeManifest = pages => writeFile(join(directory, "surface.json"), JSON.stringify({ ...manifest, pages }));

    // Too many pages (> 32)
    const tooMany = Array.from({ length: 33 }, (_, i) =>
      i === 0
        ? { id: "research", title: "Research", entry: "pages/research/index.html", status: "ready" }
        : { id: `page-${i}`, title: `Page ${i}`, status: "unbuilt" },
    );
    await writeManifest(tooMany);
    await assert.rejects(checkSurface(directory), /at most 32 pages/);

    // Summary > 240 chars
    await writeManifest([
      { id: "research", title: "Research", entry: "pages/research/index.html", summary: "s".repeat(241), status: "ready" },
    ]);
    await assert.rejects(checkSurface(directory), /pages\[0\]\.summary/);

    // Unbuilt page with non-HTML entry
    await writeManifest([
      { id: "research", title: "Research", entry: "pages/research/index.html", status: "ready" },
      { id: "memo", title: "Memo", entry: "pages/memo/script.js", status: "unbuilt" },
    ]);
    await assert.rejects(checkSurface(directory), /must name an HTML file/);

    // Unbuilt page with traversal/invalid bundle path
    await writeManifest([
      { id: "research", title: "Research", entry: "pages/research/index.html", status: "ready" },
      { id: "memo", title: "Memo", entry: "../escape.html", status: "unbuilt" },
    ]);
    await assert.rejects(checkSurface(directory), /Invalid relative path/);

    // Leading whitespace in entry path
    await writeManifest([
      { id: "research", title: "Research", entry: " pages/research/index.html", status: "ready" },
    ]);
    await assert.rejects(checkSurface(directory), /Invalid relative path/);

    // Traversal under /__ponpoko/ host prefix must be rejected
    await writeManifest(manifest.pages);
    await writeFile(join(directory, "pages", "research", "index.html"), '<!doctype html><img src="/__ponpoko/../secret.png">\n');
    await assert.rejects(checkSurface(directory), /leaves the bundle/);
  });
});

test("createSurfaceClient rejects unknown namespaces with HostError('unknown_operation') and handles null context clears", async () => {
  const { client, deliver } = setupClient();
  try {
    await client.ready();
    await assert.rejects(
      client.call("host.bogus", "page.context.get"),
      error => error instanceof HostError && error.code === "unknown_operation",
    );
    const seen = [];
    client.pages.onContextChange(ctx => seen.push(ctx));
    deliver({ control: "ponpoko.host.context", context: null });
    assert.deepEqual(seen, [{}]);
  } finally {
    client.dispose();
  }
});
