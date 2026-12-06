# 变更提案：015-executor-readonly

## 为什么做

计划已绑定 MCP 工具与只读参数。现在执行只读步骤，让任务从 QUEUED 真正进入 RUNNING，并在写步骤前停住等待审批，不执行任何写操作。

## 目标

- 读取最新 PLAN_READY，按顺序执行只读步骤。
- 通过绑定的 server/tool/arguments 调用 MCP 只读工具。
- 记录 TOOL_CALLED/TOOL_RESULT/PROGRESS，不持久化工具正文或写参数。
- 全部只读完成且无写步骤 → SUCCEEDED；有写步骤 → WAITING_APPROVAL。
- 工具失败 → FAILED，不继续后续步骤。

## 不包含

- 执行写步骤、审批、operation、前后差异。
- 自动重试、自动恢复。
- 数据库迁移。

## 验收

- 只执行 readOnly 步骤，写步骤前停止。
- 事件顺序正确，正文不落库。
- 失败进入 FAILED；成功/等待审批状态正确。
- Rust/gate/E2E 通过；真实 MCP 未联调。
