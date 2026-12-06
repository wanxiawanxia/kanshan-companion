# 任务清单：010-blender-write（mock-only）

## B-01 规格与授权模型

- 范围：`openspec/changes/010-blender-write/`、`openspec/specs/blender-write/spec.md`
- 产出：准备/确认/取消/未知/恢复行为与 mock 验收范围
- 验收：SDD PASS；明确真实 Blender 未验证
- Route：严格

## B-02 Rust 写票据命令与 operation 台账

- 范围：`src-tauri/src/connector/mcp/{commands,runtime}.rs`、`src-tauri/src/task_core/operations.rs`
- 产出：prepare/confirm/cancel/restore 命令、一次性票据、007 operation 状态联动、差异摘要
- 验收：未确认不执行；参数/代次/过期失效；超时 OUTCOME_UNKNOWN；无自动重试
- 禁止：前端传 command/argv；把票据完整暴露给前端；自动恢复
- Route：严格
- **状态：已完成 2026-12-06（mock）**　write runtime 关联 TaskService、007 operation 台账和一次性票据；prepare/confirm/cancel 命令仅工作台；超时/上游失败进入 OUTCOME_UNKNOWN，不自动重试。Rust mock 测试覆盖成功、取消、重复确认拒绝。

## B-03 工作台确认 UI 与 mock 集成

- 范围：`src/mcp/`、`src/app/`、`scripts/e2e/`、mock MCP fixture
- 产出：参数与影响预览、确认/取消、差异、未知态、恢复入口（仅条件满足）
- 验收：mock 正常/取消/参数篡改/超时/恢复路径；E2E 覆盖关键 UI
- 禁止：写成功后自动发布/评论；将 mock 标记为真实 Blender
- Route：严格
- **状态：已完成 2026-12-06（mock）**　任务面板写操作区：服务/写工具选择、JSON 参数、准备预览、确认/取消、结果和错误；未确认不执行。前端 282 测试、E2E 通过。真实 Blender 未联调。

## B-04 验证与真实 Blender 补验

- 范围：测试记录、`docs/00`、`docs/07`、`docs/09`
- 产出：mock 结果、已知限制、真实 Blender 待验清单
- 验收：`cargo test --locked`、`pnpm gate`、E2E；真实场景就绪后补 Blender 前后差异与恢复记录
- 禁止：声称真实 Blender 已通过
- Route：标准
- **状态：mock 闭环完成 2026-12-06**　mock 路径 Rust 111 / 前端 283 / E2E 通过；已实现执行前后摘要、受限恢复入口与原 operation DONE→UNDONE；超时/上游/OUTCOME_UNKNOWN 不自动重试。真实 Blender 前后差异仍未验证，待可丢弃场景后补验；发布材料不得标记真实写入通过。
