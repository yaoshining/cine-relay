import Link from "next/link";
import { Clapperboard, LayoutGrid, List, Search } from "lucide-react";
import { CacheMoviePoster } from "@/components/cache-movie-poster";
import { CacheMovieStatus } from "@/components/cache-movie";
import { Callout } from "@/components/console";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { cacheStates, catalogHref, catalogKinds, mediaLabels, movieCacheHref, tvCacheHref, type CatalogFilters } from "@/lib/movie-catalog";
import type { MediaCatalogPage } from "@/lib/db/media-catalog";

type Entry = MediaCatalogPage["entries"][number];

function present(entry: Entry) {
  const { tmdbId: seriesId, kind, locale, seasonNumber, episodeNumber } = entry;
  const episode = kind === "episode" && seasonNumber !== null && episodeNumber !== null;
  const href = kind === "movie" ? movieCacheHref(seriesId, locale) : kind === "series" ? tvCacheHref({ kind, seriesId, locale })
    : episode ? tvCacheHref({ kind, seriesId, locale, seasonNumber: Number(seasonNumber), episodeNumber: Number(episodeNumber) }) : null;
  return {
    href, key: [kind, seriesId, locale, seasonNumber, episodeNumber].join(":"),
    type: episode ? `单集 · 第 ${seasonNumber} 季第 ${episodeNumber} 集` : mediaLabels[kind],
    id: episode ? `剧集 #${seriesId}` : `#${seriesId}`,
  };
}

export function Catalog({ filters, result }: { filters: CatalogFilters; result: MediaCatalogPage | null }) {
  const entries = result?.entries ?? [];
  return <div className="page-flow">
    <header className="page-head catalog-head">
      <div className="page-title-row"><h1>影视库</h1><p>只读查询 Neon 缓存 · 不触发 TMDB 回源</p></div>
      <div className="page-actions">
        {result && <span className="cache-count">本页 {entries.length} 条缓存</span>}
        <nav className="flex gap-1" aria-label="影视展示方式">
          <Button variant={filters.view === "grid" ? "signal" : "outline"} size="icon" asChild><Link href={catalogHref(filters, { view: "grid" })} prefetch={false} aria-current={filters.view === "grid" ? "true" : undefined} aria-label="海报网格"><LayoutGrid aria-hidden="true"/></Link></Button>
          <Button variant={filters.view === "list" ? "signal" : "outline"} size="icon" asChild><Link href={catalogHref(filters, { view: "list" })} prefetch={false} aria-current={filters.view === "list" ? "true" : undefined} aria-label="表格列表"><List aria-hidden="true"/></Link></Button>
        </nav>
      </div>
    </header>
    <form key={catalogHref(filters)} action="/movies" method="get" className="flex flex-col gap-2">
      {filters.view !== "grid" && <input type="hidden" name="view" value={filters.view}/>}
      <FieldGroup className="catalog-controls">
        <label className="catalog-search"><Search aria-hidden="true"/><span className="sr-only">名称、原名或 TMDB ID</span><Input name="q" type="search" defaultValue={filters.query} maxLength={120} placeholder="搜索名称、原名或 TMDB ID"/></label>
        <Field className="gap-1"><FieldLabel htmlFor="catalog-kind">缓存类别</FieldLabel><select id="catalog-kind" name="kind" className="native-control" defaultValue={filters.kind ?? ""}><option value="">全部类别</option>{Object.entries(catalogKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field className="gap-1"><FieldLabel htmlFor="catalog-lang">资料语言</FieldLabel><select id="catalog-lang" name="lang" className="native-control" defaultValue={filters.locale ?? ""}><option value="">全部语言</option><option value="zh-CN">简体中文 zh-CN</option><option value="en-US">英语 en-US</option></select></Field>
        <Field className="gap-1"><FieldLabel htmlFor="catalog-state">缓存状态</FieldLabel><select id="catalog-state" name="state" className="native-control" defaultValue={filters.state ?? ""}><option value="">全部状态</option>{Object.entries(cacheStates).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field className="gap-1"><FieldLabel htmlFor="catalog-sort">排序</FieldLabel><select id="catalog-sort" name="sort" className="native-control" defaultValue={filters.sort}><option value="recent">最近缓存</option><option value="title">名称</option></select></Field>
      </FieldGroup>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit"><Search data-icon="inline-start" aria-hidden="true"/>应用筛选</Button>
        <Button variant="ghost" asChild><Link href="/movies" prefetch={false}>清除筛选</Link></Button>
      </div>
    </form>
    {!result ? <Callout warning>暂时无法读取影视缓存。请检查数据库连接和迁移状态后重试。</Callout>
      : entries.length === 0 ? <div className="empty-panel"><Clapperboard aria-hidden="true"/><strong>没有匹配的缓存记录</strong><p>试试其他名称或 TMDB ID，或清除筛选条件。</p></div>
      : filters.view === "grid" ? <div className="poster-grid catalog-posters">
        {entries.map((entry) => {
          const { href, key, type, id } = present(entry);
          const poster = <CacheMoviePoster path={entry.posterPath}/>;
          return <article className="movie-tile" key={key}>
            {href ? <Link href={href} prefetch={false} className="poster-link" aria-label={`查看${type}：${entry.title}（${entry.locale}）`}>{poster}</Link> : poster}
            <div className="movie-tile-title"><h3>{href ? <Link href={href} prefetch={false}>{entry.title}</Link> : entry.title}</h3><span className="mono">{entry.releaseDate?.slice(0,4) ?? "—"}</span></div>
            <div className="movie-meta"><Badge variant="outline">{type}</Badge><span className="mono">{id}</span><Badge variant="secondary">{entry.locale}</Badge><CacheMovieStatus status={entry.status}/></div>
          </article>;
        })}
      </div> : <div className="table-surface" role="region" aria-label="影视缓存结果" tabIndex={0}>
        <Table><TableHeader><TableRow><TableHead>名称</TableHead><TableHead>类别</TableHead><TableHead>年份</TableHead><TableHead>TMDB ID</TableHead><TableHead>语言</TableHead><TableHead>缓存状态</TableHead></TableRow></TableHeader>
          <TableBody>{entries.map((entry) => {
            const { href, key, type, id } = present(entry);
            return <TableRow key={key}>
              <TableCell>{href ? <Link className="text-link" href={href} prefetch={false}>{entry.title}</Link> : entry.title}</TableCell>
              <TableCell>{type}</TableCell><TableCell>{entry.releaseDate?.slice(0,4) ?? "—"}</TableCell><TableCell className="mono">{id}</TableCell><TableCell>{entry.locale}</TableCell><TableCell><CacheMovieStatus status={entry.status}/></TableCell>
            </TableRow>;
          })}</TableBody>
        </Table>
      </div>}
    {result && (filters.page > 1 || result.hasNext) && <nav className="flex items-center gap-3" aria-label="影视分页">
      {filters.page > 1 && <Button variant="outline" asChild><Link href={catalogHref(filters, { page: filters.page - 1 })} prefetch={false}>上一页</Link></Button>}
      <span className="mono text-sm">第 {filters.page} 页</span>
      {result.hasNext && <Button variant="outline" asChild><Link href={catalogHref(filters, { page: filters.page + 1 })} prefetch={false}>下一页</Link></Button>}
    </nav>}
  </div>;
}
