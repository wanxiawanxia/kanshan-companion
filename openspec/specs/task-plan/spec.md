# task-plan Specification

## Purpose

定义任务执行计划的预览契约；本阶段只生成计划，不执行工具。

## Requirements

### Requirement: 计划必须来自任务来源问题

系统 SHALL 用任务来源客户端消息对应的用户问题生成计划；来源不存在时明确报错。

#### Scenario: 来源消息存在

- **WHEN** QUEUED 任务请求生成计划
- **THEN** 系统读取对应问题并返回计划步骤
- **AND** 在任务事件中记录 `PLAN_READY`

#### Scenario: 来源消息缺失

- **WHEN** 找不到任务来源消息
- **THEN** 系统返回稳定错误
- **AND** 不生成空计划或伪造步骤

### Requirement: 计划必须区分只读与写步骤

系统 SHALL 给每个计划步骤标注只读/写分类和工具名；写步骤不得被展示为已执行。

#### Scenario: 查看计划

- **WHEN** 工作台显示计划
- **THEN** 每步显示标题、工具与只读/写分类
- **AND** 明确“mock 计划，不会执行工具”

#### Scenario: 非排队任务

- **WHEN** DRAFT 或终态任务请求生成计划
- **THEN** 系统拒绝
- **AND** 不追加计划事件

## Out of Scope

- 真实模型规划、工具执行、审批/operation
- 自动执行、RUNNING/SUCCEEDED
- 数据库迁移
