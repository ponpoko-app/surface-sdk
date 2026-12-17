import { test } from "node:test";
import assert from "node:assert/strict";
import { createSurfaceClient } from "../surface.mjs";
import { CONTRACT } from "../host-ai.mjs";

const channel = "ponpoko.surface.v1";
const view = "active";
const hello = { control: "ponpoko.host.hello", protocol: 1, contracts: { ai: CONTRACT } };

function setup(handler = () => {}) {
  let receive;
  const requests = [];
  function deliver(message) { receive?.({ channel, view, ...message }); }
  const client = createSurfaceClient({ view, timeoutMs: 500, transport: {
    subscribe(listener) { receive = listener; return () => { receive = undefined; }; },
    post(message) {
      if (message.control === "ponpoko.surface.ready") { deliver(hello); return; }
      requests.push(message);
      handler(message, result => deliver({ request_id: message.request_id, ok: true, result }));
    },
  } });
  return { client, deliver, requests };
}

test("pickFile normalizes to an open file dialog and reports the chosen path", async () => {
  const { client, requests } = setup((request, send) => send({ path: "/tmp/notes.md" }));
  try {
    const result = await client.pickFile({ title: "Open" });
    assert.deepEqual(result, { path: "/tmp/notes.md", canceled: false });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].namespace, "host.surface");
    assert.equal(requests[0].operation, "tool.file");
    assert.deepEqual(requests[0].payload, { title: "Open", mode: "open", directory: false });
  } finally { client.dispose(); }
});

test("pickFolder normalizes to an open directory dialog", async () => {
  const { client, requests } = setup((request, send) => send({ path: "/Users/me/Library" }));
  try {
    const result = await client.pickFolder();
    assert.deepEqual(result, { path: "/Users/me/Library", canceled: false });
    assert.deepEqual(requests[0].payload, { mode: "open", directory: true });
  } finally { client.dispose(); }
});

test("saveFile normalizes to a save dialog and maps name to defaultPath when omitted", async () => {
  const { client, requests } = setup((request, send) => send({ path: "/tmp/out.txt" }));
  try {
    const result = await client.saveFile({ name: "out.txt", title: "Export" });
    assert.deepEqual(result, { path: "/tmp/out.txt", canceled: false });
    assert.deepEqual(requests[0].payload, { name: "out.txt", defaultPath: "out.txt", title: "Export", mode: "save", directory: false });
  } finally { client.dispose(); }
});

test("a null path from the Host is reported as canceled", async () => {
  const { client } = setup((request, send) => send({ path: null }));
  try {
    assert.deepEqual(await client.pickFile(), { path: null, canceled: true });
    assert.deepEqual(await client.pickFolder(), { path: null, canceled: true });
    assert.deepEqual(await client.saveFile(), { path: null, canceled: true });
  } finally { client.dispose(); }
});

test("an explicit mode option overrides the convenience default and honors mode=open directory=true", async () => {
  const { client, requests } = setup((request, send) => send({ path: "/tmp/x" }));
  try {
    await client.pickFile({ mode: "save" });
    assert.deepEqual(requests[0].payload, { mode: "save", directory: false });
    await client.pickFolder({ mode: "file" });
    assert.deepEqual(requests[1].payload, { mode: "open", directory: false });
    await client.pickFile({ mode: "open", directory: true });
    assert.deepEqual(requests[2].payload, { mode: "open", directory: true });
  } finally { client.dispose(); }
});

test("picker calls forward call options such as an abort signal", async () => {
  const { client, requests } = setup();
  try {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(client.pickFile({}, { signal: controller.signal }), { code: "aborted" });
    assert.deepEqual(requests, []);
  } finally { client.dispose(); }
});
