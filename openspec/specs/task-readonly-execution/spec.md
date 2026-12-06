# task-readonly-execution Specification

## Purpose

定义执行计划中只读步骤的行为；写步骤不得在本阶段执行。

## Requirements

### Requirement: 只执行只读步骤

系统 SHALL 按计划顺序执行只读步骤，遇到第一个写步骤前停止，并进入等待审批。

#### Scenario: 计划包含写步骤

- **WHEN** 只读步骤执行完成且计划仍有写步骤
- **THEN** 任务进入等待审批
- **AND** 不调用任何写工具

#### Scenario: 计划全是只读

- **WHEN** 所有步骤均为只读且执行成功
- **THEN** 任务进入成功
- **AND** 不进入写审批

### Requirement: 工具失败必须停止

系统 SHALL 在只读工具失败时把任务标记为失败，不继续后续步骤，不自动重试。

#### Scenario: 只读工具报错

- **WHEN** 某个只读步骤调用失败
- **THEN** 任务进入失败
- **AND** 后续步骤不执行

### Requirement: 执行事件不得包含工具正文

系统 SHALL 只记录步骤、服务、工具、状态和字符数，不把工具返回正文或参数写入任务事件。

#### Scenario: 工具返回内容

- **WHEN** 只读工具返回文本
- **THEN** 文本只用于当前界面结果
- **AND** 事件只记录长度和状态

## Out of Scope

- 写步骤执行、审批、operation、前后差异
- 自动重试/恢复
