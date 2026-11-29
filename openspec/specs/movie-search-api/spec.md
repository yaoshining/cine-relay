# Movie Search API Specification

## Purpose

让 VidAll 等服务端调用方按片名和可选首映年份查找电影候选，再使用选定的 TMDB ID 读取详情，并避免相同搜索重复请求上游。

## Requirements

### Requirement: 外部电影候选搜索
系统 SHALL 提供 `GET /api/v1/search/movie`，要求有效的消费 Bearer，并对 `query` 做 NFC 规范化、首尾去空白和连续空白合并，规范化后长度为 1–120 个 UTF-16 代码单元。可选 `primary_release_year` 为 1000–9999 整数，`lang` 为 `zh-CN`（默认）或 `en-US`，`page` 为 1（默认）至 500 整数。

#### Scenario: 正常搜索
- **WHEN** 调用方搜索电影名及可选首映年份
- **THEN** 返回 HTTP 200、`locale`、`page`、`totalPages`、`totalResults`、`cache` 和有序 `results`；每个候选含十进制字符串 `tmdbId`、片名、原名、首映日期和简介，日期或简介缺失时为 null。调用方可用选定 ID 查询原有电影详情接口。

#### Scenario: 候选尚未缓存详情
- **WHEN** 调用方持同一有效 Bearer 查询已存在候选的电影详情，详情未缓存且上游与共享额度可用
- **THEN** 首次通过既有详情接口回源并返回 `refreshed`，重复读取命中；电影搜索本身仍不写详情。

#### Scenario: 拒绝无效请求
- **WHEN** 缺少有效消费 Bearer、参数非法或与剧集接口共用的每凭据 120 次／分钟窗口已耗尽
- **THEN** 分别返回 401、400 或 429，不访问 TMDB；401 带 Bearer challenge，429 带 Retry-After；所有接口响应禁止 HTTP 共享缓存。

### Requirement: 电影搜索缓存与上游边界
系统 SHALL 按规范化片名、首映年份、语言、页码独立缓存候选，不与剧集或电影详情缓存混用，不写入详情库或剧集搜索统计。

#### Scenario: 冷查和命中
- **WHEN** 首次查询成功并在有效期内用相同条件再次搜索
- **THEN** 首次为 `refreshed`，后续为 `hit`，不增加上游请求或延长有效期；有结果保留 24 小时，成功空结果保留 10 分钟。

#### Scenario: 回源失败与同键并发
- **WHEN** TMDB 请求失败或同键刷新正在进行且尚无新鲜缓存
- **THEN** 返回 503 与 Retry-After，不伪造空结果或返回过期搜索结果，不重复同时回源。
