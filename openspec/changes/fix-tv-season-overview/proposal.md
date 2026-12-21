## Why

剧集详情返回了季摘要但丢弃了上游季简介，客户端无法显示已有的季简介。

## What Changes

- 在 `GET /api/v1/tv/{seriesId}` 的 `seasons[].overview` 透传可选的季简介。
- 保持原有请求参数、授权和响应兼容性。

## Capabilities

### New Capabilities

- `tv-season-overview`：剧集详情的可选季简介。

## Impact

更新剧集详情的上游映射、OpenAPI 和本地回归测试；不改动搜索或单集接口。
