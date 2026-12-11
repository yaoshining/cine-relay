import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { nextTmdbCredential } from "../src/lib/db/tmdb-credentials";

test("所有者轮换只停用当前首选，审计原子提交且不扩大运行角色权限", async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  for (const file of ["0001_initial", "0002_mvp_data_layer", "0006_tmdb_credentials"]) {
    await pg.exec(await readFile(`db/migrations/${file}.sql`, "utf8"));
  }
  await pg.exec("CREATE ROLE cinerelay_production_app");
  await pg.exec(await readFile("db/permissions/production-tmdb-credentials.sql", "utf8"));
  await pg.exec("GRANT SELECT (id, enabled, last_error, created_at) ON public.tmdb_credentials TO cinerelay_production_app; GRANT INSERT (actor_github_id, action, target_type, target_id, outcome) ON public.admin_audit_events TO cinerelay_production_app;");
  const op = await readFile("db/operations/rotate-tmdb-credential.sql", "utf8");
  const a = "00000000-0000-4000-8000-000000000001", b = "00000000-0000-4000-8000-000000000002", c = "00000000-0000-4000-8000-000000000003";
  await pg.query(`INSERT INTO public.tmdb_credentials (id,name,encrypted_token,created_at,last_error) VALUES
    ($1,'旧凭据','synthetic-a',now()-interval '3 days',null),
    ($2,'新凭据','synthetic-b',now()-interval '2 days','unauthorized'),
    ($3,'备选','synthetic-c',now()-interval '1 day',null)`, [a, b, c]);

  // 缺少 enabled 更新和表级锁权限的运行角色不能直接操作。
  await pg.exec("SET ROLE cinerelay_production_app");
  await assert.rejects(pg.query(op, [a, b, "42"]), { code: "42501" });
  await pg.exec("RESET ROLE");

  const db = drizzle(pg);
  const rotate = (oldId: string, newId: string, actor = "42") => pg.transaction(async tx => {
    await tx.exec("LOCK TABLE public.tmdb_credentials IN SHARE ROW EXCLUSIVE MODE");
    return tx.query(op, [oldId, newId, actor]);
  });
  const audit = () => pg.query("SELECT actor_github_id, action, target_type, target_id, outcome FROM public.admin_audit_events");
  assert.equal((await nextTmdbCredential(db))?.id, a);
  assert.deepEqual((await rotate(a, b)).rows, []); // B 已被隔离
  await pg.query("UPDATE public.tmdb_credentials SET last_error=NULL WHERE id=$1", [b]);
  assert.deepEqual((await rotate(a, c)).rows, []); // B 会优先于 C
  await assert.rejects(rotate(a, b, "invalid"), { code: "23514" }); // 审计失败回滚停用
  assert.equal((await nextTmdbCredential(db))?.id, a);
  assert.deepEqual((await audit()).rows, []);

  assert.deepEqual((await rotate(a, b)).rows, [{target_id: a}]);
  assert.equal((await nextTmdbCredential(db))?.id, b);
  assert.deepEqual((await rotate(a, b)).rows, []);
  assert.deepEqual((await audit()).rows, [{
    actor_github_id: "42", action: "tmdb.credential.disabled", target_type: "tmdb_credential", target_id: a, outcome: "succeeded",
  }]);
});
