## ADDED Requirements

### Requirement: 电影详情协商背景图
电影详情 MUST 仅在 `images` 恰好出现一次且值为 `1` 时返回 `backdropPath`，与 `credits` 分别协商。背景图 MUST 与海报保存在同一本地化记录中，仅接受 `^/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$` 匹配的 TMDB 相对路径，不拼接域名或代理图片。

#### Scenario: 未协商背景图
- **WHEN** 省略 `images`、值不为 `1` 或出现多次
- **THEN** 响应键集合 MUST 与原契约完全相同

#### Scenario: 已协商背景图
- **WHEN** `images=1` 恰好出现一次且成功读取电影详情
- **THEN** 响应 MUST 含 `backdropPath`，值为合法相对路径；缺失或非法（包括完整 URL）时为 `null`，不因图片值失败

### Requirement: 背景图按需补齐
电影详情 MUST 区分旧记录未抓取与已抓取无图，并沿用电影演职员的租约、预算、TTL 和保留期回退策略。

#### Scenario: 旧记录缺少背景图抓取结果
- **WHEN** 协商背景图且命中尚未抓取该字段的旧记录
- **THEN** MUST 通过现有租约与预算按需回源；失败不得回退到未抓取该字段的记录

#### Scenario: 已抓取确认无图
- **WHEN** 背景图为空且该字段已抓取、缓存仍新鲜
- **THEN** MUST 直接命中并返回 `backdropPath: null`，不再次请求 TMDB
