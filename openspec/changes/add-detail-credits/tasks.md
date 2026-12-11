## 1. 实现
- [x] 1.1 在 TMDB 详情请求和共享 DTO 中支持演职员归一化。
- [x] 1.2 实现响应协商、TV 缓存键隔离与电影迁移、权限及持久化。

## 2. 验证
- [x] 2.1 同步 OpenAPI 和 fixture，覆盖旧键集合、无效参数、排序与空值、旧缓存隔离。
- [x] 2.2 运行全量测试、类型检查及 OpenSpec 严格校验。

## 3. 生产验收
- [x] 3.1 在 Neon `main / cine_relay` 同一事务应用 `0009_movie_credits.sql` 和 `production-movie-detail.sql`；提交后确认 `public.movie_localizations.credits` 为可空 JSONB，生产应用角色拥有该列的 SELECT、INSERT 和 UPDATE 权限。
- [ ] 3.2 用已获授权的消费凭据验收生产详情接口的 `credits=1` 和旧响应兼容性。
