-- 参数：旧凭据 UUID、新凭据 UUID、操作者 GitHub 数字 ID。
-- 必须在锁定凭据表的事务内，由表所有者执行。
WITH eligible AS (
  SELECT id, created_at FROM public.tmdb_credentials
  WHERE enabled AND (last_error IS NULL OR last_error NOT IN ('unauthorized', 'credential_unreadable'))
), disabled AS (
  UPDATE public.tmdb_credentials
  SET enabled = false
  WHERE id = $1::uuid AND $1::uuid <> $2::uuid
    AND current_user = pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid = 'public.tmdb_credentials'::regclass))
    AND id = (SELECT id FROM eligible ORDER BY created_at, id LIMIT 1)
    AND $2::uuid = (SELECT id FROM eligible WHERE id <> $1::uuid ORDER BY created_at, id LIMIT 1)
  RETURNING id
)
INSERT INTO public.admin_audit_events (actor_github_id, action, target_type, target_id, outcome)
SELECT $3::text, 'tmdb.credential.disabled', 'tmdb_credential', id::text, 'succeeded'
FROM disabled
RETURNING target_id;
