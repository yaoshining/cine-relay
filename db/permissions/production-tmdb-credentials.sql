-- 在生产 cine_relay 数据库以所有者身份执行。由调用方包在单个事务中。
-- 应用角色不更新 enabled；轮换通过所有者专用 npm run rotate:tmdb 执行并审计。
GRANT INSERT (id, name, encrypted_token), UPDATE (last_error, last_checked_at)
  ON public.tmdb_credentials TO cinerelay_production_app;
