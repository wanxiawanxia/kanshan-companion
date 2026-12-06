# 任务清单：004-baseline-state

## B1 稳定来源标识与旧 ID 迁移

- 范围：`src/experience/card.ts`、`src/app/toolState.ts`、`src/app/workspace.ts`、`src/app/workspaceStorage.ts`、`src/memory/`、`tests/`
- 产出：`sourceId` 贯通；`ToolItem.id` 稳定；旧采纳、实践和记忆引用可按当前快照映射迁移
- 验收：先写失败测试；重排测试、存储迁移测试、记忆 factKey 迁移测试；全量 `pnpm gate`
- 禁止：按标题或摘录猜测旧归属；删除无法映射的旧记录；新增依赖
- **状态：已完成 2026-12-06**　`sourceId` 贯通，旧 `demo-card-N` 可按当前快照映射；新增身份、重排、记忆 factKey 与指纹迁移测试，目标测试先红后绿。

## B2 分卡草稿、旧草稿保留与选中同步

- 范围：`src/app/workspaceStorage.ts`、`src/app/useWorkspaceState.ts`、`src/app/Workbench.tsx`、`src/app/ExperienceDetail.tsx`、`src/app/SettingsDrawer.tsx`、`src/app/tool.css`、`tests/`、`scripts/e2e/golden-path.mjs`
- 产出：v4 `drafts` 与 `legacyDraft`；设置区旧草稿复制/删除；有效选中项同步
- 验收：两张经验草稿隔离；旧草稿不自动绑定；筛选/清空输入后详情不跳错；E2E 覆盖
- 禁止：静默丢弃旧草稿；把旧草稿挂到第一条经验；新增页面或路由
- **状态：已完成 2026-12-06**　localStorage v4 使用 `drafts` 按来源保存，`legacyDraft` 在设置 → 数据区查看、复制和确认删除；筛选与清空搜索时保留有效选中项；E2E 覆盖草稿隔离和旧草稿迁移。

## B3 实践来源与加载失败态

- 范围：`src/experience/feedback.ts`、`src/app/useWorkspaceState.ts`、`src/app/Workbench.tsx`、`src/app/ExperienceDetail.tsx`、`src/app/workspace.ts`、`tests/`、`openspec/specs/roundtable/spec.md`
- 产出：`USER_ATTESTED` / `TASK_VERIFIED`；旧实践迁移；加载错误与重试
- 验收：未勾选实际试用拒绝；用户自报可提交且明确标注；伪造任务成功不能写成用户自报；加载异常返回失败视图
- 禁止：继续硬编码 `SUCCEEDED` 作为用户自报结果；把自报展示为任务验证
- **状态：已完成 2026-12-06**　实践快照升到 v2，旧记录迁移为 `USER_ATTESTED`；当前 UI 必须明确勾选实际试用，记录显示「用户自报」；加载异常由 `tryLoadWorkspace` 转为失败态，工作台提供重试。`pnpm gate` 276 测试通过，浏览器 E2E 通过。

## B4 全量验证、文档与 PR

- 范围：`docs/00`、`docs/07`、`docs/09`、`docs/运行说明.md`、`openspec/changes/004-baseline-state/tasks.md`
- 产出：版本/存储口径、测试数字、已知限制和 PR 说明同步
- 验收：`pnpm gate`、`pnpm test:rust`、`pnpm build`、`pnpm e2e`；必要时安装版冒烟
- 禁止：把未做的真实任务验证写成已完成；把预览 E2E 写成安装版验收
- **状态：已完成 2026-12-06（源码与浏览器验收）**　`pnpm gate` 276 测试通过；`pnpm build` 通过；浏览器 E2E 95 项 PASS；Rust 80 测试在本机将 `TEMP`/`TMP` 指向工作区 `.test-temp` 后全部通过（系统临时目录当时出现访问拒绝）。尚未重新出包或做安装版验收。
