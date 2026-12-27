export const HOST_COLOR_ROLES = [
  "canvas", "sunken", "surface", "panel", "raised", "floating", "backdrop",
  "text", "muted", "subtle", "disabled", "link", "link-hover",
  "accent", "accent-secondary", "accent-hover", "accent-active", "accent-soft", "accent-border", "on-accent",
  "accent-secondary-soft", "accent-secondary-border", "on-accent-secondary",
  "control-bg", "control-hover", "control-active", "control-border",
  "hover", "active", "selection",
  "success", "warning", "danger", "info",
  "success-soft", "success-border", "on-success",
  "warning-soft", "warning-border", "on-warning",
  "danger-soft", "danger-border", "on-danger",
  "info-soft", "info-border", "on-info",
  "neutral", "neutral-soft", "neutral-border", "on-neutral",
  "cat-1", "cat-2", "cat-3", "cat-4", "cat-5", "cat-6", "cat-7", "cat-8",
  "cat-1-soft", "cat-2-soft", "cat-3-soft", "cat-4-soft", "cat-5-soft", "cat-6-soft", "cat-7-soft", "cat-8-soft",
  "cat-1-border", "cat-2-border", "cat-3-border", "cat-4-border", "cat-5-border", "cat-6-border", "cat-7-border", "cat-8-border",
  "chart-grid", "chart-axis", "chart-tooltip-bg",
  "diff-add", "diff-add-soft", "diff-del", "diff-del-soft", "diff-change", "diff-change-soft",
  "syntax-keyword", "syntax-string", "syntax-number", "syntax-function", "syntax-type", "syntax-comment", "syntax-operator", "syntax-punctuation",
  "border", "ring", "overlay", "border-subtle", "border-strong", "row-alt",
  "mark-bg", "mark-fg", "kbd-bg", "kbd-border", "scrollbar-thumb", "scrollbar-thumb-hover",
];

const TYPOGRAPHY_ROLES = [
  ["font", "--pp-font"],
  ["fontMono", "--pp-font-mono"],
  ["sizeBody", "--pp-size-body"],
  ["sizeUi", "--pp-size-ui"],
  ["sizeCode", "--pp-size-code"],
];

function toCamel(role) {
  return role.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

export function readHostThemeColors(root = typeof document === "undefined" ? null : document.documentElement) {
  const view = root?.ownerDocument?.defaultView ?? (typeof window === "undefined" ? null : window);
  const computed = root && typeof view?.getComputedStyle === "function" ? view.getComputedStyle(root) : null;
  const readVar = (name) => {
    const fromComputed = computed?.getPropertyValue?.(name)?.trim?.() ?? "";
    if (fromComputed) return fromComputed;
    return root?.style?.getPropertyValue?.(name)?.trim?.() ?? "";
  };

  const schemeAttr = root?.dataset?.ppHostTheme;
  const schemeToken = readVar("--pp-scheme");
  const scheme = schemeAttr === "dark" || schemeAttr === "light"
    ? schemeAttr
    : (schemeToken === "dark" || schemeToken === "light" ? schemeToken : "light");

  const tokens = {};
  const result = { scheme, tokens };

  for (const role of HOST_COLOR_ROLES) {
    const cssVar = `--pp-${role}`;
    const value = readVar(cssVar) || readVar(`--pp-host-${role}`);
    tokens[cssVar] = value;
    result[toCamel(role)] = value;
  }

  for (const [prop, cssVar] of TYPOGRAPHY_ROLES) {
    const value = readVar(cssVar);
    tokens[cssVar] = value;
    result[prop] = value;
  }

  return result;
}

export function watchHostThemeColors(client, callback, options = {}) {
  if (typeof callback !== "function") {
    throw new TypeError("watchHostThemeColors requires a callback function.");
  }
  const root = options.root ?? (typeof document === "undefined" ? null : document.documentElement);
  const immediate = options.immediate !== false;
  if (immediate) callback(readHostThemeColors(root));
  if (!client || typeof client.onPalette !== "function") return () => {};
  return client.onPalette(() => {
    callback(readHostThemeColors(root));
  });
}
