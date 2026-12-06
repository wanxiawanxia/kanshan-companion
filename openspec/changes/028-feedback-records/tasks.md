# 任务清单：028-feedback-records

## FR-01 本地存储与状态

- 范围：`src/app/workspaceStorage.ts`、`src/app/drafts.ts`、`src/app/useWorkspaceState.ts`、测试
- 产出：版本 6 存储、反馈记录 upsert/删除/查询、草稿删除、旧版本迁移
- 验收：`tests/workspace-storage.test.ts`、`tests/baseline-state.test.ts` 通过
- Route：严格

## FR-02 回流页自动保存与记录列表

- 范围：`src/app/ReturnPage.tsx`、`src/app/Workbench.tsx`、`src/app/tool.css`、`scripts/e2e/golden-path.mjs`
- 产出：反馈自动保存与保存时间、草稿保存状态与删除确认、记录搜索/载入/删除
- 验收：`pnpm gate` 与 `pnpm e2e` 通过
- Route：标准

## 停止规则

- 红灯不进入下一步；存储迁移失败时回滚并重写规格。
- 不引入自动发布；所有对外发布仍由用户手动完成。
