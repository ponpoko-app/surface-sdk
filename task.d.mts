import type { SurfaceClient } from "./surface.d.mts";

export type TaskState = "idle" | "running" | "stalled" | "error" | "cancelled";
export type TaskErrorKind = "error" | "cancelled" | "stalled" | "timeout" | "unknown_outcome" | "unavailable";

export interface TaskErrorDetails {
  kind?: TaskErrorKind;
  retryable?: boolean;
  request_id?: string;
  reason?: string;
  job_id?: string;
  receipt?: unknown;
}

export declare class TaskError extends Error {
  constructor(code: string, message: string, details?: TaskErrorDetails);
  readonly code: string;
  readonly kind?: TaskErrorKind;
  readonly retryable?: boolean;
  readonly request_id?: string;
  readonly reason?: string;
  readonly job_id?: string;
  readonly receipt?: unknown;
}

export interface TaskFailure {
  kind: TaskErrorKind;
  code: string | null;
  message: string;
  retryable: boolean;
  request_id?: string;
  reason?: string;
}

export interface TaskSnapshot {
  state: TaskState;
  error: TaskFailure | null;
  result: unknown;
  startedAt: number | null;
  lastActivity: number | null;
  elapsedMs: number;
}

export interface TaskRunContext {
  signal: AbortSignal;
  touch(): void;
}

export interface TaskJobOptions<Receipt = unknown> {
  start(context: TaskRunContext): Promise<string | { job_id?: string; job?: { id?: string }; id?: string }>;
  status(jobId: string, context: TaskRunContext): Promise<Receipt>;
  cancel?(jobId: string): unknown;
  pollMs?: number;
  eventMethod?: string;
}

export interface TaskController {
  readonly state: TaskState;
  snapshot(): TaskSnapshot;
  run<T>(fn: (context: TaskRunContext) => Promise<T>): Promise<T>;
  runJob<Receipt = unknown>(options: TaskJobOptions<Receipt>): Promise<Receipt>;
  cancel(): Promise<{ cancelled: boolean; optimistic?: boolean }>;
  touch(): void;
  onChange(handler: (snapshot: TaskSnapshot) => void): () => void;
  dispose(): void;
}

export interface TaskControllerOptions {
  stallMs?: number;
  timeoutMs?: number;
  cancelTimeoutMs?: number;
  tickMs?: number;
}

export declare const TASK_STATES: readonly TaskState[];
export declare function classifyTaskError(error: unknown): TaskFailure;
export declare function createTaskController(
  client: Pick<SurfaceClient, "onBackendEvent"> | null | undefined,
  options?: TaskControllerOptions,
): TaskController;
