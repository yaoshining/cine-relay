## Why
电影详情调用方需要横版背景图；已有调用方依赖原响应键集合，必须通过显式协商提供新字段。

## What Changes
- 电影详情新增可选的 `images=1`，独立于 `credits=1`。
- 在电影本地化缓存保存经 TMDB 相对路径白名单校验的背景图，并复用已有按需刷新机制。
- 明确列级授权和先迁移后部署的验收门禁。

## Capabilities
### New Capabilities
- `movie-detail-backdrop`：电影详情背景图协商及缓存刷新。
### Modified Capabilities
无。

## Impact
电影详情、电影同步写入、数据库迁移与运行权限、在线及离线 OpenAPI。搜索、TV 及图片分发不变。
