export * from "./icons/a.mjs";
export * from "./icons/b.mjs";
export * from "./icons/c.mjs";
export * from "./icons/d.mjs";
export * from "./icons/e.mjs";
export * from "./icons/f.mjs";
export * from "./icons/g.mjs";
export * from "./icons/h.mjs";
export * from "./icons/i.mjs";
export * from "./icons/j.mjs";
export * from "./icons/k.mjs";
export * from "./icons/l.mjs";
export * from "./icons/m.mjs";
export * from "./icons/n.mjs";
export * from "./icons/o.mjs";
export * from "./icons/p.mjs";
export * from "./icons/q.mjs";
export * from "./icons/r.mjs";
export * from "./icons/s.mjs";
export * from "./icons/t.mjs";
export * from "./icons/u.mjs";
export * from "./icons/v.mjs";
export * from "./icons/w.mjs";
export * from "./icons/x.mjs";
export * from "./icons/z.mjs";

export { X as Close } from "./icons/x.mjs";
export { Plus as Add } from "./icons/p.mjs";
export { Trash2 as Remove } from "./icons/t.mjs";
export { RefreshCw as Refresh } from "./icons/r.mjs";
export { Ellipsis as More } from "./icons/e.mjs";
export { ChartCandlestick as Candlestick } from "./icons/c.mjs";
export { ArrowUpDown as Sort } from "./icons/a.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";

function escapeAttr(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });
}

function normalizeSize(size) {
  const num = Number(size);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : 16;
}

function normalizeStroke(strokeWidth) {
  const num = Number(strokeWidth);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : 1.75;
}

export function renderIconSvg(iconData, options = {}) {
  const inner = typeof iconData === "string" ? iconData : "";
  const size = normalizeSize(options.size);
  const strokeWidth = normalizeStroke(options.strokeWidth);
  const className = typeof options.className === "string" && options.className.trim()
    ? `pp-icon ${options.className.trim()}`
    : "pp-icon";
  const label = typeof options.label === "string" ? options.label.trim() : "";
  const a11y = label
    ? `role="img" aria-label="${escapeAttr(label)}"`
    : 'aria-hidden="true"';
  return `<svg xmlns="${SVG_NS}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" class="${escapeAttr(className)}" ${a11y}>${inner}</svg>`;
}

export function renderIcon(iconData, options = {}) {
  const doc = options.document ?? (typeof document === "undefined" ? null : document);
  if (!doc || typeof doc.createElementNS !== "function") {
    throw new Error("renderIcon requires a DOM Document; use renderIconSvg() for string rendering.");
  }
  const svg = doc.createElementNS(SVG_NS, "svg");
  const size = normalizeSize(options.size);
  const strokeWidth = normalizeStroke(options.strokeWidth);
  const className = typeof options.className === "string" && options.className.trim()
    ? `pp-icon ${options.className.trim()}`
    : "pp-icon";
  const label = typeof options.label === "string" ? options.label.trim() : "";
  svg.setAttribute("xmlns", SVG_NS);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", className);
  if (label) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
  } else {
    svg.setAttribute("aria-hidden", "true");
  }
  svg.innerHTML = typeof iconData === "string" ? iconData : "";
  return svg;
}
