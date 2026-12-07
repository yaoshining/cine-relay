# Proposal

## Why

后台「电影库」只查询电影详情表，无法检索已经写入的剧集、单集和搜索候选缓存。管理员需要一个统一入口确认某个条目是否已缓存，以及实际缓存了哪些内容。

## What Changes

- 后台入口改名「影视库」，保留现有 `/movies` 列表和电影详情链接。
- 默认跨类型搜索，可分别筛选电影、剧集、单集或 TMDB 搜索候选，按名称、原名或精确 TMDB ID 查询。
- 区分详情与搜索候选，显示语言和缓存状态。季摘要随剧集详情展示；没有独立缓存的内容不伪造记录。

## Capabilities

### New Capabilities

- `admin-media-library`：受保护的、跨类型的 TMDB 缓存检索及查看。

### Modified Capabilities

无。补充仍在进行的 `establish-cinerelay-mvp` 后台电影浏览规范；现有电影行为保留。

## Impact

涉及后台导航、快捷搜索、列表、只读详情与数据库查询。不改变对外消费接口、缓存写入策略或 TMDB 请求量。
