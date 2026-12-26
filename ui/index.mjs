export const PONPOKO_LOADING_SRC = "/__ponpoko/ponpoko-loading.svg";
export const PONPOKO_LOGO_SRC = "/__ponpoko/ponpoko-logo.svg";

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });
}

export function errorMessage(error, fallback = "Unexpected error") {
  if (typeof error === "string") return error.trim() || fallback;
  if (error && typeof error === "object") {
    const message = typeof error.message === "string" ? error.message.trim() : "";
    if (message) return message;
    const code = typeof error.code === "string" ? error.code.trim() : "";
    if (code) return code;
  }
  return fallback;
}

export async function copyToClipboard(text) {
  const value = String(text ?? "");
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch { /* fall through to the textarea fallback */ }
  try {
    if (typeof document === "undefined" || typeof document.createElement !== "function") return false;
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    const mount = document.body ?? document.documentElement;
    if (!mount?.append) return false;
    mount.append(area);
    area.select?.();
    const copied = typeof document.execCommand === "function" ? document.execCommand("copy") === true : false;
    area.remove?.();
    return copied;
  } catch {
    return false;
  }
}

export function createToastManager(options = {}) {
  const maxVisible = Number.isFinite(options.maxVisible) && options.maxVisible > 0 ? Math.floor(options.maxVisible) : 3;
  const defaultDurationMs = Number.isFinite(options.defaultDurationMs) && options.defaultDurationMs >= 0 ? options.defaultDurationMs : 3200;
  const doc = options.document ?? (typeof document === "undefined" ? null : document);
  let root = options.root ?? null;
  const toasts = new Set();

  function ensureRoot() {
    if (root) return root;
    if (!doc || typeof doc.createElement !== "function") return null;
    root = doc.createElement("div");
    root.className = "pp-toast-stack";
    root.setAttribute("role", "status");
    root.setAttribute("aria-live", "polite");
    const mount = doc.body ?? doc.documentElement;
    if (!mount?.append) return null;
    mount.append(root);
    return root;
  }

  function dismiss(entry) {
    if (!toasts.has(entry)) return;
    toasts.delete(entry);
    if (entry.timer) clearTimeout(entry.timer);
    entry.element?.remove?.();
  }

  function show(message, showOptions = {}) {
    const container = ensureRoot();
    if (!container || typeof doc?.createElement !== "function") return () => {};
    const element = doc.createElement("div");
    element.className = "pp-toast";
    const tone = typeof showOptions.tone === "string" ? showOptions.tone : "info";
    element.dataset.tone = tone;
    element.textContent = String(message ?? "");
    container.append(element);
    const durationMs = Number.isFinite(showOptions.durationMs) ? showOptions.durationMs : defaultDurationMs;
    const entry = { element, timer: null };
    toasts.add(entry);
    while (toasts.size > maxVisible) dismiss(toasts.values().next().value);
    if (durationMs > 0) entry.timer = setTimeout(() => dismiss(entry), durationMs);
    return () => dismiss(entry);
  }

  function clear() {
    for (const entry of [...toasts]) dismiss(entry);
  }

  function dispose() {
    clear();
    root?.remove?.();
    root = null;
  }

  return { show, clear, dispose };
}

export function bindCollapsibleSplit(splitEl, toggleBtn, options = {}) {
  const { storage, storageKey, defaultCollapsed = false } = options;
  let collapsed = defaultCollapsed === true;

  function apply() {
    splitEl?.setAttribute?.("data-sidebar-collapsed", collapsed ? "true" : "false");
    toggleBtn?.setAttribute?.("aria-expanded", collapsed ? "false" : "true");
  }

  async function hydrate() {
    if (!storage || !storageKey) return;
    try {
      const stored = await storage.getJson(storageKey, null);
      if (typeof stored === "boolean") { collapsed = stored; apply(); }
    } catch { /* keep the default when storage is unavailable */ }
  }

  function persist() {
    if (!storage || !storageKey) return;
    try { void Promise.resolve(storage.setJson(storageKey, collapsed)).catch(() => {}); } catch { /* ignore */ }
  }

  function setCollapsed(value) {
    collapsed = value === true;
    apply();
    persist();
  }

  function onClick() { setCollapsed(!collapsed); }

  apply();
  toggleBtn?.addEventListener?.("click", onClick);
  void hydrate();

  return {
    setCollapsed,
    isCollapsed: () => collapsed,
    dispose() {
      toggleBtn?.removeEventListener?.("click", onClick);
    },
  };
}

export function openDialog(dialogEl, options = {}) {
  const { triggerEl } = options;
  const doc = dialogEl?.ownerDocument ?? (typeof document === "undefined" ? null : document);
  const view = doc?.defaultView ?? (typeof window === "undefined" ? null : window);
  let closed = false;

  function onBackdrop(event) {
    if (
      event.target === dialogEl ||
      Boolean(event.target?.closest?.("[data-pp-modal-close], [data-dialog-close]"))
    ) {
      close();
    }
  }

  function onKeyDown(event) {
    if (event.key === "Escape") { event.preventDefault?.(); close(); }
  }

  function close() {
    if (closed) return;
    closed = true;
    dialogEl?.removeEventListener?.("click", onBackdrop);
    dialogEl?.removeEventListener?.("close", onNativeClose);
    view?.removeEventListener?.("keydown", onKeyDown);
    if (typeof dialogEl?.close === "function") {
      try { dialogEl.close(); } catch { dialogEl.open = false; }
    } else if (dialogEl) {
      dialogEl.open = false;
      dialogEl.removeAttribute?.("open");
    }
    triggerEl?.focus?.();
  }

  function onNativeClose() {
    close();
  }

  if (typeof dialogEl?.showModal === "function") {
    try { dialogEl.showModal(); } catch { dialogEl.open = true; dialogEl.setAttribute?.("open", ""); }
  } else if (dialogEl) {
    dialogEl.open = true;
    dialogEl.setAttribute?.("open", "");
  }
  dialogEl?.addEventListener?.("click", onBackdrop);
  dialogEl?.addEventListener?.("close", onNativeClose);
  view?.addEventListener?.("keydown", onKeyDown);
  return { close };
}

export function confirmDialog(options = {}) {
  const { title = "Confirm", message = "", confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false } = options;
  const doc = typeof document === "undefined" ? null : document;
  if (!doc || typeof doc.createElement !== "function") return Promise.resolve(false);
  return new Promise((resolve) => {
    const dialog = doc.createElement("dialog");
    dialog.className = "pp-dialog";
    const heading = doc.createElement("h2");
    heading.textContent = String(title);
    const body = doc.createElement("p");
    body.textContent = String(message);
    const actions = doc.createElement("div");
    actions.className = "pp-row";
    const cancel = doc.createElement("button");
    cancel.className = "pp-button";
    cancel.textContent = String(cancelLabel);
    const confirm = doc.createElement("button");
    confirm.className = "pp-button";
    confirm.dataset.variant = danger ? "danger" : "primary";
    confirm.textContent = String(confirmLabel);
    actions.append(cancel, confirm);
    dialog.append(heading, body, actions);
    const mount = doc.body ?? doc.documentElement;
    if (!mount?.append) { resolve(false); return; }
    mount.append(dialog);
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      cancel.removeEventListener?.("click", onCancel);
      confirm.removeEventListener?.("click", onConfirm);
      dialog.removeEventListener?.("close", onClose);
      if (typeof dialog.close === "function") { try { dialog.close(); } catch { /* already closed */ } }
      dialog.remove?.();
      resolve(value);
    };
    function onCancel() { finish(false); }
    function onConfirm() { finish(true); }
    function onClose() { finish(false); }
    cancel.addEventListener?.("click", onCancel);
    confirm.addEventListener?.("click", onConfirm);
    dialog.addEventListener?.("close", onClose);
    if (typeof dialog.showModal === "function") {
      try { dialog.showModal(); } catch { dialog.open = true; dialog.setAttribute?.("open", ""); }
    } else {
      dialog.open = true;
      dialog.setAttribute?.("open", "");
    }
    confirm.focus?.();
  });
}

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

const SCROLL_NAV_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

function isScrollableCandidate(el) {
  if (!el || el.nodeType !== 1) return false;
  if ((el.scrollHeight || 0) > (el.clientHeight || 0) + 1) return true;
  if ((el.scrollWidth || 0) > (el.clientWidth || 0) + 1) return true;
  return Boolean(el.matches?.(".pp-pane-body, [data-pp-scroll-preserve]"));
}

function captureScrollSnapshot(target, boundary, onlyScrolled = false) {
  const seen = new Set();
  const snapshot = [];
  let node = target?.nodeType === 1 ? target : target?.parentElement;
  while (node && node.nodeType === 1) {
    if (!seen.has(node) && isScrollableCandidate(node)) {
      const top = Number(node.scrollTop) || 0;
      const left = Number(node.scrollLeft) || 0;
      if (!onlyScrolled || top > 0 || left > 0) {
        seen.add(node);
        snapshot.push({ el: node, top, left });
      }
    }
    if (boundary && node === boundary) break;
    node = node.parentElement;
  }
  return snapshot;
}

function restoreScrollSnapshot(snapshot) {
  for (const item of snapshot) {
    if (!item.el || item.el.isConnected === false) continue;
    if (item.top > 0 && item.el.scrollTop !== item.top) item.el.scrollTop = item.top;
    if (item.left > 0 && item.el.scrollLeft !== item.left) item.el.scrollLeft = item.left;
  }
}

export function preserveScroll(container, fn) {
  const snapshot = captureScrollSnapshot(container, null, false);
  const result = fn();
  restoreScrollSnapshot(snapshot);
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => restoreScrollSnapshot(snapshot));
  }
  return result;
}

export function replaceHtmlPreservingScroll(container, html) {
  return preserveScroll(container, () => {
    container.innerHTML = html;
  });
}

export function bindAppLayout(root, options = {}) {
  const doc = root?.nodeType === 9 ? root : (root?.ownerDocument ?? (typeof document === "undefined" ? null : document));
  const view = doc?.defaultView ?? (typeof window === "undefined" ? null : window);
  const scope = root ?? doc;
  const app = scope?.matches?.(".pp-app") ? scope : (scope?.querySelector?.(".pp-app") ?? null);
  const cleanups = [];
  const narrowMedia = typeof view?.matchMedia === "function" ? view.matchMedia("(max-width: 1040px)") : null;
  let isNarrow = narrowMedia?.matches === true;
  const state = {
    sidebar: app?.dataset?.ppSidebarCollapsed === "true",
    inspector: app?.dataset?.ppInspectorCollapsed === "true",
    drawer: app?.dataset?.ppDrawerOpen === "true",
  };
  const desktop = { sidebar: state.sidebar, inspector: state.inspector };
  if (isNarrow) {
    state.sidebar = true;
    state.inspector = true;
  }
  let scrimEl = null;

  function syncScrim() {
    if (!app || typeof doc?.createElement !== "function") return;
    const showScrim = isNarrow && (!state.sidebar || !state.inspector);
    if (showScrim && !scrimEl) {
      scrimEl = doc.createElement("div");
      scrimEl.className = "pp-drawer-scrim";
      scrimEl.addEventListener?.("click", () => {
        state.sidebar = true;
        state.inspector = true;
        apply();
      });
      app.append?.(scrimEl);
    } else if (!showScrim && scrimEl) {
      scrimEl.remove?.();
      scrimEl = null;
    }
  }

  function apply() {
    if (!app?.dataset) return;
    app.dataset.ppSidebarCollapsed = state.sidebar ? "true" : "false";
    app.dataset.ppInspectorCollapsed = state.inspector ? "true" : "false";
    app.dataset.ppDrawerOpen = state.drawer ? "true" : "false";
    for (const button of scope?.querySelectorAll?.("[data-pp-toggle='sidebar']") ?? []) {
      button.setAttribute("aria-expanded", state.sidebar ? "false" : "true");
    }
    for (const button of scope?.querySelectorAll?.("[data-pp-toggle='inspector']") ?? []) {
      button.setAttribute("aria-expanded", state.inspector ? "false" : "true");
    }
    for (const button of scope?.querySelectorAll?.("[data-pp-toggle='drawer']") ?? []) {
      button.setAttribute("aria-expanded", state.drawer ? "true" : "false");
    }
    syncScrim();
  }

  function toggleSidebar(force) {
    state.sidebar = typeof force === "boolean" ? force : !state.sidebar;
    if (isNarrow && !state.sidebar) state.inspector = true;
    if (!isNarrow) desktop.sidebar = state.sidebar;
    apply();
    return state.sidebar;
  }

  function toggleInspector(force) {
    state.inspector = typeof force === "boolean" ? force : !state.inspector;
    if (isNarrow && !state.inspector) state.sidebar = true;
    if (!isNarrow) desktop.inspector = state.inspector;
    apply();
    return state.inspector;
  }

  function toggleDrawer(force) {
    state.drawer = typeof force === "boolean" ? force : !state.drawer;
    apply();
    return state.drawer;
  }

  let openDialogHandle = null;

  function openModal(target) {
    const dialog = typeof target === "string"
      ? scope?.querySelector?.(target) ?? doc?.querySelector?.(target)
      : target ?? scope?.querySelector?.("dialog.pp-dialog") ?? doc?.querySelector?.("dialog.pp-dialog");
    if (!dialog) return null;
    openDialogHandle?.close?.();
    openDialogHandle = openDialog(dialog, { triggerEl: options.triggerEl ?? null });
    return openDialogHandle;
  }

  function closeModal() {
    openDialogHandle?.close?.();
    openDialogHandle = null;
  }

  function onClick(event) {
    const target = event.target;
    if (typeof target?.closest !== "function") return;
    const toggle = target.closest("[data-pp-toggle]");
    if (toggle) {
      const kind = toggle.getAttribute("data-pp-toggle");
      if (kind === "sidebar") { toggleSidebar(); return; }
      if (kind === "inspector") { toggleInspector(); return; }
      if (kind === "drawer") { toggleDrawer(); return; }
    }
    const opener = target.closest("[data-pp-modal-open]");
    if (opener) {
      const selector = opener.getAttribute("data-pp-modal-open");
      openModal(selector && selector !== "true" ? selector : undefined);
      return;
    }
    if (target.closest("[data-pp-modal-close]")) closeModal();
  }

  function isEditableTarget(target) {
    const tag = typeof target?.tagName === "string" ? target.tagName.toUpperCase() : "";
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable === true;
  }

  function onKeyDown(event) {
    if (!app) return;
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
    if (isEditableTarget(event.target)) return;
    const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
    if (key === "b") { event.preventDefault?.(); toggleSidebar(); }
    else if (key === "i") { event.preventDefault?.(); toggleInspector(); }
  }

  scope?.addEventListener?.("click", onClick);
  cleanups.push(() => scope?.removeEventListener?.("click", onClick));
  if (app) {
    view?.addEventListener?.("keydown", onKeyDown);
    cleanups.push(() => view?.removeEventListener?.("keydown", onKeyDown));
  }

  if (narrowMedia) {
    const onMediaChange = (event) => {
      const nextNarrow = Boolean(event?.matches);
      if (nextNarrow === isNarrow) return;
      if (nextNarrow) {
        desktop.sidebar = state.sidebar;
        desktop.inspector = state.inspector;
        isNarrow = true;
        state.sidebar = true;
        state.inspector = true;
      } else {
        isNarrow = false;
        state.sidebar = desktop.sidebar;
        state.inspector = desktop.inspector;
      }
      apply();
    };
    if (typeof narrowMedia.addEventListener === "function") {
      narrowMedia.addEventListener("change", onMediaChange);
      cleanups.push(() => narrowMedia.removeEventListener("change", onMediaChange));
    } else if (typeof narrowMedia.addListener === "function") {
      narrowMedia.addListener(onMediaChange);
      cleanups.push(() => narrowMedia.removeListener(onMediaChange));
    }
  }

  const cleanupTooltips = initSurfaceTooltips({ root: doc ?? undefined });
  cleanups.push(cleanupTooltips);

  const observeTarget = app ?? scope;
  let pendingScroll = null;
  function clearPendingScroll() {
    if (!pendingScroll) return;
    if (pendingScroll.timerId) clearTimeout(pendingScroll.timerId);
    if (pendingScroll.rafId && typeof view?.cancelAnimationFrame === "function") {
      view.cancelAnimationFrame(pendingScroll.rafId);
    }
    pendingScroll = null;
  }
  function snapshotForEvent(event) {
    const target = event?.target;
    if (!target || target.closest?.("a[href], [role='tab']")) return;
    const snapshot = captureScrollSnapshot(target, observeTarget, true);
    if (!snapshot.length) return;
    clearPendingScroll();
    const timerId = setTimeout(clearPendingScroll, 180);
    pendingScroll = { snapshot, expiresAt: Date.now() + 180, timerId, rafId: null };
  }
  function onScrollIntent(event) {
    if (event.type === "keydown") {
      if (!SCROLL_NAV_KEYS.has(event.key) || isEditableTarget(event.target)) return;
    }
    clearPendingScroll();
  }
  if (observeTarget && typeof observeTarget.addEventListener === "function") {
    observeTarget.addEventListener("pointerdown", snapshotForEvent, true);
    observeTarget.addEventListener("click", snapshotForEvent, true);
    observeTarget.addEventListener("change", snapshotForEvent, true);
    observeTarget.addEventListener("wheel", onScrollIntent, { capture: true, passive: true });
    observeTarget.addEventListener("touchmove", onScrollIntent, { capture: true, passive: true });
    observeTarget.addEventListener("keydown", onScrollIntent, true);
    cleanups.push(() => {
      observeTarget.removeEventListener("pointerdown", snapshotForEvent, true);
      observeTarget.removeEventListener("click", snapshotForEvent, true);
      observeTarget.removeEventListener("change", snapshotForEvent, true);
      observeTarget.removeEventListener("wheel", onScrollIntent, true);
      observeTarget.removeEventListener("touchmove", onScrollIntent, true);
      observeTarget.removeEventListener("keydown", onScrollIntent, true);
      clearPendingScroll();
    });
  }
  const Observer = view?.MutationObserver ?? globalThis.MutationObserver;
  if (observeTarget && typeof Observer === "function" && observeTarget.nodeType) {
    const observer = new Observer(() => {
      if (!pendingScroll) return;
      if (Date.now() > pendingScroll.expiresAt) {
        clearPendingScroll();
        return;
      }
      const { snapshot } = pendingScroll;
      restoreScrollSnapshot(snapshot);
      if (typeof view?.requestAnimationFrame === "function" && !pendingScroll.rafId) {
        pendingScroll.rafId = view.requestAnimationFrame(() => {
          if (pendingScroll) pendingScroll.rafId = null;
          restoreScrollSnapshot(snapshot);
        });
      }
    });
    observer.observe(observeTarget, { childList: true, subtree: true });
    cleanups.push(() => observer.disconnect());
  }

  cleanups.push(() => {
    scrimEl?.remove?.();
    scrimEl = null;
  });

  apply();

  return {
    toggleSidebar,
    toggleInspector,
    toggleDrawer,
    openModal,
    closeModal,
    isSidebarCollapsed: () => state.sidebar,
    isInspectorCollapsed: () => state.inspector,
    isDrawerOpen: () => state.drawer,
    dispose() {
      closeModal();
      for (const cleanup of cleanups.splice(0)) {
        try { cleanup(); } catch { /* cleanup must never throw */ }
      }
    },
  };
}

export const initAppShell = bindAppLayout;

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
