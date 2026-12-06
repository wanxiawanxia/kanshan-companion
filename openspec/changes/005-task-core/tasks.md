# 任务清单：005-task-core

> 规则：每个任务先补失败测试；单任务 diff 超过 400 行先拆；新增依赖仅 `rusqlite + bundled`（已批准）；红灯不进入下一步。

## T-C01 行为规格与迁移设计

- 范围：`openspec/specs/task-core/spec.md`、`openspec/changes/005-task-core/{proposal,design,tasks}.md`、`docs/09-模块分支与开工准备.md`
- 产出：行为需求、表结构、命令/事件边界、启动对账和分阶段范围
- 验收：`python scripts/sdd_check.py` PASS；评审确认第一阶段不包含工具执行和聊天正文迁移
- 禁止：在规格中写技术实现词；把设计文档写成已完成能力
- Route：严格
- **状态：已完成 2026-12-06，等待用户评审**

## T-C02 数据库基座与迁移

- 范围：`src-tauri/Cargo.toml`、`src-tauri/src/task_core/{mod,db,error}.rs`、`src-tauri/src/lib.rs`、`src-tauri/src/error.rs`、`src-tauri/capabilities/`
- 产出：应用数据目录数据库、连接与 PRAGMA、版本迁移、稳定错误码、临时库测试
- 验收：首次建库、重复打开、迁移记录、损坏/不可写路径均有测试；不向前端暴露路径或 SQL
- 禁止：前端直接 SQL；把数据库放到可由前端任意指定的位置；未经备份删除旧库
- Route：严格
- **状态：已完成 2026-12-06**　`rusqlite 0.43.0 + bundled` 与 7 个锁文件依赖加入；`TaskDatabase::open/open_default`、WAL/外键/busy timeout、初始 schema 与迁移记录、稳定错误码落地。数据库测试先红后绿；评审后补齐未来版本、迁移回滚/重试和 FULL 耐久测试，全量 Rust 85 测试通过。尚未在 Tauri setup 中管理连接或注册命令（按 design 留到 T-C05）。

## T-C03 状态机与事件仓储

- 范围：`src-tauri/src/task_core/{status,events,repository,tests}.rs`
- 产出：Rust 状态迁移守卫、attempt 内连续序号、事件幂等与冲突处理、任务/事件查询
- 验收：移植 TS 关键状态测试；重复/乱序/同序号异事件/终态迟到全部覆盖；每个提交尽量 <400 行
- 禁止：前端直接调用状态迁移；用覆盖写入绕过事件溯源
- **状态：已完成 2026-12-06**　状态机、任务/尝试记录、事件四键去重、同序号冲突、乱序与终态守卫、有序查询落地；事件测试先红后绿。

## T-C04 任务服务与启动对账

- 范围：`src-tauri/src/task_core/{service,tests}.rs`
- 产出：幂等创建、查询、重试新 attempt、取消请求、启动恢复和 `OUTCOME_UNKNOWN` 保守状态
- 验收：并发重复创建只产生一条任务；重启后任务/事件可读；无证据 RUNNING/CANCELLING 不伪造成功或已取消；未知写操作不自动重放
- 禁止：自动重试已完成或未知副作用；在未确认停止时写 CANCELLED
- **状态：已完成 2026-12-06**　幂等创建在同一 IMMEDIATE 事务内查询/插入；并发 6 次升级只建一任务；取消需停止确认；重试新建 attempt 并保留旧事件；启动恢复将未结束任务置为 INTERRUPTED/未知，不自动执行。

## T-C05 Tauri 命令、窗口权限与事件

- 范围：`src-tauri/src/task_core/{commands,protocol}.rs`、`src-tauri/src/lib.rs`、`src-tauri/capabilities/{workbench,bubble,companion}.json`、`src/chat/protocol.ts` 或新增 `src/taskCore/protocol.ts`、`tests/`
- 产出：受窗口和会话约束的命令、`task-event-v1` DTO、前端类型与错误码
- 验收：窗口 scope、跨会话访问、重复命令和事件解析测试；无通用 SQL/状态迁移命令
- 禁止：广播 Secret、完整敏感参数或本机路径；给 companion 开放任务操作
- **状态：已完成 2026-12-06**　注册创建/查询/列表/事件/取消/重试命令；仅 workbench 可用且当前限定 main 会话；`task-event-v1` 定向工作台；前端 DTO 严格解析与 API/hook 落地。

## T-C06 最小可观察链路与全量验收

- 范围：`src/app/` 的最小任务状态展示（不恢复旧九页）、`scripts/e2e/`、`docs/00`、`docs/07`、`docs/09`、`docs/运行说明.md`
- 产出：从一条聊天消息创建/查询任务的最小入口或开发期验收视图；重启后可观察同一任务；文档如实标注“尚无工具执行”
- 验收：`pnpm gate`、`pnpm test:rust`、`pnpm build`、`pnpm e2e`；涉及真实 IPC 时做安装版冒烟
- 禁止：把任务创建写成深度执行已完成；为展示任务新增大型页面或主题；伪造执行进度
- **状态：源码与浏览器验收完成 2026-12-06**　工作台新增紧凑任务面板，可从最近用户消息创建任务、请求取消、重试；预览环境明确不创建任务。Rust 100 测试、前端 278 测试、E2E 96 项通过；NSIS release 构建成功，隔离 APPDATA 的安装版冒烟确认数据库迁移版本 1、4 张任务表存在、工作台任务面板连接真实 Tauri 后端。未创建真实任务（没有可用聊天消息/模型链路），进程与测试数据已清理。

## 后续独立变更

- `006-chat-history`：聊天消息持久化、会话恢复与全文范围控制。
- `007-approval-log`：审批、操作日志和敏感参数脱敏。
- `008-mcp-runtime`：MCP 生产接线与只读工具。
- `009-blender-write`：`operation_id`、前后差异、限定恢复与真实 Blender 联调。
