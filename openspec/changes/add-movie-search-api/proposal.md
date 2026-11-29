# Proposal

## Why

VidAll 从文件名解析出片名和年份后，还不能通过 CineRelay 获得电影 TMDB ID；现有电影接口只能按已知 ID 查详情。

## What Changes

- 新增 `GET /api/v1/search/movie`，使用现有应用 Bearer，按片名、可选首映年份、语言和页码返回 TMDB 有序候选。
- 搜索采用服务端读穿缓存，同步 `/docs/api` 和仓库 OpenAPI 契约。
- 不自动选片、不新增确认接口、不改 VidAll 或现有电影详情契约。

## Capabilities

### New Capabilities

- `movie-search-api`：提供受鉴权、可分页、带缓存的电影候选搜索。

### Modified Capabilities

无。

## Impact

新增消费 API 与 TMDB 搜索适配，复用既有缓存表、请求窗口和共享 TMDB 闸门，无数据库迁移或环境变量变更。固定 staging 的详情冷查需补齐现有详情路径的最小缓存写权限；不改生产授权，生产另行授权。
