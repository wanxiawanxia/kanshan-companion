# 技术设计：005-task-core

> 本文件承载技术选择；行为规格见 `openspec/specs/task-core/spec.md`。

## 1. 模块与依赖

新增直接依赖（用户已于 2026-12-06 批准）：

```toml
rusqlite = { version = "0.43", features = ["bundled"] }
```

> 2026-12-06 `cargo search` 确认最新为 0.43.0；实现时写入精确 `Cargo.lock`，不换成前端 SQL 插件。

建议模块：

```text
src-tauri/src/task_core/
  mod.rs          # 对外类型与服务导出
  db.rs           # 连接、应用数据目录、迁移、PRAGMA、备份
  error.rs        # TASK_DB_* / TASK_* 稳定错误码
  status.rs       # TaskStatus、迁移白名单、停止确认守卫
  events.rs       # 事件追加、序号与冲突处理
  repository.rs   # tasks/attempts/events/operations 事务查询
  service.rs      # 创建、查询、取消、重试、启动对账
  commands.rs     # Tauri 命令 DTO 与窗口/会话校验
  protocol.rs     # task-event-v1 载荷
  tests.rs        # 内存/临时数据库与故障注入
```

`TaskDatabase` 持有 `Mutex<Connection>`。数据库使用 WAL、`foreign_keys=ON`、5 秒 busy timeout 与 `synchronous=FULL`，优先保证任务/操作记录在断电后的耐久性。数据库操作保持短事务；后续 async 命令通过 `tauri::async_runtime::spawn_blocking` 执行，禁止在网络或工具 await 期间持有数据库锁。

## 2. 数据模型

### `schema_migrations`

- `version INTEGER PRIMARY KEY`
- `applied_at TEXT NOT NULL`

### `tasks`

- `task_id TEXT PRIMARY KEY`
- `session_id TEXT NOT NULL`
- `source_client_message_id TEXT NOT NULL`
- `idempotency_key TEXT NOT NULL`
- `attempt_id TEXT NOT NULL`
- `module_id TEXT`
- `module_version TEXT`
- `project_id TEXT`
- `mode TEXT NOT NULL`
- `status TEXT NOT NULL`
- `created_at TEXT NOT NULL`
- `updated_at TEXT NOT NULL`
- `row_version INTEGER NOT NULL DEFAULT 0`
- `UNIQUE(session_id, idempotency_key)`

第一阶段不设置到 `messages` 的外键，因为聊天正文尚未落库；只保存来源消息标识。聊天持久化另行变更后再增加正式关联。

### `task_attempts`

- `attempt_id TEXT PRIMARY KEY`
- `task_id TEXT NOT NULL REFERENCES tasks(task_id)`
- `attempt_no INTEGER NOT NULL`
- `preflight_json TEXT`
- `created_at TEXT NOT NULL`
- `UNIQUE(task_id, attempt_no)`

### `task_events`

- `event_id TEXT PRIMARY KEY`
- `task_id TEXT NOT NULL`
- `attempt_id TEXT NOT NULL`
- `sequence INTEGER NOT NULL`
- `kind TEXT NOT NULL`
- `payload_json TEXT NOT NULL`
- `created_at TEXT NOT NULL`
- `UNIQUE(task_id, attempt_id, sequence)`
- `UNIQUE(task_id, attempt_id, event_id)`

### `operations`

- `operation_id TEXT PRIMARY KEY`
- `task_id TEXT NOT NULL`
- `attempt_id TEXT NOT NULL`
- `server_id TEXT`
- `tool_name TEXT`
- `arguments_hash TEXT`
- `state TEXT NOT NULL`：`PREPARED / EXECUTING / DONE / FAILED / OUTCOME_UNKNOWN / UNDONE`
- `result_json TEXT`
- `created_at TEXT NOT NULL`
- `updated_at TEXT NOT NULL`

第一阶段只建表和仓储测试，不开放工具写入；MCP 接入时必须复用 `operation_id`，不得另建一套幂等键。

索引至少覆盖：`tasks(session_id, updated_at)`、`task_events(task_id, attempt_id, sequence)`、`operations(task_id, state)`。

## 3. 状态与事件

状态名严格沿用 `src/task/status.ts`：

`DRAFT / PREFLIGHT / QUEUED / RUNNING / WAITING_APPROVAL / SUCCEEDED / FAILED / CANCELLING / CANCELLED / INTERRUPTED`

- 状态迁移在数据库事务内完成：读取当前状态 → 守卫 → 更新 `tasks.status/row_version/attempt_id` → 追加事件。
- `sequence` 为 attempt 内从 1 开始的连续序号；事件 ID 全局唯一。
- 同 `event_id` 重放：若任务/attempt/sequence/kind 一致，返回已存在事件；不一致报 `EVENT_ID_CONFLICT`。
- 同 sequence 不同 event_id：报 `EVENT_SEQUENCE_CONFLICT`，保留数据库现状，不覆盖首见事件。
- 小于等于已见 sequence 的普通迟到事件：忽略状态迁移并记录计数；终态后事件不改变状态、不追加业务事件。
- 重试创建新 `attempt_id` 和 `attempt_no`，sequence 从 1 重新开始；旧 attempt 事件仍可查询。

## 4. 服务与命令

第一阶段注册：

- `task_create_from_message`
- `task_get`
- `task_list`
- `task_events`
- `task_request_cancel`
- `task_retry`
- `task_recover_interrupted`（仅内部启动对账或受控维护命令，是否公开在实现前评审）

不提供 `task_transition`、`execute_sql`、任意表查询或前端指定数据库路径的命令。

DTO：

```text
TaskView { taskId, sessionId, sourceClientMessageId, attemptId, status,
           moduleId, moduleVersion, createdAt, updatedAt, rowVersion }
TaskEventView { eventId, taskId, attemptId, sequence, kind, payload, createdAt }
```

事件通过 `task-event-v1` 广播，载荷不包含 Key、完整敏感参数、本机路径或模型原文。发送目标在多会话/多窗口前先按窗口 label 与 `session_id` 校验；不能继续使用无范围的全局敏感广播。

窗口权限：

- `workbench`：创建、查询、请求取消/重试。
- `bubble`：默认只读或仅允许创建升级，按最终规格收紧。
- `companion`：不开放任务命令。
- 所有命令校验窗口 label、会话和任务归属；错误码不泄露其他会话是否存在。

## 5. 启动对账

应用启动、数据库迁移完成后执行一次：

- `DRAFT/PREFLIGHT/QUEUED`：没有执行器证据时转 `INTERRUPTED`，原因码 `RESTART_NO_EXECUTOR`；不得自动执行。
- `RUNNING`：转 `INTERRUPTED`，并标记 `OUTCOME_UNKNOWN`，等待执行器对账；不得直接 `FAILED` 或 `SUCCEEDED`。
- `CANCELLING`：无法确认停止时保持 `INTERRUPTED/OUTCOME_UNKNOWN`，不能直接 `CANCELLED`。
- `WAITING_APPROVAL`：旧票据全部失效；转 `INTERRUPTED` 或回到需要重新预检的状态，具体由执行器接入前评审。
- 已是终态：不修改。

对账事件使用新的 `RECOVERY_RECONCILED` 类型并记录原因，不伪造工具结果。

## 6. 与现有聊天和 localStorage 的关系

- 现有 `ChatState` 继续负责本次轻聊；本阶段只保存任务及来源消息标识。
- 后续 `006-chat-history` 再把消息表接入聊天，避免同时重写聊天流、SSE 和任务事件。
- localStorage v4 的 `drafts/legacyDraft/adopted/feedback/memory/onboarding` 不搬迁、不双写。
- 后续某个 UI 数据域迁入 SQLite 时，必须单独定义版本迁移、清空策略和回滚；不得让 localStorage 与数据库同时成为同一字段的权威。

## 7. 测试策略

- 使用临时目录数据库，每个测试独立文件；验证 migration、重复打开、损坏文件和 schema 版本。
- 将现有 TS 状态机测试的关键用例移植到 Rust：非法迁移、终态迟到、取消停止确认、attempt 重试。
- 仓储测试覆盖唯一约束、同序号冲突、事件排序和重启读取。
- 服务测试覆盖幂等创建、并发重复请求、启动对账和“未知写操作不自动重试”。
- 命令测试覆盖窗口 scope、跨会话访问和无效参数。
- 不依赖真实模型、知乎或 Blender；所有执行器均为测试替身。

## 8. 明确后置

- 聊天正文持久化与全文搜索。
- 模型自动规划、工具循环和预算控制。
- MCP 进程/工具执行、审批 UI、前后差异与恢复。
- 转交任务包导出、任务埋点和完整深度工作台。
- 多项目作用域、跨设备同步和多人协作。
