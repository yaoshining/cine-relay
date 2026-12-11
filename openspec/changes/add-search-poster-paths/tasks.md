## 1. 实现

- [x] 1.1 更新两种搜索解析、候选契约、参数协商和缓存键，保持 TV 确认条件不变。
- [x] 1.2 更新 TV 合成服务及运行时和导出的 OpenAPI。

## 2. 验证

- [x] 2.1 覆盖精确旧键集合、非法和缺失路径、带图回源与命中、旧缓存保留及 TV 同搜索标识确认。
- [x] 2.2 `npm test`、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run test:auth:http` 和 `openspec validate add-search-poster-paths --strict` 均通过。
