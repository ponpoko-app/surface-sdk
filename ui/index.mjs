export const PONPOKO_LOADING_SRC = "/__ponpoko/ponpoko-loading.svg";
export const PONPOKO_LOGO_SRC = "/__ponpoko/ponpoko-logo.svg";

let tooltipIdSeq = 0;

export function setTooltip(element, text) {
  const value = text == null ? "" : String(text);
  if (value) {
    element.setAttribute("data-pp-tooltip", value);
    element.setAttribute("title", value);
  } else {
    element.removeAttribute("data-pp-tooltip");
    element.removeAttribute("title");
  }
}

export function initSurfaceTooltips(options = {}) {
  const root = options.root ?? (typeof document === "undefined" ? null : document);
  if (!root || typeof root.addEventListener !== "function") return () => {};
  const document = root.ownerDocument ?? root;
  const view = document.defaultView ?? globalThis.window;
  const configuredDelay = Number(options.delayMs);
  const delay = Number.isFinite(configuredDelay) && configuredDelay >= 0 ? configuredDelay : 150;
  let tooltip;
  let active;
  let pending;
  let usesPopover = false;
  let pointerActive = false;

  function textFor(element) {
    const explicit = element.getAttribute("data-pp-tooltip");
    if (explicit) return explicit;
    if (element.matches(".pp-truncate") && element.scrollWidth <= element.clientWidth) return "";
    return element.getAttribute("data-pp-title-backup")
      ?? element.getAttribute("title")
      ?? element.getAttribute("aria-description")
      ?? (element.matches(".pp-truncate") ? element.textContent?.trim() : "");
  }

  function anchorFor(event) {
    const target = event.target;
    const element = typeof target?.closest === "function"
      ? target.closest("[data-pp-tooltip], .pp-truncate")
      : null;
    return element && textFor(element) ? element : null;
  }

  function cancelPending() {
    if (pending) clearTimeout(pending.timer);
    pending = undefined;
  }

  function restoreTitle(element, title) {
    if (title !== null && title !== undefined) element.setAttribute("title", title);
    element.removeAttribute("data-pp-title-backup");
  }

  function hide() {
    cancelPending();
    if (!active) return;
    restoreTitle(active.element, active.title);
    if (active.describedByAdded) {
      const descriptions = (active.element.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(token => token && token !== tooltip.id);
      if (descriptions.length) active.element.setAttribute("aria-describedby", descriptions.join(" "));
      else active.element.removeAttribute("aria-describedby");
    }
    if (usesPopover) {
      try { tooltip.hidePopover(); } catch { /* The popover may already be closed. */ }
    } else {
      tooltip.hidden = true;
    }
    active = undefined;
  }

  function position(element) {
    if (!tooltip?.style || typeof element.getBoundingClientRect !== "function") return;
    const anchor = element.getBoundingClientRect();
    const bounds = tooltip.getBoundingClientRect?.() ?? {};
    const width = bounds.width || tooltip.offsetWidth || 0;
    const height = bounds.height || tooltip.offsetHeight || 0;
    const viewportWidth = view?.innerWidth ?? document.documentElement?.clientWidth ?? 1024;
    const viewportHeight = view?.innerHeight ?? document.documentElement?.clientHeight ?? 768;
    const left = Math.max(8, Math.min(viewportWidth - width - 8, anchor.left + (anchor.width - width) / 2));
    const preferred = anchor.top - height - 8;
    const top = preferred >= 8 ? preferred : anchor.bottom + 8;
    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.style.top = `${Math.round(Math.max(8, Math.min(viewportHeight - height - 8, top)))}px`;
  }

  function show(element) {
    cancelPending();
    const text = textFor(element);
    if (!text) return hide();
    if (active?.element === element) return;
    hide();
    if (!tooltip) {
      if (typeof document.createElement !== "function") return;
      tooltip = document.createElement("div");
      tooltip.id = `pp-tooltip-${++tooltipIdSeq}`;
      tooltip.className = "pp-tooltip";
      tooltip.setAttribute("role", "tooltip");
      usesPopover = typeof tooltip.showPopover === "function" && typeof tooltip.hidePopover === "function";
      if (usesPopover) tooltip.setAttribute("popover", "manual");
      else tooltip.hidden = true;
      const mount = document.body ?? document.documentElement ?? (root === document ? null : root);
      if (!mount?.append) return;
      mount.append(tooltip);
    }
    tooltip.textContent = text;
    const title = element.getAttribute("title");
    if (title !== null && title !== undefined) {
      element.setAttribute("data-pp-title-backup", title);
      element.removeAttribute("title");
    }
    const descriptions = new Set((element.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean));
    const describedByAdded = !descriptions.has(tooltip.id);
    descriptions.add(tooltip.id);
    element.setAttribute("aria-describedby", [...descriptions].join(" "));
    active = { element, title, describedByAdded };
    if (usesPopover) tooltip.showPopover();
    else tooltip.hidden = false;
    position(element);
  }

  function schedule(element) {
    if (active?.element === element) return;
    cancelPending();
    pending = { element, timer: setTimeout(() => show(element), delay) };
  }

  function onPointerOver(event) {
    const element = anchorFor(event);
    if (element && !element.contains?.(event.relatedTarget)) schedule(element);
  }

  function onPointerOut(event) {
    const element = event.target?.closest?.("[data-pp-tooltip], .pp-truncate");
    if (!element || element.contains?.(event.relatedTarget)) return;
    if (pending?.element === element) cancelPending();
    if (active?.element === element) hide();
  }

  function onFocusIn(event) {
    const element = anchorFor(event);
    if (!element || pointerActive) return;
    show(element);
  }

  function onFocusOut(event) {
    const element = event.target?.closest?.("[data-pp-tooltip], .pp-truncate");
    if (!element || element.contains?.(event.relatedTarget)) return;
    if (pending?.element === element) cancelPending();
    if (active?.element === element) hide();
  }

  function onKeyDown(event) {
    if (event.key === "Escape") hide();
  }

  function onDismiss() { hide(); }
  function onPointerDown() { pointerActive = true; }
  function onModalityKeyDown() { pointerActive = false; }

  root.addEventListener("pointerover", onPointerOver);
  root.addEventListener("pointerout", onPointerOut);
  root.addEventListener("focusin", onFocusIn);
  root.addEventListener("focusout", onFocusOut);
  root.addEventListener("keydown", onKeyDown);
  root.addEventListener("pointerdown", onDismiss);
  root.addEventListener("pointerdown", onPointerDown, true);
  root.addEventListener("keydown", onModalityKeyDown, true);
  root.addEventListener("scroll", onDismiss, true);

  return () => {
    hide();
    root.removeEventListener("pointerover", onPointerOver);
    root.removeEventListener("pointerout", onPointerOut);
    root.removeEventListener("focusin", onFocusIn);
    root.removeEventListener("focusout", onFocusOut);
    root.removeEventListener("keydown", onKeyDown);
    root.removeEventListener("pointerdown", onDismiss);
    root.removeEventListener("pointerdown", onPointerDown, true);
    root.removeEventListener("keydown", onModalityKeyDown, true);
    root.removeEventListener("scroll", onDismiss, true);
    tooltip?.remove();
    tooltip = undefined;
  };
}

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
