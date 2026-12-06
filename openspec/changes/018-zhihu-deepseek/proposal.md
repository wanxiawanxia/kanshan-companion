# 变更提案：018-zhihu-deepseek

## 为什么做

第 4 阶段需要真实知乎检索和 DeepSeek 模型。知乎官方开放平台使用 Bearer Access Secret；模型使用 DeepSeek OpenAI 兼容端点。本变更加入安全配置与实时检索测试，不把密钥交给前端。

## 目标

- 知乎 Access Secret 只存 Windows 凭据管理器，前端只写不读。
- 后端调用官方 `zhihu_search`，固定域名、限时、限流/鉴权错误明确。
- 设置页提供知乎密钥保存/清除和实时检索测试。
- 模型配置提供 DeepSeek Chat/Reasoner 预设。
- 真实 Key 未到位时明确显示未配置，不伪造结果。

## 不包含

- 不把知乎结果自动写入聊天或长期存储。
- 不做知乎发布/评论/登录。
- 不接入 `zhihu-cli` 可执行文件（当前机器未安装）。
- 不提交任何真实密钥。

## 验收

- 未配置返回明确错误；密钥只进凭据管理器。
- 固定官方域名，前端不能传 URL/命令。
- PascalCase Item 映射、非法 URL 丢弃、错误码映射测试通过。
- 设置页可保存/清除/检索；DeepSeek 预设可填。
- Rust/gate/E2E 通过；真实 API 待 Key 后联调。
