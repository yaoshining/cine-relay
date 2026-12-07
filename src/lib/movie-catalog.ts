import { movieLocales, type MovieLocale } from "./db/schema";

export const cacheStates = {
  fresh: "新鲜",
  stale: "已过期",
  retained_until_passed: "超出保留期",
  removed: "已下架",
} as const;
export type CacheState = keyof typeof cacheStates;
export const catalogKinds = {
  movie: "电影", series: "剧集", episode: "单集", candidate: "搜索候选",
} as const;
export type CatalogKind = keyof typeof catalogKinds;
export type MediaKind = Exclude<CatalogKind, "candidate"> | "movie-candidate" | "series-candidate";
export const mediaLabels: Record<MediaKind, string> = {
  movie: "电影", series: "剧集", episode: "单集", "movie-candidate": "电影搜索候选", "series-candidate": "剧集搜索候选",
};
export const catalogPageSize = 20;
export const maxCatalogPage = 10_000;
const maxPostgresId = 9_223_372_036_854_775_807n;

export function parseTmdbId(input: string): bigint | null {
  if (!/^[1-9][0-9]{0,18}$/.test(input)) return null;
  const id = BigInt(input);
  return id <= maxPostgresId ? id : null;
}

export function isMovieLocale(input: unknown): input is MovieLocale {
  return movieLocales.some((locale) => locale === input);
}

export type MovieSearchParams = Record<string, string | string[] | undefined>;

export function parseCatalogParams(params: MovieSearchParams) {
  const read = (key: string) => typeof params[key] === "string" ? params[key] : undefined;
  const rawLocale = read("lang");
  const rawState = read("state");
  const rawKind = read("kind");
  const rawPage = read("page");
  const page = rawPage && /^[1-9][0-9]{0,4}$/.test(rawPage) ? Number(rawPage) : 1;
  return {
    query: (read("q") ?? "").replaceAll("\0", "").trim().slice(0, 120).toWellFormed(),
    locale: isMovieLocale(rawLocale) ? rawLocale : null,
    kind: rawKind && Object.hasOwn(catalogKinds, rawKind) ? rawKind as CatalogKind : null,
    state: rawState && Object.hasOwn(cacheStates, rawState) ? rawState as CacheState : null,
    sort: read("sort") === "title" ? "title" as const : "recent" as const,
    view: read("view") === "list" ? "list" as const : "grid" as const,
    page: page <= maxCatalogPage ? page : 1,
  };
}

export type CatalogFilters = ReturnType<typeof parseCatalogParams>;

export function catalogHref(filters: CatalogFilters, override: Partial<CatalogFilters> = {}) {
  const { query, locale, kind, state, sort, view, page } = { ...filters, ...override };
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (locale) params.set("lang", locale);
  if (kind) params.set("kind", kind);
  if (state) params.set("state", state);
  if (sort !== "recent") params.set("sort", sort);
  if (view !== "grid") params.set("view", view);
  if (page > 1) params.set("page", String(page));
  return params.size ? `/movies?${params}` : "/movies";
}

export function movieCacheHref(id: string, locale: MovieLocale) {
  return `/movies/${id}?lang=${locale}`;
}

export type TvCatalogKey = { seriesId: string; locale: MovieLocale } & (
  { kind: "series" } | { kind: "episode"; seasonNumber: number; episodeNumber: number }
);

export function tvCacheHref(key: TvCatalogKey) {
  const suffix = key.kind === "episode" ? `/season/${key.seasonNumber}/episode/${key.episodeNumber}` : "";
  return `/movies/tv/${key.seriesId}${suffix}?lang=${key.locale}`;
}
