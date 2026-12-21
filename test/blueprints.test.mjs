import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import test from "node:test";
import { bindAppLayout } from "../ui/index.mjs";

const catalog = JSON.parse(await readFile(new URL("../blueprints/catalog.json", import.meta.url), "utf8"));
const blueprintsCss = await readFile(new URL("../ui/blueprints.css", import.meta.url), "utf8");
const componentsCss = await readFile(new URL("../ui/components.css", import.meta.url), "utf8");
const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

const LAYOUT_IDS = [
  "three-pane-inspector",
  "master-detail",
  "workbench-canvas",
  "data-grid-ops",
  "command-workspace",
  "focused-utility",
];

function cssBlock(source, selector) {
  const start = source.indexOf(selector);
  assert.notEqual(start, -1, `Missing ${selector}`);
  const open = source.indexOf("{", start);
  const end = source.indexOf("}", open);
  return source.slice(open + 1, end);
}

function declarations(source, selector) {
  return Object.fromEntries([...cssBlock(source, selector).matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

class MockElement {
  constructor(document, tag = "div") {
    this.ownerDocument = document;
    this.tagName = tag.toUpperCase();
    this.attributes = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.children = [];
    this.className = "";
    this.textContent = "";
    this.open = false;
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  append(child) { this.children.push(child); child.parentNode = this; }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this); }
  matches(selector) { return selector.split(",").some(part => part.trim() === ".pp-app" && this.className.split(/\s+/).includes("pp-app")); }
  closest(selector) {
    const wanted = selector.split(",").map(part => part.trim());
    for (const name of wanted) {
      if (name === "[data-pp-toggle]" && this.getAttribute("data-pp-toggle")) return this;
      if (name === "[data-pp-modal-open]" && this.getAttribute("data-pp-modal-open")) return this;
      if (name === "[data-pp-modal-close]" && this.getAttribute("data-pp-modal-close") !== null) return this;
    }
    return null;
  }
  querySelectorAll(selector) { return this.document.querySelectorAll(selector); }
  querySelector(selector) { return this.document.querySelector(selector); }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatch(type, event) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatch("close", { target: this }); }
  focus() {}
}

class MockDocument {
  constructor() {
    this.ownerDocument = this;
    this.listeners = new Map();
    this.elements = [];
    this.defaultView = {
      listeners: new Map(),
      addEventListener(type, listener) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(listener);
      },
      removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); },
      dispatch(type, event) {
        for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
      },
    };
    this.body = new MockElement(this, "body");
    this.documentElement = new MockElement(this, "html");
  }
  createElement(tag) {
    const element = new MockElement(this, tag);
    this.elements.push(element);
    return element;
  }
  querySelectorAll(selector) {
    const match = /^\[data-pp-toggle='(\w+)'\]$/.exec(selector);
    if (match) return this.elements.filter(element => element.getAttribute("data-pp-toggle") === match[1]);
    if (selector === "dialog.pp-dialog") return this.elements.filter(element => element.tagName === "DIALOG");
    if (selector === ".pp-app") return this.elements.filter(element => element.className.split(/\s+/).includes("pp-app"));
    return [];
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatch(type, event) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }
}

function buildLayout() {
  const document = new MockDocument();
  const app = document.createElement("div");
  app.className = "pp-app";
  const sidebarToggle = document.createElement("button");
  sidebarToggle.setAttribute("data-pp-toggle", "sidebar");
  const inspectorToggle = document.createElement("button");
  inspectorToggle.setAttribute("data-pp-toggle", "inspector");
  const drawerToggle = document.createElement("button");
  drawerToggle.setAttribute("data-pp-toggle", "drawer");
  const openButton = document.createElement("button");
  openButton.setAttribute("data-pp-modal-open", "dialog.pp-dialog");
  const closeButton = document.createElement("button");
  closeButton.setAttribute("data-pp-modal-close", "");
  const dialog = document.createElement("dialog");
  dialog.className = "pp-dialog";
  const layout = bindAppLayout(document);
  return { document, app, sidebarToggle, inspectorToggle, drawerToggle, openButton, closeButton, dialog, layout };
}

test("bindAppLayout toggles sidebar, inspector and drawer through data attributes", () => {
  const { document, app, sidebarToggle, inspectorToggle, drawerToggle, layout } = buildLayout();
  try {
    assert.equal(app.dataset.ppSidebarCollapsed, "false");
    assert.equal(app.dataset.ppInspectorCollapsed, "false");
    assert.equal(app.dataset.ppDrawerOpen, "false");

    document.dispatch("click", { target: sidebarToggle });
    assert.equal(app.dataset.ppSidebarCollapsed, "true");
    assert.equal(sidebarToggle.getAttribute("aria-expanded"), "false");

    document.dispatch("click", { target: inspectorToggle });
    assert.equal(app.dataset.ppInspectorCollapsed, "true");
    assert.equal(inspectorToggle.getAttribute("aria-expanded"), "false");

    document.dispatch("click", { target: drawerToggle });
    assert.equal(app.dataset.ppDrawerOpen, "true");
    assert.equal(drawerToggle.getAttribute("aria-expanded"), "true");

    assert.equal(layout.toggleSidebar(false), false);
    assert.equal(app.dataset.ppSidebarCollapsed, "false");
    assert.equal(layout.isDrawerOpen(), true);
  } finally { layout.dispose(); }
});

test("bindAppLayout binds Cmd/Ctrl+B and Cmd/Ctrl+I shortcuts", () => {
  const { document, app, layout } = buildLayout();
  try {
    const view = document.defaultView;
    view.dispatch("keydown", { key: "b", metaKey: true, preventDefault() {} });
    assert.equal(app.dataset.ppSidebarCollapsed, "true");
    view.dispatch("keydown", { key: "B", ctrlKey: true, preventDefault() {} });
    assert.equal(app.dataset.ppSidebarCollapsed, "false");
    view.dispatch("keydown", { key: "i", ctrlKey: true, preventDefault() {} });
    assert.equal(app.dataset.ppInspectorCollapsed, "true");
    view.dispatch("keydown", { key: "i", ctrlKey: true, shiftKey: true, preventDefault() {} });
    assert.equal(app.dataset.ppInspectorCollapsed, "true", "Shift+Ctrl/Cmd+I must not hijack DevTools");
    view.dispatch("keydown", { key: "b", metaKey: true, target: { tagName: "INPUT" }, preventDefault() {} });
    assert.equal(app.dataset.ppSidebarCollapsed, "false", "shortcuts inside inputs are ignored");
    view.dispatch("keydown", { key: "b", metaKey: false, ctrlKey: false, preventDefault() {} });
    assert.equal(app.dataset.ppSidebarCollapsed, "false");
  } finally { layout.dispose(); }
});

test("bindAppLayout opens and closes the pp-dialog modal slot", () => {
  const { document, openButton, closeButton, dialog, layout } = buildLayout();
  try {
    document.dispatch("click", { target: openButton });
    assert.equal(dialog.open, true);
    document.dispatch("click", { target: closeButton });
    assert.equal(dialog.open, false);
    const handle = layout.openModal("dialog.pp-dialog");
    assert.equal(dialog.open, true);
    handle.close();
    assert.equal(dialog.open, false);
  } finally { layout.dispose(); }
});

test("bindAppLayout dispose removes every listener it added", () => {
  const { document, layout } = buildLayout();
  const before = document.listeners.get("click")?.size ?? 0;
  const viewBefore = document.defaultView.listeners.get("keydown")?.size ?? 0;
  layout.dispose();
  assert.equal(document.listeners.get("click")?.size ?? 0, before - 1);
  assert.equal(document.defaultView.listeners.get("keydown")?.size ?? 0, viewBefore - 1);
});

test("blueprints catalog describes all six layouts with examples, slots and disclosure guidance", () => {
  assert.equal(catalog.version, packageJson.version);
  assert.equal(catalog.stylesheet, "@ponpoko-app/surface-sdk/ui/blueprints.css");
  assert.deepEqual(catalog.layouts.map(layout => layout.id), LAYOUT_IDS);
  for (const layout of catalog.layouts) {
    assert.ok(layout.name.length > 0, layout.id);
    assert.ok(layout.summary.length > 0, layout.id);
    assert.ok(layout.examples.length >= 3, layout.id);
    assert.ok(layout.chooseWhen.length > 20, layout.id);
    assert.ok(layout.progressiveDisclosure.length > 20, layout.id);
    assert.ok(layout.slots.length >= 3, layout.id);
    for (const slot of layout.slots) {
      assert.ok(slot.name && slot.selector && slot.role, `${layout.id}:${slot.name}`);
    }
  }
});

test("every blueprint directory ships index.html, main.ts and surface.css wired to the SDK", async () => {
  for (const id of LAYOUT_IDS) {
    const base = new URL(`../blueprints/${id}/`, import.meta.url);
    for (const file of ["index.html", "main.ts", "surface.css"]) {
      const info = await stat(new URL(file, base));
      assert.ok(info.isFile(), `${id}/${file}`);
    }
    const html = await readFile(new URL("index.html", base), "utf8");
    const main = await readFile(new URL("main.ts", base), "utf8");
    const css = await readFile(new URL("surface.css", base), "utf8");

    assert.ok(html.includes(`data-pp-layout="${id}"`), `${id} layout attribute`);
    assert.ok(html.includes('class="pp-app"'), `${id} app shell`);
    assert.ok(html.includes('class="pp-pane-header"'), `${id} pane header`);
    assert.ok(html.includes('<dialog class="pp-dialog"'), `${id} modal slot`);
    assert.ok(html.includes("sdk-tokens.css") && html.includes("sdk-components.css"), `${id} sdk stylesheets`);
    assert.ok(html.includes('href="surface.css"'), `${id} surface stylesheet`);
    assert.ok(main.includes("mountSurface"), `${id} mountSurface`);
    assert.ok(main.includes("layout."), `${id} layout handle usage`);
    assert.ok(!/host\.(pickFile|pickFolder|saveFile)\(/.test(main), `${id} main.ts must not open native pickers on startup`);
    assert.ok(!main.includes("host.call("), `${id} main.ts avoids raw host.call`);
    assert.ok(css.includes(`data-pp-layout="${id}"`), `${id} css scope`);
    assert.ok(!/\/\*/.test(css), `${id} css has no comments`);
    assert.ok(!/\/\//.test(main), `${id} main.ts has no comments`);
  }
});

test("blueprints.css is bundled with components.css and defines the app shell primitives", () => {
  assert.match(componentsCss, /@import '\.\/blueprints\.css';/);
  assert.equal(packageJson.exports["./ui/blueprints.css"], "./ui/blueprints.css");
  assert.ok(packageJson.files.includes("blueprints"));

  const app = declarations(blueprintsCss, ".pp-app {");
  assert.equal(app.height, "100dvh");
  assert.equal(app.width, "100%");
  assert.equal(app.overflow, "hidden");
  assert.equal(app.display, "grid");
  assert.equal(app.background, "var(--pp-canvas)");

  const paneBody = declarations(blueprintsCss, ".pp-pane-body {");
  assert.equal(paneBody["overflow-y"], "auto");
  assert.equal(paneBody["min-height"], "0");
  assert.equal(paneBody["min-width"], "0");

  assert.equal(declarations(blueprintsCss, ".pp-app-topbar {").height, "44px");
  assert.equal(declarations(blueprintsCss, ".pp-app-statusbar {").height, "26px");
  assert.equal(declarations(blueprintsCss, ".pp-pane-header {")["min-height"], "38px");
  assert.equal(declarations(blueprintsCss, ".pp-pane-title {")["font-weight"], "700");
  assert.equal(declarations(blueprintsCss, ".pp-pane-title {")["font-size"], "13px");
  assert.equal(declarations(blueprintsCss, ".pp-section-header {")["font-weight"], "700");
  assert.equal(declarations(blueprintsCss, ".pp-section-header {")["font-size"], "12.5px");
  assert.equal(declarations(blueprintsCss, ".pp-tool-rail {").width, "52px");
  assert.ok(blueprintsCss.includes(".pp-kpi-strip"));
  assert.ok(blueprintsCss.includes(".pp-nav-item"));
  assert.ok(blueprintsCss.includes(".pp-drawer"));
});

test("blueprints.css defines all six layouts and responsive collapse rules", () => {
  for (const id of LAYOUT_IDS) {
    assert.ok(blueprintsCss.includes(`.pp-app[data-pp-layout="${id}"]`), id);
  }
  assert.match(blueprintsCss, /@media \(max-width: 1040px\)/);
  assert.match(blueprintsCss, /@media \(max-width: 720px\)/);
  assert.match(blueprintsCss, /grid-template-columns:\s*232px 1fr 310px/);
  assert.match(blueprintsCss, /grid-template-columns:\s*300px 1fr/);
  assert.match(blueprintsCss, /grid-template-columns:\s*52px 1fr 280px/);
  assert.match(blueprintsCss, /grid-template-columns:\s*240px 1fr/);
});

test("the .pp-check checkbox keeps a 24x24px hit target", () => {
  const checkbox = declarations(componentsCss, '.pp-check > input[type="checkbox"] {');
  assert.equal(checkbox["min-width"], "24px");
  assert.equal(checkbox["min-height"], "24px");
  assert.equal(checkbox.width, "24px");
  assert.equal(checkbox.height, "24px");
});

test("bindAppLayout collapses both sidebars on narrow matchMedia change and restores on wide", async () => {
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(new URL("../ui/blueprints.css", import.meta.url), "utf8");
  assert.match(css, /\.pp-pane-body\s*>\s*\*\s*\{\s*flex-shrink:\s*0;\s*\}/);
  assert.match(css, /\[data-pp-sidebar-collapsed="false"\]/);

  const { bindAppLayout } = await import("../ui/index.mjs");
  const listeners = new Set();
  const mql = {
    matches: false,
    addEventListener(type, fn) { if (type === "change") listeners.add(fn); },
    removeEventListener(type, fn) { if (type === "change") listeners.delete(fn); },
  };
  const app = {
    dataset: { ppSidebarCollapsed: "false", ppInspectorCollapsed: "false", ppDrawerOpen: "false" },
    matches: (s) => s === ".pp-app",
    append() {},
  };
  const doc = {
    nodeType: 9,
    defaultView: { matchMedia: () => mql, addEventListener() {}, removeEventListener() {} },
    createElement: () => ({ className: "", addEventListener() {}, remove() {} }),
    querySelector: (s) => (s === ".pp-app" ? app : null),
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  const layout = bindAppLayout(doc);
  assert.equal(layout.isSidebarCollapsed(), false);
  assert.equal(layout.isInspectorCollapsed(), false);
  mql.matches = true;
  for (const fn of listeners) fn({ matches: true });
  assert.equal(layout.isSidebarCollapsed(), true);
  assert.equal(layout.isInspectorCollapsed(), true);
  mql.matches = false;
  for (const fn of listeners) fn({ matches: false });
  assert.equal(layout.isSidebarCollapsed(), false);
  assert.equal(layout.isInspectorCollapsed(), false);
  layout.dispose();
});
