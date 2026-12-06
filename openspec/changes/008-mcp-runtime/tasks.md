# 任务清单：008-mcp-runtime（只读）

## M-01 规格与运行时设计

- 范围：`openspec/changes/008-mcp-runtime/`、`openspec/specs/mcp-runtime/spec.md`
- 产出：只读命令边界、固定配置、失败降级和安全拒绝
- 验收：SDD PASS；不把写操作/Blender 真实执行写入本期
- Route：严格
- **状态：已完成 2026-12-06**　只读运行时、固定配置、工作台命令边界和 mock 验证进入规格与任务卡。

## M-02 生产运行时与命令

- 范围：`src-tauri/src/connector/mcp/runtime.rs`、`commands.rs`、`src-tauri/src/connector/mcp/mod.rs`、`src-tauri/src/lib.rs`
- 产出：固定配置加载、McpHost 受管状态、只读工作台命令
- 验收：缺失配置为空、损坏配置降级、写/未知工具拒绝、无 command/argv 输入
- 禁止：前端传进程命令/参数/环境；自动启用服务；自动下载
- Route：严格
- **状态：已完成 2026-12-06**　`McpRuntime` 从 `%APPDATA%\KanshanCompanion\mcp-servers.json` 加载；注册工作台 list/enable/disable/list-tools/read-only-call 命令；无配置编辑/command/argv 输入；配置错误降级为 MCP_UNAVAILABLE。

## M-03 mock 集成与前端协议

- 范围：`src-tauri/src/connector/mcp/runtime.rs` 测试、`src/mcp/protocol.ts`、`tests/mcp-protocol.test.ts`
- 产出：只读工具选择、状态 DTO 解析、安全错误
- 验收：read/write/unknown 分支测试；角色窗/气泡不可调用
- 禁止：伪造已连接；展示任何写操作入口
- Route：标准
- **状态：已完成 2026-12-06**　read_only_tool 纯函数覆盖未知/写/只读分支；前端 MCP 状态/工具/输出解析与 3 项测试通过。命令层与宿主层双重拒绝写工具。

## M-04 全量验证与文档

- 范围：`docs/00`、`docs/07`、`docs/09`
- 产出：审阅口径、mock 验证结果和 Blender 写入后置说明
- 验收：`cargo test --locked`、`pnpm gate`、E2E、mock MCP 集成；不做真实 Blender 写入
- 禁止：把只读运行写成 Blender 可写
- Route：标准
- **状态：已完成 2026-12-06（源码/门禁）**　Rust 110 测试、前端 281 测试、SDD PASS；未做真实 Blender 或写操作验收，未新增配置 UI。
