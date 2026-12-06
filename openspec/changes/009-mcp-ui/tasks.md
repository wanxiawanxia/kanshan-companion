# 任务清单：009-mcp-ui

## U-01 设置 UI 与 API

- 范围：`src/mcp/api.ts`、`src/mcp/useMcp.ts`、`src/app/McpSection.tsx`、`src/app/SettingsDrawer.tsx`、`src/app/tool.css`
- 产出：服务列表、启停、工具安全分类、空态/不可用态
- 验收：仅调用 008 的受控命令；无配置编辑/argv/env；无写工具按钮
- 禁止：伪造已连接；把写工具显示为可调用；新增页面/主题
- Route：标准
- **状态：已完成 2026-12-06**　设置抽屉新增 MCP 区：服务列表、启停、工具只读/写分类；无配置编辑、无调用写工具；预览环境显示 MCP 暂不可用。

## U-02 验证与文档

- 范围：E2E、`docs/00`、`docs/07`、`docs/09`、`openspec/changes/009-mcp-ui/`
- 产出：预览降级断言、交付口径
- 验收：`pnpm gate`、`cargo test --locked`、`pnpm e2e`；不宣称真实 MCP/Blender 已联调
- 禁止：把空服务列表写成已连接
- Route：标准
- **状态：已完成 2026-12-06**　`pnpm gate` 281 测试、E2E 97 项通过（含 MCP 预览降级、滚动抽屉遮挡修复）；未做真实 MCP/Blender 联调。
