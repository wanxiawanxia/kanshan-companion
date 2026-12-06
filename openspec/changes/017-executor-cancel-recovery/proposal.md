# 变更提案：017-executor-cancel-recovery

## 为什么做

执行器进入 RUNNING/WAITING_APPROVAL 后，取消和未知结果还没有闭环：只读循环可能继续执行，写结果未知时任务状态不会进入中断。

## 目标

- WAITING_APPROVAL 任务可直接取消失败（没有工具在执行）。
- 只读执行每步前检查 CANCELLING，停止并确认取消。
- 写结果未知时任务进入 INTERRUPTED，不自动重试。
- 非 WAITING_APPROVAL 任务不能确认写票据。
- UI 刷新后显示取消/中断。

## 不包含

- 自动恢复、自动重试、真实 Blender/MCP 联调。
- 数据库迁移。

## 验收

- WAITING_APPROVAL→CANCELLED。
- 只读执行中途取消不再执行后续步骤。
- 写 OUTCOME_UNKNOWN→INTERRUPTED。
- 非等待审批任务写确认被拒绝。
- Rust/gate/E2E 通过。
