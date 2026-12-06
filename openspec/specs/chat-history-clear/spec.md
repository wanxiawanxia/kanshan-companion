# chat-history-clear Specification

## Purpose

定义清空当前会话聊天历史的边界；任务记录不得被连带删除。

## Requirements

### Requirement: 清空必须先确认

系统 SHALL 在用户二次确认后才删除聊天历史，并明确任务记录不受影响。

#### Scenario: 用户确认清空

- **WHEN** 用户点击清空聊天并确认
- **THEN** main 会话消息被删除
- **AND** 聊天状态重置为空

#### Scenario: 用户取消

- **WHEN** 用户在确认面板取消
- **THEN** 不删除任何消息

### Requirement: 只清空聊天，不删除任务

系统 SHALL 只删除聊天消息/会话，不删除任务、尝试或事件。

#### Scenario: 已有任务

- **WHEN** 用户清空聊天历史
- **THEN** 任务列表仍可读取
- **AND** 任务事件不被删除

### Requirement: 清空失败不得伪造成功

系统 SHALL 在存储不可用或删除失败时返回错误，不显示“已清空”。

#### Scenario: 数据库不可用

- **WHEN** 清空请求失败
- **THEN** 界面提示失败
- **AND** 不重置为成功状态

## Out of Scope

- 多会话、搜索、导出
- 删除任务或任务事件
