-- Run with the database owner in the target environment, after provisioning
-- a dedicated non-owner login named cinerelay_consumer_key_admin without
-- role memberships or schema-wide grants. This file contains no secrets.
GRANT USAGE ON SCHEMA public TO cinerelay_consumer_key_admin;
GRANT SELECT (id, revoked_at), INSERT (name, token_hash), UPDATE (revoked_at)
  ON public.consumer_keys TO cinerelay_consumer_key_admin;
GRANT INSERT (actor_github_id, action, target_type, target_id, outcome)
  ON public.admin_audit_events TO cinerelay_consumer_key_admin;
