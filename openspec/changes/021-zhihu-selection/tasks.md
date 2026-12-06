# 任务清单：021-zhihu-selection

## S-01 选取评分与理由

- 范围：`src/zhihu/api.ts`、`select.ts`、`workspace.ts`、适配器/卡片类型、测试
- 产出：质量字段、评分、作者多样性、入选理由
- 验收：排序/多样性/理由测试通过
- 禁止：用 LLM 改写事实、增加额外网络请求
- Route：严格

## S-02 UI 与验证

- 范围：`ExperienceDetail.tsx`、文档
- 产出：详情页入选理由
- 验收：gate/E2E
- Route：标准
