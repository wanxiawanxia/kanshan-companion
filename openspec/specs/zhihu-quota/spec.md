# zhihu-quota Specification

## Purpose

定义知乎搜索额度展示、错误分型与重复请求控制。

## Requirements

### Requirement: 展示当日剩余额度

系统 SHALL 查询并展示 `zhihu_search` 的当日总量、已用和剩余额度。

#### Scenario: 已配置密钥

- **WHEN** 打开知乎设置
- **THEN** 显示今日剩余额度
- **AND** 额度查询失败不阻止其他设置

### Requirement: 额度耗尽时停止检索

系统 SHALL 在剩余额度为 0 时禁用检索按钮并给出中文提示。

#### Scenario: 额度为 0

- **WHEN** 剩余额度为 0
- **THEN** 检索按钮禁用
- **AND** 提示明天再试或更换密钥

### Requirement: 错误必须分型

系统 SHALL 区分鉴权失败、频率限制、额度耗尽和上游错误。

#### Scenario: 额度耗尽错误

- **WHEN** 知乎返回 `30002`
- **THEN** 提示今日额度已用完
- **AND** 不自动重试

### Requirement: 重复查询复用缓存

系统 SHALL 对相同查询在短时间窗口内复用结果，避免重复消耗额度。

#### Scenario: 相同查询

- **WHEN** 10 分钟内重复检索同一问题
- **THEN** 使用缓存结果
- **AND** 不再次调用知乎接口

## Out of Scope

- 购买额度、自动切换账号、服务端代理
