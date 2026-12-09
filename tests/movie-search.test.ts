import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { movieSearch } from "../src/lib/consumer/movie-search";
import { movieSearchResult, movieSearchResultWithImages } from "../src/lib/consumer/movie-search-contract";
import { issueConsumerKey } from "../src/lib/db/consumer-keys";
import { withTmdbPermit } from "../src/lib/db/tmdb-gate";
import { TmdbRequestError } from "../src/lib/tmdb/movie-client";

const listedMovie = { id: 70, title: "合成片名", original_title: "Synthetic", release_date: "2024-01-01", overview: "合成简介", ignored: true };

test("电影搜索：真实 SQL 验证命中、空结果、隔离、并发、配额和失败重试", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  for (const file of (await readdir("db/migrations")).filter((file) => file.endsWith(".sql")).sort()) {
    await pg.exec(await readFile(`db/migrations/${file}`, "utf8"));
  }
  const db = drizzle(pg);
  const key = await issueConsumerKey(db, "电影合成测试", "11");
  assert.ok(key);
  const base = "http://localhost/api/v1/search/movie";
  const calls: [string, Record<string, string>][] = [];
  let release!: () => void;
  let markEntered!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const entered = new Promise<void>((resolve) => { markEntered = resolve; });
  let fail = true;
  const transport = (path: string, params: URLSearchParams) => withTmdbPermit(db, async () => {
    calls.push([path, Object.fromEntries(params)]);
    if (params.get("query") === "Café Film" && calls.length === 1) {
      markEntered();
      await pending;
    }
    if (params.get("query") === "失败" && fail) throw new TmdbRequestError("timeout");
    if (params.get("query") === "限流") throw new TmdbRequestError("rate_limited", new Date(Date.now() + 60_000).toISOString());
    if (params.get("query") === "畸形") return { page: 999 };
    const empty = params.get("query") === "无结果";
    return { page: Number(params.get("page")), total_pages: empty ? 0 : 2, total_results: empty ? 0 : 3,
      results: empty ? [] : [listedMovie, { ...listedMovie, id: 71, adult: true }, { ...listedMovie, id: 72, release_date: "", overview: undefined }] };
  });
  const ask = (query: string, credentials: string | null = key.token) => movieSearch(new Request(base + "?" + query, {
    headers: credentials ? { Authorization: "Bearer " + credentials } : {},
  }), () => db, () => transport);

  for (const token of [null, "cr_live_invalid"]) {
    const res = await ask("query=test", token);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("www-authenticate"), "Bearer");
  }
  for (const q of ["query=", "query=%00", "query=" + "x".repeat(121), "query=a&query=b", "query=a&year=2024", "query=a&primary_release_year=999", "query=a&primary_release_year=2e3", "query=a&lang=ja", "query=a&page=0", "query=a&page=501", "query=a&page=1&page=2"]) {
    assert.equal((await ask(q)).status, 400);
  }
  assert.equal(calls.length, 0);

  const q = "query=" + encodeURIComponent("  Cafe\u0301  Film  ") + "&primary_release_year=2024";
  const normalized = "query=" + encodeURIComponent("Café Film") + "&primary_release_year=2024";
  const resource = JSON.stringify(["movie-search", "Café Film", 2024, "zh-CN", 1]);
  await pg.query(`insert into public.tv_cache(resource, payload, expires_at, purge_after)
    values ($1, '{"foreign":true}', now()+interval '1 day', now()+interval '1 day')`, [
    JSON.stringify(["search", { query: "Café Film", first_air_date_year: 2024, lang: "zh-CN" }, 1]),
  ]);

  const running = ask(q);
  await entered;
  try {
    const busy = await ask(normalized);
    assert.equal(busy.status, 503);
    assert.ok(Number(busy.headers.get("retry-after")) > 0);
    assert.equal(calls.length, 1);
  } finally {
    release();
  }
  const first = await running;
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "private, no-store");
  const raw = await first.json();
  const result = movieSearchResult.parse(raw);
  assert.deepEqual(raw, result);
  assert.equal(result.cache, "refreshed");
  assert.equal(result.totalPages, 2);
  assert.deepEqual(result.results, [
    { tmdbId: "70", title: "合成片名", originalTitle: "Synthetic", releaseDate: "2024-01-01", overview: "合成简介" },
    { tmdbId: "72", title: "合成片名", originalTitle: "Synthetic", releaseDate: null, overview: null },
  ]);
  assert.deepEqual(calls[0], ["/search/movie", { query: "Café Film", language: "zh-CN", page: "1", include_adult: "false", primary_release_year: "2024" }]);
  const duration = async (key: string) => (await pg.query<{ expiry: string, ttl: number }>(`select expires_at::text as expiry,
    extract(epoch from expires_at-now())::int as ttl from public.tv_cache where resource=$1`, [key])).rows[0];
  const saved = await duration(resource);
  assert.ok(saved.ttl > 86_390 && saved.ttl <= 86_400);
  assert.deepEqual(await (await ask(normalized + "&lang=zh-CN&page=1")).json(), { ...result, cache: "hit" });
  assert.equal((await duration(resource)).expiry, saved.expiry);
  assert.equal((await pg.query<{ request_count: number }>("select request_count from public.tmdb_request_gate")).rows[0].request_count, 1);

  for (const params of [normalized + "&page=2", normalized + "&lang=en-US", normalized.replace("2024", "2025"), normalized.split("&")[0]]) {
    assert.equal((await (await ask(params)).json()).cache, "refreshed");
  }
  assert.equal(calls.length, 5);
  assert.equal(calls[4][1].primary_release_year, undefined);

  for (const cache of ["refreshed", "hit"]) {
    const empty = movieSearchResult.parse(await (await ask("query=无结果")).json());
    assert.equal(empty.cache, cache);
    assert.equal(empty.totalResults, 0);
    assert.deepEqual(empty.results, []);
  }
  const empty = await duration(JSON.stringify(["movie-search", "无结果", null, "zh-CN", 1]));
  assert.ok(empty.ttl > 590 && empty.ttl <= 600);
  assert.equal(calls.length, 6);
  for (const term of ["失败", "畸形"]) {
    const response = await ask("query=" + term);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "unavailable" });
    assert.equal((await duration(JSON.stringify(["movie-search", term, null, "zh-CN", 1]))).expiry, null);
  }
  fail = false;
  assert.equal((await (await ask("query=失败")).json()).cache, "refreshed");
  fail = true;
  await pg.query("update tv_cache set expires_at=now()-interval '1 second' where resource=$1", [JSON.stringify(["movie-search", "失败", null, "zh-CN", 1])]);
  const expired = await ask("query=失败");
  assert.equal(expired.status, 503);
  assert.deepEqual(await expired.json(), { error: "unavailable" });
  const upstreamLimit = await ask("query=限流");
  assert.equal(upstreamLimit.status, 503);
  assert.ok(Number(upstreamLimit.headers.get("retry-after")) >= 55);
  assert.equal((await duration(JSON.stringify(["movie-search", "限流", null, "zh-CN", 1]))).expiry, null);
  assert.equal((await ask("query=冷查暂停")).status, 503);
  assert.equal(movieSearchResult.parse(await (await ask(normalized)).json()).cache, "hit");
  await pg.query("update tv_request_windows set requests=120, minute=date_trunc('minute',now()) where consumer_id=$1", [key.id]);
  const limited = await ask(normalized);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  assert.equal(calls.length, 11);
  for (const table of ["movies", "movie_localizations", "tv_search_operations"]) {
    assert.equal((await pg.query(`select 1 from public.${table}`)).rows.length, 0);
  }
});

test("电影搜索海报：独立回源与命中，非法海报不影响候选或旧缓存", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  for (const file of (await readdir("db/migrations")).filter(file => file.endsWith(".sql")).sort()) {
    await pg.exec(await readFile(`db/migrations/${file}`, "utf8"));
  }
  const db = drizzle(pg);
  const key = await issueConsumerKey(db, "海报合成测试", "11");
  assert.ok(key);
  const parts = ["movie-search", "海报", null, "zh-CN", 1];
  const old = { locale: "zh-CN", page: 1, totalPages: 1, totalResults: 1, results: [
    { tmdbId: "999", title: "旧缓存", originalTitle: "Legacy", releaseDate: null, overview: null },
  ] };
  await pg.query("insert into public.tv_cache(resource,payload,expires_at,purge_after) values($1,$2,now()+interval '1 day',now()+interval '1 day')",
    [JSON.stringify(parts), JSON.stringify(old)]);
  const cases = [{ poster_path: "/Poster_2-0.jpg" }, {}, ...[
    null, "", 42, {}, "poster.jpg", "https://image.tmdb.org/a.jpg", "//image.tmdb.org/a.jpg",
    "/dir/a.jpg", "/../a.jpg", "/a.jpg?size=1", "/a.jpg#hash", "/%61.jpg", "/a.jpg\n",
  ].map(poster_path => ({ poster_path }))];
  let calls = 0;
  const ask = (suffix = "") => movieSearch(new Request("http://localhost/api/v1/search/movie?query=海报" + suffix, {
    headers: { Authorization: "Bearer " + key.token },
  }), () => db, () => async (path, params) => {
    calls++;
    assert.equal(path, "/search/movie");
    assert.equal(params.has("images"), false);
    return { page: 1, total_pages: 1, total_results: cases.length,
      results: cases.map((image, i) => ({ ...listedMovie, id: i + 1, ...image })) };
  });

  assert.deepEqual(await (await ask()).json(), { ...old, cache: "hit" });
  for (const cache of ["refreshed", "hit"]) {
    const response = await ask("&images=1");
    assert.equal(response.status, 200);
    const result = movieSearchResultWithImages.parse(await response.json());
    assert.equal(result.cache, cache);
    assert.deepEqual(result.results.map(candidate => candidate.tmdbId), cases.map((_, i) => String(i + 1)));
    assert.deepEqual(result.results.map(candidate => candidate.posterPath), ["/Poster_2-0.jpg", ...cases.slice(1).map(() => null)]);
  }
  for (const suffix of ["", "&images=2", "&images=", "&images=1&images=1", "&images=1&images=0"]) {
    const response = await ask(suffix);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ...old, cache: "hit" });
  }
  assert.equal((await ask("&images=1&page=1&page=2")).status, 400);
  assert.equal(calls, 1);
  const rows = (await pg.query<{ resource: string, payload: unknown }>("select resource, payload from public.tv_cache")).rows;
  assert.deepEqual(rows.map(row => row.resource).sort(), [JSON.stringify(parts), JSON.stringify([...parts, "poster-v1"])].sort());
  assert.deepEqual(rows.find(row => row.resource === JSON.stringify(parts))?.payload, old);
});
