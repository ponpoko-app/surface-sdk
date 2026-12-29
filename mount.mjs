import { createSurfaceClient, HostError } from "./surface.mjs";
import { bindSurfaceTheme } from "./theme.mjs";
import { createSurfaceStorage } from "./storage.mjs";
import { bindAppLayout, errorMessage } from "./ui/index.mjs";

const FALLBACK_CODES = new Set(["stale_view", "host_unavailable"]);

/**
 * A `SurfaceStorage`-shaped adapter backed by `localStorage` (with an in-memory
 * fallback) so a surface that runs outside the Host never crashes on startup.
 */
export function createLocalStorageAdapter(prefix = "pp-surface:") {
  const memory = new Map();
  const keyOf = key => `${prefix}${key}`;
  function read(key) {
    try {
      const raw = globalThis.localStorage?.getItem(keyOf(key));
      if (typeof raw === "string") return raw;
    } catch { /* storage may be unavailable or blocked */ }
    return memory.has(key) ? memory.get(key) : null;
  }
  function write(key, value) {
    memory.set(key, value);
    try { globalThis.localStorage?.setItem(keyOf(key), value); } catch { /* keep the memory copy */ }
  }
  function drop(key) {
    memory.delete(key);
    try { globalThis.localStorage?.removeItem(keyOf(key)); } catch { /* nothing to remove */ }
  }
  return {
    async get(key) { return read(key); },
    async set(key, value) { write(key, String(value)); },
    async remove(key) { drop(key); },
    async getJson(key, fallback = null) {
      const raw = read(key);
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw);
    },
    async setJson(key, value) {
      const serialized = JSON.stringify(value);
      if (serialized === undefined) throw new TypeError("Value cannot be serialized to JSON.");
      write(key, serialized);
    },
  };
}

/**
 * Boots a surface: wires tooltips, global error reporting, the Host client,
 * theme binding, storage and `pagehide` cleanup.
 *
 * It never short-circuits on `window.parent === window`. When the Host client
 * cannot be created (`stale_view` / `host_unavailable`) the surface still boots
 * with `host: null` and a safe local storage adapter.
 */
export async function mountSurface(setup, options = {}) {
  const view = options.window ?? globalThis.window;
  const doc = options.document ?? view?.document ?? globalThis.document;
  const root = options.root ?? doc?.documentElement ?? null;
  const banner = options.banner ?? doc?.getElementById?.("host-banner") ?? null;
  const controller = new AbortController();
  const cleanups = [];
  let disposed = false;

  function showBanner(message) {
    const text = message == null ? "" : String(message);
    if (!banner) return;
    banner.textContent = text;
    banner.hidden = false;
  }

  function clearBanner() {
    if (!banner) return;
    banner.textContent = "";
    banner.hidden = true;
  }

  function markReady(state = "true") {
    if (root?.dataset) root.dataset.ppReady = state;
  }

  function onError(event) {
    showBanner(event?.message || "Unexpected error while running this surface.");
    markReady("error");
  }

  function onRejection(event) {
    showBanner(errorMessage(event?.reason, "Unexpected error while running this surface."));
    markReady("error");
  }

  view?.addEventListener?.("error", onError);
  view?.addEventListener?.("unhandledrejection", onRejection);
  cleanups.push(() => {
    view?.removeEventListener?.("error", onError);
    view?.removeEventListener?.("unhandledrejection", onRejection);
  });

  const layout = bindAppLayout(doc ?? undefined);
  cleanups.push(() => layout.dispose());

  let host = null;
  let storage = null;
  let unbindTheme = null;
  try {
    host = createSurfaceClient(options.clientOptions);
    unbindTheme = bindSurfaceTheme(host, root ?? undefined);
    storage = createSurfaceStorage(host);
  } catch (error) {
    try { unbindTheme?.(); } catch { /* ignore cleanup error */ }
    try { host?.dispose?.(); } catch { /* ignore cleanup error */ }
    unbindTheme = null;
    host = null;
    if (error instanceof HostError && FALLBACK_CODES.has(error.code)) {
      storage = createLocalStorageAdapter(options.storagePrefix);
    } else {
      throw error;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    controller.abort();
    for (const cleanup of cleanups.splice(0)) {
      try { cleanup(); } catch { /* cleanup must never throw */ }
    }
    try { unbindTheme?.(); } catch { /* theme binding may already be gone */ }
    try { host?.dispose?.(); } catch { /* the Host may already be gone */ }
  }

  view?.addEventListener?.("pagehide", dispose, { once: true });

  const handle = {
    host,
    storage,
    layout,
    showBanner,
    clearBanner,
    markReady,
    signal: controller.signal,
    dispose,
  };

  try {
    await setup({ host, storage, layout, showBanner, clearBanner, signal: controller.signal });
  } catch (error) {
    console.error("[mountSurface]", error);
    showBanner(errorMessage(error, "This surface could not start."));
    markReady("error");
    return handle;
  }

  if (host) {
    try {
      await host.ready();
      markReady("true");
    } catch (error) {
      console.error("[mountSurface]", error);
      showBanner(errorMessage(error, "Ponpoko could not connect to this surface."));
      markReady("error");
    }
  } else {
    markReady("true");
  }

  return handle;
}
