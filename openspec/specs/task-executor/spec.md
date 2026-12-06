# task-executor Specification

## Purpose

定义任务从草稿进入执行队列的第一段行为，不包含模型规划或工具执行。

## Requirements

### Requirement: 草稿任务可预检并排队

系统 SHALL 允许工作台把 DRAFT 任务推进到 QUEUED，并记录状态变化。

#### Scenario: 草稿进入队列

- **WHEN** 用户对 DRAFT 任务点击“预检并排队”
- **THEN** 任务依次进入 PREFLIGHT 和 QUEUED
- **AND** 工作台显示 QUEUED 和“等待执行器接入”

#### Scenario: 重复请求

- **WHEN** 任务已经是 QUEUED 或请求重复到达
- **THEN** 系统返回同一任务
- **AND** 不重复追加状态事件

### Requirement: 非法状态不得重新排队

系统 SHALL 拒绝取消、终态、RUNNING、CANCELLING 等任务进入预检队列。

#### Scenario: 已取消任务

- **WHEN** 用户对已取消任务请求预检
- **THEN** 系统返回状态不允许错误
- **AND** 任务保持已取消

### Requirement: 预检排队不得伪造执行

系统 SHALL 在 QUEUED 状态明确说明执行器尚未接入；不得显示模型调用、工具执行或成功结果。

#### Scenario: 查看排队任务

- **WHEN** 任务处于 QUEUED
- **THEN** UI 显示“等待执行器接入”
- **AND** 不显示执行中或已完成

## Out of Scope

- 模型规划、工具执行、审批、operation、前后差异
- RUNNING/SUCCEEDED 状态推进
- 数据库迁移
