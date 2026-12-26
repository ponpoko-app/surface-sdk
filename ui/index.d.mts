export declare const PONPOKO_LOADING_SRC: "/__ponpoko/ponpoko-loading.svg";
export declare const PONPOKO_LOGO_SRC: "/__ponpoko/ponpoko-logo.svg";

export interface PonpokoLoaderOptions {
  size?: number;
  label?: string;
  compact?: boolean;
}

export interface SurfaceTooltipOptions {
  root?: Document | HTMLElement;
  delayMs?: number;
}

export declare function setTooltip(element: HTMLElement, text: string | null | undefined): void;
export declare function initSurfaceTooltips(options?: SurfaceTooltipOptions): () => void;
export declare function setFieldError(input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, message: HTMLElement, error: string): void;
export declare function setStatus(region: HTMLElement, state: "idle" | "loading" | "empty" | "success" | "warning" | "error", message: string): void;
export declare function setButtonBusy(button: HTMLButtonElement, busy: boolean, label: string, busyLabel: string): void;
export declare function ponpokoLoaderSrc(): string;
export declare function createPonpokoLoader(options?: PonpokoLoaderOptions): HTMLElement;
export declare function ponpokoLoaderHtml(options?: PonpokoLoaderOptions): string;

export declare function escapeHtml(value: unknown): string;
export declare function errorMessage(error: unknown, fallback?: string): string;
export declare function copyToClipboard(text: string): Promise<boolean>;

export interface ToastManagerOptions {
  root?: HTMLElement | null;
  document?: Document;
  maxVisible?: number;
  defaultDurationMs?: number;
}

export interface ToastShowOptions {
  tone?: "info" | "success" | "error" | "warning";
  durationMs?: number;
}

export interface ToastManager {
  show(message: string, options?: ToastShowOptions): () => void;
  clear(): void;
  dispose(): void;
}

export declare function createToastManager(options?: ToastManagerOptions): ToastManager;

export interface CollapsibleSplitOptions {
  storage?: { getJson<T>(key: string, fallback: T): Promise<T>; setJson(key: string, value: unknown): Promise<void> };
  storageKey?: string;
  defaultCollapsed?: boolean;
}

export interface CollapsibleSplitHandle {
  setCollapsed(value: boolean): void;
  isCollapsed(): boolean;
  dispose(): void;
}

export declare function bindCollapsibleSplit(
  splitEl: HTMLElement,
  toggleBtn: HTMLElement,
  options?: CollapsibleSplitOptions,
): CollapsibleSplitHandle;

export interface AppLayoutOptions {
  triggerEl?: HTMLElement | null;
}

export interface AppLayoutHandle {
  toggleSidebar(force?: boolean): boolean;
  toggleInspector(force?: boolean): boolean;
  toggleDrawer(force?: boolean): boolean;
  openModal(target?: string | HTMLDialogElement): OpenDialogHandle | null;
  closeModal(): void;
  isSidebarCollapsed(): boolean;
  isInspectorCollapsed(): boolean;
  isDrawerOpen(): boolean;
  dispose(): void;
}

export declare function bindAppLayout(root?: Document | HTMLElement | null, options?: AppLayoutOptions): AppLayoutHandle;
export declare const initAppShell: typeof bindAppLayout;

export interface OpenDialogOptions {
  triggerEl?: HTMLElement | null;
}

export interface OpenDialogHandle {
  close(): void;
}

export declare function openDialog(dialogEl: HTMLDialogElement, options?: OpenDialogOptions): OpenDialogHandle;

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export declare function confirmDialog(options: ConfirmDialogOptions): Promise<boolean>;

export declare function preserveScroll<T>(container: Element | null | undefined, fn: () => T): T;
export declare function replaceHtmlPreservingScroll(container: Element, html: string): void;
