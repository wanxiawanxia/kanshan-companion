# practice-delete Specification

## Purpose

定义单条实践记录的删除行为。

## Requirements

### Requirement: 删除必须按记录标识

系统 SHALL 按 feedbackId 删除单条实践记录，不影响同卡其他记录。

#### Scenario: 删除一条

- **WHEN** 用户确认删除某条记录
- **THEN** 该记录从列表和快照移除
- **AND** 同卡其他记录保留

### Requirement: 删除必须确认

系统 SHALL 在删除前要求二次确认。

#### Scenario: 取消删除

- **WHEN** 用户打开删除确认后取消
- **THEN** 记录仍存在

### Requirement: 删除只影响实践记录

系统 SHALL 不删除经验、任务或已生成记忆。

#### Scenario: 删除后

- **WHEN** 记录删除成功
- **THEN** 经验仍可查看
- **AND** 任务记录不变

## Out of Scope

- 清空全部、撤销删除、同步删除记忆
