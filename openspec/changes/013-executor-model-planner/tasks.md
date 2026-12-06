# 任务清单：013-executor-model-planner

## R-01 模型计划器

- 范围：`src-tauri/src/task_core/planner.rs`、`commands.rs`
- 产出：系统提示、模型调用、严格 JSON 解析与身份覆盖
- 验收：不配置报错；无效计划拒绝；合法计划写 PLAN_READY；不执行工具
- 禁止：mock 兜底、执行计划、进入 RUNNING、信任模型返回的 taskId
- Route：严格
- **状态：已完成 2026-12-06**　`task_generate_plan` 改为使用配置模型；严格解析/身份覆盖/错误码；parser 测试覆盖围栏、非法 JSON、超步数、写步骤缺工具。

## R-02 UI 文案与验证

- 范围：`src/app/TaskPanel.tsx`、测试、`docs/07`、`docs/09`
- 产出：模型计划文案、测试与交付边界
- 验收：`cargo test --locked`、`pnpm gate`、`pnpm e2e`；真实模型联调单独记录
- 禁止：把模型计划写成已执行
- Route：标准
- **状态：已完成 2026-12-06**　UI 改为“模型计划预览，不会执行工具”；Rust 119、前端 284、E2E 97、SDD PASS。真实模型端点未联调。
