import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CacheMoviePoster } from "@/components/cache-movie-poster";
import { CacheMovieStatus } from "@/components/cache-movie";
import { CacheTimestamp } from "@/components/cache-timestamp";
import { Panel } from "@/components/console";
import { Badge } from "@/components/ui/badge";
import type { TvCatalogDetail } from "@/lib/db/media-catalog";

export function TvCacheDetail({ detail }: { detail: TvCatalogDetail }) {
  const type = detail.kind === "series" ? "剧集详情" : "单集详情";
  const date = detail.kind === "series" ? detail.firstAirDate : detail.airDate;
  return <div className="page-flow">
    <header className="page-head">
      <nav aria-label="面包屑" className="breadcrumbs">
        <Link className="text-link" href="/movies" prefetch={false}><ArrowLeft aria-hidden="true"/>返回影视库</Link>
        <span aria-hidden="true">/</span><span>{type}</span>
      </nav>
      <Badge variant="outline">只读缓存视图</Badge>
    </header>
    <div className="split movie-detail">
      <aside className="in-card-stack" aria-label="影视元信息">
        <CacheMoviePoster path={detail.kind === "series" ? detail.posterPath : null} full/>
        <div className="movie-facts">
          <span>剧集 TMDB ID：<code>#{detail.seriesId}</code></span>
          <span>资料语言：<code>{detail.locale}</code></span>
          {detail.kind === "episode" && <span>第 {detail.seasonNumber} 季第 {detail.episodeNumber} 集</span>}
          <span>{date ? `${detail.kind === "series" ? "首播" : "播出"}日期：${date}` : "播出日期未缓存"}</span>
        </div>
      </aside>
      <div className="in-card-stack">
        <div className="detail-heading">
          <h1>{detail.name}</h1>
          {detail.kind === "series" && detail.originalName !== detail.name && <p>{detail.originalName}</p>}
        </div>
        <Panel title="缓存生命周期状态" sub="北京时间（UTC+8）" action={<CacheMovieStatus status={detail.status}/>}>
          <ol className="lifecycle" data-fresh={detail.status === "fresh"}>
            <li><b>过期时间</b><CacheTimestamp value={detail.expiresAt}/></li>
            <li><b>保留截止</b><CacheTimestamp value={detail.purgeAfter}/></li>
          </ol>
        </Panel>
        <Panel title="缓存简介"><p className="movie-overview">{detail.overview || "简介未缓存。"}</p></Panel>
        {detail.kind === "series" && <Panel title="季摘要" sub="随剧集缓存保存，不代表单集已入库">
          {detail.seasons.length ? <ul className="flex flex-col gap-2">{detail.seasons.map(season =>
            <li key={season.seasonNumber} className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">第 {season.seasonNumber} 季</Badge><span>{season.name}</span>
              <span className="text-sm text-muted-foreground">{season.episodeCount} 集</span>
            </li>)}</ul> : <p className="text-sm text-muted-foreground">没有已缓存的季摘要。</p>}
        </Panel>}
      </div>
    </div>
  </div>;
}
