import test from "node:test";
import assert from "node:assert/strict";
import { Readable, Writable } from "node:stream";
import { createBackendServer } from "../backend-server.mjs";
import { inspectAiCapability, runBackendAi } from "../backend-ai.mjs";
import { createJobRunner } from "../backend-jobs.mjs";
import { createBackendServer as serverFromIndex, runBackendAi as aiFromIndex, inspectAiCapability as inspectFromIndex, createJobRunner as jobsFromIndex, runHostAi as runHostAiFromIndex, parseAiJson as parseAiJsonFromIndex, scanLocalFolder as scanFromIndex, safeWriteExport as writeExportFromIndex, getSurfaceDataDir as dataDirFromIndex } from "../backend.mjs";
import { extractAiText, parseAiJson, runHostAi } from "../ai-helpers.mjs";
import { getSurfaceDataDir, safeWriteExport, scanLocalFolder } from "../backend-fs.mjs";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

function harness(handlers, lines) {
  const messages = [];
  const output = new Writable({
    write(chunk, _encoding, callback) {
      for (const line of String(chunk).split("\n")) if (line.trim()) messages.push(JSON.parse(line));
      callback();
    },
  });
  const input = Readable.from(lines.map(line => `${line}\n`));
  const server = createBackendServer(handlers, { input, output });
  return { server, messages };
}

const rpc = (id, method, params) => JSON.stringify({ jsonrpc: "2.0", id, method, params });

test("backend index re-exports the backend surface", () => {
  assert.equal(serverFromIndex, createBackendServer);
  assert.equal(aiFromIndex, runBackendAi);
  assert.equal(inspectFromIndex, inspectAiCapability);
  assert.equal(jobsFromIndex, createJobRunner);
});

test("createBackendServer answers requests with JSON-RPC results", async () => {
  const seen = [];
  const { server, messages } = harness({
    echo: (params, ctx) => { seen.push({ params, id: ctx.id, method: ctx.method, aborted: ctx.signal.aborted }); return { echoed: params.value }; },
  }, [rpc(1, "echo", { value: "hi" })]);
  await server.done;
  assert.deepEqual(messages, [{ jsonrpc: "2.0", id: 1, result: { echoed: "hi" } }]);
  assert.deepEqual(seen, [{ params: { value: "hi" }, id: 1, method: "echo", aborted: false }]);
});

test("createBackendServer reports unknown methods and parse errors", async () => {
  const { server, messages } = harness({}, [rpc(7, "missing"), "{not json"]);
  await server.done;
  assert.equal(messages.length, 2);
  assert.equal(messages[0].id, 7);
  assert.equal(messages[0].error.code, -32601);
  assert.equal(messages[1].id, null);
  assert.equal(messages[1].error.code, -32700);
});

test("createBackendServer turns handler failures into error responses", async () => {
  const { server, messages } = harness({
    boom: () => { throw Object.assign(new Error("nope"), { code: "invalid_input" }); },
  }, [rpc(2, "boom")]);
  await server.done;
  assert.equal(messages[0].id, 2);
  assert.equal(messages[0].error.code, -32603);
  assert.equal(messages[0].error.message, "nope");
  assert.deepEqual(messages[0].error.data, { code: "invalid_input" });
});

test("createBackendServer aborts inflight work on $/cancelRequest", async () => {
  let aborted = false;
  const { server, messages } = harness({
    slow: (_params, ctx) => new Promise((_resolve, reject) => {
      ctx.signal.addEventListener("abort", () => { aborted = true; reject(ctx.signal.reason); }, { once: true });
    }),
  }, [rpc(3, "slow"), JSON.stringify({ jsonrpc: "2.0", method: "$/cancelRequest", params: { id: 3 } })]);
  await server.done;
  assert.equal(aborted, true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, 3);
  assert.equal(messages[0].error.code, -32800);
});

test("createBackendServer notifies without answering notifications", async () => {
  const calls = [];
  const { server, messages } = harness({ ping: params => { calls.push(params); } }, [JSON.stringify({ jsonrpc: "2.0", method: "ping", params: { n: 1 } })]);
  await server.done;
  assert.deepEqual(calls, [{ n: 1 }]);
  assert.deepEqual(messages, []);
});

test("createBackendServer.notify writes server initiated notifications", async () => {
  const { server, messages } = harness({}, []);
  await server.notify("job.update", { id: "a", status: "running" });
  await server.notify("ready");
  await server.done;
  assert.deepEqual(messages, [
    { jsonrpc: "2.0", method: "job.update", params: { id: "a", status: "running" } },
    { jsonrpc: "2.0", method: "ready" },
  ]);
  assert.throws(() => server.notify(""), TypeError);
});

test("createBackendServer drains pending work when input closes", async () => {
  const { server, messages } = harness({
    later: async () => { await new Promise(resolve => setTimeout(resolve, 20)); return "done"; },
  }, [rpc(4, "later")]);
  await server.done;
  assert.deepEqual(messages, [{ jsonrpc: "2.0", id: 4, result: "done" }]);
  assert.equal(server.closed, true);
  assert.equal(server.inflight, 0);
});

test("createBackendServer.close aborts inflight work and settles", async () => {
  let aborted = false;
  const { server } = harness({
    slow: (_params, ctx) => new Promise((_resolve, reject) => {
      ctx.signal.addEventListener("abort", () => { aborted = true; reject(ctx.signal.reason); }, { once: true });
    }),
  }, [rpc(5, "slow")]);
  await new Promise(resolve => setTimeout(resolve, 10));
  await server.close();
  assert.equal(aborted, true);
  assert.equal(server.closed, true);
});

const slots = {
  local: [{ provider_id: "local-1", model: "m", updated_at: 1, io: { inputs: ["text"], outputs: ["text"] } }],
  cloud: [
    { slot_id: "c1", alias_id: "a", pinned_alias_revision: null, enabled: true, position: 0, status: "active", reason: null, action: null, io: { inputs: ["image", "text"], outputs: ["text"] } },
    { slot_id: "c2", alias_id: "b", pinned_alias_revision: null, enabled: false, position: 1, status: "active", reason: null, action: null, io: { inputs: ["image"], outputs: ["text"] } },
    { slot_id: "c3", alias_id: "c", pinned_alias_revision: null, enabled: true, position: 2, status: "disabled", reason: null, action: null, io: { inputs: ["image"], outputs: ["text"] } },
  ],
  managed_by: null,
};

test("inspectAiCapability merges local and active cloud slots", async () => {
  const capability = await inspectAiCapability({ slots: async () => slots });
  assert.equal(capability.text, true);
  assert.equal(capability.vision, true);
  assert.deepEqual(capability.local, { text: true, vision: false });
  assert.deepEqual(capability.cloud, { text: true, vision: true });
  assert.deepEqual(capability.slots, { local: 1, cloud: 1 });
});

test("inspectAiCapability ignores disabled and inactive cloud slots", async () => {
  const capability = await inspectAiCapability({ slots: async () => ({ local: [], cloud: slots.cloud.slice(1) }) });
  assert.equal(capability.text, false);
  assert.equal(capability.vision, false);
  assert.deepEqual(capability.slots, { local: 0, cloud: 0 });
});

test("inspectAiCapability rejects a client without slots()", async () => {
  await assert.rejects(() => inspectAiCapability({}), { code: "invalid_input" });
});

function fakeAi({ statuses = [], onInvoke, onStatus, onStop } = {}) {
  const calls = { invoke: [], status: [], stop: [] };
  const queue = [...statuses];
  return {
    calls,
    async invoke(input, options) {
      calls.invoke.push({ input, signal: options?.signal });
      onInvoke?.(input);
      return { found: true, request_id: input.request_id, status: "running" };
    },
    async status(requestId, options) {
      calls.status.push({ requestId, signal: options?.signal });
      onStatus?.();
      return queue.length > 0 ? queue.shift() : { found: true, request_id: requestId, status: "running" };
    },
    async stop(requestId) {
      calls.stop.push(requestId);
      onStop?.();
      return { stopping: true };
    },
  };
}

const request = {
  request_id: "req-1",
  io: { inputs: ["text"], outputs: ["text"] },
  input: [{ type: "text", text: "hello" }],
  budget: { seconds: 30, output_bytes: 1024 },
};

test("runBackendAi polls until the receipt is terminal", async () => {
  const ai = fakeAi({ statuses: [{ found: true, request_id: "req-1", status: "running" }, { found: true, request_id: "req-1", status: "completed", result: { output: [] } }] });
  const phases = [];
  const receipt = await runBackendAi(ai, request, { pollMs: 1, onStatus: status => phases.push(status.phase) });
  assert.equal(receipt.status, "completed");
  assert.equal(ai.calls.invoke.length, 1);
  assert.equal(ai.calls.status.length, 2);
  assert.deepEqual(ai.calls.stop, []);
  assert.deepEqual(phases, ["invoked", "polled", "polled"]);
});

test("runBackendAi compacts the input when asked", async () => {
  const long = { ...request, input: Array.from({ length: 8 }, (_, index) => ({ type: "text", role: "user", text: `turn ${index} ${"x".repeat(400)}` })) };
  const ai = fakeAi({ statuses: [{ found: true, request_id: "req-1", status: "completed", result: { output: [] } }] });
  const phases = [];
  await runBackendAi(ai, long, { pollMs: 1, compact: { force: true, keep_recent: 1 }, onStatus: status => phases.push(status) });
  assert.equal(phases[0].phase, "compacted");
  assert.equal(phases[0].compaction.compacted, true);
  assert.ok(ai.calls.invoke[0].input.input.length < long.input.length);
});

test("runBackendAi stops the request when the caller aborts", async () => {
  const controller = new AbortController();
  const ai = fakeAi({ onStatus: () => controller.abort() });
  await assert.rejects(() => runBackendAi(ai, request, { pollMs: 1, signal: controller.signal }), { code: "aborted" });
  assert.deepEqual(ai.calls.stop, ["req-1"]);
});

test("runBackendAi stops the request when the time budget expires", async () => {
  const ai = fakeAi();
  await assert.rejects(
    () => runBackendAi(ai, { ...request, budget: { seconds: 1, output_bytes: 1024 } }, { pollMs: 20 }),
    { code: "timeout" },
  );
  assert.deepEqual(ai.calls.stop, ["req-1"]);
});

test("runBackendAi stops the request when polling fails early", async () => {
  const ai = fakeAi();
  ai.status = async () => { throw Object.assign(new Error("host gone"), { code: "host_unavailable" }); };
  await assert.rejects(() => runBackendAi(ai, request, { pollMs: 1 }), { code: "host_unavailable" });
  assert.deepEqual(ai.calls.stop, ["req-1"]);
});

test("runBackendAi rejects an already aborted signal without invoking", async () => {
  const controller = new AbortController();
  controller.abort();
  const ai = fakeAi();
  await assert.rejects(() => runBackendAi(ai, request, { signal: controller.signal }), { code: "aborted" });
  assert.equal(ai.calls.invoke.length, 0);
  assert.deepEqual(ai.calls.stop, []);
});

test("runBackendAi requires a request id", async () => {
  await assert.rejects(() => runBackendAi(fakeAi(), { ...request, request_id: "" }), { code: "invalid_input" });
});

test("createJobRunner reports lifecycle and emits job.update notifications", async () => {
  const events = [];
  const runner = createJobRunner({ notify: (method, params) => { events.push({ method, params }); } });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const started = runner.start("index", async ctx => {
    ctx.progress({ done: 1, total: 2 });
    await gate;
    return { ok: true };
  });
  assert.equal(started.status, "running");
  assert.equal(runner.status(started.id).kind, "index");
  release();
  await new Promise(resolve => setTimeout(resolve, 10));
  const finished = runner.status(started.id);
  assert.equal(finished.status, "completed");
  assert.deepEqual(finished.result, { ok: true });
  assert.deepEqual(events.map(event => event.method), ["job.update", "job.update", "job.update"]);
  assert.deepEqual(events.map(event => event.params.status), ["running", "running", "completed"]);
  assert.deepEqual(events[1].params.progress, { done: 1, total: 2 });
  assert.equal(runner.list().length, 1);
});

test("createJobRunner records failures and cancels running jobs", async () => {
  const runner = createJobRunner();
  const failed = runner.start("bad", async () => { throw Object.assign(new Error("kaput"), { code: "invalid_input" }); });
  await new Promise(resolve => setTimeout(resolve, 10));
  const failure = runner.status(failed.id);
  assert.equal(failure.status, "failed");
  assert.deepEqual(failure.error, { message: "kaput", code: "invalid_input" });

  let aborted = false;
  const running = runner.start("long", ctx => new Promise((_resolve, reject) => {
    ctx.signal.addEventListener("abort", () => { aborted = true; reject(ctx.signal.reason); }, { once: true });
  }));
  const cancelled = runner.cancel(running.id);
  assert.equal(cancelled.status, "cancelled");
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(aborted, true);
  assert.equal(runner.status(running.id).status, "cancelled");
  assert.equal(runner.cancel("missing"), null);
});

test("createJobRunner cancels every running job when no id is given", async () => {
  const runner = createJobRunner();
  const first = runner.start("a", ctx => new Promise((_resolve, reject) => ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason), { once: true })));
  const second = runner.start("b", ctx => new Promise((_resolve, reject) => ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason), { once: true })));
  const cancelled = runner.cancel();
  assert.deepEqual(cancelled.map(job => job.id).sort(), [first.id, second.id].sort());
  assert.ok(cancelled.every(job => job.status === "cancelled"));
});

test("createJobRunner prunes expired jobs and honours the cap", async () => {
  const runner = createJobRunner({ ttlMs: 0, cap: 2 });
  for (const kind of ["a", "b", "c"]) runner.start(kind, async () => kind);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(runner.list().length <= 2);
  const removed = runner.prune(Date.now() + 1000);
  assert.ok(removed >= 1);
  assert.deepEqual(runner.list(), []);
});

test("createJobRunner validates its arguments", () => {
  const runner = createJobRunner();
  assert.throws(() => runner.start("", async () => {}), TypeError);
  assert.throws(() => runner.start("kind", null), TypeError);
  assert.equal(runner.status("nope"), null);
});

test("runBackendAi keeps polling a queued receipt instead of exiting early", async () => {
  const ai = fakeAi({
    statuses: [
      { found: true, request_id: "req-1", status: "queued" },
      { found: true, request_id: "req-1", status: "running" },
      { found: true, request_id: "req-1", status: "completed", result: { output: [] } },
    ],
  });
  const receipt = await runBackendAi(ai, request, { pollMs: 1 });
  assert.equal(receipt.status, "completed");
  assert.equal(ai.calls.status.length, 3);
  assert.deepEqual(ai.calls.stop, []);
});

test("extractAiText reads parts, text and string outputs", () => {
  assert.equal(extractAiText({ output: { parts: [{ type: "text", text: "a" }, { type: "image" }, { text: "b" }] } }), "ab");
  assert.equal(extractAiText({ output: { text: "plain" } }), "plain");
  assert.equal(extractAiText({ output: "string output" }), "string output");
  assert.equal(extractAiText({ result: { output: [{ type: "text", text: "nested" }] } }), "nested");
  assert.equal(extractAiText({}), "");
  assert.equal(extractAiText(null), "");
});

test("parseAiJson strips code fences and finds the outermost JSON span", () => {
  assert.deepEqual(parseAiJson('{"ok":true}'), { ok: true });
  assert.deepEqual(parseAiJson('```json\n{"ok":true}\n```'), { ok: true });
  assert.deepEqual(parseAiJson('```\n[1,2,3]\n```'), [1, 2, 3]);
  assert.deepEqual(parseAiJson('Here you go: {"a":[1,2]} — done.'), { a: [1, 2] });
  assert.deepEqual(parseAiJson("prefix [1, 2] suffix"), [1, 2]);
  assert.throws(() => parseAiJson("not json at all"), error => error.code === "ai_parse_error");
  assert.throws(() => parseAiJson(42), error => error.code === "ai_parse_error");
  assert.equal(parseAiJsonFromIndex('{"x":1}').x, 1);
});

function hostAi({ statuses = [], onInvoke } = {}) {
  const calls = { invoke: [], status: [], stop: [] };
  const queue = [...statuses];
  return {
    calls,
    async invoke(input, options) {
      calls.invoke.push({ input, signal: options?.signal });
      onInvoke?.(input);
      return { found: true, request_id: input.request_id, status: "queued" };
    },
    async status(requestId, options) {
      calls.status.push({ requestId, signal: options?.signal });
      return queue.length > 0 ? queue.shift() : { found: true, request_id: requestId, status: "running" };
    },
    async stop(requestId) {
      calls.stop.push(requestId);
      return { stopping: true };
    },
  };
}

test("runHostAi polls queued -> running -> completed and returns the text", async () => {
  const ai = hostAi({
    statuses: [
      { found: true, request_id: "req-1", status: "queued" },
      { found: true, request_id: "req-1", status: "running" },
      { found: true, request_id: "req-1", status: "completed", output: { parts: [{ type: "text", text: "hi" }] } },
    ],
  });
  const phases = [];
  const { receipt, text } = await runHostAi(ai, request, { pollMs: 1, onStatus: status => phases.push(status.phase) });
  assert.equal(receipt.status, "completed");
  assert.equal(text, "hi");
  assert.equal(ai.calls.invoke.length, 1);
  assert.equal(ai.calls.status.length, 3);
  assert.deepEqual(ai.calls.stop, []);
  assert.deepEqual(phases, ["invoked", "polled", "polled", "polled"]);
});

test("runHostAi accepts a surface client and throws on failed receipts", async () => {
  const ai = hostAi({ statuses: [{ found: true, request_id: "req-1", status: "failed", error: { message: "model offline" } }] });
  await assert.rejects(() => runHostAi({ ai }, request, { pollMs: 1 }), error => {
    assert.equal(error.code, "ai_failed");
    assert.match(error.message, /model offline/);
    return true;
  });
  const cancelled = hostAi({ statuses: [{ found: true, request_id: "req-1", status: "cancelled" }] });
  await assert.rejects(() => runHostAi(cancelled, request, { pollMs: 1 }), { code: "ai_failed" });
  await assert.rejects(() => runHostAi({}, request), { code: "invalid_input" });
  await assert.rejects(() => runHostAi(hostAi(), { ...request, request_id: "" }), { code: "invalid_input" });
  assert.equal(typeof runHostAiFromIndex, "function");
});

test("runHostAi stops the request on abort and on time-budget expiry", async () => {
  const ai = hostAi({ statuses: [] });
  const controller = new AbortController();
  const pending = runHostAi(ai, request, { pollMs: 5, signal: controller.signal });
  setTimeout(() => controller.abort(), 15);
  await assert.rejects(() => pending, { code: "aborted" });
  assert.deepEqual(ai.calls.stop, ["req-1"]);

  const slow = hostAi({ statuses: [] });
  await assert.rejects(
    () => runHostAi(slow, { ...request, budget: { seconds: 0.02 } }, { pollMs: 5 }),
    { code: "timeout" },
  );
  assert.deepEqual(slow.calls.stop, ["req-1"]);
});

test("getSurfaceDataDir resolves PONPOKO_DATA_DIR and creates the directory", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "ponpoko-data-dir-"));
  const previous = process.env.PONPOKO_DATA_DIR;
  try {
    const target = join(scratch, "nested", "data");
    process.env.PONPOKO_DATA_DIR = `  ${target}  `;
    const resolved = await getSurfaceDataDir(join(scratch, "ignored"));
    assert.equal(resolved, target);
    assert.equal((await stat(target)).isDirectory(), true, "the data directory is created");
    delete process.env.PONPOKO_DATA_DIR;
    const fallback = await getSurfaceDataDir(join(scratch, "fallback"));
    assert.equal(fallback, join(scratch, "fallback"));
    assert.equal(typeof dataDirFromIndex, "function");
  } finally {
    if (previous === undefined) delete process.env.PONPOKO_DATA_DIR;
    else process.env.PONPOKO_DATA_DIR = previous;
    await rm(scratch, { recursive: true, force: true });
  }
});

test("scanLocalFolder filters extensions, skips symlinks and rejects invalid folders", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "ponpoko-scan-"));
  try {
    await mkdir(join(scratch, "nested"));
    await mkdir(join(scratch, ".git"));
    await writeFile(join(scratch, "a.md"), "# A\n");
    await writeFile(join(scratch, "b.txt"), "B\n");
    await writeFile(join(scratch, "nested", "c.md"), "# C\n");
    await writeFile(join(scratch, ".git", "config"), "ignored\n");
    await symlink(join(scratch, "a.md"), join(scratch, "link.md")).catch(() => {});

    const flat = await scanLocalFolder(scratch, { extensions: [".MD"] });
    assert.equal(flat.dir, scratch);
    assert.deepEqual(flat.files.map(file => file.name), ["a.md"]);
    assert.equal(flat.files[0].content, "# A\n");
    assert.equal(flat.files[0].ext, ".md");
    assert.equal(flat.files[0].relativePath, "a.md");
    assert.ok(flat.files[0].bytes > 0);
    assert.ok(flat.files[0].modifiedAt > 0);
    assert.equal(flat.truncated, false);

    const recursive = await scanLocalFolder(scratch, { extensions: ["md"], recursive: true });
    assert.deepEqual(recursive.files.map(file => file.relativePath).sort(), ["a.md", "nested/c.md"]);
    assert.ok(recursive.skipped >= 1, "symlinks and .git entries are skipped");

    const limited = await scanLocalFolder(scratch, { recursive: true, maxFiles: 1 });
    assert.equal(limited.files.length, 1);
    assert.equal(limited.truncated, true);

    await assert.rejects(() => scanLocalFolder(join(scratch, "missing")), error => error.code === "invalid_folder");
    await assert.rejects(() => scanLocalFolder(join(scratch, "a.md")), error => error.code === "invalid_folder");
    assert.equal(typeof scanFromIndex, "function");
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test("safeWriteExport writes atomically and refuses traversal filenames", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "ponpoko-export-"));
  try {
    const written = await safeWriteExport(scratch, "notes.md", "# Notes\n");
    assert.equal(written.filename, "notes.md");
    assert.equal(written.path, join(scratch, "notes.md"));
    assert.equal(written.bytes, Buffer.byteLength("# Notes\n"));
    assert.equal(await readFile(written.path, "utf8"), "# Notes\n");

    await assert.rejects(() => safeWriteExport(scratch, "notes.md", "again", { overwrite: false }), error => error.code === "file_exists");
    const replaced = await safeWriteExport(scratch, "notes.md", "replaced");
    assert.equal(await readFile(replaced.path, "utf8"), "replaced");

    for (const bad of ["../escape.txt", "sub/dir.txt", "sub\\dir.txt", "nul\u0000.txt", "bell\u0007.txt", "", "  "]) {
      await assert.rejects(() => safeWriteExport(scratch, bad, "x"), error => error.code === "invalid_filename", bad);
    }
    await assert.rejects(() => safeWriteExport(join(scratch, "missing"), "a.txt", "x"), error => error.code === "invalid_folder");
    assert.equal(typeof writeExportFromIndex, "function");
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test("readAttachmentFile reads text and image attachments and refuses symlinks and oversized files", async () => {
  const { readAttachmentFile, buildAiInputWithAttachments } = await import("../backend.mjs");
  const { mkdtemp, writeFile, symlink, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "pp-att-"));
  try {
    const txtPath = join(dir, "notes.md");
    await writeFile(txtPath, "# Hello\nworld", "utf8");
    const txtAtt = await readAttachmentFile(txtPath);
    assert.equal(txtAtt.kind, "text");
    assert.equal(txtAtt.name, "notes.md");
    assert.equal(txtAtt.text, "# Hello\nworld");

    const pngPath = join(dir, "shot.png");
    await writeFile(pngPath, Buffer.from([137, 80, 78, 71]));
    const imgAtt = await readAttachmentFile(pngPath);
    assert.equal(imgAtt.kind, "image");
    assert.equal(imgAtt.mime, "image/png");
    assert.equal(typeof imgAtt.dataBase64, "string");

    const linkPath = join(dir, "link.md");
    await symlink(txtPath, linkPath);
    await assert.rejects(readAttachmentFile(linkPath), { code: "invalid_input" });
    await assert.rejects(readAttachmentFile(txtPath, { maxBytes: 4 }), { code: "file_too_large" });

    const binPath = join(dir, "archive.zip");
    await writeFile(binPath, Buffer.from([1, 2, 3]));
    await assert.rejects(readAttachmentFile(binPath), { code: "unsupported_attachment" });

    const multimodal = buildAiInputWithAttachments({ text: "Analyze", attachments: [txtAtt, imgAtt], supportsImage: true });
    assert.equal(multimodal.omittedImages.length, 0);
    assert.equal(multimodal.parts.filter((p) => p.type === "image").length, 1);

    const textOnly = buildAiInputWithAttachments({ text: "Analyze", attachments: [txtAtt, imgAtt], supportsImage: false });
    assert.deepEqual(textOnly.omittedImages, ["shot.png"]);
    assert.equal(textOnly.parts.filter((p) => p.type === "image").length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
