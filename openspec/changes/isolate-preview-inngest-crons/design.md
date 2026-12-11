## Context

`/api/inngest` 在同步时声明可用函数。预览部署即使不打开 TMDB 预取，也可能注册并执行数据库维护。部署新代码不会自动取消由旧地址同步进 Inngest 的定时任务。

## Goals / Non-Goals

目标是按部署身份控制注册，并分别验证生产规则、固定 staging 和普通预览。非目标是改变现有维护与扫描实现、停用手动事件或删除任何 Vercel 部署。

## Decisions

- 用一个纯函数计算两种定时任务的许可。生产维持剧集维护，小时扫描仍须 `CINERELAY_SYNC_SCHEDULER=1`；非 Vercel 的生产模式保留原有自托管行为。
- 仅 `VERCEL_ENV=preview`、`VERCEL_GIT_COMMIT_REF=staging` 且 `CINERELAY_STAGING_CRONS=1` 同时成立才允许预览维护；小时扫描另验自身开关。Vercel 身份缺失时默认关闭，不把 staging 开关设成全局 Preview 变量。
- 用注册列表体现许可，保留试抓和回填事件。开发示例只保留选片验证。剧集维护入口额外检查许可，避免意外调用触发数据库工作。

## Risks / Trade-offs

- 普通预览不能验收定时触发，定时验收集中在固定 staging，并使用其独立数据库及 Inngest 环境。
- 历史预览在新代码发布后仍可能触发。仅归档经核对、不再需要的旧 Inngest 分支；不删除其 Vercel 部署，不动生产或 staging。
- 日志次数不是 CPU 计量，报告节省幅度需另查实际用量。

## Rollout

先以 staging 为目标合入并核对固定分支部署及 Inngest 函数。若 staging 回归，只回退该 staging 变更。生产 PR 独立，待 staging 验证和明确授权。旧分支归档后观察至少一个可比的 30 分钟窗口，确认旧部署不再收到维护调用，同时分别核对 staging 和生产的现有行为。
