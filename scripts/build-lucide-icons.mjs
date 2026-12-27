import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sdkRoot = resolve(here, "..");
const iconsOutDir = join(sdkRoot, "ui", "icons");

const sourceDir = process.argv[2];
if (!sourceDir) {
  console.error("Usage: node scripts/build-lucide-icons.mjs <path-to-lucide-static-package>");
  process.exit(1);
}

const toPascal = (kebab) =>
  kebab
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");

const extractInnerSvg = (svg) => {
  const start = svg.indexOf(">", svg.indexOf("<svg"));
  const end = svg.lastIndexOf("</svg>");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Malformed SVG");
  }
  return svg
    .slice(start + 1, end)
    .replace(/\r?\n\s*/g, "")
    .replace(/\s+\/>/g, "/>")
    .trim();
};

const iconFiles = (await readdir(join(sourceDir, "icons")))
  .filter((name) => name.endsWith(".svg"))
  .sort();

const buckets = new Map();
const seenExports = new Set();

for (const file of iconFiles) {
  const kebab = file.slice(0, -4);
  let exportName = toPascal(kebab);
  if (/^\d/.test(exportName)) exportName = `Icon${exportName}`;
  if (seenExports.has(exportName)) continue;
  seenExports.add(exportName);
  const svg = await readFile(join(sourceDir, "icons", file), "utf8");
  const inner = extractInnerSvg(svg);
  const bucket = /^[a-z]/i.test(exportName) ? exportName[0].toLowerCase() : "_";
  if (!buckets.has(bucket)) buckets.set(bucket, []);
  buckets.get(bucket).push({ exportName, kebab, inner });
}

await rm(iconsOutDir, { recursive: true, force: true });
await mkdir(iconsOutDir, { recursive: true });

const bucketKeys = [...buckets.keys()].sort();
let maxLines = 0;

for (const key of bucketKeys) {
  const entries = buckets.get(key);
  const mjsLines = entries.map(
    ({ exportName, inner }) => `export const ${exportName} = ${JSON.stringify(inner)};`,
  );
  const dtsLines = [
    'import type { IconData } from "../icons.mjs";',
    ...entries.map(({ exportName }) => `export declare const ${exportName}: IconData;`),
  ];
  maxLines = Math.max(maxLines, mjsLines.length, dtsLines.length);
  await writeFile(join(iconsOutDir, `${key}.mjs`), `${mjsLines.join("\n")}\n`, "utf8");
  await writeFile(join(iconsOutDir, `${key}.d.mts`), `${dtsLines.join("\n")}\n`, "utf8");
}

const desiredAliases = [
  ["Sidebar", "PanelLeft"],
  ["Close", "X"],
  ["Add", "Plus"],
  ["Edit", "Pencil"],
  ["Delete", "Trash2"],
  ["Remove", "Trash2"],
  ["Refresh", "RefreshCw"],
  ["More", "Ellipsis"],
  ["MoreVertical", "EllipsisVertical"],
  ["MoreHorizontal", "Ellipsis"],
  ["AlertTriangle", "TriangleAlert"],
  ["AlertCircle", "CircleAlert"],
  ["CheckCircle", "CircleCheck"],
  ["XCircle", "CircleX"],
  ["HelpCircle", "CircleHelp"],
  ["Home", "House"],
  ["BarChart", "ChartBar"],
  ["LineChart", "ChartLine"],
  ["PieChart", "ChartPie"],
  ["Candlestick", "ChartCandlestick"],
  ["Filter", "Funnel"],
  ["Sort", "ArrowUpDown"],
];

const activeAliases = desiredAliases.filter(
  ([alias, target]) => !seenExports.has(alias) && seenExports.has(target),
);

const reexportsMjs = bucketKeys.map((key) => `export * from "./icons/${key}.mjs";`).join("\n");
const aliasImports = activeAliases.length
  ? activeAliases
      .map(([alias, target]) => {
        const bucket = target[0].toLowerCase();
        return `export { ${target} as ${alias} } from "./icons/${bucket}.mjs";`;
      })
      .join("\n")
  : "";

const iconsMjs = `${reexportsMjs}
${aliasImports ? `\n${aliasImports}\n` : ""}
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
    ? \`pp-icon \${options.className.trim()}\`
    : "pp-icon";
  const label = typeof options.label === "string" ? options.label.trim() : "";
  const a11y = label
    ? \`role="img" aria-label="\${escapeAttr(label)}"\`
    : 'aria-hidden="true"';
  return \`<svg xmlns="\${SVG_NS}" width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="\${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" class="\${escapeAttr(className)}" \${a11y}>\${inner}</svg>\`;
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
    ? \`pp-icon \${options.className.trim()}\`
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
`;

const reexportsDts = bucketKeys.map((key) => `export * from "./icons/${key}.mjs";`).join("\n");
const aliasDts = activeAliases
  .map(([alias, target]) => {
    const bucket = target[0].toLowerCase();
    return `export { ${target} as ${alias} } from "./icons/${bucket}.mjs";`;
  })
  .join("\n");

const iconsDts = `export type IconData = string;

export interface IconOptions {
  size?: number;
  strokeWidth?: number;
  className?: string;
  label?: string;
  document?: Document;
}

export declare function renderIconSvg(iconData: IconData, options?: IconOptions): string;
export declare function renderIcon(iconData: IconData, options?: IconOptions): SVGSVGElement;

${reexportsDts}
${aliasDts ? `\n${aliasDts}\n` : ""}`;

await writeFile(join(sdkRoot, "ui", "icons.mjs"), iconsMjs, "utf8");
await writeFile(join(sdkRoot, "ui", "icons.d.mts"), iconsDts, "utf8");
await copyFile(join(sourceDir, "LICENSE"), join(sdkRoot, "LUCIDE-LICENSE.txt"));

console.log(
  `Generated ${seenExports.size} Lucide icons across ${bucketKeys.length} buckets (max ${maxLines} lines/file), ${activeAliases.length} aliases.`,
);
