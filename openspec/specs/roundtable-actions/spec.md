# roundtable-actions Specification

## Purpose

定义草稿圆桌的确认与收藏行为及本地恢复；启用能力不在本规格内。

## Requirements

### Requirement: 确认草稿圆桌

系统 SHALL 只在圆桌具备至少 3 条可核验来源时允许确认，并把状态持久化。

#### Scenario: 来源充足

- **WHEN** 用户确认草稿圆桌
- **THEN** 圆桌变为已确认
- **AND** 重启后仍为已确认

#### Scenario: 来源不足

- **WHEN** 可核验来源少于 3 条
- **THEN** 系统拒绝确认
- **AND** 不写入已确认状态

### Requirement: 只有已确认圆桌可收藏

系统 SHALL 拒绝收藏未确认圆桌，并允许取消收藏。

#### Scenario: 收藏已确认圆桌

- **WHEN** 用户收藏已确认圆桌
- **THEN** 状态变为已收藏
- **AND** 重启后恢复

#### Scenario: 未确认收藏

- **WHEN** 圆桌仍是草稿
- **THEN** 收藏被拒绝

### Requirement: 旧版本数据不得丢失

系统 SHALL 把 v1—v4 本地状态迁移到 v5，保留采纳、实践、草稿、记忆与首启。

#### Scenario: 旧数据迁移

- **WHEN** 用户升级后打开工作台
- **THEN** 旧字段保留
- **AND** 圆桌状态默认为空

## Out of Scope

- 启用能力、授权撤销、第二张桌、共识分歧算法
