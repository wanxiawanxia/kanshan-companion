# mcp-config-ui Specification

## Purpose

定义 MCP 服务的安全配置查看与允许工具调整，不开放任意进程启动。

## Requirements

### Requirement: 配置来源只读展示

系统 SHALL 展示本地 MCP 配置文件路径与服务元数据，不接受前端传入启动命令。

#### Scenario: 查看配置

- **WHEN** 用户打开 MCP 设置
- **THEN** 显示配置文件路径
- **AND** 显示服务名称、状态、允许工具

### Requirement: 允许工具只能从当前清单选择

系统 SHALL 只允许把服务当前返回的工具加入白名单；未知工具拒绝保存。

#### Scenario: 保存允许工具

- **WHEN** 用户勾选已连接服务的工具并保存
- **THEN** 白名单持久化
- **AND** 未勾选工具不被允许调用

#### Scenario: 未知工具

- **WHEN** 请求加入服务未返回的工具
- **THEN** 保存被拒绝

## Out of Scope

- 新增/删除服务、编辑 command/args/env、安装服务、通用 shell
