# chat-history-panel Specification

## Purpose

定义提问页聊天历史的固定面板、滚动和清空行为。

## Requirements

### Requirement: 历史记录固定高度

系统 SHALL 用固定高度、内部滚动的面板承载聊天历史，消息增长不得持续撑高页面。

#### Scenario: 长历史

- **WHEN** 主会话消息较多
- **THEN** 历史面板高度保持固定
- **AND** 消息在面板内部滚动

### Requirement: 清空历史必须确认

系统 SHALL 在用户二次确认后清空主会话聊天历史，不删除任务记录。

#### Scenario: 清空

- **WHEN** 用户点击清空历史并确认
- **THEN** 聊天消息被删除
- **AND** 历史面板显示空状态
- **AND** 任务记录保留

### Requirement: 清空失败不得伪造成功

系统 SHALL 在清空失败时保留消息并提示错误。

#### Scenario: 失败

- **WHEN** 清空接口失败
- **THEN** 消息仍存在
- **AND** 显示失败提示

## Out of Scope

- 单条消息删除
- 多会话、搜索、导出
