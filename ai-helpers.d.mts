import type { AiReceipt, HostAi, InferenceRequest } from "./host-ai.mjs";
import type { SurfaceClient } from "./surface.mjs";

export interface RunHostAiStatus {
  phase: "invoked" | "polled";
  receipt: unknown;
}

export interface RunHostAiOptions {
  signal?: AbortSignal;
  pollMs?: number;
  onStatus?: (status: RunHostAiStatus) => void;
}

export interface RunHostAiResult {
  receipt: AiReceipt;
  text: string;
}

export declare function extractAiText(receipt: unknown): string;
export declare function parseAiJson<T = unknown>(text: string): T;
export declare function runHostAi(
  hostOrAi: Pick<SurfaceClient, "ai"> | HostAi,
  request: InferenceRequest,
  options?: RunHostAiOptions,
): Promise<RunHostAiResult>;
