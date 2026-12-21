import type { AiCompactOptions, AiCompactResult, AiContextBudget, AiContextBudgetOptions, AiSlots, AiTokenEstimate, AiTokenEstimateOptions, HostAi, InferenceRequest, ModelIo } from "./host-ai.mjs";

export { createBackendAi, resolveContextBudget, estimateInputTokens, compactInputParts } from "./host-ai.backend.mjs";
export type { AiContextBudget, AiContextBudgetOptions, AiTokenEstimate, AiTokenEstimateOptions, AiCompactOptions, AiCompactResult } from "./host-ai.mjs";

export type BackendNotify = (method: string, params?: unknown) => void | Promise<void>;

export type BackendContext = {
  id: string | number | null;
  method: string;
  signal: AbortSignal;
  notify: BackendNotify;
};

export type BackendHandler = (params: unknown, ctx: BackendContext) => unknown | Promise<unknown>;

export type BackendReadableStream = {
  on(event: string, listener: (...args: any[]) => void): unknown;
  resume?(): unknown;
  pause?(): unknown;
};

export type BackendWritableStream = {
  write(chunk: string, callback?: (error?: Error | null) => void): unknown;
};

export type BackendServerOptions = {
  input?: BackendReadableStream;
  output?: BackendWritableStream;
};

export type BackendServer = {
  notify: BackendNotify;
  close(): Promise<void>;
  readonly done: Promise<void>;
  readonly closed: boolean;
  readonly inflight: number;
};

export declare function createBackendServer(
  handlers?: Record<string, BackendHandler>,
  options?: BackendServerOptions,
): BackendServer;

export type AiCapability = {
  text: boolean;
  vision: boolean;
  local: { text: boolean; vision: boolean };
  cloud: { text: boolean; vision: boolean };
  slots: { local: number; cloud: number };
};

export declare function inspectAiCapability(ai: HostAi, options?: { signal?: AbortSignal }): Promise<AiCapability>;

export type BackendAiStatus =
  | { phase: "compacted"; compaction: AiCompactResult }
  | { phase: "invoked"; receipt: unknown }
  | { phase: "polled"; receipt: unknown };

export type RunBackendAiOptions = {
  signal?: AbortSignal;
  pollMs?: number;
  compact?: boolean | AiCompactOptions;
  compactOptions?: AiCompactOptions & AiContextBudgetOptions;
  onStatus?: (status: BackendAiStatus) => void;
};

export declare function runBackendAi(
  ai: HostAi,
  request: InferenceRequest,
  options?: RunBackendAiOptions,
): Promise<unknown>;

export type JobStatus = "running" | "completed" | "failed" | "cancelled";

export type JobSnapshot = {
  id: string;
  kind: string;
  status: JobStatus;
  progress: unknown;
  result: unknown;
  error: { message: string; code?: string | number } | null;
  started_at: number;
  updated_at: number;
};

export type JobContext = {
  id: string;
  kind: string;
  signal: AbortSignal;
  progress(value: unknown): void;
  notify: BackendNotify;
};

export type JobRunnerOptions = {
  notify?: BackendNotify;
  ttlMs?: number;
  cap?: number;
  eventMethod?: string;
};

export type JobRunner = {
  start(kind: string, runFn: (ctx: JobContext) => unknown | Promise<unknown>): JobSnapshot;
  status(id: string): JobSnapshot | null;
  cancel(id?: string): JobSnapshot | JobSnapshot[] | null;
  list(): JobSnapshot[];
  prune(now?: number): number;
};

export declare function createJobRunner(options?: JobRunnerOptions): JobRunner;

export { runHostAi, extractAiText, parseAiJson, buildAiInputWithAttachments } from "./ai-helpers.mjs";
export type {
  AiAttachmentInput,
  BuildAiInputWithAttachmentsOptions,
  BuildAiInputWithAttachmentsResult,
  RunHostAiOptions,
  RunHostAiResult,
  RunHostAiStatus,
} from "./ai-helpers.d.mts";
export { getSurfaceDataDir, scanLocalFolder, safeWriteExport, readAttachmentFile } from "./backend-fs.mjs";
export type {
  ReadAttachmentFileOptions,
  ReadAttachmentFileResult,
  SafeWriteExportOptions,
  SafeWriteExportResult,
  ScanLocalFolderOptions,
  ScanLocalFolderResult,
  ScannedFile,
} from "./backend-fs.d.mts";

export type { AiSlots, HostAi, InferenceRequest, ModelIo };
