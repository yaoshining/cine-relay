## ADDED Requirements

### Requirement: 剧集与单集详情图片路径

剧集详情 SHALL 返回 `posterPath`、`backdropPath` 与每季 `posterPath`，分别映射上游 `poster_path`、`backdrop_path` 和各季 `poster_path`；单集详情 SHALL 返回 `stillPath`，映射上游 `still_path`。这些字段 SHALL 始终存在，只允许 TMDB 相对图片路径或 `null`。

#### Scenario: 图片路径有效
- **WHEN** 上游返回形如 `/abc.jpg` 的单文件相对图片路径
- **THEN** 对应字段原样返回，不拼接域名，也不提供图片代理

#### Scenario: 图片不可用
- **WHEN** 任一上游图片字段缺失、为 null、为空或不符合路径格式（包括完整 URL）
- **THEN** 该字段返回 null，其余有效元数据照常返回

#### Scenario: 详情缓存版本切换
- **WHEN** 仅存在旧版无图片字段的详情缓存
- **THEN** 不将旧记录作为命中或过期回退，按原有规则回源并写入新版；不执行全表清理

#### Scenario: 新版详情命中
- **WHEN** 对应详情已有新鲜的新版缓存（包括图片字段为 null，或由热门剧预取写入）
- **THEN** 直接返回其详情及图片字段，不再次回源
