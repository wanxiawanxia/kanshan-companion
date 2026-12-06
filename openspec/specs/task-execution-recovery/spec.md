# task-execution-recovery Specification

## Purpose

定义任务执行中的取消、写结果未知和状态校验，避免继续执行或伪造成功。

## Requirements

### Requirement: 等待审批任务可安全取消

系统 SHALL 在 WAITING_APPROVAL 且没有工具执行时直接取消任务。

#### Scenario: 取消等待审批

- **WHEN** 用户在 WAITING_APPROVAL 请求取消
- **THEN** 任务进入已取消
- **AND** 不执行写操作

### Requirement: 只读执行必须响应取消

系统 SHALL 在只读步骤之间检查取消状态，发现取消后停止执行并确认取消。

#### Scenario: 执行中取消

- **WHEN** 只读执行期间用户请求取消
- **THEN** 后续步骤不再执行
- **AND** 任务进入已取消

### Requirement: 写结果未知必须进入中断

系统 SHALL 在写操作结果未知时把任务标记为中断，禁止自动重试。

#### Scenario: 写超时

- **WHEN** 写操作返回结果未知
- **THEN** 任务进入中断
- **AND** 不显示成功或已取消

### Requirement: 非等待审批任务不能确认写

系统 SHALL 在写确认前校验任务仍处于 WAITING_APPROVAL。

#### Scenario: 任务已取消后确认

- **WHEN** 任务已取消但仍尝试确认写票据
- **THEN** 系统拒绝确认
- **AND** 不执行写操作

## Out of Scope

- 自动恢复/重试、真实 Blender/MCP 联调
