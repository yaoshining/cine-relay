## ADDED Requirements

### Requirement: 按部署环境隔离 Inngest 定时任务

系统 SHALL 仅在生产和明确开启定时任务的固定 staging 预览中注册剧集维护任务。小时扫描还 SHALL 受原有扫描开关控制。普通预览的手动试抓和回填 SHALL 保持可用。

#### Scenario: 生产每日维护

- **WHEN** Inngest 同步生产部署
- **THEN** 注册每日 19:00 UTC（北京时间次日 03:00）剧集维护；仅在 `CINERELAY_SYNC_SCHEDULER=1` 时注册小时扫描

#### Scenario: 普通预览不注册定时任务

- **WHEN** 同步非 staging 的 Vercel Preview，或 Preview 缺少分支标识
- **THEN** 不注册剧集维护或小时扫描，即使两个开关都开启；手动试抓和回填仍可用

#### Scenario: staging 默认关闭，可独立开启

- **WHEN** 同步 staging 预览
- **THEN** 默认不注册任何定时任务（变量缺失或值为 `0`）；仅在其分支专属的 `CINERELAY_STAGING_CRONS=1` 时注册同频率的每日剧集维护，且小时扫描还须 `CINERELAY_SYNC_SCHEDULER=1`；使用与生产隔离的数据库和 Inngest 环境

#### Scenario: 处理已注册的旧预览

- **WHEN** 已确认某旧功能预览不再需要 Inngest 任务
- **THEN** 可以只归档该预览的 Inngest 环境，保留 Vercel 部署及生产、staging 环境；归档后查看旧部署是否仍被定时调用
