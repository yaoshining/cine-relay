-- 在生产 cine_relay 数据库以所有者身份执行。由调用方包在单个事务中。
GRANT INSERT (id, name, encrypted_token), UPDATE (last_error, last_checked_at)
  ON public.tmdb_credentials TO cinerelay_production_app;
