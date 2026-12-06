import { useCallback, useEffect, useState } from "react";

import type { CreateTaskInput } from "./taskApi";
import {
  createTaskFromMessage,
  executeReadOnlyPlan,
  generateTaskPlan,
  listTasks,
  requestTaskCancel,
  retryTask,
  startTaskPreflight
} from "./taskApi";
import type { ReadOnlyExecutionView, TaskPlan, TaskView } from "./protocol";

export interface TaskCoreView {
  readonly tasks: readonly TaskView[];
  readonly current: TaskView | null;
  readonly plan: TaskPlan | null;
  readonly execution: ReadOnlyExecutionView | null;
  readonly available: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly refresh: () => Promise<void>;
  readonly escalate: (input: CreateTaskInput) => Promise<TaskView | null>;
  readonly startPreflight: (taskId: string) => Promise<void>;
  readonly generatePlan: (taskId: string) => Promise<void>;
  readonly executeReadOnly: (taskId: string) => Promise<void>;
  readonly cancel: (taskId: string) => Promise<void>;
  readonly retry: (taskId: string) => Promise<void>;
}

export function useTaskCore(sessionId: string): TaskCoreView {
  const [tasks, setTasks] = useState<readonly TaskView[]>([]);
  const [plan, setPlan] = useState<TaskPlan | null>(null);
  const [execution, setExecution] = useState<ReadOnlyExecutionView | null>(null);
  const [available, setAvailable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await listTasks(sessionId);
      setTasks(next);
      setAvailable(true);
    } catch {
      setAvailable(false);
    }
  }, [sessionId]);

  useEffect(() => {
    let active = true;
    listTasks(sessionId)
      .then((next) => {
        if (!active) return;
        setTasks(next);
        setAvailable(true);
      })
      .catch(() => {
        if (active) setAvailable(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  const escalate = useCallback(
    async (input: CreateTaskInput) => {
      setBusy(true);
      setError(null);
      try {
        const outcome = await createTaskFromMessage(input);
        await refresh();
        return outcome.task;
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "任务创建失败");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [refresh]
  );

  const startPreflight = useCallback(
    async (taskId: string) => {
      setBusy(true);
      setError(null);
      try {
        await startTaskPreflight(taskId);
        await refresh();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "任务预检失败");
      } finally {
        setBusy(false);
      }
    },
    [refresh]
  );

  const generatePlan = useCallback(
    async (taskId: string) => {
      setBusy(true);
      setError(null);
      try {
        setPlan(await generateTaskPlan(taskId));
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "计划生成失败");
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const executeReadOnly = useCallback(
    async (taskId: string) => {
      setBusy(true);
      setError(null);
      try {
        setExecution(await executeReadOnlyPlan(taskId));
        await refresh();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "只读执行失败");
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [refresh]
  );

  const cancel = useCallback(
    async (taskId: string) => {
      setBusy(true);
      setError(null);
      try {
        await requestTaskCancel(taskId);
        await refresh();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "取消任务失败");
      } finally {
        setBusy(false);
      }
    },
    [refresh]
  );

  const retry = useCallback(
    async (taskId: string) => {
      setBusy(true);
      setError(null);
      try {
        await retryTask(taskId);
        await refresh();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "重试任务失败");
      } finally {
        setBusy(false);
      }
    },
    [refresh]
  );

  return {
    tasks,
    current: tasks.at(-1) ?? null,
    plan,
    execution,
    available,
    busy,
    error,
    refresh,
    escalate,
    startPreflight,
    generatePlan,
    executeReadOnly,
    cancel,
    retry
  };
}
