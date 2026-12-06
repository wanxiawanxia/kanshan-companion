# 更新记录

## 0.2.0 — 2026-12-06

本版把 2026-12-06 合并的任务、聊天历史、操作台账和 MCP 能力固定为可交付版本。版本号从 0.1.7 升到 0.2.0，避免覆盖旧安装包。

### 新增

- **任务底座**：SQLite 任务、尝试和事件表；状态机、幂等升级、取消、重试和启动对账；工作台最小任务面板。
- **聊天历史**：当前 `main` 会话消息和最终回答跨重启恢复；流式中间内容不保存；历史不可用时明确报错。
- **操作台账**：operation 准备/执行/完成/失败/未知/撤销状态、审计事件、参数哈希和重启未知对账。
- **MCP 只读运行时**：固定本机配置加载、工作台启停服务、工具安全分类、只读工具调用；写工具拒绝。
- **MCP 设置页**：查看已配置服务、启停、展开工具清单；无配置编辑器和写工具入口。
- **Blender 写操作 mock 闭环**：一次性票据、人工确认、operation_id、执行前后摘要、受限恢复；超时和未知结果不自动重试。

### 数据库

- 迁移版本 1：任务、尝试、事件、操作表。
- 迁移版本 2：聊天会话和消息表。
- 迁移版本 3：operation row_version 和 operation_events 审计表。
- 0.1.7 数据库可升级到迁移 3；迁移只向前，不自动降级。

### 验证

- Rust：111 测试通过。
- 前端：283 测试通过，typecheck / lint / SDD 通过。
- 浏览器 E2E：97 项通过。
- 安装版：NSIS `看山·共进_0.2.0_x64-setup.exe`，11,642,906 字节，SHA256 `71DFD5CB9E11649706C64FE5CA3D69D2297DFEF641C82328716FCB80688E56FC`；隔离 APPDATA 安装、启动、任务面板、MCP 设置区、迁移 1—3 通过。测试后卸载并恢复 WebView2 配置。

### 已知限制

- 深度任务执行器未接入：任务不会自动规划或执行工具。
- Blender 只完成 mock 闭环，真实 `.blend` 前后差异和恢复未验证。
- 真实知乎、真实默认模型网关未接入。
- MCP 配置需手动编辑 `%APPDATA%\KanshanCompanion\mcp-servers.json`，无配置编辑 UI。
- 本次未做干净机安装验收和真实外部网络联调。

### 回滚

- 代码历史保留 `merge/baseline-state`、`merge/task-core`、`merge/chat-history`、`merge/approval-log`、`merge/mcp-runtime`、`merge/mcp-ui`、`merge/blender-write` tag。
- 需要整体回退时从后往前 revert 对应 merge commit。
- 数据库迁移不会随代码回滚自动降级；回滚前应备份 `%APPDATA%\KanshanCompanion\tasks.sqlite3`。
