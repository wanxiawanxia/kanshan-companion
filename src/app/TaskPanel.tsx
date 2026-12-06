import {
  TERMINAL_TASK_STATUSES,
  type ReadOnlyExecutionView,
  type TaskPlan,
  type TaskView
} from "../taskCore/protocol";
import { McpWritePanel } from "./McpWritePanel";

const STATUS_LABELS: Record<TaskView["status"], string> = {
  DRAFT: "草稿",
  PREFLIGHT: "预检中",
  QUEUED: "已排队",
  RUNNING: "执行中",
  WAITING_APPROVAL: "等待授权",
  SUCCEEDED: "已完成",
  FAILED: "失败",
  CANCELLING: "取消中",
  CANCELLED: "已取消",
  INTERRUPTED: "已中断 · 状态待对账"
};

const RETRYABLE: readonly TaskView["status"][] = ["FAILED", "CANCELLED", "INTERRUPTED"];

interface TaskPanelProps {
  readonly task: TaskView | null;
  readonly available: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly canEscalate: boolean;
  readonly onEscalate: () => void;
  readonly onStartPreflight: (taskId: string) => void;
  readonly plan: TaskPlan | null;
  readonly onGeneratePlan: (taskId: string) => void;
  readonly execution: ReadOnlyExecutionView | null;
  readonly onExecuteReadOnly: (taskId: string) => void;
  readonly onRefreshTask: () => Promise<void>;
  readonly onCancel: (taskId: string) => void;
  readonly onRetry: (taskId: string) => void;
}

export function TaskPanel({
  task,
  available,
  busy,
  error,
  canEscalate,
  onEscalate,
  onStartPreflight,
  plan,
  onGeneratePlan,
  execution,
  onExecuteReadOnly,
  onRefreshTask,
  onCancel,
  onRetry
}: TaskPanelProps) {
  if (!available && !task) {
    return (
      <section className="tool-task" aria-label="深度任务">
        <div className="tool-task-head">
          <strong>深度任务</strong>
          <span>未连接</span>
        </div>
        <p className="tool-note">
          任务持久化暂不可用（预览环境不连接桌面后端）；不会用本地假数据代替。
        </p>
      </section>
    );
  }

  const terminal = task ? TERMINAL_TASK_STATUSES.includes(task.status) : false;
  return (
    <section className="tool-task" aria-label="深度任务">
      <div className="tool-task-head">
        <strong>深度任务</strong>
        <span>{task ? STATUS_LABELS[task.status] : "未创建"}</span>
      </div>
      <p className="tool-note">
        {task?.status === "QUEUED"
          ? "任务已排队，等待执行器接入；本版本不会自动调用模型或工具。"
          : task
            ? "任务与事件已保存在本机；执行器尚未接入，不会自动调用工具。"
            : "把最近一条问题升级为可恢复任务；当前只建立任务记录，不执行工具。"}
      </p>
      <div className="tool-task-actions">
        {!task ? (
          <button
            type="button"
            className="tool-btn"
            disabled={busy || !canEscalate}
            onClick={onEscalate}
          >
            转为深度任务
          </button>
        ) : null}
        {task?.status === "DRAFT" ? (
          <button
            type="button"
            className="tool-btn primary"
            disabled={busy}
            onClick={() => onStartPreflight(task.taskId)}
          >
            预检并排队
          </button>
        ) : null}
        {task?.status === "QUEUED" && plan?.taskId !== task.taskId ? (
          <button
            type="button"
            className="tool-btn"
            disabled={busy}
            onClick={() => onGeneratePlan(task.taskId)}
          >
            生成计划
          </button>
        ) : null}
        {task?.status === "QUEUED" &&
        plan?.taskId === task.taskId &&
        plan.steps.some((step) => step.safety === "readOnly") ? (
          <button
            type="button"
            className="tool-btn primary"
            disabled={busy}
            onClick={() => onExecuteReadOnly(task.taskId)}
          >
            执行只读步骤
          </button>
        ) : null}
        {task && !terminal && task.status !== "CANCELLING" ? (
          <button
            type="button"
            className="tool-btn"
            disabled={busy}
            onClick={() => onCancel(task.taskId)}
          >
            请求取消
          </button>
        ) : null}
        {task && RETRYABLE.includes(task.status) ? (
          <button
            type="button"
            className="tool-btn"
            disabled={busy}
            onClick={() => onRetry(task.taskId)}
          >
            新建尝试并重试
          </button>
        ) : null}
      </div>
      {task && plan?.taskId === task.taskId ? (
        <div className="tool-task-plan" aria-label="执行计划预览">
          <p className="tool-note">模型计划预览，不会执行工具；写步骤仍需后续逐次确认。</p>
          <ol>
            {plan.steps.map((step) => (
              <li key={step.stepId}>
                <strong>{step.title}</strong>
                <span>{step.safety === "readOnly" ? "只读" : "写 · 后续审批"}</span>
                {step.tool ? (
                  <span>{step.serverId ? `${step.serverId} · ${step.tool}` : step.tool}</span>
                ) : null}
                <p>{step.summary}</p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {execution && task && execution.task.taskId === task.taskId ? (
        <div className="tool-task-plan" aria-label="只读执行结果">
          <p className="tool-note">
            {execution.cancelled
              ? "只读执行已取消；未执行写操作。"
              : execution.waitingApproval
                ? "只读步骤已完成；包含写步骤，等待后续逐次审批，未执行写操作。"
                : "只读步骤已完成。"}
          </p>
          <ul>
            {execution.results.map((result) => (
              <li key={result.stepId}>
                <strong>{result.tool}</strong>
                <span>{result.isError ? "工具报告失败" : "完成"}</span>
                <pre className="mcp-write-result">{result.contentPreview}</pre>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {task && (task.status === "RUNNING" || task.status === "WAITING_APPROVAL") ? (
        <McpWritePanel
          task={task}
          plan={plan}
          onConfirmed={onRefreshTask}
        />
      ) : null}
      {error ? (
        <p className="tool-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
