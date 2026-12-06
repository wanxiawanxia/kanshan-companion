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

export interface TaskPlanStep {
  readonly stepId: string;
  readonly title: string;
  readonly serverId: string | null;
  readonly tool: string | null;
  readonly safety: "readOnly" | "write";
  readonly summary: string;
  readonly arguments: unknown;
}

export interface TaskPlan {
  readonly taskId: string;
  readonly sourceClientMessageId: string;
  readonly steps: readonly TaskPlanStep[];
}

export interface ReadOnlyStepResult {
  readonly stepId: string;
  readonly serverId: string;
  readonly tool: string;
  readonly isError: boolean;
  readonly contentPreview: string;
}

export interface ReadOnlyExecutionView {
  readonly task: TaskView;
  readonly plan: TaskPlan;
  readonly results: readonly ReadOnlyStepResult[];
  readonly waitingApproval: boolean;
  readonly cancelled: boolean;
}

export function parseReadOnlyExecution(value: unknown): ReadOnlyExecutionView | null {
  if (!isRecord(value)) return null;
  const task = parseTaskView(value.task);
  const plan = parseTaskPlan(value.plan);
  if (!task || !plan || !Array.isArray(value.results)) return null;
  const results: ReadOnlyStepResult[] = [];
  for (const item of value.results) {
    if (
      !isRecord(item) ||
      typeof item.stepId !== "string" ||
      typeof item.serverId !== "string" ||
      typeof item.tool !== "string" ||
      typeof item.isError !== "boolean" ||
      typeof item.contentPreview !== "string"
    ) {
      return null;
    }
    results.push({
      stepId: item.stepId,
      serverId: item.serverId,
      tool: item.tool,
      isError: item.isError,
      contentPreview: item.contentPreview
    });
  }
  if (
    typeof value.waitingApproval !== "boolean" ||
    typeof value.cancelled !== "boolean"
  ) {
    return null;
  }
  return {
    task,
    plan,
    results,
    waitingApproval: value.waitingApproval,
    cancelled: value.cancelled
  };
}

export function parseTaskPlan(value: unknown): TaskPlan | null {
  if (
    !isRecord(value) ||
    typeof value.taskId !== "string" ||
    typeof value.sourceClientMessageId !== "string" ||
    !Array.isArray(value.steps)
  ) {
    return null;
  }
  const steps: TaskPlanStep[] = [];
  for (const item of value.steps) {
    if (
      !isRecord(item) ||
      typeof item.stepId !== "string" ||
      typeof item.title !== "string" ||
      (item.tool !== null && typeof item.tool !== "string") ||
      (item.safety !== "readOnly" && item.safety !== "write") ||
      typeof item.summary !== "string"
    ) {
      return null;
    }
    steps.push({
      stepId: item.stepId,
      title: item.title,
      serverId: typeof item.serverId === "string" ? item.serverId : null,
      tool: item.tool as string | null,
      safety: item.safety,
      summary: item.summary,
      arguments: item.arguments ?? null
    });
  }
  return {
    taskId: value.taskId,
    sourceClientMessageId: value.sourceClientMessageId,
    steps
  };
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
