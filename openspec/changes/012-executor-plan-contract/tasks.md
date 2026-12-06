# 任务清单：012-executor-plan-contract

## C-01 计划契约与 mock planner

- 范围：`src-tauri/src/task_core/planner.rs`、`mod.rs`、`events.rs`、`service.rs`、`service_tests.rs`
- 产出：计划 DTO、mock planner、PLAN_READY 事件、仅 QUEUED 记录计划
- 验收：计划确定、空问题拒绝、DRAFT 记录计划拒绝、QUEUED 事件成功
- Route：严格
- **状态：已完成 2026-12-06**　计划 DTO、mock planner、PLAN_READY 白名单、仅 QUEUED 记录；Rust 测试 2 项 planner + 1 项 service 通过。

## C-02 命令与工作台预览

- 范围：`src-tauri/src/task_core/commands.rs`、`lib.rs`、`src/taskCore/*`、`src/app/TaskPanel.tsx`、`Workbench.tsx`、`tool.css`
- 产出：task_generate_plan、来源消息查找、计划预览与安全分类
- 验收：QUEUED 可生成；来源缺失稳定错误；UI 明示 mock/不执行
- 禁止：进入 RUNNING、调用工具、自动执行计划
- Route：严格
- **状态：已完成 2026-12-06**　task_generate_plan、来源消息查找、计划 API/Hook/预览和只读/写分类接入；无执行入口。

## C-03 验证与文档

- 范围：测试、`docs/07`、`docs/09`、本变更 tasks
- 产出：计划结果、边界与后续模型 planner
- 验收：`cargo test --locked`、`pnpm gate`、`pnpm e2e`
- Route：标准
- **状态：已完成 2026-12-06**　Rust 117、前端 284、E2E 97 通过；未接模型/工具，未出包。
