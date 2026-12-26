import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {issueConsumerKey} from '../src/lib/db/consumer-keys';
import {tvApi,type TvAction} from '../src/lib/consumer/tv-api';
import {tvSeriesCacheKey} from '../src/lib/db/tv-relay';
import {seriesDetailWithCredits} from '../src/lib/consumer/tv-contract';
import {tvClient} from '../src/lib/tmdb/tv-client';
import {TmdbRequestError} from '../src/lib/tmdb/movie-client';
import {demandStats,maintainTv} from '../src/lib/db/tv-demand';
import {withTmdbPermit} from '../src/lib/db/tmdb-gate';
import {parseTmdbCredits} from '../src/lib/tmdb/credits';

test('credits parser sorts before truncating, limits core crew, and tolerates partial lists',()=>{
  const cast=Array.from({length:35},(_,i)=>({id:i+1,name:'Actor',character:'Role',order:34-i}));
  const crew=Array.from({length:25},(_,i)=>({id:i+1,name:'Crew',job:'Executive Producer',department:'Production',profile_path:'/a.jpg\n'}));
  const result=parseTmdbCredits({cast,crew});
  assert.deepEqual(result.cast.map(c=>[c.order,c.profilePath]),Array.from({length:30},(_,i)=>[i,null]));
  assert.deepEqual(result.crew.map(c=>[c.id,c.profilePath]),Array.from({length:20},(_,i)=>[i+1,null]));
  assert.deepEqual(parseTmdbCredits({crew}).cast,[]);
  assert.equal(parseTmdbCredits({crew}).crew.length,20);
});

test('TV 图片映射保留相对路径，缺失或非法值不影响搜索及详情', async () => {
  const cases = [
    [{}, null],
    ...[null, '', 42, {}, 'abc.jpg', 'https://image.tmdb.org/abc.jpg', '//example.org/a.jpg',
      '/../a.jpg', '/dir/a.jpg', '/a.jpg?size=1', '/a.jpg#hash', '/%61.jpg', '/a.jpg\n']
      .map(value => [{value}, null] as const),
    [{value:'/Poster_2-0.jpg'}, '/Poster_2-0.jpg'],
  ] as const;
  for (const [input, expected] of cases) {
    const image = (key:string) => 'value' in input ? {[key]:input.value} : {};
    const metadata = {id:101,name:'星港',original_name:'Star Port',overview:'合成数据'};
    const client = tvClient(async path => path === '/search/tv' ? {
      page:1,total_pages:1,total_results:1,results:[{...metadata,...image('poster_path')}],
    } : path === '/tv/101' ? {
      ...metadata,
      ...image('poster_path'),...image('backdrop_path'),
      seasons:[{season_number:1,name:'第一季',episode_count:6,...image('poster_path')}],
    } : {season_number:1,episode_number:5,name:'第五集',...image('still_path')});
    const result = await client.search({query:'星港',lang:'zh-CN',page:1});
    assert.equal(result.results[0].posterPath,expected);
    const show = await client.series('101','zh-CN');
    assert.equal(show.name,'星港');
    assert.equal(show.overview,'合成数据');
    assert.equal(show.posterPath,expected);
    assert.equal(show.backdropPath,expected);
    assert.equal(show.seasons[0].posterPath,expected);
    assert.equal((await client.episode('101',1,5,'zh-CN')).stillPath,expected);
  }
});

test('真实 SQL：搜索与确认、共享额度、TV 旧缓存隔离及新版详情命中',async t=>{
  const pg=new PGlite();t.after(()=>pg.close());for(const f of (await readdir('db/migrations')).filter(x=>x.endsWith('.sql')).sort())await pg.exec(await readFile('db/migrations/'+f,'utf8'));
  const db=drizzle(pg),key=(await issueConsumerKey(db,'合成测试','11'))!,other=(await issueConsumerKey(db,'其他测试','12'))!;
  const show={id:101,name:'星港',original_name:'Star Port',first_air_date:'2023-01-01',overview:'合成数据'};
  const expectedSeasonFields=[{overview:'  第一季简介  '},{overview:''},{overview:null},{}];
  const expectSeasonOverviews=(seasons:Array<{overview?:string|null}>)=>{
    assert.deepEqual(seasons.map(season=>Object.hasOwn(season,'overview')?{overview:season.overview}:{}),expectedSeasonFields);
  };
  let searches=0,series=0,episodes=0,empty=false,rate=false;
  let release!:()=>void; const held=new Promise<void>(r=>release=r);let entered!:()=>void;const calling=new Promise<void>(r=>entered=r);
  const client=tvClient(async(path,p)=>{
    if(path==='/search/tv'){assert.equal(p.get('include_adult'),'false');searches++;if(rate)throw new TmdbRequestError('rate_limited');if(searches===1){entered();await held;}return {page:1,total_pages:empty?0:1,total_results:empty?0:1,results:empty?[]:[{...show,poster_path:'/search-poster.jpg'}]};}
    if(path==='/tv/101'){
      series++;assert.equal(p.get('append_to_response'),'credits');
      if(rate)throw new TmdbRequestError('rate_limited');
      return {...show,poster_path:'/series.jpg',backdrop_path:'/backdrop.jpg',
        seasons:expectedSeasonFields.map((fields,i)=>({season_number:i+1,name:`第 ${i+1} 季`,episode_count:6,poster_path:'/season.jpg',...fields})),
        credits:p.get('language')==='en-US'?{cast:[],crew:[]}:{
          cast:[{id:82,name:'演员乙',character:'乙',order:2,profile_path:'/a.jpg?size=1'},
            {id:81,name:'演员甲',character:'甲',order:1,profile_path:'/actor.jpg'}],
          crew:[{id:83,name:'导演',job:'Director',department:'Directing',profile_path:12}],
        }};
    }
    if(path==='/tv/101/season/0/episode/1'){episodes++;if(rate)throw new TmdbRequestError('rate_limited');return {season_number:0,episode_number:1,name:'特别篇',still_path:p.get('language')==='zh-CN'?'/still.jpg':null};}
    throw new TmdbRequestError('not_found');});
  const ask=(a:TvAction,id:string,q='',body?:unknown,token=key.token,params:Record<string,string>={})=>tvApi(new Request('http://localhost/'+q,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'X-Search-Id':id},body:body?JSON.stringify(body):undefined}),a,params,()=>db,()=>client);
  const id=crypto.randomUUID(),q='?query=星港';const first=ask('search',id,q);await calling;assert.equal((await ask('search',id,q)).status,503);release();
  const legacyResponse=await first;assert.equal(legacyResponse.status,200);
  const legacy=await legacyResponse.json();assert.equal(legacy.cache,'refreshed');
  assert.deepEqual(legacy.results,[{seriesId:'101',name:'星港',originalName:'Star Port',firstAirDate:'2023-01-01',overview:'合成数据'}]);
  assert.equal(searches,1);
  for(const cache of ['refreshed','hit']){
    const response=await ask('search',id,q+'&images=1');assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{...legacy,cache,results:[{...legacy.results[0],posterPath:'/search-poster.jpg'}]});
  }
  for(const suffix of ['', '&images=0', '&images=', '&images=1&images=1', '&images=0&images=1']){
    const response=await ask('search',id,q+suffix);assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{...legacy,cache:'hit'});
  }
  assert.equal(searches,2);assert.equal(series,0);assert.equal(episodes,0);
  const stored=await pg.query<{resource:string,payload:{results:unknown[]}}>("select resource,payload from tv_cache order by resource");
  const parts=['search',{query:'星港',lang:'zh-CN'},1];
  assert.deepEqual(stored.rows.map(row=>row.resource).sort(),[JSON.stringify(parts),JSON.stringify([...parts,'poster-v1'])].sort());
  assert.deepEqual(stored.rows.find(row=>row.resource===JSON.stringify(parts))?.payload.results,legacy.results);
  assert.equal((await ask('search',id,q+'&images=1&lang=en-US&lang=zh-CN')).status,400);
  assert.equal((await ask('confirm',id,'',{searchId:id,seriesId:'101'},other.token)).status,404);
  for(const sid of [id,crypto.randomUUID(),crypto.randomUUID()]){await ask('search',sid,q);for(let i=0;i<2;i++)assert.equal((await ask('confirm',sid,'',{searchId:sid,seriesId:'101'})).status,200);}
  assert.equal((await ask('confirm',id,'',{searchId:id,seriesId:'102'})).status,409);
  const stats=await demandStats(db);assert.equal(stats.queries[0].searches,3);assert.equal(stats.confirmed[0].confirmations,3);
  // Default mode still enforces retention, even with eligible hot demand and no TMDB client.
  await pg.exec(`insert into tv_cache(resource,purge_after) values('expired',now()-interval '1 second');
    insert into tv_search_operations(consumer_id,search_id,conditions,created_at) select id,gen_random_uuid(),'{}',now()-interval '25 hours' from consumer_keys limit 1;`);
  assert.deepEqual(await maintainTv(db),{status:'cleaned',cleanup:{searches:1,cache:1,pending:false}});
  assert.equal((await pg.query("select resource from tv_cache where resource='expired'")).rows.length,0);
  assert.equal((await pg.query("select search_id from tv_search_operations")).rows.length,3);
  assert.equal(series,0);
  const legacyKeys=[['series','101','zh-CN'],['series','101','en-US'],['episode','101',0,1,'zh-CN']];
  for(const parts of legacyKeys){
    await pg.query("insert into tv_cache(resource,payload,expires_at,purge_after) values($1,$2,now()+interval '1 day',now()+interval '7 days')",
      [JSON.stringify(parts),JSON.stringify({seriesId:'101',name:'旧详情'})]);
  }

  // A fresh legacy series row must not suppress prefetch; foreground must reuse its v2 result.
  // Four confirmations rank the missing series ahead of the valid one.
  await pg.exec(`insert into tv_search_operations(consumer_id,search_id,conditions,selected,confirmed_at) select '${key.id}',gen_random_uuid(),'{"lang":"zh-CN"}','999',now() from generate_series(1,4)`);
  assert.equal((await maintainTv(db,()=>client)).status,'refreshed');assert.equal((await maintainTv(db,()=>client)).status,'idle');assert.equal(series,1);assert.equal(episodes,0);
  const oldKeys=['seriesId','name','originalName','overview','firstAirDate','locale','cache','posterPath','backdropPath','seasons'].sort();
  const showDetail=async (q:string,cache:string)=>{
    const response=await ask('series',id,q,undefined,key.token,{seriesId:'101'});
    assert.equal(response.status,200);
    const body=await response.json();
    assert.equal(body.cache,cache);
    assert.equal(body.posterPath,'/series.jpg');
    assert.equal(body.backdropPath,'/backdrop.jpg');
    assert.equal(body.seasons[0].posterPath,'/season.jpg');
    expectSeasonOverviews(body.seasons);
    assert.deepEqual(Object.keys(body).sort(),oldKeys);
  };
  await showDetail('','hit');assert.equal(series,1);
  await showDetail('?lang=en-US','refreshed');
  await showDetail('?lang=en-US','hit');assert.equal(series,2);

  // Model a deployed v2 row without credits or season overviews.
  const priorKey=tvSeriesCacheKey('101','zh-CN');
  const beforeCredits=await pg.query<{payload:object}>('select payload from tv_cache where resource=$1',[priorKey]);
  assert.ok(!Object.hasOwn(beforeCredits.rows[0].payload,'credits'));
  await pg.query(`update tv_cache set payload=payload||'{"name":"旧 v2",
    "seasons":[{"seasonNumber":1,"name":"第一季","episodeCount":6,"posterPath":"/season.jpg"}]}'::jsonb where resource=$1`,[priorKey]);
  const showCredits=(q:string)=>ask('series',id,q,undefined,key.token,{seriesId:'101'});
  rate=true;
  assert.equal((await showCredits('?credits=1')).status,503);
  rate=false;
  for(const cache of ['refreshed','hit']){
    const response=await showCredits('?credits=1');assert.equal(response.status,200);
    const body=await response.json();
    assert.deepEqual(Object.keys(body).sort(),[...oldKeys,'credits'].sort());
    const parsed=seriesDetailWithCredits.parse(body);
    assert.equal(parsed.cache,cache);assert.equal(parsed.name,'星港');
    expectSeasonOverviews(parsed.seasons);
    assert.deepEqual(parsed.credits,{
      cast:[{id:81,name:'演员甲',character:'甲',order:1,profilePath:'/actor.jpg'},
        {id:82,name:'演员乙',character:'乙',order:2,profilePath:null}],
      crew:[{id:83,name:'导演',job:'Director',department:'Directing',profilePath:null}],
    });
  }
  assert.equal(series,4); // Two prior v2 fetches, one failed v3 attempt, one successful v3 refresh.
  for(const q of ['', '?credits=0','?credits=','?credits=1&credits=1','?credits=0&credits=1']){
    const response=await showCredits(q);assert.equal(response.status,200);
    const body=await response.json();
    assert.deepEqual(Object.keys(body).sort(),oldKeys);assert.equal(body.name,'旧 v2');
    assert.equal(body.cache,'hit');assert.equal(Object.hasOwn(body.seasons[0],'overview'),false);
  }
  const enrichedKey=tvSeriesCacheKey('101','zh-CN',true);
  await pg.query("update tv_cache set expires_at=now()-interval '1 second' where resource=$1",[enrichedKey]);
  rate=true;
  assert.equal(seriesDetailWithCredits.parse(await (await showCredits('?credits=1')).json()).cache,'stale');
  rate=false;
  for(const cache of ['refreshed','hit']){
    const body=seriesDetailWithCredits.parse(await (await showCredits('?lang=en-US&credits=1')).json());
    assert.equal(body.cache,cache);assert.deepEqual(body.credits,{cast:[],crew:[]});
  }
  assert.equal(series,6);
  await pg.query("update tv_cache set expires_at=now()-interval '1 second' where resource=$1",[priorKey]);
  rate=true;
  const oldStale=await showCredits('');assert.equal(oldStale.status,200);
  const oldStaleBody=await oldStale.json();
  assert.equal(oldStaleBody.cache,'stale');assert.equal(Object.hasOwn(oldStaleBody.seasons[0],'overview'),false);
  rate=false;
  await showDetail('','refreshed');
  await showDetail('','hit');assert.equal(series,8);
  const ep={seriesId:'101',season:'0',episode:'1'};
  // Even if upstream fails, never fall back to a still-retained legacy payload.
  rate=true;assert.equal((await ask('episode',id,'',undefined,key.token,ep)).status,503);rate=false;
  for(const [q,stillPath] of [['','/still.jpg'],['?lang=en-US',null]] as const){
    for(const cache of ['refreshed','hit']){
      const response=await ask('episode',id,q,undefined,key.token,ep);
      assert.equal(response.status,200);
      const body=await response.json();
      assert.equal(body.cache,cache);
      assert.equal(body.stillPath,stillPath);
    }
  }
  assert.equal(episodes,3);
  for(const parts of legacyKeys){
    const {rows}=await pg.query<{payload:unknown}>('select payload from tv_cache where resource=$1',[JSON.stringify(parts)]);
    assert.deepEqual(rows,[{payload:{seriesId:'101',name:'旧详情'}}]);
  }
  rate=true;assert.equal((await ask('search',crypto.randomUUID(),'?query=空')).status,503);rate=false;empty=true;
  assert.equal((await (await ask('search',crypto.randomUUID(),'?query=空')).json()).totalResults,0);
  const {rows}=await pg.query<{ttl:number}>("select extract(epoch from expires_at-now())::int as ttl from tv_cache where payload->>'totalResults'='0'");assert.ok(rows[0].ttl>595&&rows[0].ttl<=600);
  await pg.exec("update tmdb_request_gate set request_count=480,hour_start=date_trunc('hour',now(),'UTC')");await assert.rejects(withTmdbPermit(db,async()=>1,true),/budget_unavailable/);assert.equal(await withTmdbPermit(db,async()=>1),1);
  assert.equal((await pg.query('select tmdb_id from movies')).rows.length,0);
});

test('每日维护跨批清理，保留有效搜索与租约，并预取多个热门剧',async t=>{
  const pg=new PGlite();t.after(()=>pg.close());
  for(const f of (await readdir('db/migrations')).filter(x=>x.endsWith('.sql')).sort()) await pg.exec(await readFile('db/migrations/'+f,'utf8'));
  const db=drizzle(pg),key=(await issueConsumerKey(db,'每日维护测试','11'))!;
  await pg.exec(`
    insert into tv_search_operations(consumer_id,search_id,conditions,created_at)
      select '${key.id}',gen_random_uuid(),'{}',now()-interval '25 hours' from generate_series(1,2401);
    insert into tv_cache(resource,purge_after)
      select 'expired-'||i,now()-interval '1 hour' from generate_series(1,501) i;
    insert into tv_cache(resource,purge_after,lease,lease_until)
      values('leased',now()-interval '1 hour',gen_random_uuid(),now()+interval '1 hour');
    insert into tv_cache(resource,purge_after) values('retained',now()+interval '1 hour');
    insert into tv_search_operations(consumer_id,search_id,conditions,selected,confirmed_at)
      select '${key.id}',gen_random_uuid(),'{"lang":"zh-CN"}',id,now()
      from (values('101'),('102')) as ids(id) cross join generate_series(1,3);
  `);
  assert.deepEqual(await maintainTv(db),{status:'cleaned',cleanup:{searches:2401,cache:501,pending:false}});
  assert.equal((await pg.query("select search_id from tv_search_operations")).rows.length,6);
  assert.deepEqual((await pg.query<{resource:string}>("select resource from tv_cache order by resource")).rows.map(row=>row.resource),['leased','retained']);
  const calls:string[]=[];
  const client=tvClient(async path=>{
    calls.push(path);
    return {id:Number(path.split('/').at(-1)),name:'合成热门剧',original_name:'Synthetic',overview:'简介',seasons:[]};
  });
  assert.equal((await maintainTv(db,()=>client)).status,'refreshed');
  assert.deepEqual(calls.sort(),['/tv/101','/tv/102']);
  assert.equal((await maintainTv(db,()=>client)).status,'idle');
  assert.equal(calls.length,2);
});
