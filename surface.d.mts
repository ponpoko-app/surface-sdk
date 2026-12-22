import type { BrokerControl, BrokerEvent, ErrorCode, HostAppearance } from "./protocol.ts";
import type { SearchRequest, SearchResponse } from "./research.d.mts";
import type { AiEventRow, AiReceipt, AiRequestOptions, HostAi } from "./host-ai.mjs";
import type { HostOperations, PageContextSnapshot, PageNavigateResult, WorkEventsPage, WorkSnapshot } from "./host-operations.d.mts";
export { resolveContextBudget, estimateInputTokens, compactInputParts } from "./host-ai.mjs";
export { createTaskController, classifyTaskError, TaskError, TASK_STATES } from "./task.mjs";
export { mountSurface, createLocalStorageAdapter } from "./mount.mjs";
export type { MountSurfaceContext, MountSurfaceHandle, MountSurfaceOptions } from "./mount.d.mts";
export { runHostAi, extractAiText, parseAiJson, buildAiInputWithAttachments } from "./ai-helpers.mjs";
export type {
  AiAttachmentInput,
  BuildAiInputWithAttachmentsOptions,
  BuildAiInputWithAttachmentsResult,
  RunHostAiOptions,
  RunHostAiResult,
  RunHostAiStatus,
} from "./ai-helpers.d.mts";
export type { TaskController, TaskControllerOptions, TaskErrorKind, TaskFailure, TaskJobOptions, TaskRunContext, TaskSnapshot, TaskState } from "./task.mjs";
export type { AiContextBudget, AiContextBudgetOptions, AiTokenEstimate, AiTokenEstimateOptions, AiCompactOptions, AiCompactResult } from "./host-ai.mjs";
export type { HostOperations, PageContextSnapshot, PageNavigateResult, WorkEventsPage, WorkSnapshot } from "./host-operations.d.mts";
export type { SearchRequest, SearchResponse, SearchResult } from "./research.d.mts";
export type { HostAppearance } from "./protocol.ts";

export type HostErrorCode = ErrorCode | "ai_contract_mismatch" | "unknown_outcome" | "aborted";
export interface HostErrorDetails {
  retryable?: boolean;
  request_id?: string;
  cursor?: number;
  snapshot?: WorkSnapshot;
  cloud_request_id?: string;
  retry?: { retryable: boolean; after_seconds?: number };
}
export declare class HostError extends Error {
  constructor(code: HostErrorCode, message: string, details?: HostErrorDetails);
  readonly code: HostErrorCode;
  readonly retryable: boolean;
  readonly request_id?: string;
  readonly cursor?: number;
  readonly snapshot?: WorkSnapshot;
  readonly cloud_request_id?: string;
  readonly retry?: HostErrorDetails["retry"];
}
export interface Transport {
  post(value: unknown): void;
  subscribe(handler: (message: unknown) => void): () => void;
}
export interface CompatibilityResult {
  protocol: number;
  ai: { version: number; schema_sha256: string } | null;
  paid_requests: 0;
  inference: "unmeasured";
}
type FollowOptions = AiRequestOptions & { after?: number; intervalMs?: number };
type HostNamespace = keyof HostOperations;
type HostOperation<N extends HostNamespace> = keyof HostOperations[N];
type CallArgs<T> = T extends readonly [undefined, unknown]
  ? [payload?: Record<string, never>, options?: AiRequestOptions]
  : T extends readonly [infer Input, unknown]
    ? {} extends Input ? [payload?: Input, options?: AiRequestOptions] : [payload: Input, options?: AiRequestOptions]
    : never;
type CallResult<T> = T extends readonly [unknown, infer Output] ? Output : never;

export type BackendEventType = "backend.notification" | "backend.restarted" | "backend.stopped" | "backend.dead";
export declare const BACKEND_EVENT_TYPES: readonly BackendEventType[];
export interface BackendNotificationEvent {
  kind: "notification";
  method: string;
  params?: unknown;
  event_id: string;
  seq: number;
  timestamp?: number;
}
export interface BackendLifecycleEvent {
  kind: "lifecycle";
  event: "restarted" | "stopped" | "dead";
  state?: string;
  pid?: number;
  reason?: string;
  event_id: string;
  seq: number;
  timestamp?: number;
}
export type BackendEvent = BackendNotificationEvent | BackendLifecycleEvent;
export interface BackendCallOptions extends AiRequestOptions {
  timeoutMs?: number;
  idleTimeoutMs?: number;
}

type BackendContract<Methods> = { [Name in keyof Methods]: readonly [input: unknown, output: unknown] };
type BackendCall<Methods> = [Methods] extends [never]
  ? <T = unknown>(method: string, params?: unknown, options?: BackendCallOptions) => Promise<T>
  : <Name extends Extract<keyof Methods, string>>(method: Name, ...args: CallArgs<Methods[Name]>) => Promise<CallResult<Methods[Name]>>;

export type BackendHandlers<Methods extends BackendContract<Methods>> = {
  [Name in keyof Methods]: (params: Methods[Name][0]) => Methods[Name][1] | Promise<Methods[Name][1]>;
};

export interface FilePickOptions {
  mode?: "file" | "folder" | "save" | "open";
  directory?: boolean;
  title?: string;
  defaultPath?: string;
  name?: string;
  [key: string]: unknown;
}

export interface FilePickResult {
  path: string | null;
  canceled: boolean;
}

export interface PageHandoff {
  pageId: string;
  params: Record<string, unknown>;
}

export interface PageSetContextOptions extends AiRequestOptions {
  replace?: boolean;
}

export interface SurfacePagesClient {
  getContext(callOptions?: AiRequestOptions): Promise<PageContextSnapshot>;
  setContext(
    patch: Record<string, unknown>,
    options?: PageSetContextOptions,
    callOptions?: AiRequestOptions,
  ): Promise<Record<string, unknown>>;
  navigate(
    pageId: string,
    params?: Record<string, unknown>,
    callOptions?: AiRequestOptions,
  ): Promise<PageNavigateResult>;
  onContextChange(handler: (context: Record<string, unknown>) => void): () => void;
  onHandoff(handler: (handoff: PageHandoff) => void): () => void;
}

export interface SurfaceClient<Methods extends BackendContract<Methods> = never> {
  research: { search(input: SearchRequest, options?: AiRequestOptions): Promise<SearchResponse> };
  ai: HostAi;
  pages: SurfacePagesClient;
  pickFile(options?: FilePickOptions, callOptions?: AiRequestOptions): Promise<FilePickResult>;
  pickFolder(options?: FilePickOptions, callOptions?: AiRequestOptions): Promise<FilePickResult>;
  saveFile(options?: FilePickOptions, callOptions?: AiRequestOptions): Promise<FilePickResult>;
  ready(): Promise<BrokerControl>;
  call<N extends HostNamespace, O extends HostOperation<N>>(
    namespace: N, operation: O, ...args: CallArgs<HostOperations[N][O]>
  ): Promise<CallResult<HostOperations[N][O]>>;
  backend: BackendCall<Methods>;
  checkCompatibility(options?: { ai?: boolean }): Promise<CompatibilityResult>;
  workEvents(workId: string, options?: FollowOptions): AsyncGenerator<WorkEventsPage, void>;
  inferenceEvents(requestId: string, options?: FollowOptions): AsyncGenerator<AiEventRow, Extract<AiReceipt, { found: true }> | void>;
  onPalette(handler: (tokens: Record<string, string>, appearance?: HostAppearance) => void): () => void;
  onDrop(handler: (paths: string[]) => void): () => void;
  onEvent(handler: (event: BrokerEvent & { type: "providers-changed"; payload: Record<string, never> }) => void): () => void;
  onBackendEvent(handler: (event: BackendEvent) => void): () => void;
  dispose(): void;
}
export declare function checkHost(hello: BrokerControl, options?: { ai?: boolean }): CompatibilityResult;
export declare function parentTransport(frame?: Window): Transport;
export declare function createSurfaceClient<Methods extends BackendContract<Methods> = never>(
  options?: { view?: string | null; transport?: Transport; timeoutMs?: number },
): SurfaceClient<Methods>;
