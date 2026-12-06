# 任务清单：022-blender-mcp

## B-01 本地 Blender MCP 服务

- 范围：`scripts/blender-mcp/`、测试场景
- 产出：headless server、read/write/restore、场景工具脚本
- 验收：直接调用读、写、恢复成功
- Route：严格

## B-02 应用接入与 BOM 修复

- 范围：`connector/mcp/config.rs`、应用配置、文档
- 产出：真实连接、工具清单、只读调用；BOM 兼容
- 验收：应用显示 3 工具；read_scene 返回 TestCube；cargo test
- Route：标准
- **状态：已完成 2026-12-06**　真实 DeepSeek 计划 → 只读执行 → 写审批 → 写入 → 独立 `restore_scene` 恢复全部跑通；应用已安装修复版。
