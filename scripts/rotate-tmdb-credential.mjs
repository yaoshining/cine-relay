import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const [flag, oldId, newId, actor, ...extra] = process.argv.slice(2);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const connection = process.env.DATABASE_URL_UNPOOLED;
if (flag !== "--apply" || !uuid.test(oldId ?? "") || !uuid.test(newId ?? "") ||
    oldId.toLowerCase() === newId.toLowerCase() || !/^[1-9][0-9]*$/.test(actor ?? "") ||
    extra.length || !connection) {
  console.error("用法：安全注入所有者直连 DATABASE_URL_UNPOOLED，运行 npm run rotate:tmdb -- --apply <旧 UUID> <新 UUID> <GitHub 数字 ID>");
  process.exit(1);
}

try {
  const url = new URL(connection);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname.includes("-pooler.")) {
    throw new Error("direct owner connection required");
  }
  const db = neon(connection);
  const rotate = readFileSync(new URL("../db/operations/rotate-tmdb-credential.sql", import.meta.url), "utf8");
  const [, rows] = await db.transaction([
    db.query("LOCK TABLE public.tmdb_credentials IN SHARE ROW EXCLUSIVE MODE"),
    db.query(rotate, [oldId, newId, actor]),
  ]);
  if (rows.length !== 1) {
    console.error("未进行轮换：请检查表所有者身份及旧、新凭据的选择顺序和健康状态。");
    process.exitCode = 1;
  } else {
    console.log("已停用旧 TMDB 凭据并写入审计。请用冷查验证新凭据。");
  }
} catch {
  console.error("未能确认轮换结果。请检查所有者直连、凭据状态及审计；确认状态后再重试。");
  process.exitCode = 1;
}
