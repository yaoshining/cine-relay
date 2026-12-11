## Context

TMDB 选择器按创建时间、ID 取第一条启用且未被隔离的凭据。已有生产运行角色不能停用条目；审计表已有统一格式。控制台使用 Next.js App Router，Vercel Production 与 Preview 分离。

## Decisions

- 表所有者先通过受保护后台录入已单独验证的 TMDB API Read Access Token，然后使用直连所有者身份运行 `npm run rotate:tmdb -- --apply <旧 UUID> <新 UUID> <操作者 GitHub 数字 ID>`。通过环境注入 `DATABASE_URL_UNPOOLED`，不要把连接串或 Token 放进参数、日志或聊天。只在旧条目是当前首选且目标条目将成为下一首选时更新旧条目的 `enabled`；事务内记录 `tmdb.credential.disabled`，并锁定凭据表以串行化并发改动。不授予运行角色额外权限，不更改新条目或凭据密文。重复或条件不满足时命令失败且不写入审计。轮换后通过冷查确认，并核对新凭据健康状态。
- Vercel 官方 Analytics 组件从根布局接入，仅在 `VERCEL_ENV=production` 挂载。只跟踪 pageview：允许固定控制台页面并对已知动态详情路径归并为路由模板，丢弃未知路径，移除 URL 查询串和片段，不发送自定义事件。正式部署前确认 Vercel Analytics 已开启；部署后在正式域验证脚本、上报及面板数据，不以本地构建代替线上验收。
