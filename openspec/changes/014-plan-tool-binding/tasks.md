# 任务清单：014-plan-tool-binding

## T-01 工具目录与计划绑定

- 范围：`planner.rs`、`commands.rs`、测试
- 产出：ToolBinding、serverId/arguments、目录注入、严格校验
- 验收：未知 server/tool、分类不符、写参数、超长参数拒绝；空目录报错
- 禁止：执行工具、接受任意 command/argv
- Route：严格
- **状态：已完成 2026-12-06**　工具目录注入、serverId/arguments、目录/分类/写参数/参数大小校验；空目录明确拒绝。

## T-02 UI 与验证

- 范围：`src/taskCore/protocol.ts`、`TaskPanel.tsx`、文档
- 产出：server/tool 展示、测试结果
- 验收：cargo test / pnpm gate / pnpm e2e
- Route：标准
- **状态：已完成 2026-12-06**　UI 展示 server · tool；Rust 119、前端 284、E2E 97、SDD PASS；未执行工具。
