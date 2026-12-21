## Why

电影和剧集的演职人员列表已提供 TMDB 人物 ID，但没有人物简介。消费应用需要用该 ID 按需获取人物详情，而不增加作品详情的响应体积。

## What Changes

- 新增 `GET /api/v1/people/{personId}`：按语言获取姓名、头像路径与简介。
- 沿用消费应用 Bearer 鉴权、共享请求额度及 TMDB 托管传输；不改变原有详情响应。

## Capabilities

### New Capabilities
- `person-detail-api`：按 TMDB 人物 ID 获取独立的本地化人物详情。

### Modified Capabilities

- `movie-search-api`：共享限流窗口新增人物详情调用。

## Impact

新增消费路由及 OpenAPI 操作，自动展示于 `/docs/api`。复用现有短期中继缓存，不新增迁移、后台同步或人物作品列表。
