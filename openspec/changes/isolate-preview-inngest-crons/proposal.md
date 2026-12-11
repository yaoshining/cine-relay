## Why

已结束的功能分支在 Vercel Preview 上继续注册 Inngest 定时任务。旧部署每十分钟触发一次剧集维护并持续报错，消耗了预览环境的函数用量。仅归档现有分支不能防止下一次预览再次注册。

## What Changes

- 普通 Preview 不注册剧集维护与小时级扫描。生产保持原有节奏和扫描开关。
- 只有固定 `staging` 分支明确开启隔离的环境变量，才运行对应的定时任务。
- 保留普通预览的手动试抓和回填入口；已有旧环境单独处理。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `deployment-workflow`：为生产、固定 staging 和普通预览定义定时任务注册及验收边界。

## Impact

影响 Inngest 函数注册、Vercel 分支变量和预览验收流程；不更改数据库结构、对外 API 或生产定时任务节奏。
