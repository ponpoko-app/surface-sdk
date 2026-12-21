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

export interface AiAttachmentInput {
  kind: "text" | "image";
  name?: string;
  mime?: string;
  text?: string;
  dataBase64?: string;
}

export interface BuildAiInputWithAttachmentsOptions {
  text?: string;
  attachments?: AiAttachmentInput[];
  supportsImage?: boolean;
}

export interface BuildAiInputWithAttachmentsResult {
  parts: Array<
    | { type: "text"; text: string }
    | { type: "image"; mime: string; data_base64: string }
  >;
  omittedImages: string[];
}

export declare function extractAiText(receipt: unknown): string;
export declare function parseAiJson<T = unknown>(text: string): T;
export declare function buildAiInputWithAttachments(
  options?: BuildAiInputWithAttachmentsOptions,
): BuildAiInputWithAttachmentsResult;
export declare function runHostAi(
  hostOrAi: Pick<SurfaceClient, "ai"> | HostAi,
  request: InferenceRequest,
  options?: RunHostAiOptions,
): Promise<RunHostAiResult>;
