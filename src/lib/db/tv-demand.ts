import { sql } from 'drizzle-orm';
import { locale, seriesDetail, seriesId } from '../consumer/tv-contract';
import type { tvClient } from '../tmdb/tv-client';
import { TmdbRequestError } from '../tmdb/movie-client';
import { cachedRelayResource, tvSeriesCacheKey } from './tv-relay';
import type { WriteDb } from './sync-runs';

// Confirmations are the durable work list: grouping deduplicates by show/locale;
// cachedRelayResource fences workers against foreground refreshes and marks completed work fresh.
export async function topConfirmed(db:WriteDb) {
  return (await db.execute(sql`select selected as id, conditions->>'lang' as lang, count(*)::int as confirmations from public.tv_search_operations where confirmed_at>now()-interval '24 hours' group by selected,conditions->>'lang' having count(*)>=3 order by count(*) desc,max(confirmed_at) desc,selected,conditions->>'lang' limit 10`)).rows;
}
export async function demandStats(db:WriteDb){return {
  queries:(await db.execute(sql`select conditions,count(*)::int as searches from public.tv_search_operations where created_at>now()-interval '24 hours' group by conditions order by count(*) desc,conditions limit 100`)).rows,
  confirmed:(await db.execute(sql`select selected as id,conditions->>'lang' as lang,count(*)::int as confirmations from public.tv_search_operations where confirmed_at>now()-interval '24 hours' group by selected,conditions->>'lang' order by count(*) desc,selected,conditions->>'lang' limit 100`)).rows,
};}
// One daily invocation retains the old maximum daily cleanup capacity, but does
// not scan all batches when idle. Both tables receive a turn while time permits.
const SEARCH_BATCH = 2400;
const CACHE_BATCH = 500;
const MAX_CLEANUP_ROUNDS = 144;
const CLEANUP_BUDGET_MS = 20_000;
const PREFETCH_BUDGET_MS = 40_000;

export async function maintainTv(db:WriteDb,client?:()=>ReturnType<typeof tvClient>){
  const startedAt = Date.now();
  const cleanup = { searches: 0, cache: 0, pending: false };
  let searchMayHaveMore = true, cacheMayHaveMore = true;
  for (let round = 0; round < MAX_CLEANUP_ROUNDS && (searchMayHaveMore || cacheMayHaveMore); round++) {
    if (Date.now() - startedAt >= CLEANUP_BUDGET_MS) break;
    if (searchMayHaveMore) {
      const result = await db.execute(sql`with deleted as (delete from public.tv_search_operations where (consumer_id,search_id) in (select consumer_id,search_id from public.tv_search_operations where greatest(created_at,confirmed_at)<now()-interval '24 hours' order by created_at,consumer_id,search_id limit ${SEARCH_BATCH}) and greatest(created_at,confirmed_at)<now()-interval '24 hours' returning 1) select count(*)::int as deleted from deleted`);
      const deleted = Number(result.rows[0]?.deleted ?? 0);
      cleanup.searches += deleted;
      searchMayHaveMore = deleted === SEARCH_BATCH;
    }
    if (Date.now() - startedAt >= CLEANUP_BUDGET_MS) break;
    if (cacheMayHaveMore) {
      const result = await db.execute(sql`with deleted as (delete from public.tv_cache where resource in (select resource from public.tv_cache where purge_after<=now() and (lease_until is null or lease_until<=now()) order by purge_after,resource limit ${CACHE_BATCH}) and purge_after<=now() and (lease_until is null or lease_until<=now()) returning 1) select count(*)::int as deleted from deleted`);
      const deleted = Number(result.rows[0]?.deleted ?? 0);
      cleanup.cache += deleted;
      cacheMayHaveMore = deleted === CACHE_BATCH;
    }
  }
  cleanup.pending = searchMayHaveMore || cacheMayHaveMore;
  if (!client || cleanup.pending) return {status: cleanup.pending ? 'cleanup_pending' : 'cleaned', cleanup};
  const legacyPayload = seriesDetail.omit({ cache: true });
  let status: 'idle' | 'stale' | 'refreshed' = 'idle';
  // Opt-in prefetch is bounded to the existing top ten and a soft time budget;
  // do not stop after the first successful refresh in the daily window.
  for(const row of await topConfirmed(db)){
    if (Date.now() - startedAt >= PREFETCH_BUDGET_MS) break;
    const id=seriesId.parse(row.id),lang=locale.parse(row.lang);
    try {
      const r=await cachedRelayResource(db,tvSeriesCacheKey(id,lang),async()=>legacyPayload.parse(await client().series(id,lang)),()=>604800,true);
      if(r.cache==='refreshed' || (r.cache==='stale' && status==='idle')) status=r.cache;
    } catch (error) {
      if (!(error instanceof TmdbRequestError && error.code==='not_found')) throw error;
    }
  }
  return {status, cleanup};
}
