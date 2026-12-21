## ADDED Requirements

### Requirement: 剧集详情的可选季简介

`GET /api/v1/tv/{seriesId}` 的每个季摘要 SHALL 原样返回上游已有的 `overview` 字符串（包括空字符串）或显式 null；旧响应或缓存缺字段时 SHALL 省略该键。该字段 SHALL 不依赖图片或演职员参数，且不改变原有认证与授权。

#### Scenario: 返回已有季简介
- **WHEN** 已授权调用方读取剧集详情且上游季摘要包含 `overview` 字符串或 null
- **THEN** 对应的季摘要原样包含该值

#### Scenario: 兼容旧季摘要
- **WHEN** 上游或旧缓存没有季简介字段
- **THEN** 剧集详情仍可返回且对应季摘要省略 `overview`
