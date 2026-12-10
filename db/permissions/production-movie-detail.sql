-- Apply transactionally as database owner, only on CineRelay Neon main / cine_relay.
-- The existing non-owner role already has read access to the movie catalog.
GRANT SELECT (tmdb_id, locale, token, expires_at), INSERT (tmdb_id, locale, token, expires_at),
  UPDATE (token, expires_at) ON public.movie_refresh_leases TO cinerelay_production_app;
GRANT DELETE ON public.movie_refresh_leases TO cinerelay_production_app;
GRANT INSERT (tmdb_id, original_title, release_date, genre_ids, updated_at, original_language, runtime_minutes),
  UPDATE (original_title, release_date, genre_ids, updated_at, original_language, runtime_minutes)
  ON public.movies TO cinerelay_production_app;
GRANT INSERT (tmdb_id, locale, title, overview, poster_path, fetched_at, expires_at, purge_after, credits),
  UPDATE (title, overview, poster_path, fetched_at, expires_at, purge_after, credits)
  ON public.movie_localizations TO cinerelay_production_app;
