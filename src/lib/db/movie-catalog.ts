import { eq, sql } from "drizzle-orm";
import type { CacheState } from "../movie-catalog";
import type { Database } from "./client";
import { movieLocalizations as loc, movies } from "./schema";

type MovieQueryDb = Pick<Database, "select">;

function cacheStatusAt(asOf: string) {
  return sql<CacheState>`case
    when ${movies.removedAt} is not null then 'removed'
    when ${loc.purgeAfter} <= ${asOf}::timestamptz then 'retained_until_passed'
    when ${loc.expiresAt} <= ${asOf}::timestamptz then 'stale'
    else 'fresh'
  end`;
}

export async function readMovieCatalogDetail(db: MovieQueryDb, id: bigint, asOf: string) {
  const rows = await db.select({
    movie: movies,
    localization: loc,
    status: cacheStatusAt(asOf),
  }).from(movies)
    .leftJoin(loc, eq(movies.tmdbId, loc.tmdbId))
    .where(eq(movies.tmdbId, id));
  if (!rows.length) return null;
  const movie = rows[0].movie;
  return {
    movie: { ...movie, tmdbId: movie.tmdbId.toString() },
    localizations: rows.flatMap(({ localization, status }) => {
      if (!localization) return [];
      const { tmdbId, ...fields } = localization;
      return [{ ...fields, tmdbId: tmdbId.toString(), status }];
    }),
  };
}

export type MovieCatalogDetail = NonNullable<Awaited<ReturnType<typeof readMovieCatalogDetail>>>;
