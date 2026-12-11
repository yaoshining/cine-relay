-- Apply in the same owner transaction as migration 0010, only in production.
GRANT SELECT (backdrop_path, backdrop_checked), INSERT (backdrop_path, backdrop_checked),
  UPDATE (backdrop_path, backdrop_checked)
  ON public.movie_localizations TO cinerelay_production_app;
