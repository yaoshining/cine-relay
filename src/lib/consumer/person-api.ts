import { consumerIdentity } from "../db/consumer-keys";
import type { WriteDb } from "../db/sync-runs";
import { admitRelayRequest, cachedRelayResource } from "../db/tv-relay";
import { TmdbRequestError } from "../tmdb/movie-client";
import type { personClient } from "../tmdb/person-client";
import { personDetailSchema, personIdPath } from "./person-contract";

const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string, extra: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { ...headers, ...extra } });
const unauthorized = () => fail(401, "unauthorized", { "WWW-Authenticate": "Bearer" });

export async function personApi(
  request: Request,
  rawId: string,
  database: () => WriteDb,
  load: ReturnType<typeof personClient>,
) {
  const auth = request.headers.get("authorization");
  if (!auth) return unauthorized();
  try {
    const db = database();
    const consumer = await consumerIdentity(db, auth);
    if (!consumer) return unauthorized();
    if (!await admitRelayRequest(db, consumer)) return fail(429, "rate_limited", { "Retry-After": "60" });

    const query = new URL(request.url).searchParams;
    const langs = query.getAll("lang");
    const locale = personDetailSchema.shape.locale.safeParse(langs[0] ?? "zh-CN");
    const id = personIdPath.safeParse(rawId);
    if (!id.success || !locale.success || langs.length > 1 || query.size !== langs.length) {
      return fail(400, "invalid_request");
    }

    const key = JSON.stringify(["person", 1, id.data, locale.data]);
    const { data, cache } = await cachedRelayResource(db, key,
      () => load(Number(id.data), locale.data), () => 7 * 86400, true);
    return Response.json({ ...data, cache }, { headers });
  } catch (error) {
    if (error instanceof TmdbRequestError && error.code === "not_found") return fail(404, "not_found");
    const retry = error instanceof TmdbRequestError && error.retryAt
      ? Math.max(1, Math.ceil((Date.parse(error.retryAt) - Date.now()) / 1000)) : 5;
    return fail(503, "unavailable", { "Retry-After": String(retry) });
  }
}
