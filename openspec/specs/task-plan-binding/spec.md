# task-plan-binding Specification

## Purpose

定义计划步骤与已启用工具目录的绑定要求，保证后续只读执行不会猜测服务或参数。

## Requirements

### Requirement: 计划只能使用已启用工具目录

系统 SHALL 在生成计划时提供已启用服务的工具目录，并拒绝目录外的服务或工具。

#### Scenario: 未知工具

- **WHEN** 模型返回目录中没有的 server/tool
- **THEN** 系统拒绝计划
- **AND** 不持久化可执行步骤

### Requirement: 安全分类必须与目录一致

系统 SHALL 以工具目录的只读/写分类为准；模型声明不一致时拒绝。

#### Scenario: 把写工具标成只读

- **WHEN** 模型把写工具声明为只读
- **THEN** 系统拒绝计划

### Requirement: 写步骤不得携带执行参数

系统 SHALL 拒绝写步骤的参数；写参数必须留到后续审批阶段。只读参数必须是有限大小的对象。

#### Scenario: 写步骤带参数

- **WHEN** 模型给写步骤提供参数
- **THEN** 系统拒绝计划
- **AND** 不提前保存写参数

#### Scenario: 只读参数过大

- **WHEN** 只读参数序列化后超过限制
- **THEN** 系统拒绝计划

## Out of Scope

- 工具执行、审批、operation、前后差异
- 自动执行计划
