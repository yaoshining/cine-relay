## ADDED Requirements

### Requirement: 按 TMDB 人物 ID 获取详情
系统 SHALL 提供消费端 `GET /api/v1/people/{personId}`。路径参数 SHALL 为正安全整数的十进制表示（无前导零）；可选 `lang` SHALL 仅接受单个 `zh-CN` 或 `en-US`，缺省为 `zh-CN`。未知参数或无效输入 SHALL 返回 `400 invalid_request`。

#### Scenario: 使用演职人员 ID 查询
- **WHEN** 已鉴权且未超额的应用以有效的演职人员 ID 查询存在的人物
- **THEN** 接口返回 `200`，包含数字 `personId`、`locale`、`name`、`biography`、`profilePath` 与 `cache`；电影与剧集原有响应不受影响

#### Scenario: 未填写简介或没有有效头像
- **WHEN** TMDB 简介缺失、为 null 或仅为空白，或者头像缺失或不是有效相对路径
- **THEN** 成功响应中的对应字段为 `null`，且系统不另请求其他语言补齐简介

### Requirement: 人物详情遵守消费端访问控制与缓存规则
系统 SHALL 要求有效的应用 Bearer 凭据，复用既有消费中继每应用密钥每分钟 120 次的共享额度，并按人物 ID 与请求语言隔离缓存。所有应用层响应 SHALL 设置 `Cache-Control: private, no-store`。

#### Scenario: 未认证或额度耗尽
- **WHEN** 应用缺少有效凭据，或已耗尽共享额度
- **THEN** 分别返回带 `WWW-Authenticate: Bearer` 的 `401 unauthorized`，或带 `Retry-After` 的 `429 rate_limited`，且不请求 TMDB

#### Scenario: 缓存命中或刷新
- **WHEN** 有 7 天内的同语言缓存或上游查询成功写入缓存
- **THEN** 分别返回 `cache: hit` 或 `cache: refreshed`

#### Scenario: 上游返回错误
- **WHEN** 缓存需要刷新，而 TMDB 返回明确 404，或者发生临时失败
- **THEN** 明确 404 返回 `404 not_found`；临时失败若有自写入起 30 天内的同语言缓存则返回 `cache: stale`，否则返回带 `Retry-After` 的 `503 unavailable`

#### Scenario: 查阅接口文档
- **WHEN** 调用方读取消费端 OpenAPI，或管理员打开 `/docs/api`
- **THEN** 可查阅该操作的路径、参数、成功响应及错误契约
