import { describe, expect, it } from "vitest";

import {
  parseTaskEvent,
  parseTaskMutation,
  parseTaskPlan,
  parseTaskView,
  type TaskView
} from "../src/taskCore/protocol";

const task: TaskView = {
  taskId: "task-1",
  sessionId: "main",
  sourceClientMessageId: "message-1",
  attemptId: "attempt-1",
  moduleId: null,
  moduleVersion: "snapshot:1",
  projectId: null,
  mode: "workbench",
  status: "DRAFT",
  createdAt: "unix-ms:1",
  updatedAt: "unix-ms:1",
  rowVersion: 0
};

describe("task-core protocol", () => {
  it("parses a task view and rejects an unknown status", () => {
    expect(parseTaskView(task)).toEqual(task);
    expect(parseTaskView({ ...task, status: "DONE" })).toBeNull();
    expect(parseTaskView({ taskId: "missing-fields" })).toBeNull();
  });

  it("parses task mutation created flag and event payload", () => {
    expect(parseTaskMutation({ task, created: true })?.created).toBe(true);
    const event = parseTaskEvent({
      eventId: "event-1",
      taskId: "task-1",
      attemptId: "attempt-1",
      sequence: 1,
      kind: "TASK_CREATED",
      payload: { sessionId: "main" },
      occurredAt: "unix-ms:1"
    });
    expect(event?.sequence).toBe(1);
    expect(event?.payload).toEqual({ sessionId: "main" });
    expect(parseTaskEvent({ eventId: "bad" })).toBeNull();
  });

  it("parses plan steps and rejects unsafe/malformed steps", () => {
    const plan = {
      taskId: "task-1",
      sourceClientMessageId: "message-1",
      steps: [
        {
          stepId: "step-1",
          title: "读取场景",
          tool: "read_scene",
          safety: "readOnly",
          summary: "不修改文件"
        }
      ]
    };
    expect(parseTaskPlan(plan)?.steps[0]?.safety).toBe("readOnly");
    expect(
      parseTaskPlan({
        ...plan,
        steps: [{ ...plan.steps[0], safety: "destructive" }]
      })
    ).toBeNull();
  });
});
