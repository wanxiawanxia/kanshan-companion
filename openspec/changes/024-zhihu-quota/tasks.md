# 任务清单：024-zhihu-quota

## ZQ-01 后端额度与错误分型

- 范围：`src-tauri/src/zhihu.rs`、`lib.rs`、测试
- 产出：`zhihu_quota`、`30002` 等错误映射
- 验收：额度解析、错误码测试
- Route：严格

## ZQ-02 前端额度状态与缓存

- 范围：`src/zhihu/api.ts`、`ZhihuSection.tsx`、测试
- 产出：额度展示、禁用、10 分钟缓存、失败刷新额度
- 验收：typecheck/gate/E2E
- Route：标准
- **状态：已完成 2026-12-06**　真实额度显示 4990/5000；30002 映射、额度禁用、10 分钟缓存已实现。
