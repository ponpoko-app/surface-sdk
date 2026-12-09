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
