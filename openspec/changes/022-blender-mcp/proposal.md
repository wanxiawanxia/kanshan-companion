# 变更提案：022-blender-mcp

## 为什么做

真实 Blender 联调缺少可连接的 MCP 服务。先提供一个本机 headless Blender MCP 服务，验证应用真实进程启动、工具清单、只读调用和写/恢复工具定义。

## 目标

- 本地 MCP server 读取真实 `.blend` 场景。
- 提供 `read_scene`（只读）、`write_scene`、`restore_scene`（写）。
- 应用能连接、显示 3 个工具并真实读取场景。
- 修复 MCP 配置带 UTF-8 BOM 时启动失败的问题。

## 不包含

- 交互式 Blender 插件/视口同步。
- 真实任务计划到写审批的端到端自动执行。
- 产品内置 Blender 安装器。

## 验收

- 应用显示“已连接 · 3 个工具”。
- `read_scene` 返回真实场景对象。
- 写/恢复工具带写注解。
- BOM 配置测试通过。
