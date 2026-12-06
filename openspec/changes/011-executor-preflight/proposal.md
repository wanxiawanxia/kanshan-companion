# 变更提案：011-executor-preflight

## 为什么做

0.2.0 的任务能持久化、取消和重试，但任务创建后一直停在 `DRAFT`，没有进入执行流程的入口。先打通 `DRAFT → PREFLIGHT → QUEUED`，为后续模型规划和工具执行提供稳定起点。

## 目标

- 工作台可对 DRAFT 任务执行预检并排队。
- 使用现有状态机，不新增任意跳转。
- 重复请求幂等；终态/RUNNING/CANCELLING 拒绝。
- UI 如实显示“等待执行器接入”，不伪造执行。

## 不包含

- 模型调用、计划生成、工具执行、RUNNING。
- 审批、operation、前后差异。
- 数据库迁移。

## 验收

- DRAFT 可进入 QUEUED；重复请求不追加事件。
- PREFLIGHT 可继续进入 QUEUED。
- 取消/终态任务不能重新排队。
- 工作台状态与 Rust 返回一致。
- Rust/gate/E2E 通过。
