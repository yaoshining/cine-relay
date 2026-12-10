-- Apply with the matching db/permissions/*-movie-backdrop.sql before deploying.
ALTER TABLE public.movie_localizations
  ADD COLUMN backdrop_path text,
  ADD COLUMN backdrop_checked boolean NOT NULL DEFAULT false;
