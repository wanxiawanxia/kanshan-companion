# 任务清单：006-chat-history

## H-01 规格与迁移设计

- 范围：`openspec/changes/006-chat-history/`、`openspec/specs/chat-history/spec.md`
- 产出：持久化边界、重启恢复、失败语义、表结构和测试口径
- 验收：`pnpm sdd` PASS；不把中间 token、任务执行或假恢复写入承诺
- 禁止：在规格中写 SQLite/Tauri/Rust 等技术词
- Route：严格
- **状态：已完成 2026-12-06**　新增 chat-history 规格、迁移/恢复/失败/隐私边界和 H-01—H-04 任务卡；SDD 通过（10 规格 / 87 需求 / 233 场景）。

## H-02 数据库迁移 2 与聊天仓储

- 范围：`src-tauri/src/task_core/db.rs`、`src-tauri/src/chat/history.rs`、`src-tauri/src/chat/mod.rs`、`src-tauri/src/task_core/test_support.rs`、`src-tauri/tests` 或模块内测试
- 产出：聊天会话/消息表、seq/last_seq、用户消息与终态消息 upsert、按会话恢复
- 验收：迁移版本 1→2；空库与已有库均可迁移；重复 upsert 不重复；损坏库不删除；消息按 seq 恢复
- 禁止：逐 token 落库；把恢复失败当空历史；前端直接 SQL
- Route：严格
- **状态：已完成 2026-12-06**　迁移 2 新增 chat_sessions/chat_messages；仓储支持 user/final assistant upsert、MAX(last_seq)、200 条恢复；历史故障返回 CHAT_HISTORY_UNAVAILABLE；迁移版本 1→2 和损坏/降级测试先红后绿。

## H-03 ChatState 恢复与命令接线

- 范围：`src-tauri/src/chat/state.rs`、`src-tauri/src/chat/commands.rs`、`src-tauri/src/lib.rs`、`src-tauri/src/error.rs`
- 产出：启动恢复内存状态、用户消息先落库、终态落库、取消落库、失败错误码
- 验收：重启后恢复 main 会话；新消息 seq 继续；用户落库失败不启动模型；任务来源消息可对应
- 禁止：把 streaming 占位落库；失败后伪造“已保存”；给前端通用历史/SQL 接口
- Route：严格
- **状态：已完成 2026-12-06**　启动恢复 ChatState；用户消息在模型请求前落库，失败清理活动流并返回 CHAT_HISTORY_UNAVAILABLE；助手仅终态落库；取消落库；任务来源客户端消息可对应恢复消息。

## H-04 全量验证与文档

- 范围：`scripts/e2e/golden-path.mjs`、`scripts/verify-install.mjs`、`docs/00`、`docs/07`、`docs/09`、`docs/运行说明.md`
- 产出：重启恢复安装版断言、文档口径同步、安装包重新构建
- 验收：`pnpm gate`、`cargo test --locked`、`pnpm build`、`pnpm e2e`、隔离安装版 fresh/restart；不把预览 E2E 当安装版验收
- 禁止：把历史恢复写成跨设备同步；保存完整敏感聊天到日志或导出
- Route：标准
- **状态：已完成 2026-12-06**　安装版 fresh/restart 通过：fresh 完成首启、模型配置、提问；重启后恢复用户消息与助手终态回答，同时原有实践/记忆/布局断言通过。Rust 105、前端 278、E2E 96。测试后已卸载并恢复原 WebView2 配置目录。
