import { invoke } from "@tauri-apps/api/core";

import {
  parseTaskEvent,
  parseTaskList,
  parseTaskMutation,
  parseReadOnlyExecution,
  parseTaskPlan,
  parseTaskView,
  type ReadOnlyExecutionView,
  type TaskEventView,
  type TaskMutationView,
  type TaskPlan,
  type TaskView
} from "./protocol";

export class TaskApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "TaskApiError";
    this.code = code;
  }
}

function toError(error: unknown): TaskApiError {
  if (error instanceof TaskApiError) return error;
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    const message = (error as { message?: unknown }).message;
    if (typeof code === "string") {
      return new TaskApiError(code, typeof message === "string" ? message : "任务请求失败");
    }
  }
  return new TaskApiError("TASK_UNAVAILABLE", "任务库仅在桌面应用中可用");
}

async function guard<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw toError(error);
  }
}

export interface CreateTaskInput {
  readonly sessionId: string;
  readonly messageId: string;
  readonly moduleVersion: string;
  readonly projectId?: string;
  readonly mode?: string;
}

export async function createTaskFromMessage(input: CreateTaskInput): Promise<TaskMutationView> {
  return guard(async () => {
    const args: Record<string, unknown> = { ...input };
    const result = parseTaskMutation(
      await invoke<unknown>("task_create_from_message", args)
    );
    if (!result) throw new TaskApiError("INVALID_TASK", "任务返回格式无效");
    return result;
  });
}

export async function listTasks(sessionId: string): Promise<readonly TaskView[]> {
  return guard(async () => {
    const result = parseTaskList(await invoke<unknown>("task_list", { sessionId }));
    if (!result) throw new TaskApiError("INVALID_TASK", "任务列表格式无效");
    return result;
  });
}

export async function getTask(taskId: string): Promise<TaskView> {
  return guard(async () => {
    const result = parseTaskView(await invoke<unknown>("task_get", { taskId }));
    if (!result) throw new TaskApiError("INVALID_TASK", "任务格式无效");
    return result;
  });
}

export async function listTaskEvents(taskId: string): Promise<readonly TaskEventView[]> {
  return guard(async () => {
    const values = await invoke<unknown>("task_events", { taskId });
    if (!Array.isArray(values)) throw new TaskApiError("INVALID_TASK", "任务事件格式无效");
    const events = values.map(parseTaskEvent);
    if (events.some((event) => event === null)) {
      throw new TaskApiError("INVALID_TASK", "任务事件格式无效");
    }
    return events as readonly TaskEventView[];
  });
}

export async function generateTaskPlan(taskId: string): Promise<TaskPlan> {
  return guard(async () => {
    const result = parseTaskPlan(
      await invoke<unknown>("task_generate_plan", { taskId })
    );
    if (!result) throw new TaskApiError("INVALID_PLAN", "任务计划格式无效");
    return result;
  });
}

export async function executeReadOnlyPlan(taskId: string): Promise<ReadOnlyExecutionView> {
  return guard(async () => {
    const result = parseReadOnlyExecution(
      await invoke<unknown>("task_execute_readonly", { taskId })
    );
    if (!result) throw new TaskApiError("INVALID_EXECUTION", "只读执行结果格式无效");
    return result;
  });
}

export async function startTaskPreflight(taskId: string): Promise<TaskView> {
  return guard(async () => {
    const result = parseTaskView(
      await invoke<unknown>("task_start_preflight", { taskId })
    );
    if (!result) throw new TaskApiError("INVALID_TASK", "任务格式无效");
    return result;
  });
}

export async function requestTaskCancel(taskId: string): Promise<TaskView> {
  return guard(async () => {
    const result = parseTaskView(
      await invoke<unknown>("task_request_cancel", { taskId })
    );
    if (!result) throw new TaskApiError("INVALID_TASK", "任务格式无效");
    return result;
  });
}

export async function retryTask(taskId: string): Promise<TaskView> {
  return guard(async () => {
    const result = parseTaskView(await invoke<unknown>("task_retry", { taskId }));
    if (!result) throw new TaskApiError("INVALID_TASK", "任务格式无效");
    return result;
  });
}
