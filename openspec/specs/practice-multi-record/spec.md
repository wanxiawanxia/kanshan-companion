# practice-multi-record Specification

## Purpose

定义同一张经验卡的多次实践记录保留方式。

## Requirements

### Requirement: 每次实践必须保留

系统 SHALL 在每次保存实践时追加一条记录，不得覆盖同一用户同一经验卡的旧记录。

#### Scenario: 同卡再次实践

- **WHEN** 用户对同一张经验卡保存第二次实践
- **THEN** 记录总数增加
- **AND** 旧记录仍可查看

### Requirement: 最新记录在前

系统 SHALL 按提交时间倒序返回某张卡的实践记录。

#### Scenario: 查看记录

- **WHEN** 打开实践记录
- **THEN** 最新一次实践排在最前
- **AND** 历史记录按时间倒序排列

### Requirement: 快照按记录标识去重

系统 SHALL 只在 feedbackId 相同时去重，不得按用户+卡片合并。

#### Scenario: 恢复快照

- **WHEN** 从本地快照恢复
- **THEN** 同一张卡的多条记录全部保留

## Out of Scope

- 单条删除、编辑、跨设备同步
