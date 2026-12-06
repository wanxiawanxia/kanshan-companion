# chat-sessions Specification

## Purpose

定义聊天多会话的创建、切换、删除和消息归属。

## Requirements

### Requirement: 会话必须隔离

系统 SHALL 把消息写入当前 session，切换会话时加载对应历史。

#### Scenario: 新建会话

- **WHEN** 用户新建会话
- **THEN** 当前消息列表为空
- **AND** 发消息进入新 session

#### Scenario: 切回主会话

- **WHEN** 用户切回 main
- **THEN** 恢复 main 的历史消息

### Requirement: 主会话不可删除

系统 SHALL 拒绝删除 main，并允许删除其他会话。

#### Scenario: 删除会话

- **WHEN** 用户删除非主会话
- **THEN** 会话及其消息被删除
- **AND** 若删除当前会话则回到 main

### Requirement: 回答中禁止切换

系统 SHALL 在流式回答进行中拒绝切换会话。

#### Scenario: 忙碌

- **WHEN** 当前会话有活动回答
- **THEN** 切换会话返回忙碌错误

## Out of Scope

- 重命名、跨会话搜索、云同步
