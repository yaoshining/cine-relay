## Why

VidAll 已能刮削剧集标题和简介，但 CineRelay 的详情映射丢弃了 TMDB 图片路径，无法展示剧集海报和单集剧照。

## What Changes

- 剧集详情增加 `posterPath`、`backdropPath`、`seasons[].posterPath`，单集详情增加 `stillPath`。
- 图片字段始终存在，缺失或非法时为 `null`；不提供完整 URL 或代理。
- 只升级剧集和单集详情缓存键，并同步 OpenAPI、合成 fixture 与回归测试。

## Capabilities

### Modified Capabilities

- `tv-scrape-relay`：补齐按需详情的图片字段和缓存兼容约定。

## Impact

仅影响 TV 详情及剧集详情预取；不影响搜索、候选确认、鉴权或电影接口，不修改数据库结构。
