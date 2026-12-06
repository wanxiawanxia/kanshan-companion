# 看山·共进

Windows 桌面数字伙伴，知乎黑客松 S3 参赛项目。Tauri 2 + React 19 + TypeScript + Rust。

## 立即体验（评审用）

**在线下载页：** <https://wanxiawanxia.github.io/kanshan-companion/>

| 方式 | 链接 | 说明 |
|---|---|---|
| 安装包（推荐） | [kanshan-0.3.4-x64-setup.exe](https://github.com/wanxiawanxia/lzl-kanshan/releases/download/v0.3.4/kanshan-0.3.4-x64-setup.exe) | Windows 10 1809+ / 11，x64；装到当前用户目录，无需管理员 |
| 免安装 zip | [kanshan-0.3.4-portable.zip](https://github.com/wanxiawanxia/lzl-kanshan/releases/download/v0.3.4/kanshan-0.3.4-portable.zip) | 解压后运行 `kanshan-companion.exe`；需要系统已装 WebView2（Win10/11 一般自带） |
| Release 说明 | [v0.3.4](https://github.com/wanxiawanxia/lzl-kanshan/releases/tag/v0.3.4) | 更新内容、SHA256、已知限制 |
| 运行说明 | [docs/运行说明.md](docs/运行说明.md) | 安装、首启、知乎登录、常见问题 |

- 安装包未做商业代码签名：出现「Windows 已保护你的电脑」时选「更多信息 → 仍要运行」。
- 安装后从开始菜单启动；角色出现在桌面右下角，单击角色打开轻聊气泡，托盘「打开工作台」进入四页工作台。
- **3 分钟走完核心闭环**：提问 → 经验 → 我试过 → 回流（生成反馈文本/回答草稿）。模型处理是可选的，需自备 OpenAI 兼容服务；不配置模型也能走完「经验 → 实践 → 回流」。
- **知乎登录是可选的**：设置 → 知乎 → 知乎登录，填 App ID / App Key / 公网回调地址（当前登记为作品仓库地址 `https://github.com/wanxiawanxia/lzl-kanshan/tree/main`），授权后把浏览器地址栏整段粘回应用即可。评审可跳过登录，不影响核心闭环体验。
- 当前版本 **0.3.4**；Rust 138 项、前端 303 项、浏览器 E2E 105 项通过；0.3.4 安装版 + 真实知乎账号完成 OAuth 授权与用户资料读取。
- 当前未完成：干净 Windows 机器验收、安装包代码签名、深度任务真实执行（当前为 mock 链路）。版本与验收口径详见 [docs/04-部署与发布.md](docs/04-部署与发布.md)。

> 素材说明：刘看山形象与相关素材由赛事方提供，仅用于本次参赛作品，使用遵循赛事规则。

## 本地开发

```bash
pnpm install
pnpm dev          # 前端开发
pnpm gate         # typecheck + lint + test + SDD
pnpm e2e          # 浏览器黄金路径
pnpm tauri dev    # 桌面应用开发
pnpm tauri build  # NSIS 安装包
```

Rust 测试：

```bash
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

## 目录与文件作用

> 不列出 `node_modules/`、`dist/`、`src-tauri/target/`、`.git/` 等生成目录。当前版本与验收口径以 `docs/00` 为准。

### 根目录

| 路径 | 作用 |
|---|---|
| `README.md` | 项目入口、快速命令与目录/文件说明 |
| `AGENTS.md` | Agent 协作硬规则：安全边界、目录、测试与变更要求 |
| `CHANGELOG.md` | 版本更新记录（最新 0.3.4 与历史版本、验证和已知限制） |
| `package.json` | 前端依赖、脚本、版本号（0.3.4） |
| `pnpm-lock.yaml` | pnpm 依赖锁定 |
| `pnpm-workspace.yaml` | pnpm workspace 配置 |
| `index.html` | Vite 前端入口 HTML |
| `vite.config.ts` | Vite 构建与开发服务器配置 |
| `vitest.config.ts` | Vitest 测试配置 |
| `tsconfig.json` | TypeScript 编译配置 |
| `eslint.config.js` | ESLint 规则 |
| `rust-toolchain.toml` | Rust 工具链固定版本 |
| `.nvmrc` | Node 版本提示 |
| `.gitignore` | 忽略构建产物、本地数据、测试临时目录 |
| `.github/` | CI、PR 模板、Issue 模板 |

### `.github/`

| 路径 | 作用 |
|---|---|
| `.github/workflows/ci.yml` | Rust 测试、前端 gate、浏览器 E2E 的 CI |
| `.github/pull_request_template.md` | PR 的变更、验证、风险、回滚模板 |
| `.github/ISSUE_TEMPLATE/module-task.yml` | 模块任务 Issue 模板 |
| `.github/ISSUE_TEMPLATE/config.yml` | Issue 模板配置 |

### `docs/`

| 路径 | 作用 |
|---|---|
| `docs/00-索引与决策记录.md` | 文档地图、当前版本/口径、决策与待决事项；冲突时以本文为准 |
| `docs/01-产品PRD.md` | 产品定位、用户、范围、FR 需求、流程与风险 |
| `docs/02-知乎化与圆桌规范.md` | 知乎化五层、经验卡、圆桌、manifest 与详情页规范 |
| `docs/03-安全架构与验收.md` | 权限矩阵、响应时序、RTM、AI 质量验收 |
| `docs/04-部署与发布.md` | 交付要求、打包、下载页、评审路径、发布/回滚流程 |
| `docs/05-UIUX开发规范.md` | 视觉、窗口、角色状态、组件、响应式与可访问性 |
| `docs/06-开发实施规范.md` | 技术边界、状态机、命令契约、安全、测试顺序 |
| `docs/07-交接说明.md` | 当前交接、模块实现记录、历史快照 |
| `docs/08-UIUX协作交付规范.md` | 外部 UI/UX 协作交付与验收规范 |
| `docs/09-模块分支与开工准备.md` | 分支、Issue、里程碑、依赖、开工条件与验收边界 |
| `docs/运行说明.md` | 面向评审的安装、使用、数据与卸载说明 |
| `docs/demo.md` | 演示流程/演示材料 |
| `docs/来源快照.md` | 社区来源快照与人工核对记录 |
| `docs/来源验证.md` | 来源核验记录与边界 |
| `docs/_archive/` | 历史 PRD 归档，仅追溯，不再维护 |
| `docs/superpowers/` | 历史计划与执行记录，不作为当前规格 |

### `openspec/`

| 路径 | 作用 |
|---|---|
| `openspec/specs/` | 已冻结的能力规格；每个目录一份 `spec.md` |
| `openspec/specs/task-core/` | 任务状态、事件、幂等、恢复、取消边界 |
| `openspec/specs/chat-history/` | 聊天历史保存与重启恢复 |
| `openspec/specs/approval-log/` | operation 台账、审计与未知结果 |
| `openspec/specs/mcp-runtime/` | MCP 固定配置、只读命令与降级 |
| `openspec/specs/mcp-settings/` | MCP 设置页与写工具不可用边界 |
| `openspec/specs/blender-write/` | 写操作确认、前后差异、未知与恢复 |
| `openspec/specs/memory/`、`onboarding/` | 记忆与首启规则 |
| `openspec/specs/roundtable/`、`experience-card/` | 圆桌与经验卡规则 |
| `openspec/specs/companion-shell/`、`topic-space/` | 桌面角色与话题空间规则 |
| `openspec/changes/001—010-*` | 各次变更的 proposal/design/tasks，保留历史决策 |

### `src/` 前端

| 路径 | 作用 |
|---|---|
| `src/app/Workbench.tsx` | 单页工作台装配：顶栏、左栏、详情、设置 |
| `src/app/AskPanel.tsx` | 提问/搜索输入与发送入口 |
| `src/app/ExperienceList.tsx` | 经验列表与筛选展示 |
| `src/app/ExperienceDetail.tsx` | 经验详情、采纳/实践/草稿/反馈动作 |
| `src/app/ToolTopBar.tsx` | 工作台顶栏、闭环阶段、模型状态、设置入口 |
| `src/app/SettingsDrawer.tsx` | 设置抽屉装配：模型、数据、记忆、MCP、关于 |
| `src/app/MemorySection.tsx` | 记忆查看/确认/修改/删除/清空 UI |
| `src/app/McpSection.tsx` | MCP 服务列表、启停、工具安全分类 |
| `src/app/McpWritePanel.tsx` | 写操作确认、前后摘要、受限恢复 |
| `src/app/TaskPanel.tsx` | 任务状态、取消/重试与写操作入口 |
| `src/app/OnboardingPanel.tsx` | 首启问候、兴趣、示例问题 |
| `src/app/workspace.ts` | 工作台状态类型与默认值 |
| `src/app/workspaceStorage.ts` | localStorage v4、分卡草稿、旧数据迁移 |
| `src/app/useWorkspaceState.ts` | 工作台状态/持久化 Hook |
| `src/app/drafts.ts` | 草稿读写与按经验隔离 |
| `src/app/toolState.ts` | 闭环阶段与工具状态推导 |
| `src/app/useMemory.ts` | 记忆候选/确认/召回接线 |
| `src/app/useOnboarding.ts` | 首启流程状态 |
| `src/app/memoryFacts.ts` | 记忆事实文本 |
| `src/app/memoryRecall.ts` | 关键词召回与依据条数据 |
| `src/app/feedbackText.ts` | 反馈文本生成 |
| `src/app/common.tsx` | 通用小组件 |
| `src/app/Icon.tsx` | 图标组件 |
| `src/app/tool.css` | 工作台样式 |
| `src/chat/facade.ts` | 聊天空壳/浏览器降级 facade |
| `src/chat/live.ts` | 实时聊天状态规约 |
| `src/chat/session.ts` | 会话与消息规则 |
| `src/chat/protocol.ts` | 聊天/事件 DTO 与解析 |
| `src/chat/modelApi.ts` | 模型配置 API 封装 |
| `src/chat/useLiveChat.ts` | 聊天发送/事件/取消 Hook |
| `src/chat/chatPhase.ts` | 对话阶段推导 |
| `src/chat/errors.ts` | 稳定错误码文案 |
| `src/chat/index.ts` | chat 模块导出 |
| `src/taskCore/protocol.ts` | 任务 DTO 解析 |
| `src/taskCore/taskApi.ts` | Tauri 任务命令封装 |
| `src/taskCore/useTaskCore.ts` | 任务列表/创建/取消/重试 Hook |
| `src/task/` | 旧规则层任务/事件/预检（尚未接入执行器） |
| `src/memory/` | 记忆类型、抽取、解析、存储 |
| `src/onboarding/` | 首启文案、流程、解析、类型 |
| `src/roundtable/` | 圆桌详情、实践、store |
| `src/experience/` | 经验卡、草稿、反馈规则 |
| `src/core/` | 建表、幂等、重试 |
| `src/adapters/zhihu/` | 知乎 live/snapshot/user-url 适配 |
| `src/companion/` | 角色阶段、短语、表现规则 |
| `src/mcp/` | MCP DTO 解析与 Tauri API |
| `src/shell/` | 角色窗、气泡、手势、桌面壳 API/状态 |
| `src/styles/tokens.css` | 颜色/间距/圆角设计变量 |
| `src/data/demo-snapshot.json` | 三条人工核对快照 |
| `src/data/schema.ts` | 快照数据类型与校验 |

### `src-tauri/` Rust 核心

| 路径 | 作用 |
|---|---|
| `src-tauri/tauri.conf.json` | Tauri 窗口、产品名、版本 0.3.4、打包配置 |
| `src-tauri/Cargo.toml` | Rust 包/依赖/版本 0.3.4 |
| `src-tauri/Cargo.lock` | Rust 依赖锁定 |
| `src-tauri/src/main.rs` | 桌面进程入口 |
| `src-tauri/src/lib.rs` | 应用装配：数据库、任务、聊天、MCP、命令注册 |
| `src-tauri/src/commands.rs` | 窗口/壳层 Tauri 命令 |
| `src-tauri/src/window.rs` | 三窗口、尺寸、位置钳制 |
| `src-tauri/src/tray.rs` | 托盘菜单与显示/退出 |
| `src-tauri/src/single_instance.rs` | 单实例 |
| `src-tauri/src/app_state.rs` | 壳层状态 |
| `src-tauri/src/geometry.rs` | 窗口几何计算 |
| `src-tauri/src/error.rs` | 统一 AppError/AppResult |
| `src-tauri/src/model/client.rs` | OpenAI 兼容 HTTP/SSE 客户端与连接测试 |
| `src-tauri/src/model/config.rs` | 模型配置结构与校验 |
| `src-tauri/src/model/settings.rs` | 配置读写与 Key 清除 |
| `src-tauri/src/model/keyring_store.rs` | Windows 凭据管理器封装 |
| `src-tauri/src/model/sse.rs` | SSE 解析 |
| `src-tauri/src/model/commands.rs` | 模型配置/测试 Tauri 命令 |
| `src-tauri/src/model/tests.rs` | 模型客户端/配置测试 |
| `src-tauri/src/chat/protocol.rs` | 聊天 DTO |
| `src-tauri/src/chat/state.rs` | 会话内存状态、流式/取消/恢复 |
| `src-tauri/src/chat/history.rs` | 聊天 SQLite 仓储与恢复 |
| `src-tauri/src/chat/commands.rs` | 聊天 Tauri 命令与流式任务 |
| `src-tauri/src/chat/history_tests.rs` | 聊天 SQLite 仓储/恢复测试 |
| `src-tauri/src/task_core/db.rs` | SQLite 打开、WAL、迁移 1—3 |
| `src-tauri/src/task_core/status.rs` | 任务状态机与迁移守卫 |
| `src-tauri/src/task_core/events.rs` | 任务事件四键去重/序号 |
| `src-tauri/src/task_core/repository.rs` | 任务/尝试记录仓储 |
| `src-tauri/src/task_core/service.rs` | 幂等创建、取消、重试、启动对账 |
| `src-tauri/src/task_core/commands.rs` | 任务 Tauri 命令 |
| `src-tauri/src/task_core/operations.rs` | operation 台账、审计、未知对账 |
| `src-tauri/src/task_core/error.rs` | 任务/operation 稳定错误码 |
| `src-tauri/src/task_core/service_tests.rs` | 幂等/取消/重试/恢复测试 |
| `src-tauri/src/task_core/operations_tests.rs` | operation 状态机/审计/重启测试 |
| `src-tauri/src/task_core/test_support.rs` | 测试临时数据库辅助 |
| `src-tauri/src/connector/mcp/host.rs` | MCP 连接、工具清单、审批与调用 |
| `src-tauri/src/connector/mcp/approval.rs` | 一次性写票据 |
| `src-tauri/src/connector/mcp/config.rs` | 固定 MCP 配置读取/校验 |
| `src-tauri/src/connector/mcp/runtime.rs` | 生产 MCP 运行时、写/恢复流程 |
| `src-tauri/src/connector/mcp/commands.rs` | 工作台 MCP 命令与窗口权限 |
| `src-tauri/src/connector/mcp/contract.rs` | MCP DTO/错误/安全分类 |
| `src-tauri/connector/mcp/tests/mock_server.mjs` | Rust 集成测试用 mock MCP 服务 |
| `src-tauri/icons/` | 应用图标与打包资源 |

### `tests/` 前端测试

| 文件 | 覆盖 |
|---|---|
| `answer-draft.test.ts` | 回答草稿 |
| `baseline-state.test.ts` | 稳定来源 ID/选中/旧草稿迁移 |
| `build-table.test.ts` | 圆桌建表 |
| `chat-live.test.ts` | 实时聊天状态 |
| `chat-phase.test.ts` | 对话阶段 |
| `chat-protocol.test.ts` | 聊天 DTO |
| `chat-session.test.ts` | 会话规则 |
| `experience-card.test.ts` | 经验卡 |
| `feedback-text.test.ts` / `feedback.test.ts` | 反馈文本与反馈记录 |
| `idempotency.test.ts` / `retry.test.ts` | 幂等与重试 |
| `mcp-protocol.test.ts` | MCP DTO/写预览/结果 |
| `memory*.test.ts` | 记忆解析、召回、接线 |
| `onboarding*.test.ts` | 首启解析、流程、接线 |
| `pacing.test.ts` | 对话节奏 |
| `roundtable.test.ts` | 圆桌规则 |
| `shell-*.test.ts` | 气泡/角色/手势/壳状态 |
| `task-*.test.ts` | 任务协议、状态、升级 |
| `tool-state.test.ts` | 工具阶段 |
| `workspace*.test.ts` | 工作台状态与存储 |
| `zhihu-*.test.ts` / `zhihu.contract.test.ts` | 知乎适配/契约 |

### `scripts/`

| 文件 | 作用 |
|---|---|
| `scripts/sdd_check.py` | OpenSpec 规格/任务结构校验 |
| `scripts/e2e/golden-path.mjs` | 浏览器黄金路径 E2E |
| `scripts/verify-install.mjs` | 安装版 fresh/restart 验收（CDP + mock 模型） |
| `scripts/prototype_check.mjs` | 原型静态检查 |
| `scripts/t2_accept.ps1` | T2 桌面壳验收脚本 |
| `scripts/zhihu_probe.py` | 知乎来源探测 |

### 本地/生成目录

| 路径 | 作用 |
|---|---|
| `assets/` | 角色与经验卡素材 |
| `site/` | 下载/展示静态页 |
| `prototype/` | 早期交互原型 |
| `output/` | 本地输出/演示产物 |
| `dist/` | Vite 构建产物（忽略） |
| `src-tauri/target/` | Rust 构建产物（本机移到 D 盘） |
| `.test-temp/` | 测试临时目录 |
| `.workbuddy/`、`.superpowers/` | 本地协作/执行记录（不提交） |
