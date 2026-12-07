import { notFound } from "next/navigation";
import { Callout, PageHead } from "@/components/console";
import { TvCacheDetail } from "@/components/tv-cache-detail";
import { requireAdmin } from "@/lib/admin/guard";
import { getDb } from "@/lib/db/client";
import { readTvCatalogDetail } from "@/lib/db/media-catalog";
import { seriesId as seriesIdSchema } from "@/lib/consumer/tv-contract";
import { isMovieLocale, type MovieSearchParams, type TvCatalogKey } from "@/lib/movie-catalog";

function parseTvKey(parts: string[], lang: unknown): TvCatalogKey | null {
  const [seriesId, seasonLabel, season, episodeLabel, episode] = parts;
  const locale = lang === undefined ? "zh-CN" : lang;
  if (!seriesIdSchema.safeParse(seriesId).success || !isMovieLocale(locale)) return null;
  if (parts.length === 1) return { kind: "series", seriesId, locale };
  if (parts.length !== 5 || seasonLabel !== "season" || episodeLabel !== "episode" ||
    !/^(0|[1-9][0-9]{0,15})$/.test(season) || !/^[1-9][0-9]{0,15}$/.test(episode)) return null;
  const seasonNumber = Number(season), episodeNumber = Number(episode);
  return Number.isSafeInteger(seasonNumber) && Number.isSafeInteger(episodeNumber)
    ? { kind: "episode", seriesId, locale, seasonNumber, episodeNumber } : null;
}

async function readDetail(key: TvCatalogKey) {
  try {
    return { detail: await readTvCatalogDetail(getDb(), key, new Date().toISOString()) };
  } catch {
    return null;
  }
}

export default async function Page({ params, searchParams }: {
  params: Promise<{ parts: string[] }>;
  searchParams: Promise<MovieSearchParams>;
}) {
  await requireAdmin();
  const [{ parts }, { lang }] = await Promise.all([params, searchParams]);
  const key = parseTvKey(parts, lang);
  if (!key) notFound();
  const result = await readDetail(key);
  if (!result) return <div className="page-flow"><PageHead title="影视缓存详情"/><Callout warning>暂时无法读取影视缓存。请检查数据库连接和迁移状态后重试。</Callout></div>;
  if (!result.detail) notFound();
  return <TvCacheDetail detail={result.detail}/>;
}
