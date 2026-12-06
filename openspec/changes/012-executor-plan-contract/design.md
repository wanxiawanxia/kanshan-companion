# 技术设计：012-executor-plan-contract

- `ExecutionPlan { task_id, source_client_message_id, steps }`，步骤含 `step_id/title/tool/safety/summary`；safety 只有 `readOnly|write`。
- `mock_plan(task, source_text)` 返回两步确定性计划：读取场景（只读）、修改场景（写，执行前仍需确认）。
- 命令 `task_generate_plan`：
  - 仅工作台/`main` 会话；
  - 任务必须是 `QUEUED`；
  - 从 `ChatHistory::load_session("main")` 查找 `client_message_id` 对应用户消息；
  - 生成计划并追加 `PLAN_READY` 事件。
- 扩展事件白名单加入 `PLAN_READY`，不新增表/迁移。
- 前端 `TaskPlan` 解析、`generateTaskPlan` API、`useTaskCore.plan/generatePlan`、任务面板步骤预览。
- 预览明确写“mock 计划，只用于契约验证，不会执行工具”。
