import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../src/lib/db/schema";
import { authorizeConsumer, issueConsumerKey, listConsumerKeys, revokeConsumerKey } from "../src/lib/db/consumer-keys";
import { withTmdbPermit } from "../src/lib/db/tmdb-gate";
import { movieDetail } from "../src/lib/consumer/movie-detail";
import { consumerMovieWithCreditsSchema, consumerMovieSchema } from "../src/lib/consumer/openapi";
import { createTmdbMovieClient, TmdbRequestError } from "../src/lib/tmdb/movie-client";
import { openCredential, parsePoolKey, sealCredential } from "../src/lib/tmdb/credential-crypto";

test("pool credentials use randomized authenticated encryption bound to their row", () => {
  const key = parsePoolKey(Buffer.alloc(32, 42).toString("base64"))!;
  assert.equal(parsePoolKey("bad-key"), null);
  const sealed = sealCredential(key, "row-a", "synthetic-token");
  assert.notEqual(sealed, sealCredential(key, "row-a", "synthetic-token"));
  assert.equal(openCredential(key, "row-a", sealed), "synthetic-token");
  assert.throws(() => openCredential(key, "row-b", sealed));
  assert.throws(() => openCredential(Buffer.alloc(32, 41), "row-a", sealed));
});

test("dedicated key role can issue and revoke atomically; runtime can only authenticate keys", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  for (const file of (await readdir("db/migrations")).filter((name) => name.endsWith(".sql")).sort()) {
    await pg.exec(await readFile("db/migrations/" + file, "utf8"));
  }
  const db = drizzle(pg, { schema });
  await pg.exec(`
    CREATE ROLE cinerelay_consumer_key_admin NOINHERIT;
    CREATE ROLE consumer_runtime_test;
    GRANT USAGE ON SCHEMA public TO consumer_runtime_test;
    GRANT SELECT ON public.consumer_keys TO consumer_runtime_test;
  `);
  await pg.exec(await readFile("db/permissions/consumer-key-admin.sql", "utf8"));
  await pg.exec("SET ROLE cinerelay_consumer_key_admin");
  const key = await issueConsumerKey(db, "VidAll synthetic", "101");
  assert.ok(key);
  await assert.rejects(issueConsumerKey(db, "Invalid audit must roll back", "not-an-id"));
  await assert.rejects(revokeConsumerKey(db, key.id, "not-an-id"));
  for (const query of ["SELECT token_hash FROM public.consumer_keys", "DELETE FROM public.consumer_keys",
    "SELECT * FROM public.movies", "SELECT * FROM public.admin_audit_events",
    "CREATE TABLE public.forbidden (id int)"]) {
    await assert.rejects(pg.exec(query), { code: "42501" });
  }

  await pg.exec("SET ROLE consumer_runtime_test");
  assert.equal(await authorizeConsumer(db, "Bearer " + key.token), true);
  assert.deepEqual((await listConsumerKeys(db)).map(({ name }) => name), ["VidAll synthetic"]);
  await assert.rejects(issueConsumerKey(db, "Unauthorized", "101"));
  await assert.rejects(revokeConsumerKey(db, key.id, "101"));

  await pg.exec("SET ROLE cinerelay_consumer_key_admin");
  assert.equal(await revokeConsumerKey(db, key.id, "101"), key.id);
  await pg.exec("SET ROLE consumer_runtime_test");
  assert.equal(await authorizeConsumer(db, "Bearer " + key.token), false);

  await pg.exec("RESET ROLE");
  const audit = await pg.query("SELECT action, actor_github_id, target_type, target_id, outcome FROM public.admin_audit_events ORDER BY action");
  assert.deepEqual(audit.rows, ["consumer.key.issued", "consumer.key.revoked"].map((action) => ({
    action, actor_github_id: "101", target_type: "consumer_key", target_id: key.id, outcome: "succeeded",
  })));
});

for (const [environment, role] of [["staging", "cinerelay_staging_app"], ["production", "cinerelay_production_app"]]) {
  test(`${environment} detail role can refresh and hit cache without broader movie or key privileges`, (t) => verifyDetailRole(t, environment, role));
}

async function verifyDetailRole(t: test.TestContext, environment: string, role: string) {
  const pg = new PGlite();
  t.after(() => pg.close());
  for (const name of (await readdir("db/migrations")).filter((name) => name.endsWith(".sql")).sort()) {
    await pg.exec(await readFile(`db/migrations/${name}`, "utf8"));
  }
  await pg.exec(`CREATE ROLE ${role} NOINHERIT;
    GRANT USAGE ON SCHEMA public TO ${role};
    GRANT SELECT ON public.movies, public.consumer_keys TO ${role};
    GRANT SELECT (tmdb_id, locale, title, overview, poster_path, fetched_at, expires_at, purge_after, credits)
      ON public.movie_localizations TO ${role};
    INSERT INTO public.movies (tmdb_id) VALUES (71);
    INSERT INTO public.movie_localizations (tmdb_id, locale, title, fetched_at, expires_at, purge_after, credits)
      VALUES (71, 'zh-CN', '旧缓存', now() - interval '1 day', now() + interval '1 day',
        now() + interval '2 days', '{"cast":[],"crew":[]}');`);
  const db = drizzle(pg, { schema });
  const key = await issueConsumerKey(db, "合成测试", "101");
  assert.ok(key);
  await pg.exec(await readFile(`db/permissions/${environment}-movie-detail.sql`, "utf8"));
  await pg.exec(await readFile(`db/permissions/${environment}-movie-backdrop.sql`, "utf8"));
  await pg.exec(`SET ROLE ${role}`);
  assert.equal(await authorizeConsumer(db, "Bearer " + key.token), true);
  let calls = 0;
  const client = createTmdbMovieClient("synthetic", async (input) => {
    calls++;
    const id = Number(new URL(String(input)).pathname.split("/").at(-1));
    return Response.json({ id, title: "合成电影", genres: [], ...(id === 72 ? {} : { backdrop_path: id === 70 ? "/film-bg.jpg" : "https://example.test/bg.jpg" }) });
  });
  const legacy = await movieDetail(db, 71n, "zh-CN", () => client, { includeCredits: true });
  assert.equal(legacy.status, 200);
  const legacyBody = await legacy.json();
  assert.equal(legacyBody.cache, "hit");
  assert.equal(legacyBody.title, "旧缓存");
  assert.equal(Object.hasOwn(legacyBody, "backdropPath"), false);
  assert.equal(calls, 0);
  assert.equal((await movieDetail(db, 71n, "zh-CN", () => null, { includeImages: true })).status, 503);
  for (const [id, expected] of [[70n, "/film-bg.jpg"], [71n, null], [72n, null]] as const) {
    for (const cache of ["refreshed", "hit"]) {
      const response = await movieDetail(db, id, "zh-CN", () => client, { includeImages: true });
      assert.equal(response.status, 200);
      const raw = await response.json();
      assert.equal(Object.hasOwn(raw, "backdropChecked"), false);
      const { backdropPath, ...rest } = raw;
      assert.equal(backdropPath, expected);
      const detail = consumerMovieSchema.strict().parse(rest);
      assert.equal(detail.tmdbId, id.toString());
      assert.equal(detail.cache, cache);
    }
    const stored = await pg.query("SELECT backdrop_path, backdrop_checked FROM public.movie_localizations WHERE tmdb_id = $1", [id]);
    assert.deepEqual(stored.rows, [{ backdrop_path: expected, backdrop_checked: true }]);
  }
  assert.equal(calls, 3);
  assert.equal((await pg.query("SELECT 1 FROM public.movie_refresh_leases")).rows.length, 0);
  for (const query of ["DELETE FROM public.movies", "DELETE FROM public.movie_localizations",
    "UPDATE public.movies SET removed_at=now()", "UPDATE public.movies SET tmdb_id=71",
    "CREATE TABLE public.forbidden (id int)"]) {
    await assert.rejects(pg.exec(query), { code: "42501" });
  }
  const deniesWrite = (error: unknown) => error instanceof Error &&
    (error.cause as { code?: string } | undefined)?.code === "42501";
  await assert.rejects(issueConsumerKey(db, "Forbidden", "101"), deniesWrite);
  await assert.rejects(revokeConsumerKey(db, key.id, "101"), deniesWrite);
}

test("external keys and exact cache lifecycle; concurrent misses do not duplicate upstream requests", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  for (const file of (await readdir("db/migrations")).filter((name) => name.endsWith(".sql")).sort()) {
    await pg.exec(await readFile("db/migrations/" + file, "utf8"));
  }
  const db = drizzle(pg, { schema });
  const key = (await issueConsumerKey(db, "Synthetic VidAll", "101"))!;
  assert.equal(await authorizeConsumer(db, "Bearer " + key.token), true);
  assert.equal(await authorizeConsumer(db, "Bearer " + key.token.slice(0, -1)), false);
  assert.ok(!(JSON.stringify(await listConsumerKeys(db))).includes(key.token));
  assert.equal(await revokeConsumerKey(db, key.id, "101"), key.id);
  assert.equal(await authorizeConsumer(db, "Bearer " + key.token), false);

  const time = Date.UTC(2026, 0, 1);
  let fetchCount = 0;
  let unblock!: () => void;
  let dispatched!: () => void;
  const pending = new Promise<void>((resolve) => { unblock = resolve; });
  const fetching = new Promise<void>((resolve) => { dispatched = resolve; });
  const client = () => ({ detail: async () => {
    fetchCount++;
    dispatched();
    await pending;
    return { tmdbId: 10, locale: "zh-CN" as const, title: "合成新片", originalTitle: null, originalLanguage: null,
      releaseDate: null, runtimeMinutes: null, genreIds: [], overview: null, posterPath: null,
      fetchedAt: new Date(time).toISOString(), titleProvided: true, overviewProvided: false,
      backdropPath: "/concurrent.jpg", credits: { cast: [], crew: [] } };
  }});
  const first = movieDetail(db, 10n, "zh-CN", client, { now: () => time, includeImages: true });
  await fetching;
  try {
    assert.equal((await movieDetail(db, 10n, "zh-CN", client, { now: () => time })).status, 503);
  } finally { unblock(); }
  const result = await first;
  assert.equal(result.status, 200);
  const refreshed = await result.json();
  assert.equal(refreshed.cache, "refreshed");
  assert.equal(refreshed.backdropPath, "/concurrent.jpg");
  assert.equal(fetchCount, 1);
  const valid = await movieDetail(db, 10n, "zh-CN", () => { throw Error("Must not reach upstream"); }, { now: () => time });
  assert.equal(consumerMovieSchema.parse(await valid.json()).cache, "hit");

  const retryAt = new Date(Date.now() + 60000).toISOString();
  await assert.rejects(withTmdbPermit(db, async () => { throw new TmdbRequestError("rate_limited", retryAt); }), { code: "rate_limited" });
  const blocked = () => ({ detail: async () => withTmdbPermit(db, async () => { throw Error("Must respect shared cooldown"); }) });
  const stale = await movieDetail(db, 10n, "zh-CN", blocked, { now: () => time + 7 * 86400000, includeImages: true });
  const staleBody = await stale.json();
  assert.equal(staleBody.cache, "stale");
  assert.equal(staleBody.backdropPath, "/concurrent.jpg");
  assert.equal((await movieDetail(db, 10n, "zh-CN", blocked, { now: () => time + 30 * 86400000 })).status, 503);
  await pg.exec("UPDATE public.movies SET removed_at = now() WHERE tmdb_id = 10");
  assert.equal((await movieDetail(db, 10n, "en-US", client, { now: () => time })).status, 404);
  assert.equal(fetchCount, 1);
});

test("movie credits backfill a fresh legacy row; subsequent opt-in hits include cached credits only", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  for (const file of (await readdir("db/migrations")).filter(x => x.endsWith(".sql")).sort()) {
    await pg.exec(await readFile("db/migrations/" + file, "utf8"));
  }
  await pg.exec(`
    insert into movies(tmdb_id) values (70);
    insert into movie_localizations(tmdb_id,locale,title,fetched_at,expires_at,purge_after)
    values (70,'zh-CN','旧缓存','2026-01-01Z','2026-01-08Z','2026-01-31Z');
  `);
  const db = drizzle(pg, { schema });
  const now = () => Date.UTC(2026, 0, 2);
  let calls = 0;
  const client = createTmdbMovieClient("synthetic", async (input) => {
    calls++;
    const url = new URL(String(input));
    assert.match(url.pathname, /^\/3\/movie\/(70|71)$/);
    assert.equal(url.searchParams.get("append_to_response"), "credits");
    assert.equal(url.searchParams.get("language"), "zh-CN");
    const id = Number(url.pathname.split("/").at(-1));
    return Response.json({ id, title: "合成电影", genres: [], credits: id === 71 ? null : {
      cast: [
        { id: 21, name: "演员乙", character: "乙", order: 2, profile_path: "https://example.test/a.jpg" },
        null, { id: "bad", name: "忽略", character: "", order: 0 },
        { id: 24, name: "含\u0000非法字符", character: "", order: 0 },
        { id: 25, name: "无配对代理项", character: "\ud800", order: 0 },
        { id: 20, name: "演员甲", character: "甲", order: 1, profile_path: "/cast.jpg" },
      ],
      crew: [
        { id: 23, name: "忽略", job: "Stunts", department: "Crew" },
        { id: 22, name: "编剧", job: "Screenplay", department: "Writing", profile_path: "" },
      ],
    }});
  }, now);
  const read = async (includeCredits: boolean, id = 70n) => {
    const response = await movieDetail(db, id, "zh-CN", () => client, { now, includeCredits });
    assert.equal(response.status, 200);
    return response.json();
  };
  const oldKeys = ["tmdbId", "locale", "title", "originalTitle", "overview", "posterPath", "releaseDate", "genreIds",
    "originalLanguage", "runtimeMinutes", "fetchedAt", "expiresAt", "cache", "stale"].sort();
  const old = await read(false);
  assert.deepEqual(Object.keys(old).sort(), oldKeys);
  assert.equal(old.title, "旧缓存");
  assert.equal(calls, 0);
  assert.equal((await movieDetail(db, 70n, "zh-CN", () => null, { now, includeCredits: true })).status, 503);
  const expected = {
    cast: [
      { id: 20, name: "演员甲", character: "甲", order: 1, profilePath: "/cast.jpg" },
      { id: 21, name: "演员乙", character: "乙", order: 2, profilePath: null },
    ],
    crew: [{ id: 22, name: "编剧", job: "Screenplay", department: "Writing", profilePath: null }],
  };
  for (const cache of ["refreshed", "hit"]) {
    const raw = await read(true);
    assert.deepEqual(Object.keys(raw).sort(), [...oldKeys, "credits"].sort());
    const body = consumerMovieWithCreditsSchema.parse(raw);
    assert.equal(body.title, "合成电影");
    assert.equal(body.cache, cache);
    assert.deepEqual(body.credits, expected);
  }
  assert.deepEqual(Object.keys(await read(false)).sort(), oldKeys);
  assert.equal(calls, 1);
  for (const cache of ["refreshed", "hit"]) {
    const { credits, cache: actual } = await read(true, 71n);
    assert.deepEqual(credits, { cast: [], crew: [] });
    assert.equal(actual, cache);
  }
  assert.equal(calls, 2);
});
