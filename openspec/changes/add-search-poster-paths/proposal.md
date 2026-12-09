## Why

TV 和电影搜索需要展示候选海报，但旧客户端依赖原有候选字段，存量缓存也不含海报。

## What Changes

- 两个搜索接口支持通过 `images=1` 获取 TMDB 相对海报路径。
- 带图搜索使用独立版本化缓存键；保留旧响应形状和旧缓存。

## Capabilities

### New Capabilities
- `search-poster-paths`：TV 与电影搜索共用的海报字段协商及缓存隔离。

## Impact

涉及搜索解析、响应及合成联调与 OpenAPI。无需数据库迁移、清缓存、反查详情、代理图片或修改 TV 确认逻辑。
