## Why

生产运行角色不能修改凭据开关，导致无法安全轮换。控制台也缺少基础页面访问统计。

## What Changes

- 新增表所有者专用、带审计的 TMDB 凭据轮换命令；运行角色权限不变。
- 为 Vercel Production 接入 Web Analytics，仅采集脱敏页面访问。

## Capabilities

### New Capabilities
- `credential-rotation`：受控停用旧凭据。
- `web-analytics`：生产页面访问统计。

## Impact

无 API、数据库结构或生产数据变更。轮换按需手动执行；遥测上线依赖 Vercel 项目开启 Web Analytics 和正式部署。
