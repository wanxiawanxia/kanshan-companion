# 任务清单：025-zhihu-oauth

## ZO-01 规格与变更

- 范围：`openspec/specs/zhihu-oauth/spec.md`、本变更 `proposal.md`/`tasks.md`
- 产出：登录、令牌、退出、回调边界的可验收场景
- 验收：`pnpm sdd` 通过；规格无技术词
- Route：严格
- **状态：已完成 2026-12-06**

## ZO-02 本地核心授权链路

- 范围：`src-tauri/src/zhihu_oauth/`、`src-tauri/src/lib.rs`、测试
- 产出：授权地址构造、本机回环回调、授权码换令牌、读取用户信息、凭据存取、退出
- 验收：单元测试覆盖回调解析、令牌解析、用户标识、回调地址校验；`cargo test` 通过
- 禁止：令牌/授权码/应用密钥进入返回值、日志或明文文件
- Route：严格
- **状态：已完成 2026-12-06**　15 项测试（含真实回环回调：忽略其它路径、缺授权码、超时）。

## ZO-03 设置区登录入口

- 范围：`src/zhihu/oauth.ts`、`src/app/ZhihuLoginSection.tsx`、`src/app/ZhihuSection.tsx`、`src/app/tool.css`、`src-tauri/tauri.conf.json`、`tests/zhihu-oauth.test.ts`
- 产出：应用凭证保存、发起授权、等待态、用户展示、退出、回调地址展示与复制
- 验收：`pnpm gate` 通过；无 `any`、无 `console.log`
- Route：标准
- **状态：已完成 2026-12-06**　typecheck/lint/295 前端测试/SDD 通过；生产构建与本机 Chrome E2E 通过。真实授权待赛事页面登记回调后联调。

## 停止规则

- 红灯不进入下一步；连续两轮修不好就回滚并重写规格。
- 真实授权须由负责人本人在赛事页面登记回调后完成，不在自动化测试中伪造线上联调结论。
