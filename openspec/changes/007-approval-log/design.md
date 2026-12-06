# 技术设计：007-approval-log

## 迁移 3

沿用 `TaskDatabase`：

```sql
ALTER TABLE operations ADD COLUMN row_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE operation_events (
    event_id TEXT PRIMARY KEY,
    operation_id TEXT NOT NULL REFERENCES operations(operation_id),
    sequence INTEGER NOT NULL,
    state TEXT NOT NULL,
    reason_code TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(operation_id, sequence)
);

CREATE INDEX idx_operation_events_operation
    ON operation_events(operation_id, sequence);
```

已有 `operations` 表字段：`operation_id`、`task_id`、`attempt_id`、`server_id`、`tool_name`、`arguments_hash`、`state`、`result_json`、`created_at`、`updated_at`。本变更不写 `result_json`；后续执行器只能写经过脱敏的摘要或保持空。

## 状态机

`OperationState`：

- `PREPARED → EXECUTING`
- `PREPARED → FAILED`（预检失败）
- `EXECUTING → DONE`
- `EXECUTING → FAILED`
- `EXECUTING → OUTCOME_UNKNOWN`
- `DONE → UNDONE`

其他迁移拒绝。`OUTCOME_UNKNOWN` 是终态，不能直接重试；重试必须创建新的 `operation_id` 并重新预检。

## 幂等与并发

`prepare_operation` 使用 `IMMEDIATE` 事务：

- 若 `operation_id` 已存在且 task/attempt/server/tool/arguments_hash 全部一致，返回原记录和 `created=false`。
- 若任一字段不同，返回 `OPERATION_ID_CONFLICT`。
- 不存在则插入 `PREPARED` 与审计事件 sequence 1。

所有状态迁移在同一事务内：

- 读当前状态与 `row_version`。
- 守卫迁移。
- 追加审计事件（sequence = 当前 attempt 内最大 +1）。
- `UPDATE ... WHERE operation_id=? AND row_version=?`，受影响行必须为 1，否则冲突回滚。

## 审计最小化

- `arguments_hash` 由调用方在 Rust 侧计算，必须是十六进制/固定短字符串；不接收参数原文。
- `reason_code` 只允许稳定的短码（例如 `PREFLIGHT_FAILED`、`TIMEOUT`、`RESTART_OUTCOME_UNKNOWN`），拒绝控制字符和超长文本。
- `result_json` 本期保持 NULL；后续写入前必须脱敏并另立规格。
- 不记录 Secret、完整参数、完整响应、本机路径或用户文件内容。

## 重启对账

启动时查询所有 `EXECUTING` operation，逐个事务迁移到 `OUTCOME_UNKNOWN`，原因码 `RESTART_OUTCOME_UNKNOWN`。`PREPARED` 尚未执行，保留原状态；`DONE/FAILED/OUTCOME_UNKNOWN/UNDONE` 不变。不得自动重新执行任何 operation。

## 模块

```text
src-tauri/src/task_core/operations.rs
  OperationState
  NewOperation
  OperationRecord
  prepare_operation
  transition_operation
  recover_executing_operations
  list_operations_for_task
```

本变更不注册 Tauri 命令、不做 UI；008 MCP runtime 通过 Rust 服务调用这些接口。

## 测试

- 迁移 2→3 与空库全量迁移。
- prepare 幂等、同 ID 冲突、并发 prepare。
- 合法/非法状态迁移、row_version CAS、审计序号。
- 重启恢复只处理 EXECUTING，并且二次恢复幂等。
- 校验 reason_code 输入，不出现参数原文/敏感值。
