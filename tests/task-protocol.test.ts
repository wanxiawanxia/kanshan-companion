import { describe, expect, it } from "vitest";

import {
  parseTaskEvent,
  parseTaskMutation,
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
});
