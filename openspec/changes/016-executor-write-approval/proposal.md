# 变更提案：016-executor-write-approval

## 为什么做

只读执行已完成并停在 WAITING_APPROVAL。需要把写步骤绑定到当前任务计划，只允许计划中的写工具，参数由用户在确认界面填写，不从模型计划读取。

## 目标

- WAITING_APPROVAL 任务才能准备写操作。
- 写操作必须匹配当前计划中的 server/tool。
- 参数由用户填写；未确认不执行。
- 完成后按计划写步骤数判断：全部完成 → SUCCEEDED；否则仍等待审批。
- 失败/取消不伪造成功。

## 不包含

- 自动重试、恢复、真实 Blender/MCP 联调。
- 数据库迁移。

## 验收

- 非计划写工具被拒绝。
- 非 WAITING_APPROVAL 拒绝准备写。
- 确认成功后按写步骤计数推进状态。
- Rust/gate/E2E 通过。
