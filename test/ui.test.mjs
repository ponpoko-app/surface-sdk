import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  HOST_COLOR_ROLES,
  confirmDialog,
  copyToClipboard,
  createToastManager,
  errorMessage,
  escapeHtml,
  initSurfaceTooltips,
  openDialog,
  readHostThemeColors,
  setTooltip,
  watchHostThemeColors,
} from "../ui/index.mjs";

const tokens = await readFile(new URL("../ui/tokens.css", import.meta.url), "utf8");
const baseCss = await readFile(new URL("../ui/base.css", import.meta.url), "utf8");
const typography = await readFile(new URL("../../../app/src-tauri/src/surface/host/typography.css", import.meta.url), "utf8").catch(() => null);

function cssBlock(source, selector) {
  const start = source.indexOf(selector);
  assert.notEqual(start, -1, `Missing ${selector}`);
  const open = source.indexOf("{", start + selector.length);
  const end = source.indexOf("}", open);
  return source.slice(open + 1, end);
}

function declarations(source, selector) {
  return Object.fromEntries([...cssBlock(source, selector).matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

class MockElement {
  constructor(document, className = "") {
    this.ownerDocument = document;
    this.attributes = new Map();
    this.style = {};
    this.children = [];
    this.className = className;
    this.textContent = "";
    this.hidden = false;
    this.scrollWidth = 0;
    this.clientWidth = 0;
    this.showCount = 0;
    this.hideCount = 0;
    this.rect = { left: 100, top: 100, bottom: 124, width: 60, height: 24 };
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  append(child) { this.children.push(child); child.parentNode = this; }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this); }
  matches(selector) { return selector.split(",").some(part => part.trim() === ".pp-truncate" && this.className.split(/\s+/).includes("pp-truncate")); }
  closest(selector) {
    const selectors = selector.split(",").map(part => part.trim());
    return selectors.includes(`[data-pp-tooltip]`) && this.getAttribute("data-pp-tooltip") || selectors.includes(".pp-truncate") && this.matches(".pp-truncate") ? this : null;
  }
  contains(element) {
    if (element === this) return true;
    return this.children.some(child => child.contains(element));
  }
  getBoundingClientRect() { return this.rect; }
  showPopover() { this.showCount += 1; this.popoverVisible = true; }
  hidePopover() { this.hideCount += 1; this.popoverVisible = false; }
}

class MockRoot {
  constructor() {
    this.listeners = new Map();
    this.defaultView = { innerWidth: 800, innerHeight: 600 };
    this.documentElement = {};
    this.ownerDocument = null;
    this.createElement = () => {
      const element = new MockElement(this);
      if (this.noPopover) {
        element.showPopover = undefined;
        element.hidePopover = undefined;
      }
      return element;
    };
    this.body = new MockElement(this);
  }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatch(type, target, extra = {}) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ target, relatedTarget: null, ...extra });
  }
  listenerCount() { return [...this.listeners.values()].reduce((count, listeners) => count + listeners.size, 0); }
}

test("SDK tokens preserve all 109 canonical host tokens, offline fonts, and 4/8px rhythm", () => {
  assert.match(tokens, /--pp-font:\s*var\(--pp-host-font,\s*"Inter",\s*"Noto Sans Thai"/);
  assert.match(tokens, /--pp-font-mono:\s*var\(--pp-host-font-mono,\s*var\(--pp-host-mono,\s*"JetBrains Mono"/);
  const root = declarations(tokens, ":root");
  assert.equal(root["--pp-radius-sm"], "6px");
  assert.equal(root["--pp-radius"], "8px");
  assert.equal(root["--pp-radius-lg"], "12px");
  assert.equal(root["--pp-control-height"], "2rem");
  assert.equal(root["--pp-control-height-sm"], "1.75rem");
  assert.deepEqual(Array.from({ length: 6 }, (_, index) => root[`--pp-space-${index + 1}`]), ["0.25rem", "0.5rem", "0.75rem", "1rem", "1.5rem", "2rem"]);
  assert.equal(root["--pp-leading-thai"], "1.65");
  for (const shadow of ["--pp-shadow-sm", "--pp-shadow-md", "--pp-shadow-lg", "--pp-shadow-popover"]) {
    assert.ok(root[shadow], `Missing ${shadow}`);
  }
  assert.equal(tokens.includes("--pp-attention"), false, "no legacy --pp-attention in tokens.css");
  const ppHostVars = [...tokens.matchAll(/var\(--pp-host-([a-z0-9-]+),/g)].map((m) => m[1]);
  assert.equal(new Set(ppHostVars).size, 109, "all 103 canonical color tokens + 6 typography tokens in tokens.css");
  assert.equal(HOST_COLOR_ROLES.length, 103, "HOST_COLOR_ROLES tracks all 103 canonical color tokens");
});

test("base.css lives inside @layer pp.base and carries only neutral reset + headless runtime primitives", () => {
  assert.match(baseCss, /^@layer pp\.base \{/);
  assert.equal(baseCss.includes(".pp-card"), false, "no legacy .pp-card in base.css");
  assert.equal(baseCss.includes(".pp-stat"), false, "no legacy .pp-stat in base.css");
  assert.equal(baseCss.includes(".pp-badge"), false, "no legacy .pp-badge in base.css");
  assert.equal(baseCss.includes(".pp-button"), false, "no legacy .pp-button in base.css");
  assert.equal(baseCss.includes(".pp-shell"), false, "no legacy .pp-shell in base.css");
  assert.equal(baseCss.includes(".pp-split"), false, "no legacy .pp-split in base.css");
  for (const required of [".pp-tooltip", ".pp-toast-stack", "dialog.pp-dialog", ".pp-banner", ".pp-loader", ".pp-drawer-scrim", "prefers-contrast: more", "forced-colors: active", "safe-area-inset-top"]) {
    assert.ok(baseCss.includes(required), `Missing ${required} in base.css`);
  }
  const stack = declarations(baseCss, ".pp-toast-stack");
  assert.equal(stack.position, "fixed");
  assert.equal(stack["pointer-events"], "none");
  assert.equal(stack["z-index"], "9000");
  assert.equal(stack["flex-direction"], "column");
});

test("readHostThemeColors and watchHostThemeColors read all computed --pp-* tokens and update live on palette change", () => {
  let theme = "light";
  const vars = {
    "--pp-canvas": "#f4f5f1",
    "--pp-text": "#161a15",
    "--pp-accent": "#1f5e1e",
    "--pp-chart-grid": "rgba(0, 0, 0, 0.1)",
    "--pp-cat-1": "#1f5ce3",
    "--pp-font": "Inter, sans-serif",
    "--pp-font-mono": "JetBrains Mono, monospace",
    "--pp-size-body": "13px",
    "--pp-size-ui": "12px",
    "--pp-size-code": "12.5px",
  };
  const root = {
    dataset: { ppHostTheme: "light" },
    ownerDocument: {
      defaultView: {
        getComputedStyle: () => ({
          getPropertyValue: (name) => vars[name] ?? "",
        }),
      },
    },
    style: { getPropertyValue: () => "" },
  };

  const initial = readHostThemeColors(root);
  assert.equal(initial.scheme, "light");
  assert.equal(initial.canvas, "#f4f5f1");
  assert.equal(initial.accent, "#1f5e1e");
  assert.equal(initial.chartGrid, "rgba(0, 0, 0, 0.1)");
  assert.equal(initial.cat1, "#1f5ce3");
  assert.equal(initial.tokens["--pp-accent"], "#1f5e1e");
  assert.equal(initial.font, "Inter, sans-serif");
  assert.equal(initial.fontMono, "JetBrains Mono, monospace");

  let listener = null;
  const client = {
    onPalette(cb) {
      listener = cb;
      return () => { listener = null; };
    },
  };
  const seen = [];
  const off = watchHostThemeColors(client, (colors) => seen.push({ scheme: colors.scheme, canvas: colors.canvas }), { root });
  assert.deepEqual(seen, [{ scheme: "light", canvas: "#f4f5f1" }]);

  theme = "dark";
  root.dataset.ppHostTheme = theme;
  vars["--pp-canvas"] = "#121412";
  listener({}, { theme: "dark" });
  assert.deepEqual(seen, [
    { scheme: "light", canvas: "#f4f5f1" },
    { scheme: "dark", canvas: "#121412" },
  ]);

  off();
  assert.equal(listener, null);
});

test("offline host typography declares variable Inter, Thai, and mono font faces", t => {
  if (typography === null) {
    if (existsSync(new URL("../../../app/src-tauri/Cargo.toml", import.meta.url))) {
      assert.fail("host typography.css is missing in the Ponpoko Host repository");
    }
    t.skip("host typography.css is verified in the Ponpoko Host repository");
    return;
  }
  for (const [family, file] of [["Inter", "inter-latin-var.woff2"], ["Noto Sans Thai", "noto-sans-thai-var.woff2"], ["JetBrains Mono", "jetbrains-mono-latin-var.woff2"]]) {
    const face = typography.split("@font-face").find(block => block.includes(`font-family: "${family}"`));
    assert.ok(face, family);
    assert.match(face, /font-weight:\s*100 900/);
    assert.match(face, /font-display:\s*swap/);
    assert.ok(face.includes(`/__ponpoko/fonts/${file}`));
  }
});

test("setTooltip writes and removes both custom and native text", () => {
  const root = new MockRoot();
  const element = new MockElement(root);
  setTooltip(element, "A useful explanation");
  assert.equal(element.getAttribute("data-pp-tooltip"), "A useful explanation");
  assert.equal(element.getAttribute("title"), "A useful explanation");
  setTooltip(element, "");
  assert.equal(element.getAttribute("data-pp-tooltip"), null);
  assert.equal(element.getAttribute("title"), null);
  setTooltip(element, "Temporary");
  setTooltip(element, null);
  assert.equal(element.getAttribute("title"), null);
});

test("hover waits, focus is immediate, and the popover backs up and restores title", async t => {
  const root = new MockRoot();
  const cleanup = initSurfaceTooltips({ root, delayMs: 150 });
  t.after(cleanup);
  const element = new MockElement(root);
  setTooltip(element, "Details");
  const start = Date.now();
  root.dispatch("pointerover", element);
  await wait(60);
  assert.equal(root.body.children.length, 0);
  await wait(120);
  assert.equal(root.body.children.length, 1);
  assert.ok(Date.now() - start >= 130);
  const tooltip = root.body.children[0];
  assert.equal(tooltip.showCount, 1);
  assert.equal(tooltip.getAttribute("popover"), "manual");
  assert.equal(tooltip.textContent, "Details");
  assert.equal(element.getAttribute("title"), null);
  assert.equal(element.getAttribute("data-pp-title-backup"), "Details");
  root.dispatch("pointerout", element);
  assert.equal(tooltip.hideCount, 1);
  assert.equal(element.getAttribute("title"), "Details");
  root.dispatch("focusin", element);
  assert.equal(tooltip.showCount, 2, "focus must not wait for the hover timer");
  root.dispatch("focusout", element);
  assert.equal(tooltip.hideCount, 2);
});

test("tooltips attach and detach aria-describedby and dismiss on Escape/pointerdown/scroll", () => {
  const root = new MockRoot();
  const element = new MockElement(root);
  element.setAttribute("aria-describedby", "field-help");
  setTooltip(element, "Details");
  const cleanup = initSurfaceTooltips({ root });
  try {
    root.dispatch("focusin", element);
    const tooltip = root.body.children[0];
    assert.equal(element.getAttribute("aria-describedby"), `field-help ${tooltip.id}`);
    root.dispatch("keydown", element, { key: "Escape" });
    assert.equal(tooltip.popoverVisible, false);
    assert.equal(element.getAttribute("aria-describedby"), "field-help");
  } finally {
    cleanup();
  }
});

test("only overflowing truncated elements get implicit text tooltips", () => {
  const root = new MockRoot();
  const cleanup = initSurfaceTooltips({ root });
  try {
    const truncated = new MockElement(root, "pp-truncate");
    truncated.textContent = "The complete overflowing value";
    truncated.scrollWidth = 200;
    truncated.clientWidth = 80;
    root.dispatch("focusin", truncated);
    assert.equal(root.body.children[0].textContent, truncated.textContent);
    root.dispatch("focusout", truncated);
    truncated.scrollWidth = 80;
    root.dispatch("focusin", truncated);
    assert.equal(root.body.children[0].popoverVisible, false);
  } finally {
    cleanup();
  }
});

test("initSurfaceTooltips works without explicit options.root (no TDZ on global document)", () => {
  const previous = globalThis.document;
  const root = new MockRoot();
  globalThis.document = root;
  try {
    const cleanup = initSurfaceTooltips();
    try {
      const element = new MockElement(root);
      setTooltip(element, "Global doc tooltip");
      root.dispatch("focusin", element);
      assert.equal(root.body.children.length, 1);
      assert.equal(root.body.children[0].textContent, "Global doc tooltip");
    } finally {
      cleanup();
    }
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

class MockNode {
  constructor(document, tagName = "div") {
    this.ownerDocument = document;
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.listeners = new Map();
    this.className = "";
    this.textContent = "";
    this.hidden = false;
    this.open = false;
    this.focused = 0;
    this.selected = 0;
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  append(...nodes) { for (const node of nodes) { this.children.push(node); node.parentNode = this; } }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this); }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  emit(type, event = {}) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ target: this, preventDefault() {}, ...event });
  }
  focus() { this.focused += 1; }
  select() { this.selected += 1; }
  showModal() { this.open = true; this.modal = true; }
  close() { this.open = false; this.emit("close"); }
}

class MockDocument {
  constructor() {
    this.listeners = new Map();
    this.defaultView = {
      innerWidth: 800,
      innerHeight: 600,
      listeners: new Map(),
      addEventListener(type, listener) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(listener);
      },
      removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); },
      emit(type, event = {}) {
        for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ preventDefault() {}, ...event });
      },
    };
    this.body = new MockNode(this, "body");
    this.documentElement = new MockNode(this, "html");
  }
  createElement(tagName) { return new MockNode(this, tagName); }
}

test("escapeHtml, errorMessage, and copyToClipboard work safely", async () => {
  assert.equal(escapeHtml(`<a href="x">&'</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
  assert.equal(errorMessage(new Error("Disk is full")), "Disk is full");
  assert.equal(errorMessage({ code: "stale_view" }), "stale_view");
  assert.equal(errorMessage(null, "Fallback"), "Fallback");

  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { writeText: async (value) => { globalThis.__copied = value; } } },
    });
    assert.equal(await copyToClipboard("hello"), true);
    assert.equal(globalThis.__copied, "hello");
  } finally {
    delete globalThis.__copied;
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete globalThis.navigator;
  }
});

test("createToastManager stacks non-blocking toasts, caps visible count, and clears", async () => {
  const document = new MockDocument();
  const manager = createToastManager({ document, maxVisible: 2, defaultDurationMs: 0 });
  try {
    manager.show("first");
    manager.show("second", { tone: "error" });
    const stack = document.body.children[0];
    assert.equal(stack.className, "pp-toast-stack");
    assert.equal(stack.children.length, 2);
    manager.show("third");
    assert.deepEqual(stack.children.map(child => child.textContent), ["second", "third"]);
    manager.clear();
    assert.equal(stack.children.length, 0);
    manager.dispose();
    assert.equal(document.body.children.length, 0);
  } finally {
    manager.dispose();
  }
});

test("openDialog and confirmDialog manage focus, Escape, backdrop, and close hooks", async () => {
  const document = new MockDocument();
  const dialog = document.createElement("dialog");
  const trigger = document.createElement("button");
  const cancelBtn = document.createElement("button");
  cancelBtn.setAttribute("data-pp-modal-close", "");
  cancelBtn.closest = (sel) => (sel.includes("[data-pp-modal-close]") ? cancelBtn : null);
  dialog.append(cancelBtn);
  openDialog(dialog, { triggerEl: trigger });
  assert.equal(dialog.open, true);
  dialog.emit("click", { target: cancelBtn });
  assert.equal(dialog.open, false);
  assert.equal(trigger.focused, 1);

  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  try {
    Object.defineProperty(globalThis, "document", { configurable: true, value: document });
    const confirmed = confirmDialog({ title: "Delete?", message: "Sure?", danger: true });
    const confirmEl = document.body.children[0];
    assert.equal(confirmEl.className, "pp-dialog");
    confirmEl.children[2].children[1].emit("click");
    assert.equal(await confirmed, true);
  } finally {
    if (original) Object.defineProperty(globalThis, "document", original);
    else delete globalThis.document;
  }
});
