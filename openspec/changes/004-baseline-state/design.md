# 技术设计：004-baseline-state

## 稳定来源标识

- `ExperienceCardView` 增加 `sourceId`，取自 `ZhihuAnswerRef.answerId`。
- `ToolItem.id` 使用 `view.sourceId`，不再使用 `demo-card-N`。
- 同一 `sourceId` 的采纳、实践、草稿和记忆事实在列表重排后保持不变。
- 对旧 `demo-card-N` 的一次性迁移由调用方提供当前快照的顺序映射：`demo-card-1 → 当前第 1 条 sourceId`。这是固定演示快照下的 best-effort 迁移；无法映射的旧 ID 保留原值，不猜测删除。

## 本地快照 v4

`StoredWorkspaceState`：

- `version: 4`
- `adopted: string[]`
- `feedback: FeedbackSnapshot`（版本 2）
- `drafts: Record<string, string>`，键为稳定来源标识
- `legacyDraft: string | null`
- `memory`
- `onboarding`

迁移规则：

- v1/v2/v3 的单个 `draft` 一律放入 `legacyDraft`，`drafts` 为空。
- v4 的 `drafts` 只接受字符串键和字符串值；非法草稿项回退为空对象，其余状态保留。
- 旧采纳、实践和记忆中的 `demo-card-N` 只在调用方提供映射时替换。
- `legacyDraft` 在设置 → 数据区展示为“未关联经验的旧草稿”，提供复制和删除；不自动挂到任何经验。

## 实践来源

`PracticeVerification`：

- `USER_ATTESTED`：用户明确勾选“我已按步骤实际试过”，不要求任务系统存在。
- `TASK_VERIFIED`：只有任务核心提供成功状态和已使用经验证据时才能写入。

`FeedbackSnapshot` 升到版本 2。旧版本 1 记录没有来源字段，迁移为 `USER_ATTESTED`，因为旧 UI 正是由用户勾选确认。当前工作台只提交 `USER_ATTESTED`，并在实践记录旁显示“用户自报”。

## 选中一致性

新增纯函数 `reconcileSelectedId(items, selectedId)`：

- 原 ID 仍可见时保留。
- 原 ID 不可见时返回当前第一项的稳定 ID。
- 空列表返回 `null`。

工作台在列表变化后同步有效选中项；`onProcess` 使用同一个有效条目构建上下文，发送后清空输入不会把详情跳回旧条目。

## 加载失败

新增 `tryLoadWorkspace(loader)`，把加载异常转换为 `{ ok: false }`，不吞掉异常细节到 UI。`useWorkspaceState` 保存 `loadError` 与 `retry`，工作台在失败时显示说明和“重试加载”按钮。

## 不新增依赖

使用现有 Vitest 纯函数/存储测试、Playwright E2E 和 TypeScript 严格检查；不引入 React DOM 测试库。真实组件行为通过现有浏览器 E2E 覆盖可模拟部分。
