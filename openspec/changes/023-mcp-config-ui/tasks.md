# 任务清单：023-mcp-config-ui

## M-01 后端安全元数据与白名单

- 范围：`connector/mcp/host.rs`、`runtime.rs`、`commands.rs`、`lib.rs`
- 产出：配置路径、服务元数据、允许工具保存
- 验收：只接受当前工具清单中的名称；持久化；工作台限定
- 禁止：前端传 command/args/env
- Route：严格

## M-02 设置页

- 范围：`src/mcp/api.ts`、`src/app/McpSection.tsx`、`tool.css`
- 产出：配置路径、允许工具勾选/保存
- 验收：typecheck/lint/gate；重启恢复
- Route：标准
- **状态：已完成 2026-12-06**　配置路径、允许工具勾选/保存；真实应用已验证白名单持久化与恢复。
