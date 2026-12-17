import type { SurfaceClient, Transport } from "./surface.mjs";
import type { SurfaceStorage } from "./storage.d.mts";
import type { AppLayoutHandle } from "./ui/index.d.mts";

export interface MountSurfaceContext {
  host: SurfaceClient | null;
  storage: SurfaceStorage;
  layout: AppLayoutHandle;
  showBanner(message: string): void;
  clearBanner(): void;
  signal: AbortSignal;
}

export interface MountSurfaceOptions {
  window?: Window;
  document?: Document;
  root?: HTMLElement;
  banner?: HTMLElement | null;
  clientOptions?: { view?: string | null; transport?: Transport; timeoutMs?: number };
  storagePrefix?: string;
}

export interface MountSurfaceHandle {
  host: SurfaceClient | null;
  storage: SurfaceStorage;
  layout: AppLayoutHandle;
  showBanner(message: string): void;
  clearBanner(): void;
  markReady(state?: "true" | "error"): void;
  signal: AbortSignal;
  dispose(): void;
}

export declare function createLocalStorageAdapter(prefix?: string): SurfaceStorage;

export declare function mountSurface(
  setup: (context: MountSurfaceContext) => void | Promise<void>,
  options?: MountSurfaceOptions,
): Promise<MountSurfaceHandle>;
