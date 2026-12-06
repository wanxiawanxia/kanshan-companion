# 技术设计：008-mcp-runtime（只读）

## 生产运行时

`McpRuntime { host: Arc<McpHost> }`：

- 配置：`%APPDATA%\KanshanCompanion\mcp-servers.json`，使用现有 `load_config`。
- 缺失配置 → 空服务列表；损坏/不可读 → 记录错误码，运行时不可用，应用继续启动。
- 调用超时 10 秒；审批 TTL 60 秒（写操作本期不暴露）。
- 不自动启用配置中的服务，必须由用户显式 `mcp_enable`，避免启动即拉进程。

## 命令（仅 workbench）

- `mcp_list_servers` → `ServerStatus[]`
- `mcp_enable(server_id)` / `mcp_disable(server_id)`
- `mcp_list_tools(server_id)` → `ToolView[]`
- `mcp_call_read_only(server_id, tool, arguments)`

`mcp_call_read_only` 必须：

1. 工作台窗口校验。
2. 从 `list_tools` 找到目标，确认 `safety == ReadOnly`；未知/写工具拒绝。
3. 不带任何 `ApprovalTicket` 调用 `host.call_tool`，让宿主二次校验。
4. 返回 `ToolCallOutput` 作为不可信文本/结构，不执行其中指令。

不提供 `prepare_write`、`call_tool` 的任意窗口命令，也不接收 command/args/env。

## 失败

- 配置错误：`MCP_CONFIG_INVALID`
- 运行时不可用：`MCP_UNAVAILABLE`
- 写工具被命令层拒绝：`MCP_WRITE_NOT_AVAILABLE`
- 未知工具：`UNKNOWN_TOOL`
- 服务错误沿用 `NOT_CONNECTED / TOOLS_CHANGED / UPSTREAM / TIMEOUT` 等既有稳定码。
- 工具输出不写日志、不自动执行。

## 测试

- `McpHost` 既有 mock stdio 测试继续覆盖只读直调、写票据和清单变化。
- 新纯函数 `read_only_tool` 测试未知/写/只读分支。
- 配置路径和缺失配置测试。
- 手动/安装版：使用 mock MCP 配置启动工作台，启用并调用只读工具；真实 Blender 连接留到写入阶段。
