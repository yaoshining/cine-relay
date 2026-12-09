import { consumerIdentity } from "../db/consumer-keys";
import type { WriteDb } from "../db/sync-runs";
import { admitRelayRequest, cachedRelayResource } from "../db/tv-relay";
import { TmdbRequestError, type createTmdbTransport } from "../tmdb/movie-client";
import { searchTmdbMovies } from "../tmdb/movie-search-client";
import { movieSearchCandidate, movieSearchInput } from "./movie-search-contract";
import { searchResourceKey, wantsSearchImages } from "./search-images";
import { normalizeTitle } from "./tv-contract";

const headers = { "Cache-Control": "private, no-store" };
const names = new Set(["query", "primary_release_year", "lang", "page"]);

function failure(status: number, error: string, extra: Record<string, string> = {}) {
  return Response.json({ error }, { status, headers: { ...headers, ...extra } });
}

function integer(raw: string | null) {
  return raw === null ? undefined : /^[1-9][0-9]*$/.test(raw) ? Number(raw) : NaN;
}

export async function movieSearch(
  request: Request,
  database: () => WriteDb,
  transport: () => ReturnType<typeof createTmdbTransport>,
) {
  const unauthorized = () => failure(401, "unauthorized", { "WWW-Authenticate": "Bearer" });
  try {
    const authorization = request.headers.get("authorization");
    if (!authorization) return unauthorized();
    const db = database();
    const consumer = await consumerIdentity(db, authorization);
    if (!consumer) return unauthorized();
    if (!await admitRelayRequest(db, consumer)) {
      return failure(429, "rate_limited", { "Retry-After": "60" });
    }

    const query = new URL(request.url).searchParams;
    for (const name of query.keys()) {
      if (name === "images") continue;
      if (!names.has(name) || query.getAll(name).length > 1) return failure(400, "invalid_request");
    }
    const input = movieSearchInput.safeParse({
      query: normalizeTitle(query.get("query") ?? ""),
      primary_release_year: integer(query.get("primary_release_year")),
      lang: query.get("lang") ?? undefined,
      page: integer(query.get("page")),
    });
    if (!input.success) return failure(400, "invalid_request");
    const { query: title, primary_release_year: year, lang, page } = input.data;
    const images = wantsSearchImages(query);
    const key = searchResourceKey(["movie-search", title, year ?? null, lang, page], images);
    const result = await cachedRelayResource(db, key, async () => {
      const data = await searchTmdbMovies(transport(), input.data);
      return images ? data : { ...data, results: data.results.map(candidate => movieSearchCandidate.parse(candidate)) };
    }, (data) => data.results.length ? 86_400 : 600, false);
    return Response.json({ ...result.data, cache: result.cache }, { headers });
  } catch (error) {
    const retryAt = error instanceof TmdbRequestError ? error.retryAt : null;
    const retryAfter = retryAt ? Math.max(1, Math.ceil((Date.parse(retryAt) - Date.now()) / 1000)) : 5;
    return failure(503, "unavailable", { "Retry-After": String(retryAfter) });
  }
}
