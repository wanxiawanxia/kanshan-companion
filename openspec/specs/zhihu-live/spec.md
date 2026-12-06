# zhihu-live Specification

## Purpose

定义知乎官方开放平台检索的安全接入和配置行为。

## Requirements

### Requirement: 知乎凭据只保存在系统凭据存储

系统 SHALL 只把 Access Secret 写入 Windows 凭据管理器；界面不得读回或显示已保存密钥。

#### Scenario: 保存密钥

- **WHEN** 用户输入 Access Secret 并保存
- **THEN** 系统只返回已配置状态
- **AND** 不返回密钥原文

#### Scenario: 未配置检索

- **WHEN** 未保存 Access Secret 就检索
- **THEN** 系统返回未配置错误
- **AND** 不发起网络请求

### Requirement: 检索必须使用固定官方接口

系统 SHALL 只请求固定知乎官方搜索接口，不接受前端传入的 URL、命令或请求头。

#### Scenario: 前端传入其他地址

- **WHEN** 界面请求检索
- **THEN** 系统只使用内置官方地址
- **AND** 不接受任意 URL

### Requirement: 错误与结果必须如实展示

系统 SHALL 区分鉴权、限流、上游和格式错误；无结果不得伪造内容。

#### Scenario: 鉴权失败

- **WHEN** 知乎返回鉴权失败
- **THEN** 界面提示检查 Access Secret
- **AND** 不展示缓存或假结果

#### Scenario: 返回条目

- **WHEN** 接口返回有效条目
- **THEN** 只展示标题、作者、摘要和 https 链接
- **AND** 丢弃非 https 或无效条目

## Out of Scope

- 知乎发布、评论、登录、用户数据写入
- 把检索结果自动持久化或上传
- 第三方 CLI 执行
