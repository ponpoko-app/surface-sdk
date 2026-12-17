import assert from "node:assert/strict";
import { test } from "node:test";
import { createSurfaceClient } from "../surface.mjs";
import { createJsonStore, createSurfaceStorage } from "../storage.mjs";
import { createMockHost } from "../testing.mjs";

test("storage deals in strings and waits for the Host to confirm writes", async () => {
  const records = new Map();
  const mock = createMockHost({ onRequest: ({ operation, payload: { key, value } }) => {
    if (operation === "storage.get") return { ok: true, result: records.get(key) ?? null };
    if (operation === "storage.set") records.set(key, value);
    else if (operation === "storage.remove") records.delete(key);
    else assert.fail(`Unexpected operation: ${operation}`);
    return { ok: true, result: true };
  } });
  const host = createSurfaceClient({ view: mock.view, transport: mock.transport });
  const storage = createSurfaceStorage(host);
  try {
    assert.equal(await storage.get("draft"), null);
    await storage.set("draft", "ตัวอย่าง");
    assert.equal(await storage.get("draft"), "ตัวอย่าง");
    await storage.remove("draft");
    assert.equal(await storage.get("draft"), null);
  } finally { host.dispose(); }
});

test("lost storage acknowledgements distinguish reads, writes and explicit rejections", async () => {
  const mock = createMockHost({ onRequest: ({ payload }) =>
    payload.key === "full" ? { ok: false, error: { code: "quota_exhausted", message: "Storage is full." } } : undefined,
  });
  const host = createSurfaceClient({ view: mock.view, transport: mock.transport, timeoutMs: 40 });
  const storage = createSurfaceStorage(host);
  try {
    await assert.rejects(storage.set("full", "keep my draft"), { code: "quota_exhausted" });
    await assert.rejects(storage.get("draft"), { code: "host_unavailable" });
    await assert.rejects(storage.set("draft", "keep my draft"), { code: "unknown_outcome" });
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(storage.remove("draft", { signal: controller.signal }), { code: "aborted" });
    assert.deepEqual(mock.requests.map(row => row.operation), ["storage.set", "storage.get", "storage.set"]);
  } finally { host.dispose(); }
});

test("getJson and setJson handle fallbacks, Thai text, invalid JSON, non-serializable values, and aborts", async () => {
  const records = new Map();
  const mock = createMockHost({ onRequest: ({ operation, payload: { key, value } }) => {
    if (operation === "storage.get") return { ok: true, result: records.get(key) ?? null };
    if (operation === "storage.set") records.set(key, value);
    else assert.fail(`Unexpected operation: ${operation}`);
    return { ok: true, result: true };
  } });
  const host = createSurfaceClient({ view: mock.view, transport: mock.transport });
  const storage = createSurfaceStorage(host);
  try {
    assert.equal(await storage.getJson("missing"), null);
    assert.deepEqual(await storage.getJson("todos", []), []);
    const sample = [{ id: "1", title: "ซื้อกับข้าว" }];
    await storage.setJson("todos", sample);
    assert.deepEqual(await storage.getJson("todos", []), sample);
    records.set("broken", "{not-json");
    await assert.rejects(storage.getJson("broken", []), SyntaxError);
    await assert.rejects(storage.setJson("bad", undefined), TypeError);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(storage.getJson("todos", [], { signal: controller.signal }), { code: "aborted" });
    await assert.rejects(storage.setJson("todos", sample, { signal: controller.signal }), { code: "aborted" });
  } finally { host.dispose(); }
});

function memoryStorage(initial = {}) {
  const records = new Map(Object.entries(initial));
  const writes = [];
  return {
    records,
    writes,
    async get(key) { return records.has(key) ? records.get(key) : null; },
    async set(key, value) { records.set(key, value); },
    async remove(key) { records.delete(key); },
    async getJson(key, fallback = null) {
      if (!records.has(key)) return fallback;
      return JSON.parse(records.get(key));
    },
    async setJson(key, value) {
      writes.push(key);
      records.set(key, JSON.stringify(value));
    },
  };
}

test("createJsonStore loads the fallback, saves, updates and clears", async () => {
  const storage = memoryStorage();
  const store = createJsonStore(storage, "notes", { fallback: { items: [] } });
  assert.deepEqual(await store.load(), { items: [] });
  await store.save({ items: ["a"] });
  assert.deepEqual(await store.load(), { items: ["a"] });
  const updated = await store.update(current => ({ items: [...current.items, "b"] }));
  assert.deepEqual(updated, { items: ["a", "b"] });
  assert.deepEqual(await store.load(), { items: ["a", "b"] });
  await store.clear();
  assert.deepEqual(await store.load(), { items: [] });
});

test("createJsonStore serializes rapid updates so inline edits never race", async () => {
  const storage = memoryStorage();
  const store = createJsonStore(storage, "counter", { fallback: { value: 0 } });
  await store.save({ value: 0 });
  const results = await Promise.all(
    Array.from({ length: 10 }, () => store.update(current => ({ value: current.value + 1 }))),
  );
  assert.deepEqual(results.map(result => result.value), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(await store.load(), { value: 10 });
});

test("createJsonStore deep clones values and rejects invalid stored data", async () => {
  const storage = memoryStorage();
  const store = createJsonStore(storage, "shape", {
    fallback: { list: [] },
    validate: value => Array.isArray(value?.list),
  });
  const saved = await store.save({ list: ["one"] });
  saved.list.push("mutated");
  assert.deepEqual(await store.load(), { list: ["one"] }, "returned values are clones");

  await storage.setJson("shape", { list: "not-an-array" });
  assert.deepEqual(await store.load(), { list: [] }, "invalid stored data falls back");

  const fallback = { list: [] };
  const shared = createJsonStore(storage, "missing", { fallback });
  const loaded = await shared.load();
  loaded.list.push("mutated");
  assert.deepEqual(fallback, { list: [] }, "the fallback is never mutated");
  await assert.rejects(shared.update("not-a-function"), TypeError);
});
