# blender-mcp-local Specification

## Purpose

定义本机 Blender MCP 联调服务的最小行为；它只用于本地验收，不代表交互式 Blender 集成已完成。

## Requirements

### Requirement: 通过 MCP 读取真实场景

系统 SHALL 通过 stdio MCP 服务读取真实 `.blend` 文件中的网格对象。

#### Scenario: 只读场景

- **WHEN** 应用调用 `read_scene`
- **THEN** 返回对象名称、位置和缩放
- **AND** 不修改场景文件

### Requirement: 写操作必须标记为非只读

写场景与恢复工具 SHALL 返回非只读注解，应用必须走审批路径。

#### Scenario: 写工具清单

- **WHEN** 应用列出工具
- **THEN** `write_scene`/`restore_scene` 标记为写
- **AND** 不得当作只读直接执行

### Requirement: 恢复可以使用独立工具

写工具输出 SHALL 可以声明恢复工具与参数；应用不得默认假定恢复复用原写工具。

#### Scenario: 独立恢复工具

- **WHEN** 写结果包含 `restore.tool` 与 `restore.arguments`
- **THEN** 恢复预览使用该工具
- **AND** 确认后只调用该恢复工具

### Requirement: MCP 配置允许 BOM

系统 SHALL 兼容带 UTF-8 BOM 的本地 MCP 配置，不因编辑器写入 BOM 而拒绝启动。

#### Scenario: BOM 配置

- **WHEN** 配置文件以 BOM 开头
- **THEN** 服务配置仍能加载

## Out of Scope

- 交互式 Blender 插件、视口同步、真实任务写审批自动执行
