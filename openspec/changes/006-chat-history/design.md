# 技术设计：006-chat-history

## 数据库迁移 2

沿用 `TaskDatabase` 与同一 `%APPDATA%\KanshanCompanion\tasks.sqlite3`，新增：

```sql
CREATE TABLE chat_sessions (
    session_id TEXT PRIMARY KEY,
    last_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE chat_messages (
    message_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES chat_sessions(session_id),
    client_message_id TEXT,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    text TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('done', 'streaming', 'error', 'cancelled')),
    error_code TEXT,
    seq INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(session_id, seq)
);

CREATE INDEX idx_chat_messages_session_seq ON chat_messages(session_id, seq);
```

迁移 1 保持原任务表不变；迁移 2 只加聊天表。已有 task-core 数据库启动时自动迁移到版本 2。

## 写入点

- `ChatState::start_exchange` 生成用户与助手内存消息后：
  - 立即 upsert 用户消息（seq = user_seq）。
  - 不写助手 streaming 占位；模型流继续只在内存中增长。
  - 若用户消息落库失败，结束本次 start 的内存活动流并返回 `CHAT_HISTORY_UNAVAILABLE`，不启动模型请求。
- 助手在 `finish` / `cancel` 得到最终 message 后 upsert（seq = 终态事件序号）。
- 每次 upsert 同步更新 `chat_sessions.last_seq = MAX(last_seq, seq)`。
- 模型流中途崩溃时只保留用户问题；重启后不会出现伪完成回答。

## 启动恢复

- `ChatHistory::load_session("main")` 按 `seq` 升序读取最近 200 条消息和 `last_seq`。
- `ChatState::restore(messages, last_seq + 1)` 重建内存状态，清空 active 流。
- 启动时如有未完成流，因为没有持久化 assistant 占位，不会恢复为 streaming。
- 数据库不可用：记录 tracing 错误，应用以空聊天状态启动；`get_chat_snapshot` 返回 `CHAT_HISTORY_UNAVAILABLE` 而不是空快照冒充已恢复。前端显示错误。

## 模块

```text
src-tauri/src/chat/history.rs
  - ChatHistory { db: Arc<TaskDatabase> }
  - save_message(&ChatMessage, seq)
  - load_session(session_id) -> (Vec<ChatMessage>, u64)
```

`ChatState` 增加 `restore(messages, next_seq)`。`send_message`、`finish_stream`、`cancel_chat` 共享受管 `ChatHistory`。

## 会话与任务关联

- `chat_messages.client_message_id` 唯一约束为 `(session_id, client_message_id)`，仅用户消息非空。
- 任务的 `source_client_message_id` 指向该值；不新增外键，保持 task-core 可独立迁移。
- 同一客户端消息重复发送仍由 `ChatState` 幂等返回，不重复落库。

## 错误与降级

- 新增 `CHAT_HISTORY_UNAVAILABLE`。
- 用户消息写入失败：不调用模型、不显示回答；内存中的活动流清理，输入由前端保留。
- 助手终态写入失败：回答已产生的内存事实保留，界面仍显示本次回答，但日志告警；重启后可能只剩用户问题。不得写“已保存”状态。
- 不自动删除或重建损坏数据库。

## 明确后置

- 多会话、搜索、导出、跨设备同步。
- 逐 token 落库、流式恢复、断点续写。
- 聊天内容加密和用户可配置保留期。
