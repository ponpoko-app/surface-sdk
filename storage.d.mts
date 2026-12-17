import type { SurfaceClient } from "./surface.mjs";

export interface SurfaceStorage {
  get(key: string, options?: { signal?: AbortSignal }): Promise<string | null>;
  set(key: string, value: string, options?: { signal?: AbortSignal }): Promise<void>;
  remove(key: string, options?: { signal?: AbortSignal }): Promise<void>;
  getJson<T>(key: string, fallback: T, options?: { signal?: AbortSignal }): Promise<T>;
  getJson<T = unknown>(key: string, fallback?: undefined, options?: { signal?: AbortSignal }): Promise<T | null>;
  setJson(key: string, value: unknown, options?: { signal?: AbortSignal }): Promise<void>;
}

export declare function createSurfaceStorage(host: Pick<SurfaceClient, "call">): SurfaceStorage;

export interface JsonStoreOptions<T> {
  fallback?: T;
  validate?: (value: unknown) => boolean;
}

export interface JsonStore<T> {
  load(): Promise<T>;
  save(value: T): Promise<T>;
  update(updater: (current: T) => T | Promise<T>): Promise<T>;
  clear(): Promise<void>;
}

export declare function createJsonStore<T = unknown>(
  storage: SurfaceStorage,
  key: string,
  options?: JsonStoreOptions<T>,
): JsonStore<T>;
