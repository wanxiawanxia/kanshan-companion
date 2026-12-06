# roundtable-capabilities Specification

## Purpose

定义圆桌能力声明、授权启用和撤销；授权不等于自动执行。

## Requirements

### Requirement: 能力必须有声明来源

系统 SHALL 只允许启用圆桌 `capabilities.tools/permissions` 中声明的能力。

#### Scenario: live 圆桌

- **WHEN** 本机有已启用 MCP 工具并生成实时圆桌
- **THEN** 能力列表来自这些工具
- **AND** 未声明的能力不能授权

#### Scenario: 无能力

- **WHEN** 圆桌没有能力声明
- **THEN** UI 提示未声明
- **AND** 不显示假启用按钮

### Requirement: 授权必须持久化且可撤销

系统 SHALL 按桌保存 grants，并允许停用清空。

#### Scenario: 启用

- **WHEN** 用户启用能力
- **THEN** 授权写入本地状态
- **AND 显示已启用数量

#### Scenario: 停用

- **WHEN** 用户停用
- **THEN** 该桌 grants 清空

### Requirement: 授权不等于执行

系统 SHALL 明确授权只记录本桌，不自动调用工具。

#### Scenario: 启用后

- **WHEN** 能力已启用
- **THEN** 界面说明不会自动执行
- **AND** 工具执行仍走任务审批

## Out of Scope

- 能力编辑器、执行器强制过滤、细粒度勾选
