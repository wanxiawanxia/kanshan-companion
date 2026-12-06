# 任务清单：007-approval-log

## O-01 规格与迁移设计

- 范围：`openspec/changes/007-approval-log/`、`openspec/specs/approval-log/spec.md`
- 产出：operation 状态机、审计最小化、迁移与重启语义
- 验收：`pnpm sdd` PASS；不包含 MCP 执行或审批 UI
- 禁止：规格出现技术实现词；把结果未知写成失败
- Route：严格
- **状态：已完成 2026-12-06**　operation 状态机、审计最小化、迁移与重启语义进入规格；SDD PASS。

## O-02 迁移 3 与 operation 仓储

- 范围：`src-tauri/src/task_core/db.rs`、`src-tauri/src/task_core/operations.rs`、`src-tauri/src/task_core/mod.rs`
- 产出：operations.row_version、operation_events、prepare/read/list 与状态迁移
- 验收：迁移版本 1→3；prepare 幂等与冲突；非法迁移拒绝；审计事件有序
- 禁止：保存参数原文/完整结果；无 CAS 直接 UPDATE；自动重试
- Route：严格
- **状态：已完成 2026-12-06**　迁移 3 新增 operations.row_version 与 operation_events；prepare 幂等/冲突、状态守卫、审计序号、CAS 与列表/读取完成；测试 4 项通过。

## O-03 重启对账与安全输入

- 范围：`src-tauri/src/task_core/operations.rs`、`src-tauri/src/lib.rs`、测试
- 产出：EXECUTING→OUTCOME_UNKNOWN 恢复；reason_code 严格校验；启动调用幂等
- 验收：重启后结果未知且不自动执行；二次恢复无变化；敏感/超长原因码拒绝
- 禁止：把 PREPARED 自动执行；把 OUTCOME_UNKNOWN 写成 FAILED
- Route：严格
- **状态：已完成 2026-12-06**　启动调用 `recover_executing_operations`，EXECUTING 只迁移到 OUTCOME_UNKNOWN；原因码白名单/长度校验；二次恢复幂等。

## O-04 全量验证与文档

- 范围：`docs/00`、`docs/07`、`docs/09`
- 产出：口径同步、测试结果和后续 MCP 边界
- 验收：`cargo test --locked`、`pnpm gate`、E2E、安装版冒烟；不伪造真实写操作
- 禁止：把库级台账写成 Blender 已可写
- Route：标准
- **状态：已完成 2026-12-06**　文档口径同步；全量 Rust 109 测试通过（含迁移与 operation 测试）。本变更不注册 UI/命令，安装版仅验证启动迁移与现有流程不回归。
