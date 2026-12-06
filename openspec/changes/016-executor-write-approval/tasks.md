# 任务清单：016-executor-write-approval

## W-01 计划绑定写审批

- 范围：`src-tauri/src/connector/mcp/commands.rs`、测试
- 产出：WAITING_APPROVAL 校验、计划写步骤匹配、完成后写步骤计数
- 验收：非计划工具/非等待状态拒绝；全部写完成→SUCCEEDED
- 禁止：自动执行、绕过确认、从计划读取写参数
- Route：严格
- **状态：已完成 2026-12-06**　WAITING_APPROVAL/计划工具校验、写步骤计数与状态推进完成；未执行真实写操作。

## W-02 UI 与验证

- 范围：`src/app/McpWritePanel.tsx`、`TaskPanel.tsx`、`Workbench.tsx`、文档
- 产出：计划写工具预选、参数人工填写、确认后刷新状态
- 验收：cargo test / pnpm gate / pnpm e2e
- Route：标准
- **状态：已完成 2026-12-06**　计划写工具预选、人工参数、确认后刷新；Rust 119、前端 284、E2E 97、SDD PASS。
