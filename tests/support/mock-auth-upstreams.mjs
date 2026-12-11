// Preloaded only by the local HTTP test. No OAuth or database traffic leaves loopback.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const originalFetch = globalThis.fetch;
const accepted = new Map([["invited", 101], ["denied", 202], ["write-failure", 303]]);
let database;
let failFirstStore = true;
async function openDb() {
  const db = new PGlite();
  for (const name of ["0001_initial.sql", "0002_mvp_data_layer.sql", "0003_sync_sample_runs.sql", "0004_manual_sync_items.sql", "0005_consumer_api.sql", "0006_tmdb_credentials.sql", "0007_incremental_schedule.sql", "0008_tv_relay.sql", "0009_movie_credits.sql", "0010_movie_backdrop.sql"]) {
    await db.exec(readFileSync(new URL("../../db/migrations/" + name, import.meta.url), "utf8"));
  }
  await db.exec(`
    insert into public.movies (tmdb_id, original_title, genre_ids, release_date, original_language, runtime_minutes)
    values (9007199254740993, 'Synthetic original', '{878,18}', '2025-12-01', 'ja', 109);
    insert into public.movie_localizations (tmdb_id, locale, title, overview, poster_path, fetched_at, expires_at, purge_after)
    values (9007199254740993, 'zh-CN', '合成缓存影片', '测试用译文简介', '/synthetic.jpg', now(), now() + interval '7 days', now() + interval '30 days');
  `);
  const cache = (key, payload) => db.query(
    "insert into public.tv_cache(resource, payload, expires_at, purge_after) values ($1, $2::jsonb, now() + interval '1 day', now() + interval '2 days')",
    [JSON.stringify(key), JSON.stringify(payload)],
  );
  await cache(["series", 2, "781", "zh-CN"], { seriesId: "781", locale: "zh-CN", name: "合成影视库剧集",
    originalName: "Synthetic series", firstAirDate: "2025-01-01", overview: "缓存中的剧集简介", posterPath: "/series.jpg",
    backdropPath: null, seasons: [{ seasonNumber: 0, name: "合成特别篇", episodeCount: 1, posterPath: null }] });
  await cache(["episode", "781", 0, 1, "zh-CN"], { seriesId: "781", locale: "zh-CN", seasonNumber: 0, episodeNumber: 1,
    name: "合成影视库单集", airDate: null, overview: "缓存中的单集简介" });
  await cache(["search", { query: "候选", lang: "zh-CN" }, 1], { locale: "zh-CN",
    results: [{ seriesId: "782", name: "仅有候选的合成剧", originalName: "Candidate only" }] });
  return db;
}

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return originalFetch(input, init);
  if (url.href === "https://github.com/login/oauth/access_token") {
    const params = new URLSearchParams(init?.body);
    const code = params.get("code");
    if (!accepted.has(code) || !params.get("code_verifier")) return new Response(null, { status: 400 });
    return Response.json({ access_token: code, token_type: "bearer" });
  }
  if (url.href === "https://api.github.com/user") {
    const authorization = new Headers(init?.headers).get("Authorization");
    const id = accepted.get(authorization?.replace(/^Bearer /, ""));
    return id ? Response.json({ id, email: "do-not-retain@example.test" }) : new Response(null, { status: 401 });
  }
  if (url.hostname === "inngest.invalid" && url.pathname === "/e/synthetic-event-key") {
    const [event] = JSON.parse(init.body);
    const kind = /^cinerelay\/sync\.(sample|backfill)\.requested$/.exec(event.name)?.[1];
    if (!kind || event.id !== "cinerelay-" + kind + "-" + event.data.runId
      || Object.keys(event.data).join(",") !== "runId") return new Response(null, { status: 422 });
    return Response.json({ status: 200, ids: [event.id] });
  }
  if (url.hostname === "api.themoviedb.org") {
    const auth = new Headers(init?.headers).get("authorization");
    if (auth !== "Bearer synthetic-tmdb-token" && auth !== "Bearer synthetic-tmdb-token-with-pool") return new Response(null, { status: 401 });
    const credits = {
      cast: [{ id: 801, name: "合成演员", order: 0, character: "合成角色", profile_path: "/fixture-profile.jpg" }],
      crew: [{ id: 802, name: "合成主创", job: "Director", department: "Directing", profile_path: "https://example.test/no.jpg" }],
    };
    if (["/3/tv/70", "/3/movie/70"].includes(url.pathname) && url.searchParams.get("append_to_response") !== "credits") {
      throw new Error("Missing appended synthetic credits");
    }
    const series = {id:70,name:"合成剧",original_name:"Synthetic",first_air_date:"2023-01-01"};
    if (url.pathname === "/3/search/movie") {
      if (url.searchParams.get("primary_release_year") !== "2024" || url.searchParams.get("include_adult") !== "false") throw new Error("Unexpected movie search parameters");
      return Response.json({ page: 1, total_results: 1, total_pages: 1, results: [{ id: 70, title: "合成试抓片名", original_title: "Synthetic film", release_date: "2024-01-01" }] });
    }
    if (url.pathname === "/3/search/tv") return Response.json({page:1,total_results:1,total_pages:1,results:[series]});
    if (url.pathname === "/3/tv/70") return Response.json({...series,credits,seasons:[{season_number:1,episode_count:5,name:"Season One"}]});
    if (url.pathname === "/3/tv/70/season/1/episode/5") return Response.json({season_number:1,episode_number:5,name:"Episode Five"});
    if (url.pathname === "/3/discover/movie") return Response.json({ results: [{ id: 70 }, { id: 71 }, { id: 72 }], total_pages: 1 });
    if (url.pathname === "/3/movie/70") return Response.json({ id: 70, title: "合成试抓片名", genres: [], credits, backdrop_path: "/fixture-movie-bg.jpg" });
    if (url.pathname === "/3/movie/71") return new Response("sensitive synthetic body", { status: 429, headers: { "Retry-After": "30" } });
    throw new Error("Unexpected synthetic movie request");
  }
  if (url.href === "https://api.neon.invalid/sql") {
    const { query, params } = JSON.parse(init.body);
    const connection = new Headers(init.headers).get("Neon-Connection-String");
    const keyAdmin = new URL(connection).username === "synthetic_key_admin";
    const isKeyMutation = /(?:insert into|update) public\.consumer_keys\b/i.test(query);
    if (isKeyMutation !== keyAdmin) return new Response(null, { status: 403 });
    if (failFirstStore && query.includes("for update of i") && query.includes("insert into public.movie_localizations")) {
      failFirstStore = false;
      return new Response(null, { status: 503 });
    }
    if (params.some((param) => ["303", "%synthetic-db-error%", "50001", '["series",2,"50001","zh-CN"]'].includes(param))) return new Response(null, { status: 503 });
    const db = await (database ??= openDb());
    const rawText = (value) => value;
    const result = await db.query(query, params, {
      rowMode: "array",
      // Match Neon's raw-text wire format (including boolean values).
      parsers: Object.fromEntries([16, 20, 23, 1007, 1082, 1184, 3802].map((id) => [id, rawText])),
    });
    return Response.json({ ...result, rowCount: result.affectedRows ?? result.rows.length });
  }
  throw new Error("Unexpected upstream during HTTP test");
};
