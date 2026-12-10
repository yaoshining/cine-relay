## ADDED Requirements

### Requirement: 显式协商演职员

电影和剧集详情 SHALL 仅在 `credits` 恰好出现一次且值为 `1` 的成功响应中返回 `credits: { cast, crew }`。回源 SHALL 在原详情请求中使用 `append_to_response=credits`，不发起独立的演职员请求。

#### Scenario: 未协商
- **WHEN** 参数省略、重复或值不是 `1`
- **THEN** 返回原有的精确键集合，无 `credits` 键

#### Scenario: 已协商
- **WHEN** 显式协商演职员
- **THEN** cast 按 order 升序最多 30 条，包含 id、name、character、order、profilePath；crew 保留核心职位最多 20 条，包含 id、name、job、department、profilePath
- **AND** 头像始终为安全 TMDB 相对路径或 null，不依赖搜索的 images 参数，不拼接 CDN 域名；无有效列表时对应列表为空，非法人员不影响详情

### Requirement: 旧缓存不得充当已协商详情

协商演职员的详情 SHALL 跳过旧无演职员缓存，并在正常回源后缓存有效数据（包括空列表）。

#### Scenario: 仅有旧缓存
- **WHEN** 有仍新鲜但未补齐演职员的旧电影或剧集缓存
- **THEN** 协商请求按原预算与租约回源，后续请求命中新缓存；不删除旧行或清表

#### Scenario: 回源不可用
- **WHEN** 请求演职员且回源暂时不可用
- **THEN** 只允许回退到含演职员且尚在保留期内的缓存；否则返回暂不可用
