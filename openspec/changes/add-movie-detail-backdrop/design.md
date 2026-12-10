## Context
电影本地化按 ID 与语言缓存，演职员补齐通过现有租约、二次读缓存和带预算保护的 TMDB 客户端完成。

## Goals / Non-Goals
保留旧响应键集合；不批量回填、不增加独立 TMDB 请求、不改变搜索及 TV。

## Decisions
- `backdrop_path` 可空，`backdrop_checked` 默认为 false。新详情抓取（含合法路径或明确无图）均标记 true；旧同步快照未携带字段时保留已抓取的值与状态。旧导入未提供背景图时仍可按需补齐。
- `images=1` 对背景图使用与 credits 同一套缓存可用性判定流程：旧记录只有已协商时才视为不完整；同一 ID 与语言复用租约、租约内复查和已有 TMDB 预算/共享冷却；沿用 168 小时 TTL、720 小时保留期与 503/Retry-After。已确认无图与有图同样可命中或在保留期内回退。

## Migration Plan
1. **先 staging，不推代码。** 核对目标库和运行角色；用数据库所有者的直连，在同一事务中执行 `db/migrations/0010_movie_backdrop.sql` 和 `db/permissions/staging-movie-backdrop.sql`。如果从未执行 0009 及电影详情授权，先补齐依赖。
2. 用本地待发布代码连接已迁移的 staging，确认走实际运行角色 `cinerelay_staging_app`（不是所有者）。用已知有背景图且未缓存的电影与语言验证 `images=1` 首次返回 `refreshed` 并落库，第二次返回 `hit`；再验证已存在的未补齐记录触发冲突更新、无图返回 null 并命中、普通调用响应键集合未变。不得清空缓存来制造冷缓存。只有通过后才推功能代码、合入 staging 并复验固定预览。
3. 预览验收通过且明确获准生产发布后，用生产库所有者直连同一事务先运行 0010 与 `db/permissions/production-movie-backdrop.sql`，核实 `cinerelay_production_app` 列级 SELECT / INSERT / UPDATE，再发布生产代码。不要先部署应用：普通查询也读取新列，未迁移会导致 503。
4. 两个环境均只授予 `movie_localizations.backdrop_path`、`backdrop_checked` 的列级 SELECT / INSERT / UPDATE，不新增整表写权限；若回退应用可保留这两个新增列和授权。
