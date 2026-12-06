# 任务清单：026-chat-sessions

## S-01 后端会话模型

- 范围：`chat/state.rs`、`chat/history.rs`、`chat/commands.rs`、`lib.rs`
- 产出：session_id、list/create/switch/delete、消息归属
- 验收：会话隔离、主会话保护、回答中禁止切换
- Route：严格

## S-02 前端会话 UI

- 范围：`chat/modelApi.ts`、`chat/useLiveChat.ts`、`AskPanel.tsx`、`tool.css`
- 产出：会话选择器、新会话、删除
- 验收：真实新建/切换/恢复
- Route：标准
