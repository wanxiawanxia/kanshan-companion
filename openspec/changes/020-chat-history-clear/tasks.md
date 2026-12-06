# 任务清单：020-chat-history-clear

## C-01 后端清空

- 范围：`chat/history.rs`、`chat/state.rs`、`chat/commands.rs`、`lib.rs`、测试
- 产出：clear_session、ChatState.clear、工作台命令
- 验收：消息/会话删除、序号重置、任务不受影响
- 禁止：删除 task 表、非工作台调用
- Route：严格

## C-02 UI 与验证

- 范围：`settings`、`modelApi.ts`、文档
- 产出：二次确认、成功/失败提示、聊天刷新
- 验收：gate/E2E
- Route：标准
