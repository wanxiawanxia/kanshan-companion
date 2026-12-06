# task-write-approval Specification

## Purpose

定义任务写步骤的人工审批与完成判定；写参数由用户提供，不来自模型计划。

## Requirements

### Requirement: 只有等待审批的任务可以准备写操作

系统 SHALL 拒绝非 WAITING_APPROVAL 任务的写操作准备。

#### Scenario: 任务未到审批状态

- **WHEN** 任务不是 WAITING_APPROVAL
- **THEN** 系统拒绝准备写操作

### Requirement: 写操作必须匹配当前计划

系统 SHALL 只允许当前计划中声明的写 server/tool；目录外或计划外工具拒绝。

#### Scenario: 计划外工具

- **WHEN** 用户选择计划中没有的写工具
- **THEN** 系统拒绝
- **AND** 不生成写票据

### Requirement: 写参数由用户确认时填写

系统 SHALL 不把模型计划中的写参数直接送给工具；参数只在人工确认界面填写并校验。

#### Scenario: 用户填写参数

- **WHEN** 用户准备并确认写操作
- **THEN** 参数来自当前表单
- **AND** 未确认不执行

### Requirement: 全部写步骤完成才成功

系统 SHALL 按计划写步骤数统计已完成的 operation；未全部完成时保持等待审批，全部完成才进入成功。

#### Scenario: 只完成部分写步骤

- **WHEN** 当前任务还有未完成的计划写步骤
- **THEN** 任务保持 WAITING_APPROVAL

#### Scenario: 全部写步骤完成

- **WHEN** 计划中的写步骤都有成功的 operation
- **THEN** 任务进入 SUCCEEDED

## Out of Scope

- 自动重试、恢复、真实 Blender/MCP 联调
