# 技术设计：013-executor-model-planner

- 复用 `ModelClient` / `ModelSettings`，不新建模型通道。
- `PLAN_SYSTEM_PROMPT` 要求只输出 `{"steps":[...]}`，最多 8 步；步骤含 `stepId/title/tool/safety/summary`。
- `task_generate_plan` 改为 async：
  - 校验工作台、main 会话、QUEUED 任务；
  - 从聊天历史取来源问题；
  - 调用用户配置模型，收集 SSE 文本；
  - `parse_model_plan` 去除可选 Markdown 围栏，校验 JSON、步数、唯一 stepId、非空标题/摘要、safety 枚举、写步骤必须有工具；
  - 任务 ID/来源 ID 由服务端覆盖，不信任模型返回的身份；
  - 写入 `PLAN_READY`，返回计划。
- 失败不写计划事件，不回退 mock；错误码 `PLAN_INVALID` 或模型既有错误。
- 前端仅改文案为“模型计划预览，不会执行工具”；无执行按钮。
- 测试：parser 合法/围栏/非法 JSON/超步数/写无工具；现有 mock planner 仅测试用。
