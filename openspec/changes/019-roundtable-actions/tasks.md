# 任务清单：019-roundtable-actions

## R-01 持久化与状态

- 范围：`workspaceStorage.ts`、`useWorkspaceState.ts`、测试
- 产出：v5 roundtables.confirmed/favorites、迁移、store 应用、confirm/favorite actions
- 验收：v1—v4 迁移、重启恢复、未确认拒绝收藏
- Route：严格
- **状态：已完成 2026-12-06**　localStorage v5、确认/收藏状态、旧版迁移与重启恢复；未确认拒绝收藏。

## R-02 UI 与验证

- 范围：`ExperienceDetail.tsx`、`Workbench.tsx`、E2E、文档
- 产出：确认圆桌/收藏/取消收藏、状态标签、失败提示
- 验收：pnpm gate、pnpm e2e（含重启恢复）
- Route：标准
- **状态：已完成 2026-12-06**　详情页确认/收藏/取消收藏与失败提示；E2E 重启恢复通过。启用能力未做。
