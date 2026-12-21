import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { consumerOpenApi } from "../src/lib/consumer/openapi";
import { personApi } from "../src/lib/consumer/person-api";
import { personDetailResponse } from "../src/lib/consumer/person-contract";
import { issueConsumerKey } from "../src/lib/db/consumer-keys";
import { admitRelayRequest } from "../src/lib/db/tv-relay";
import { createTmdbTransport, TmdbRequestError } from "../src/lib/tmdb/movie-client";
import { personClient } from "../src/lib/tmdb/person-client";

test("人物客户端请求正确的 TMDB 路径，保留简介段落且只投影合同字段", async () => {
  const client = personClient(createTmdbTransport("test-token", async input => {
    assert.equal(String(input), "https://api.themoviedb.org/3/person/81?language=zh-CN");
    return Response.json({
      id: 81, name: " 演员甲 ", biography: " 第一段。\n\n第二段。 ", profile_path: "/portrait.jpg", popularity: 5,
    });
  }));
  assert.deepEqual(await client(81, "zh-CN"), {
    personId: 81, locale: "zh-CN", name: "演员甲", biography: "第一段。\n\n第二段。", profilePath: "/portrait.jpg",
  });
  for (const biography of [undefined, null, "", " \n "]) {
    const result = await personClient(async () => ({
      id: 81, name: "演员甲", biography, profile_path: "https://example.com/portrait.jpg",
    }))(81, "zh-CN");
    assert.equal(result.biography, null);
    assert.equal(result.profilePath, null);
  }
  for (const raw of [{ id: 82, name: "演员甲" }, { id: 81, name: " " }, { id: 81, name: "演员甲", biography: 12 }]) {
    await assert.rejects(personClient(async () => raw)(81, "zh-CN"), { code: "invalid_response" });
  }
});

test("人物接口鉴权限流、按 ID 和语言缓存，并区分 404、503 和旧值", async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  for (const f of (await readdir("db/migrations")).filter(x => x.endsWith(".sql")).sort()) {
    await pg.exec(await readFile("db/migrations/" + f, "utf8"));
  }
  const db = drizzle(pg);
  const key = (await issueConsumerKey(db, "合成应用", "11"))!;
  const calls: string[] = [];
  let error: TmdbRequestError | undefined;
  const client = personClient(async (path, params) => {
    const language = params.get("language");
    calls.push(path + ":" + language);
    if (error) throw error;
    return { id: Number(path.split("/").at(-1)), name: "演员甲", biography: language === "zh-CN" ? "中文简介" : "" };
  });
  const ask = (id = "81", query = "", token: string | null = key.token) => personApi(
    new Request("http://localhost/api/v1/people/" + encodeURIComponent(id) + query, {
      headers: token === null ? {} : { Authorization: "Bearer " + token },
    }), id, () => db, client,
  );
  async function failure(response: Response, status: number, code: string) {
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.deepEqual(await response.json(), { error: code });
    return response.headers;
  }
  for (const token of [null, "invalid"]) {
    const headers = await failure(await ask("81", "", token), 401, "unauthorized");
    assert.equal(headers.get("WWW-Authenticate"), "Bearer");
  }
  for (const id of ["0", "081", "81\n", "9007199254740992", "-1"]) {
    await failure(await ask(id), 400, "invalid_request");
  }
  for (const query of ["?lang=", "?lang=fr-FR", "?lang=zh-CN&lang=en-US", "?credits=1"]) {
    await failure(await ask("81", query), 400, "invalid_request");
  }
  assert.deepEqual(calls, []);

  async function success(response: Response) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    return personDetailResponse.parse(await response.json());
  }
  assert.deepEqual(await success(await ask()), {
    personId: 81, name: "演员甲", locale: "zh-CN", biography: "中文简介", profilePath: null, cache: "refreshed",
  });
  assert.equal((await success(await ask("81", "?lang=zh-CN"))).cache, "hit");
  assert.deepEqual(await success(await ask("81", "?lang=en-US")), {
    personId: 81, name: "演员甲", locale: "en-US", biography: null, profilePath: null, cache: "refreshed",
  });
  assert.equal((await success(await ask("82"))).cache, "refreshed");
  assert.deepEqual(calls, ["/person/81:zh-CN", "/person/81:en-US", "/person/82:zh-CN"]);

  const resource = JSON.stringify(["person", 1, "81", "zh-CN"]);
  await pg.query("update tv_cache set expires_at=now()-interval '1 second' where resource=$1", [resource]);
  error = new TmdbRequestError("upstream_error");
  assert.equal((await success(await ask())).cache, "stale");
  assert.equal((await success(await ask("81", "?lang=en-US"))).cache, "hit");
  const retry = await failure(await ask("83"), 503, "unavailable");
  assert.equal(retry.get("Retry-After"), "5");
  error = new TmdbRequestError("not_found");
  await failure(await ask(), 404, "not_found");

  // An exhausted shared window also blocks an otherwise fresh person cache hit.
  await pg.exec("update tv_request_windows set minute=date_trunc('minute',now()), requests=119");
  assert.equal(await admitRelayRequest(db, key.id), true);
  const before = calls.length;
  const limited = await failure(await ask("81", "?lang=en-US"), 429, "rate_limited");
  assert.equal(limited.get("Retry-After"), "60");
  assert.equal(calls.length, before);
});

test("人物详情出现在运行时及导出的消费 OpenAPI 契约", async () => {
  const path = "/api/v1/people/{personId}";
  const operation = consumerOpenApi.paths[path].get;
  const exported = JSON.parse(await readFile("openspec/contracts/consumer-movie-api.openapi.json", "utf8"));
  assert.deepEqual(exported.paths[path].get, operation);
  assert.deepEqual(Object.keys(operation.responses), ["200", "400", "401", "404", "429", "503"]);
  const schema = operation.responses[200].content["application/json"].schema;
  assert.ok("required" in schema);
  assert.deepEqual(schema.required, ["personId", "locale", "name", "biography", "profilePath", "cache"]);
});
