# Design

## Context

电影详情消费接口接受十进制字符串 ID；剧集已有经实测的 TMDB 闸门、JSON 页缓存和请求窗口。电影搜索应覆盖尚未入库的影片，不能只搜索管理员电影库。

## Decisions

- 对外使用 `query`、`primary_release_year`、`lang`、`page`；年份指首映年份，对应 TMDB `primary_release_year`。复用剧集标题规范化方式和相同的语言、页码边界。仅调用 TMDB 固定 `/search/movie`，请求 `include_adult=false`，保留候选排名并筛除显式标记为成人内容的结果。响应字段 `tmdbId`、`title`、`originalTitle`、`releaseDate`、`overview`，不做自动匹配。
- 复用 `tv_cache` 的过期清理和有栅栏的同键刷新，以 `movie-search` 前缀隔离；维持已有表名和剧集缓存键。非空 24 小时、空结果 10 分钟，不提供 stale 搜索结果；命中不延长有效期，冷查失败不写有效缓存。同键冷查的并发请求若尚无新值则返回可重试 503。
- 与剧集接口共用现有每凭据每分钟 120 次的窗口，计入缓存命中。回源共用 TMDB 闸门、密钥池和冷却。电影搜索不写电影详情表、剧集搜索操作或热度。
- 继续以运行时 OpenAPI 为在线契约，并生成离线 JSON。固定 staging 验收后才另行申请生产发布。`staging` 的搜索缓存权限已就绪，但现有详情冷查缺少持久化权限；仅在隔离 Neon `cinerelay-staging` 为其运行角色授予现有详情路径需要的租约和电影／译文字段权限（`db/permissions/staging-movie-detail.sql`）。不允许电影删除、下架、DDL、任务写入新增权限或凭据签发；不改生产授权、迁移或部署变量。
