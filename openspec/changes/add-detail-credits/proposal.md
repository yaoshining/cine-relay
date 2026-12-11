## Why
下游需要展示 TMDB 演职员，同时现有调用方依赖详情的精确键集合。

## What Changes
- 电影与剧集详情通过显式 `credits=1` 协商返回演职员；使用 TMDB 详情内嵌数据。
- 隔离无演职员的旧缓存，更新 DTO、OpenAPI 与合成测试。

## Capabilities
### New Capabilities
- `detail-credits`：电影与剧集详情的演职员协商与缓存兼容。
### Modified Capabilities
无独立修改。
## Impact
涉及详情客户端、缓存、权限、API 契约和测试；不涉及单集、搜索或图片代理。
