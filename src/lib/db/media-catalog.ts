import { sql, type SQL } from "drizzle-orm";
import { episodeDetail, seriesDetail } from "../consumer/tv-contract";
import { catalogPageSize, maxCatalogPage, parseTmdbId, type CacheState, type CatalogFilters, type MediaKind, type TvCatalogKey } from "../movie-catalog";
import type { MovieLocale } from "./schema";
import type { WriteDb } from "./sync-runs";
import { tvDetailCacheVersion, tvEpisodeCacheKey, tvSeriesCacheKey, tvSeriesCreditsCacheVersion } from "./tv-relay";

type CatalogDb = Pick<WriteDb, "execute">;

type MediaEntry = {
  kind: MediaKind;
  tmdbId: string;
  locale: MovieLocale;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  seasonNumber: string | null;
  episodeNumber: string | null;
  status: CacheState;
};
export type MediaCatalogPage = { entries: MediaEntry[]; hasNext: boolean };

function statusAt(asOf: string, removed = sql`false`) {
  return sql`case when ${removed} then 'removed'
    when purge_after <= ${asOf}::timestamptz then 'retained_until_passed'
    when expires_at <= ${asOf}::timestamptz then 'stale' else 'fresh' end`;
}

export async function listMediaCatalog(db: CatalogDb, filters: CatalogFilters, asOf: string): Promise<MediaCatalogPage> {
  const isId = /^#?[0-9]+$/.test(filters.query);
  const id = isId ? parseTmdbId(filters.query.replace(/^#/, "")) : null;
  if (isId && id === null) return { entries: [], hasNext: false };
  const branches: SQL[] = [];

  if (!filters.kind || filters.kind === "movie") {
    branches.push(sql`select 'movie' as kind, m.tmdb_id::text as id, l.locale, l.title,
      m.original_title, l.poster_path, m.release_date::text as media_date,
      null::text as season, null::text as episode, l.fetched_at as recency,
      ${statusAt(asOf, sql`m.removed_at is not null`)} as status
      from public.movie_localizations l join public.movies m using (tmdb_id)
      where ${filters.locale ? sql`l.locale = ${filters.locale}` : sql`true`}
      ${id !== null ? sql`and m.tmdb_id = ${id.toString()}::bigint` : sql``}`);
  }

  if (filters.state !== "removed") {
    const tvKinds = (!filters.kind ? ["series", "episode"] : [filters.kind]).filter(k => k === "series" || k === "episode");
    if (tvKinds.length) {
      const prefixes = sql.join(tvKinds.map(k => sql`resource like ${`["${k}",%`}`), sql` or `);
      branches.push(sql`(select distinct on (k.kind, id, locale, season, episode)
        k.kind, c.payload->>'seriesId' as id, c.payload->>'locale' as locale,
        c.payload->>'name' as title, c.payload->>'originalName' as original_title,
        case when k.kind = 'series' then c.payload->>'posterPath' end as poster_path,
        coalesce(c.payload->>'firstAirDate', c.payload->>'airDate') as media_date,
        case when k.kind = 'episode' then c.payload->>'seasonNumber' end as season,
        case when k.kind = 'episode' then c.payload->>'episodeNumber' end as episode,
        c.expires_at - interval '168 hours' as recency, ${statusAt(asOf)} as status
        from public.tv_cache c cross join lateral (values (split_part(c.resource, '"', 2))) k(kind)
        cross join lateral (values (concat(k.kind, '",'), concat(k.kind, '",', ${tvDetailCacheVersion}::int, ','))) prefix(legacy, versioned)
        cross join lateral (values (case when k.kind = 'series'
          then concat('"', c.payload->>'seriesId', '","', c.payload->>'locale', '"]')
          else concat('"', c.payload->>'seriesId', '",', c.payload->>'seasonNumber', ',',
            c.payload->>'episodeNumber', ',"', c.payload->>'locale', '"]') end)) suffix(key)
        where (${prefixes}) and c.payload is not null
        and jsonb_typeof(c.payload->'name') = 'string'
        and c.payload->>'seriesId' ~ '^[1-9][0-9]{0,15}$'
        and c.payload->>'locale' in ('zh-CN', 'en-US')
        ${filters.locale ? sql`and c.payload->>'locale' = ${filters.locale}` : sql``}
        ${id !== null ? sql`and c.payload->>'seriesId' = ${id.toString()}` : sql``}
        and (c.resource in (concat('["', prefix.legacy, suffix.key), concat('["', prefix.versioned, suffix.key))
          or (k.kind = 'series' and c.resource = concat('["series",', ${tvSeriesCreditsCacheVersion}::int, ',', suffix.key)))
        and ((k.kind = 'series' and jsonb_typeof(c.payload->'seasons') = 'array')
          or (k.kind = 'episode' and jsonb_typeof(c.payload->'seasonNumber') = 'number'
          and jsonb_typeof(c.payload->'episodeNumber') = 'number'
          and c.payload->>'seasonNumber' ~ '^(0|[1-9][0-9]{0,15})$'
          and c.payload->>'episodeNumber' ~ '^[1-9][0-9]{0,15}$'
          and lpad(c.payload->>'seasonNumber', 16, '0') collate "C" <= '9007199254740991'
          and lpad(c.payload->>'episodeNumber', 16, '0') collate "C" <= '9007199254740991'))
        order by k.kind, id, locale, season, episode, c.expires_at desc,
          (c.resource = concat('["', prefix.versioned, suffix.key)) desc)`);
    }

    if (!filters.kind || filters.kind === "candidate") {
      // Deduplicate before text/status filtering so older copies cannot override the latest candidate.
      branches.push(sql`(select distinct on (k.kind, candidate.id, c.payload->>'locale')
        k.kind, candidate.id, c.payload->>'locale' as locale, candidate.title #>> '{}' as title, candidate.original_title,
        null::text as poster_path, candidate.media_date, null::text as season, null::text as episode,
        c.expires_at - interval '24 hours' as recency, ${statusAt(asOf)} as status
        from (select resource, payload, expires_at, purge_after from public.tv_cache
          where (resource like '["search",%' or resource like '["movie-search",%')
          and payload is not null and payload->>'locale' in ('zh-CN', 'en-US')
          ${filters.locale ? sql`and payload->>'locale' = ${filters.locale}` : sql``}) c
        cross join lateral (values (case when c.resource like '["movie-search",%' then 'movie-candidate' else 'series-candidate' end)) k(kind)
        cross join lateral jsonb_array_elements(case when jsonb_typeof(c.payload->'results') = 'array'
          then c.payload->'results' else '[]'::jsonb end) with ordinality item(value, position)
        cross join lateral (values (
          case when k.kind = 'movie-candidate' then item.value->>'tmdbId' else item.value->>'seriesId' end,
          case when k.kind = 'movie-candidate' then item.value->'title' else item.value->'name' end,
          case when k.kind = 'movie-candidate' then item.value->>'originalTitle' else item.value->>'originalName' end,
          case when k.kind = 'movie-candidate' then item.value->>'releaseDate' else item.value->>'firstAirDate' end
        )) candidate(id, title, original_title, media_date)
        where candidate.id ~ '^[1-9][0-9]{0,15}$' and jsonb_typeof(candidate.title) = 'string'
        ${id !== null ? sql`and candidate.id = ${id.toString()}` : sql``}
        order by k.kind, candidate.id, c.payload->>'locale', c.expires_at desc, c.resource, item.position)`);
    }
  }

  if (!branches.length) return { entries: [], hasNext: false };
  const pattern = `%${filters.query.replace(/[!%_]/g, "!$&")}%`;
  const result = await db.execute(sql`select kind, id as "tmdbId", locale, title, poster_path as "posterPath",
    media_date as "releaseDate", season as "seasonNumber", episode as "episodeNumber", status
    from (${sql.join(branches, sql` union all `)}) media
    where ${filters.state ? sql`status = ${filters.state}` : sql`true`}
    ${!isId && filters.query ? sql`and (title ilike ${pattern} escape '!' or original_title ilike ${pattern} escape '!')` : sql``}
    order by ${filters.sort === "title" ? sql`lower(title)` : sql`recency desc`},
      id::numeric, locale, kind, season::numeric nulls first, episode::numeric nulls first
    limit ${catalogPageSize + 1} offset ${(filters.page - 1) * catalogPageSize}`);
  return {
    entries: result.rows.slice(0, catalogPageSize) as MediaEntry[],
    hasNext: result.rows.length > catalogPageSize && filters.page < maxCatalogPage,
  };
}

// Legacy cache payloads predate image fields; the consumption contract itself is unchanged.
const storedSeries = seriesDetail.omit({ cache: true }).partial({ posterPath: true, backdropPath: true }).extend({
  seasons: seriesDetail.shape.seasons.element.partial({ posterPath: true }).array(),
});
const storedEpisode = episodeDetail.omit({ cache: true }).partial({ stillPath: true });

export async function readTvCatalogDetail(db: CatalogDb, key: TvCatalogKey, asOf: string) {
  const { seriesId, locale, kind } = key;
  const legacy = JSON.stringify(kind === "series" ? [kind, seriesId, locale]
    : [kind, seriesId, key.seasonNumber, key.episodeNumber, locale]);
  const versioned = kind === "series" ? tvSeriesCacheKey(seriesId, locale)
    : tvEpisodeCacheKey(seriesId, key.seasonNumber, key.episodeNumber, locale);
  const creditsKey = kind === "series" ? tvSeriesCacheKey(seriesId, locale, true) : null;
  const { rows } = await db.execute(sql`select payload, expires_at::text as "expiresAt", purge_after::text as "purgeAfter",
    ${statusAt(asOf)} as status from public.tv_cache where resource in (${versioned}, ${legacy}, ${creditsKey}) and payload is not null
    order by tv_cache.expires_at desc, (resource = ${versioned}) desc limit 1`);
  const row = rows[0];
  if (!row || typeof row.expiresAt !== "string" || typeof row.purgeAfter !== "string") return null;
  const timing = { expiresAt: row.expiresAt, purgeAfter: row.purgeAfter, status: row.status as CacheState };
  if (kind === "series") {
    const parsed = storedSeries.safeParse(row.payload);
    if (!parsed.success || parsed.data.seriesId !== seriesId || parsed.data.locale !== locale) return null;
    return { kind, ...parsed.data, ...timing };
  }
  const parsed = storedEpisode.safeParse(row.payload);
  if (!parsed.success || parsed.data.seriesId !== seriesId || parsed.data.locale !== locale ||
    parsed.data.seasonNumber !== key.seasonNumber || parsed.data.episodeNumber !== key.episodeNumber) return null;
  return { kind, ...parsed.data, ...timing };
}

export type TvCatalogDetail = NonNullable<Awaited<ReturnType<typeof readTvCatalogDetail>>>;
