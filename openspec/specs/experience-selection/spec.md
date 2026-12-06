# experience-selection Specification

## Purpose

定义实时知乎经验的选择标准，保证结果可解释、不过度集中。

## Requirements

### Requirement: 选取必须可解释

系统 SHALL 按相关性、权威等级、赞同/评论、时效和官方排序综合评分，并给出简短入选理由。

#### Scenario: 高相关高质量

- **WHEN** 多条结果同时存在
- **THEN** 相关、权威或高赞、近期的条目优先
- **AND** 卡片展示入选理由

### Requirement: 单一作者不得占满结果

系统 SHALL 将同一作者最多保留 2 条经验。

#### Scenario: 同作者多条

- **WHEN** 一个作者有多条结果
- **THEN** 只保留评分最高的两条
- **AND** 其他作者结果补位

### Requirement: 选取不得改写事实

系统 SHALL 只用官方返回字段排序，不生成或改写来源事实；快照路径不受影响。

#### Scenario: 入选理由

- **WHEN** 展示入选理由
- **THEN** 理由只描述排序依据
- **AND** 不新增原文没有的事实

## Out of Scope

- LLM 复筛、服务端排序、手工权重 UI
