# 任务清单：018-zhihu-deepseek

## Z-01 知乎后端与凭据

- 范围：`src-tauri/src/zhihu.rs`、`lib.rs`
- 产出：Keyring 存取、官方搜索、错误码、Item 解析
- 验收：未配置/鉴权/限流/格式错误；固定域名；单测通过
- 禁止：前端传 URL/Secret 到日志、自动保存检索结果
- Route：严格
- **状态：已完成 2026-12-06（源码）**　Keyring、固定官方接口、时间戳/Bearer、错误码、PascalCase Item 解析和单测完成；真实 Key 未配置。

## Z-02 设置页与 DeepSeek 预设

- 范围：`src/zhihu/api.ts`、`src/app/ZhihuSection.tsx`、`SettingsDrawer.tsx`、`tool.css`、E2E
- 产出：密钥保存/清除、检索测试、结果列表、DeepSeek 预设
- 验收：密码框只写；未配置禁用检索；E2E 覆盖
- Route：标准
- **状态：已完成 2026-12-06**　设置页知乎区、DeepSeek 预设、检索结果列表完成；工作台“知乎实时”已用官方结果重建经验列表；Rust 122、前端 287、E2E 通过。

## Z-03 验证与文档

- 范围：测试、`docs/07`、`docs/09`
- 产出：验证结果、真实联调边界
- 验收：Rust/gate/E2E；真实 API 未联调如实记录
- Route：标准
- **状态：已完成 2026-12-06（真实联调）**　真实知乎搜索返回 10 条；真实 DeepSeek 连接鉴权通过；工作台“知乎实时”重建列表通过。真实结果中的畸形跨站链接已在适配层丢弃；Rust 122、前端 287、E2E 97。
