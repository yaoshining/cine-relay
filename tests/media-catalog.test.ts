import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { listMediaCatalog, readTvCatalogDetail } from "../src/lib/db/media-catalog";
import { catalogHref, parseCatalogParams, type MovieSearchParams } from "../src/lib/movie-catalog";

const asOf = "2026-02-01T00:00:00Z";
const lang = "zh-CN";
const series = { seriesId: "7", locale: lang, name: "同名", originalName: "ORIGINAL 100%_!", overview: null,
  firstAirDate: null, seasons: [{ seasonNumber: 0, name: "特别篇", episodeCount: 1 }] };
const episode = { seriesId: "7", locale: lang, name: "同名", seasonNumber: 0, episodeNumber: 1, airDate: null, overview: null };

async function fixture(t: TestContext) {
  const pg = new PGlite();
  t.after(() => pg.close());
  for (const file of ["0001_initial.sql", "0005_consumer_api.sql", "0008_tv_relay.sql"]) {
    await pg.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), "utf8"));
  }
  await pg.exec(`insert into movies(tmdb_id, original_title, removed_at)
      select id, 'ORIGINAL 100XY!', case when id = 6 then '2026-01-02Z'::timestamptz end
      from unnest(array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,9007199254740993]::bigint[]) id;
    insert into movie_localizations(tmdb_id, locale, title, fetched_at, expires_at, purge_after)
      select tmdb_id, 'zh-CN', '同名', '2026-01-26Z', '2026-02-02Z', '2026-03-01Z' from movies`);
  const insert = (key: unknown[], payload: unknown, expires = "2026-02-02Z", purge = "2026-03-01Z") => pg.query(
    "insert into tv_cache(resource, payload, expires_at, purge_after) values ($1, $2::jsonb, $3, $4)",
    [JSON.stringify(key), payload === null ? null : JSON.stringify(payload), payload === null ? null : expires, purge]);
  await insert(["series", "7", lang], series);
  await insert(["series", 2, "7", lang], { ...series, posterPath: "/series.jpg", backdropPath: null,
    seasons: series.seasons.map(season => ({ ...season, posterPath: null })) });
  await insert(["series", 3, "7", lang], { ...series, posterPath: "/series.jpg", backdropPath: null,
    seasons: series.seasons.map(season => ({ ...season, posterPath: null })), credits: { cast: [], crew: [] } }, "2026-02-03Z");
  await insert(["series", "7", "en-US"], { ...series, name: "English series", locale: "en-US" }, asOf);
  await insert(["episode", 2, "7", 0, 1, lang], { ...episode, stillPath: "/episode.jpg" }, asOf);
  await insert(["episode", "7", 1, 1, lang], { ...episode, seasonNumber: 1 }, asOf, asOf);
  await insert(["episode", "7", 0, 2, lang], null);
  await insert(["episode", "7", 0, 3, lang], { ...episode, episodeNumber: "3" });
  await insert(["search", { query: "first" }, 1], { locale: lang, results: [{ ...series, name: "Old copy" }] }, asOf, asOf);
  await insert(["search", { query: "newest" }, 1], { locale: lang, results: [series] });
  await insert(["movie-search", "movie", null, lang, 1], { locale: lang, results: [{ tmdbId: "7", title: "同名" }] });
  await insert(["movie-search", "empty", null, lang, 1], { locale: lang, results: [] });
  await insert(["movie-search", "malformed", null, lang, 1], { locale: lang, results: {} });
  await pg.exec("set default_transaction_read_only = on");
  return { pg, db: drizzle(pg) };
}

test("combined catalog isolates ID namespaces, keeps exact IDs, matches literal titles and deduplicates candidates", async (t) => {
  const { db } = await fixture(t);
  const run = (params: MovieSearchParams) => listMediaCatalog(db, parseCatalogParams(params), asOf);
  const rows = (await run({ q: "#7", lang })).entries;
  assert.deepEqual(rows.map(x => x.kind).sort(), ["episode", "episode", "movie", "movie-candidate", "series", "series-candidate"]);
  assert.equal(rows.find(x => x.kind === "series")?.posterPath, "/series.jpg");
  assert.deepEqual((await run({ q: "9007199254740993" })).entries.map(x => x.tmdbId), ["9007199254740993"]);
  assert.deepEqual((await run({ q: "original 100%_!", lang })).entries.map(x => x.kind).sort(), ["series", "series-candidate"]);
  assert.equal((await run({ q: "Old copy" })).entries.length, 0);
  assert.deepEqual((await run({ kind: "candidate" })).entries.map(x => x.kind), ["movie-candidate", "series-candidate"]);
  assert.equal((await run({ kind: "candidate", state: "retained_until_passed" })).entries.length, 0);
  assert.deepEqual((await run({ state: "retained_until_passed" })).entries.map(x => x.seasonNumber), ["1"]);
  assert.deepEqual((await run({ kind: "episode", state: "stale" })).entries.map(x => x.seasonNumber), ["0"]);
  assert.deepEqual((await run({ state: "removed" })).entries.map(x => x.tmdbId), ["6"]);
  assert.equal((await run({ kind: "series", lang: "en-US" })).entries[0].status, "stale");
  const first = await run({ sort: "title", lang });
  const second = await run({ sort: "title", lang, page: "2" });
  assert.ok(first.hasNext);
  assert.equal(second.hasNext, false);
  assert.equal(first.entries.length, 20);
  const all = [...first.entries, ...second.entries];
  assert.equal(new Set(all.map(x => [x.kind, x.tmdbId, x.seasonNumber].join(":"))).size, 26);
  assert.deepEqual(all.filter(x => x.kind === "movie").map(x => x.tmdbId), [...Array.from({length: 20}, (_, i) => String(i + 1)), "9007199254740993"]);
  assert.equal(catalogHref(parseCatalogParams({ q: "同名", kind: "episode", page: "2" }), { view: "list" }),
    "/movies?q=%E5%90%8C%E5%90%8D&kind=episode&view=list&page=2");
});

test("TV detail reads only its exact stored key, preserves expiry, and separates missing data from read failure", async (t) => {
  const { db } = await fixture(t);
  const key = { kind: "series", seriesId: "7", locale: lang } as const;
  const result = await readTvCatalogDetail(db, key, asOf);
  assert.equal(result?.kind, "series");
  assert.equal(result?.expiresAt.slice(0,10), "2026-02-03");
  assert.deepEqual(result?.kind === "series" && result.seasons, series.seasons.map(season => ({ ...season, posterPath: null })));
  assert.equal(result?.kind === "series" && result.posterPath, "/series.jpg");
  assert.equal((await readTvCatalogDetail(db, { ...key, locale: "en-US" }, asOf))?.name, "English series");
  const ep = { ...key, kind: "episode", seasonNumber: 0, episodeNumber: 1 } as const;
  const single = await readTvCatalogDetail(db, ep, asOf);
  assert.equal(single?.status, "stale");
  assert.equal(single?.kind === "episode" && single.stillPath, "/episode.jpg");
  assert.equal((await readTvCatalogDetail(db, { ...ep, seasonNumber: 1 }, asOf))?.status, "retained_until_passed");
  for (const episodeNumber of [2, 3, 99]) assert.equal(await readTvCatalogDetail(db, { ...ep, episodeNumber }, asOf), null);
  await assert.rejects(readTvCatalogDetail({ execute: async () => { throw new Error("test read failure"); } }, key, asOf), /test read failure/);
});
