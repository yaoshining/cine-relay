## ADDED Requirements

### Requirement: 生产页面访问统计
系统 SHALL 仅在 Vercel Production 挂载 Web Analytics 并仅发送受支持页面的页面访问事件。

#### Scenario: 已知控制台页面
- **WHEN** 生产访问一个被允许的固定页面或动态详情页
- **THEN** 仅使用脱敏的页面 URL；动态 ID 换成路由模板，查询参数及片段不随页面 URL 发送。

#### Scenario: 非生产或不支持的页面
- **WHEN** 访问 Preview、本地环境或不支持的路径
- **THEN** 不发送该页面的统计事件。
