# 技术设计：011-executor-preflight

- 新增 `TaskService::start_preflight(task_id)`：
  - `QUEUED` 直接返回现有任务；
  - `DRAFT` 依次调用 `transition(PREFLIGHT)`、`transition(QUEUED)`；
  - `PREFLIGHT` 调用 `transition(QUEUED)`；
  - 其他状态返回 `TASK_INVALID_TRANSITION`。
- 复用 `TaskService::transition` 的事务、row_version CAS 和 `STATUS_CHANGED` 事件；不新增表或事件类型。
- 新增 Tauri 命令 `task_start_preflight`，仅工作台、仅 `main` 会话；复用现有任务视图和事件推送。
- 前端 `startTaskPreflight` API、`useTaskCore.startPreflight`、任务面板“预检并排队”按钮。
- QUEUED 文案明确“等待执行器接入”，不显示成功/执行中。
- 测试：DRAFT→QUEUED、PREFLIGHT→QUEUED、重复幂等、取消后拒绝。
