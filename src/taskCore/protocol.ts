export const TASK_STATUSES = [
  "DRAFT",
  "PREFLIGHT",
  "QUEUED",
  "RUNNING",
  "WAITING_APPROVAL",
  "SUCCEEDED",
  "FAILED",
  "CANCELLING",
  "CANCELLED",
  "INTERRUPTED"
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TERMINAL_TASK_STATUSES: readonly TaskStatus[] = [
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
  "INTERRUPTED"
];

export interface TaskView {
  readonly taskId: string;
  readonly sessionId: string;
  readonly sourceClientMessageId: string;
  readonly attemptId: string;
  readonly moduleId: string | null;
  readonly moduleVersion: string | null;
  readonly projectId: string | null;
  readonly mode: string;
  readonly status: TaskStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly rowVersion: number;
}

export interface TaskEventView {
  readonly eventId: string;
  readonly taskId: string;
  readonly attemptId: string;
  readonly sequence: number;
  readonly kind: string;
  readonly payload: unknown;
  readonly occurredAt: string;
}

export interface TaskMutationView {
  readonly task: TaskView;
  readonly created: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && TASK_STATUSES.includes(value as TaskStatus);
}

function nullableString(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : undefined;
}

export function parseTaskView(value: unknown): TaskView | null {
  if (!isRecord(value)) return null;
  const moduleId = nullableString(value.moduleId);
  const moduleVersion = nullableString(value.moduleVersion);
  const projectId = nullableString(value.projectId);
  if (
    typeof value.taskId !== "string" ||
    typeof value.sessionId !== "string" ||
    typeof value.sourceClientMessageId !== "string" ||
    typeof value.attemptId !== "string" ||
    moduleId === undefined ||
    moduleVersion === undefined ||
    projectId === undefined ||
    typeof value.mode !== "string" ||
    !isStatus(value.status) ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string" ||
    typeof value.rowVersion !== "number"
  ) {
    return null;
  }
  return {
    taskId: value.taskId,
    sessionId: value.sessionId,
    sourceClientMessageId: value.sourceClientMessageId,
    attemptId: value.attemptId,
    moduleId,
    moduleVersion,
    projectId,
    mode: value.mode,
    status: value.status,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    rowVersion: value.rowVersion
  };
}

export function parseTaskList(value: unknown): readonly TaskView[] | null {
  if (!Array.isArray(value)) return null;
  const tasks: TaskView[] = [];
  for (const item of value) {
    const task = parseTaskView(item);
    if (!task) return null;
    tasks.push(task);
  }
  return tasks;
}

export function parseTaskEvent(value: unknown): TaskEventView | null {
  if (
    !isRecord(value) ||
    typeof value.eventId !== "string" ||
    typeof value.taskId !== "string" ||
    typeof value.attemptId !== "string" ||
    typeof value.sequence !== "number" ||
    typeof value.kind !== "string" ||
    !("payload" in value) ||
    typeof value.occurredAt !== "string"
  ) {
    return null;
  }
  return {
    eventId: value.eventId,
    taskId: value.taskId,
    attemptId: value.attemptId,
    sequence: value.sequence,
    kind: value.kind,
    payload: value.payload,
    occurredAt: value.occurredAt
  };
}

export function parseTaskMutation(value: unknown): TaskMutationView | null {
  if (!isRecord(value) || typeof value.created !== "boolean") return null;
  const task = parseTaskView(value.task);
  return task ? { task, created: value.created } : null;
}
