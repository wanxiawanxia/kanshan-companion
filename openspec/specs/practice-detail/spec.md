# practice-detail Specification

## Purpose

定义实践记录的可回看内容：经验标题、提交时间、条件、备注和结果。

## Requirements

### Requirement: 实践记录必须可回看具体内容

系统 SHALL 保存并展示实践的经验标题、提交时间、结果、环境、成本、条件和用户备注。

#### Scenario: 保存带备注的实践

- **WHEN** 用户填写具体记录并保存
- **THEN** 记录保存备注和标题
- **AND** 列表可展开查看备注

#### Scenario: 旧记录

- **WHEN** 读取没有新字段的旧记录
- **THEN** 页面仍可显示
- **AND** 备注显示未填写、条件显示未说明

### Requirement: 无选中经验仍可查看全部记录

系统 SHALL 在无选中经验时展示全部本地实践记录。

#### Scenario: 实时桌消失

- **WHEN** 当前没有选中经验
- **THEN** 实践页显示全部记录
- **AND** 不丢失已保存内容

## Out of Scope

- 附件、编辑历史、多用户
