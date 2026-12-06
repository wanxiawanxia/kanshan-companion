# 技术设计：010-blender-write（mock-only）

## 授权链路

1. 用户从已启用服务的写工具发起“准备”。
2. Rust `McpHost.prepare_write` 返回一次性 `ApprovalTicket`（operation_id、server/tool、参数键/类型摘要、generation、TTL）。
3. 工作台展示目标、参数值、影响提示、过期时间和“执行/取消”。
4. 用户确认后调用 `call_tool`，参数与票据必须在 Rust 侧再次匹配；前端不能构造或复用票据。
5. 执行状态写入 007 的 operation 台账；成功/失败/未知与前后差异关联 operation_id。

不新增前端可传 command/argv；服务仍来自 008 固定配置。

## 命令

- `mcp_prepare_write(server_id, tool, arguments) -> WritePreview`：内部校验写分类，生成票据；预览包含 operation_id、参数预览、影响、expires。
- `mcp_confirm_write(operation_id, arguments) -> ToolCallOutput`：一次性消费票据，执行后返回结果和前后摘要。
- `mcp_cancel_write(operation_id)`：取消未消费票据，不执行。
- `mcp_prepare_restore(operation_id)` / `mcp_confirm_restore(...)`：仅当 operation 有可验证恢复信息时可用。

票据不序列化为前端可复用的完整对象；前端只拿 operation_id 和预览字段。

## 差异与恢复

mock 工具需提供：
- `read_scene` 前后摘要（对象数、位置/变换摘要）
- 写操作结果与可恢复句柄/摘要
真实 Blender MCP 必须能返回可核验差异；不能返回时保持只读/仅步骤，不提供恢复按钮。

## 故障

- 参数变化/票据过期/generation 变化：拒绝。
- 执行超时/断连：调用 007 operation 迁移 OUTCOME_UNKNOWN，不自动重试。
- 恢复条件不满足：拒绝并展示手动说明。
- 取消/失败/未知都不得显示成功。

## 测试

mock MCP 集成：准备→取消无副作用；准备→确认→前后差异；参数变化/过期/断连拒绝；超时进入未知；恢复成功与条件不满足。真实 Blender 另立测试记录。
