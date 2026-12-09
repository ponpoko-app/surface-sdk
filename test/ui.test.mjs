import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { initSurfaceTooltips, setTooltip } from "../ui/index.mjs";

const tokens = await readFile(new URL("../ui/tokens.css", import.meta.url), "utf8");
const components = await readFile(new URL("../ui/components.css", import.meta.url), "utf8");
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

test("SDK tokens use offline fonts, a 4/8px rhythm, and compact control heights", () => {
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

test("normal and success badges are quiet muted text", () => {
  for (const selector of [".pp-badge", '.pp-badge[data-tone="success"]']) {
    const badge = declarations(components, selector);
    assert.equal(badge.padding, "0");
    assert.equal(badge.background, "transparent");
    assert.equal(badge["border-color"], "transparent");
    assert.equal(badge.color, "var(--pp-muted)");
  }
  assert.equal(declarations(components, ".pp-badge")["font-weight"], "500");
  assert.equal(declarations(components, ".pp-badge::before").display, "none");
  for (const tone of ["attention", "danger", "accent"]) {
    const badge = declarations(components, `.pp-badge[data-tone="${tone}"]`);
    assert.notEqual(badge.background, "transparent");
    assert.notEqual(badge.padding, "0");
  }
  assert.equal(declarations(components, '.pp-status[data-state="warning"]').color, "var(--pp-attention)");
});

test("truncation, top-layer tooltips, stats, and borderless check rows are styled", () => {
  const truncate = declarations(components, ".pp-truncate");
  assert.equal(truncate.display, "inline-block");
  assert.equal(truncate["text-overflow"], "ellipsis");
  assert.equal(truncate.overflow, "hidden");
  assert.equal(truncate["white-space"], "nowrap");
  const tooltip = declarations(components, ".pp-tooltip,\n.pp-tooltip[popover]");
  assert.equal(tooltip.position, "fixed");
  assert.equal(tooltip["pointer-events"], "none");
  assert.equal(tooltip["max-width"], "min(24rem, calc(100vw - 1rem))");
  const stat = declarations(components, ".pp-stat-value");
  assert.equal(stat["font-size"], "clamp(1.1rem, 1.8vw, 1.45rem)");
  assert.equal(stat["font-variant-numeric"], "tabular-nums");
  assert.equal(stat.overflow, "hidden");
  assert.equal(declarations(components, ".pp-stat-sub")["font-variant-numeric"], "tabular-nums");
  assert.equal(declarations(components, ".pp-num")["white-space"], "nowrap");
  const check = declarations(components, ".pp-check");
  assert.equal(check.border, "0");
  assert.equal(check.background, "transparent");
  assert.equal(check.display, "inline-flex");
  assert.equal(check["min-height"], "var(--pp-control-height)");
});

test("row controls have a uniform minimum height and segmented buttons fit exactly", () => {
  const rows = declarations(components, ".pp-toolbar > :is(.pp-button, .pp-input:not(textarea), .pp-chip, .pp-segmented, .pp-sidebar-toggle, .pp-icon-button, .pp-control-box),\n.pp-row > :is(.pp-button, .pp-input:not(textarea), .pp-chip, .pp-segmented, .pp-sidebar-toggle, .pp-icon-button, .pp-control-box)");
  assert.equal(rows.height, undefined);
  assert.equal(rows["min-height"], "var(--pp-control-height)");
  assert.equal(rows.display, "inline-flex");
  assert.equal(rows["align-items"], "center");
  const fixedRows = declarations(components, ".pp-toolbar > :is(input.pp-input, select.pp-input, .pp-segmented, .pp-icon-button, .pp-control-box),\n.pp-row > :is(input.pp-input, select.pp-input, .pp-segmented, .pp-icon-button, .pp-control-box)");
  assert.equal(fixedRows.height, "var(--pp-control-height)");
  assert.equal(declarations(components, ".pp-button, .pp-input").height, undefined);
  assert.equal(declarations(components, ".pp-chip").height, undefined);
  assert.equal(declarations(components, ".pp-segmented > button").height, "calc(var(--pp-control-height) - 6px)");
  assert.match(components, /:where\(\[data-size="sm"\], \[data-density="compact"\]\) \{ --pp-control-height: var\(--pp-control-height-sm\); \}/);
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
  assert.ok(tooltip.style.left.endsWith("px"));
  assert.ok(tooltip.style.top.endsWith("px"));
  root.dispatch("pointerout", element);
  assert.equal(tooltip.hideCount, 1);
  assert.equal(element.getAttribute("title"), "Details");
  assert.equal(element.getAttribute("data-pp-title-backup"), null);
  root.dispatch("focusin", element);
  assert.equal(tooltip.showCount, 2, "focus must not wait for the hover timer");
  root.dispatch("focusout", element);
  assert.equal(tooltip.hideCount, 2);
});

test("tooltips attach and detach aria-describedby without losing existing descriptions", () => {
  const root = new MockRoot();
  const element = new MockElement(root);
  element.setAttribute("aria-describedby", "field-help");
  setTooltip(element, "Details");
  const cleanup = initSurfaceTooltips({ root });
  try {
    root.dispatch("focusin", element);
    const tooltip = root.body.children[0];
    assert.match(tooltip.id, /^pp-tooltip-\d+$/);
    assert.equal(element.getAttribute("aria-describedby"), `field-help ${tooltip.id}`);
    root.dispatch("focusout", element);
    assert.equal(element.getAttribute("aria-describedby"), "field-help");
    root.dispatch("focusin", element);
    root.dispatch("focusout", element);
    element.removeAttribute("aria-describedby");
    root.dispatch("focusin", element);
    assert.equal(element.getAttribute("aria-describedby"), tooltip.id);
    root.dispatch("focusout", element);
    assert.equal(element.getAttribute("aria-describedby"), null);
  } finally {
    cleanup();
  }
});

test("mouse focus does not show tooltips, but keyboard focus does", () => {
  const root = new MockRoot();
  const element = new MockElement(root);
  setTooltip(element, "Details");
  const cleanup = initSurfaceTooltips({ root });
  try {
    root.dispatch("pointerdown", element);
    root.dispatch("focusin", element);
    assert.equal(root.body.children.length, 0);
    root.dispatch("focusout", element);
    root.dispatch("keydown", element, { key: "Tab" });
    root.dispatch("focusin", element);
    assert.equal(root.body.children[0].popoverVisible, true);
  } finally {
    cleanup();
  }
});

test("Escape, pointerdown, and captured scroll dismiss the visible tooltip", () => {
  const root = new MockRoot();
  const cleanup = initSurfaceTooltips({ root });
  try {
    const element = new MockElement(root);
    setTooltip(element, "Details");
    for (const [event, extra] of [["keydown", { key: "Escape" }], ["pointerdown", {}], ["scroll", {}]]) {
      root.dispatch("keydown", element, { key: "Tab" });
      root.dispatch("focusin", element);
      const tooltip = root.body.children[0];
      assert.equal(tooltip.popoverVisible, true);
      root.dispatch(event, element, extra);
      assert.equal(tooltip.popoverVisible, false);
      assert.equal(element.getAttribute("title"), "Details");
    }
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

test("fallback visibility and cleanup restore state and remove every listener", async () => {
  const root = new MockRoot();
  root.noPopover = true;
  const element = new MockElement(root);
  setTooltip(element, "Details");
  const cleanup = initSurfaceTooltips({ root, delayMs: 10 });
  assert.equal(root.listenerCount(), 9);
  root.dispatch("focusin", element);
  const tooltip = root.body.children[0];
  assert.equal(tooltip.hasAttribute?.("popover") ?? tooltip.getAttribute("popover"), null);
  assert.equal(tooltip.hidden, false);
  root.dispatch("focusout", element);
  assert.equal(tooltip.hidden, true);
  cleanup();
  assert.equal(root.listenerCount(), 0);
  assert.equal(root.body.children.length, 0);
  root.dispatch("focusin", element);
  assert.equal(root.body.children.length, 0);

  const second = initSurfaceTooltips({ root, delayMs: 50 });
  root.dispatch("pointerover", element);
  second();
  await wait(65);
  assert.equal(root.body.children.length, 0, "cleanup cancels a pending hover");
});
