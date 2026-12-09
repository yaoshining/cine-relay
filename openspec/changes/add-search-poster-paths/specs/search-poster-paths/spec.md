## ADDED Requirements

### Requirement: 搜索海报字段协商
`GET /api/v1/search/tv` 和 `GET /api/v1/search/movie` SHALL 仅在查询参数 `images` 恰出现一次且值为 `1` 时，为每条候选返回 `posterPath: string | null`。

#### Scenario: 显式请求海报
- **WHEN** 调用方使用 `images=1` 请求搜索
- **THEN** 每条候选包含 `posterPath`，合法 TMDB 相对路径原样返回；缺失、空值、非字符串或非法路径（包括完整 URL）返回 `null`，不影响其他搜索结果，且不逐条请求详情或图片。

#### Scenario: 旧调用方和非启用值
- **WHEN** 未传 `images`、重复传入或值不是 `1`
- **THEN** 返回精确的旧候选字段集合，不包含 `posterPath`，且不因该参数返回 400；其他参数继续原有校验。

### Requirement: 搜索海报缓存隔离
系统 SHALL 为带图搜索使用不同于历史搜索的版本化资源键，保持原有搜索缓存有效期与清理机制，不修改 TV 确认条件。

#### Scenario: 历史缓存已存在
- **WHEN** 同一查询已有新鲜的无图缓存并首次请求带图版本
- **THEN** 带图搜索独立回源，随后命中带图缓存；无图请求继续使用原缓存，同一 TV 搜索标识切换海报模式不改变确认条件。
