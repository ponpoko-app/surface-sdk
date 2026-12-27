export type IconData = string;

export interface IconOptions {
  size?: number;
  strokeWidth?: number;
  className?: string;
  label?: string;
  document?: Document;
}

export declare function renderIconSvg(iconData: IconData, options?: IconOptions): string;
export declare function renderIcon(iconData: IconData, options?: IconOptions): SVGSVGElement;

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
