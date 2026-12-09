export const PONPOKO_LOADING_SRC = "/__ponpoko/ponpoko-loading.svg";
export const PONPOKO_LOGO_SRC = "/__ponpoko/ponpoko-logo.svg";

export function setFieldError(input, message, error) {
  if (!input.id || !message.id) throw new TypeError("The input and its error message need unique IDs.");
  const descriptions = new Set((input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean));
  if (error) descriptions.add(message.id);
  else descriptions.delete(message.id);
  if (descriptions.size) input.setAttribute("aria-describedby", [...descriptions].join(" "));
  else input.removeAttribute("aria-describedby");
  if (error) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
  message.hidden = !error;
  message.textContent = error;
}

export function setStatus(region, state, message) {
  region.dataset.state = state;
  region.textContent = message;
}

export function setButtonBusy(button, busy, label, busyLabel) {
  button.disabled = busy;
  if (busy) button.setAttribute("aria-busy", "true");
  else button.removeAttribute("aria-busy");
  button.textContent = busy ? busyLabel : label;
}

function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function ponpokoLoaderSrc() {
  return prefersReducedMotion() ? PONPOKO_LOGO_SRC : PONPOKO_LOADING_SRC;
}

export function createPonpokoLoader(options = {}) {
  const size = Number.isFinite(options.size) && options.size > 0 ? options.size : undefined;
  const label = typeof options.label === "string" ? options.label : "";
  const compact = options.compact === true;
  const root = document.createElement("div");
  root.className = "pp-loader";
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");
  if (compact) root.dataset.compact = "true";
  if (size) root.style.setProperty("--pp-loader-size", `${size}px`);
  const image = document.createElement("img");
  image.className = "pp-loader-img";
  image.src = ponpokoLoaderSrc();
  image.alt = "";
  image.decoding = "async";
  image.width = size ?? (compact ? 20 : 32);
  image.height = size ?? (compact ? 20 : 32);
  root.append(image);
  if (label) {
    const text = document.createElement("span");
    text.className = "pp-loader-label";
    text.textContent = label;
    root.append(text);
  }
  return root;
}

function escapeAttribute(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });
}

function escapeText(value) {
  return String(value).replace(/[&<>]/g, (character) => {
    switch (character) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      default: return "&gt;";
    }
  });
}

export function ponpokoLoaderHtml(options = {}) {
  const size = Number.isFinite(options.size) && options.size > 0 ? Math.round(options.size) : undefined;
  const label = typeof options.label === "string" ? options.label : "";
  const compact = options.compact === true;
  const dimension = size ?? (compact ? 20 : 32);
  const attributes = [
    'class="pp-loader"',
    'role="status"',
    'aria-live="polite"',
    compact ? 'data-compact="true"' : "",
    size ? `style="--pp-loader-size:${dimension}px"` : "",
  ].filter(Boolean).join(" ");
  const image = `<img class="pp-loader-img" src="${escapeAttribute(ponpokoLoaderSrc())}" alt="" width="${dimension}" height="${dimension}" decoding="async">`;
  const text = label ? `<span class="pp-loader-label">${escapeText(label)}</span>` : "";
  return `<div ${attributes}>${image}${text}</div>`;
}
