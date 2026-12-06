# 任务清单：011-executor-preflight

## P-01 服务与命令

- 范围：`src-tauri/src/task_core/service.rs`、`commands.rs`、`lib.rs`、`service_tests.rs`
- 产出：DRAFT/PREFLIGHT→QUEUED、幂等、非法状态拒绝、工作台命令
- 验收：Rust 测试覆盖四条路径；不新增迁移
- Route：严格
- **状态：已完成 2026-12-06**　`start_preflight`、`task_start_preflight`、DRAFT/PREFLIGHT→QUEUED、重复幂等、取消后拒绝；Rust 测试 3 项新增通过。

## P-02 工作台入口

- 范围：`src/taskCore/taskApi.ts`、`useTaskCore.ts`、`src/app/TaskPanel.tsx`、`Workbench.tsx`
- 产出：预检并排队按钮、QUEUED 文案、错误/忙碌状态
- 验收：DRAFT 显示入口；QUEUED 明确等待执行器；无假执行状态
- Route：标准
- **状态：已完成 2026-12-06**　前端 API/Hook/任务面板入口接入；QUEUED 文案写明等待执行器接入，不显示执行中/成功。

## P-03 验证与文档

- 范围：`docs/07`、`docs/09`、`README.md`（如目录变化）、本变更 tasks
- 产出：状态、测试结果、后续边界
- 验收：`cargo test --locked`、`pnpm gate`、`pnpm e2e`
- Route：标准
- **状态：已完成 2026-12-06**　Rust 114、前端 283、E2E 97 通过；未出包，未接模型/工具。
