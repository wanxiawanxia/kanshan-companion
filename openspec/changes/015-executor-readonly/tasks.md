# 任务清单：015-executor-readonly

## E-01 只读执行服务与命令

- 范围：`src-tauri/src/task_core/service.rs`、`commands.rs`、`lib.rs`
- 产出：latest_plan、执行事件、task_execute_readonly、状态推进
- 验收：只执行 readOnly；写步骤前 WAITING_APPROVAL；失败 FAILED；无正文落库
- 禁止：写工具、审批绕过、自动重试
- Route：严格
- **状态：已完成 2026-12-06**　latest_plan、只读执行、事件、RUNNING/WAITING_APPROVAL/SUCCEEDED/FAILED 和结果返回完成；工具正文/参数不落库。

## E-02 UI 与验证

- 范围：`src/taskCore/*`、`TaskPanel.tsx`、`Workbench.tsx`、文档
- 产出：执行按钮、结果预览、等待审批提示
- 验收：cargo test / pnpm gate / pnpm e2e
- Route：标准
- **状态：已完成 2026-12-06**　工作台执行按钮/结果/等待审批提示；Rust 119、前端 284、E2E 97、SDD PASS；真实 MCP 未联调。
