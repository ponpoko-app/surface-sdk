export function createSurfaceStorage(host) {
  return {
    get(key, options) {
      return host.call("host.platform", "storage.get", { key }, options);
    },
    async set(key, value, options) {
      await host.call("host.platform", "storage.set", { key, value }, options);
    },
    async remove(key, options) {
      await host.call("host.platform", "storage.remove", { key }, options);
    },
    async getJson(key, fallback = null, options) {
      const raw = await host.call("host.platform", "storage.get", { key }, options);
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw);
    },
    async setJson(key, value, options) {
      const serialized = JSON.stringify(value);
      if (serialized === undefined) throw new TypeError("Value cannot be serialized to JSON.");
      await host.call("host.platform", "storage.set", { key, value: serialized }, options);
    },
  };
}

function clone(value) {
  if (value === undefined) return undefined;
  try { return structuredClone(value); } catch { /* fall back to JSON */ }
  try { return JSON.parse(JSON.stringify(value)); } catch { return value; }
}

/**
 * A durable JSON store over any `SurfaceStorage`. Writes are serialized through
 * an internal queue so rapid inline edits never race, and every read/write is
 * deep-cloned so callers cannot mutate stored state by reference.
 */
export function createJsonStore(storage, key, options = {}) {
  if (!storage || typeof storage.getJson !== "function" || typeof storage.setJson !== "function") {
    throw new TypeError("createJsonStore requires a SurfaceStorage.");
  }
  if (typeof key !== "string" || !key.trim()) throw new TypeError("createJsonStore requires a storage key.");
  const { fallback = null, validate } = options;
  let queue = Promise.resolve();

  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  function accept(value) {
    if (typeof validate === "function" && !validate(value)) return clone(fallback);
    return value;
  }

  return {
    load() {
      return enqueue(async () => {
        const raw = await storage.getJson(key, clone(fallback));
        return clone(accept(raw));
      });
    },
    save(value) {
      return enqueue(async () => {
        const next = clone(value);
        await storage.setJson(key, next);
        return clone(next);
      });
    },
    update(updater) {
      if (typeof updater !== "function") return Promise.reject(new TypeError("update requires a function."));
      return enqueue(async () => {
        const current = accept(await storage.getJson(key, clone(fallback)));
        const next = clone(await updater(clone(current)));
        await storage.setJson(key, next);
        return clone(next);
      });
    },
    clear() {
      return enqueue(async () => {
        if (typeof storage.remove === "function") await storage.remove(key);
        else await storage.setJson(key, clone(fallback));
      });
    },
  };
}
