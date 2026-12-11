import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { fixtureServer } from '../scripts/tv-relay-fixture';
import { tvPreviewContract, episodeDetail, searchResult, searchResultWithImages, seriesDetail, seriesDetailWithCredits } from '../src/lib/consumer/tv-contract';
import { consumerOpenApi } from '../src/lib/consumer/openapi';

test('VidAll 从同名剧候选到单集详情：HTTP 契约与缓存',async t=>{
  assert.deepEqual(JSON.parse(readFileSync('openspec/contracts/tv-relay-preview.openapi.json','utf8')),tvPreviewContract);
  assert.deepEqual(JSON.parse(readFileSync('openspec/contracts/consumer-movie-api.openapi.json','utf8')),consumerOpenApi);
  const s=fixtureServer().listen(0,'127.0.0.1'); await once(s,'listening');t.after(()=>new Promise<void>(resolve=>s.close(()=>resolve())));
  const base='http://127.0.0.1:'+(s.address() as AddressInfo).port+'/api/v1';
  const id=crypto.randomUUID(), headers={Authorization:'Bearer vidall-local-fixture','X-Search-Id':id};
  const get=(p:string)=>fetch(base+p,{headers});const search='/search/tv?query='+encodeURIComponent('星港档案');
  const pick=(seriesId:string)=>fetch(base+'/search/tv/confirm',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({searchId:id.toUpperCase(),seriesId})});
  assert.equal((await fetch(base+search)).status,401);
  assert.equal((await get('/search/tv')).status,400);
  const a=searchResult.parse(await (await get(search)).json());assert.equal(a.totalResults,2);assert.equal(a.cache,'refreshed');
  assert.equal((await (await get(search)).json()).cache,'hit');assert.equal((await get(search+'&first_air_date_year=2025')).status,409);
  for (const cache of ['refreshed','hit']) {
    const response=await get(search+'&images=1');assert.equal(response.status,200);
    const data=searchResultWithImages.parse(await response.json());
    assert.equal(data.cache,cache);assert.equal(data.results[0].posterPath,'/fixture-poster.jpg');
  }
  assert.deepEqual(await (await get(search+'&images=1&images=1')).json(),{...a,cache:'hit'});
  assert.equal((await pick('910002')).status,409);
  const second=searchResultWithImages.parse(await (await get(search+'&page=2&images=1')).json());
  assert.equal(second.results[0].posterPath,null);
  for(let i=0;i<2;i++)assert.equal((await pick('910002')).status,200);assert.equal((await pick('910001')).status,409);
  const noImages=seriesDetail.parse(await (await get('/tv/910002')).json());
  assert.equal(noImages.seasons[0].seasonNumber,0);
  assert.deepEqual([noImages.posterPath,noImages.backdropPath,...noImages.seasons.map(s=>s.posterPath)],[null,null,null,null]);
  const images=seriesDetail.parse(await (await get('/tv/910001')).json());
  assert.deepEqual([images.posterPath,images.backdropPath,...images.seasons.map(s=>s.posterPath)],['/fixture-poster.jpg','/fixture-backdrop.jpg',null,'/fixture-season.jpg']);
  for(const cache of ['refreshed','hit']){
    const enriched=seriesDetailWithCredits.parse(await (await get('/tv/910001?credits=1')).json());
    assert.equal(enriched.cache,cache);assert.equal(enriched.credits.cast[0].profilePath,'/fixture-profile.jpg');
    assert.equal(enriched.credits.crew[0].profilePath,null);
  }
  assert.deepEqual(await (await get('/tv/910001?credits=1&credits=1')).json(),{...images,cache:'hit'});
  assert.deepEqual(seriesDetailWithCredits.parse(await (await get('/tv/910002?credits=1')).json()).credits,{cast:[],crew:[]});
  assert.equal((await get('/tv/910002/season/1/episode/0')).status,400);
  for(const [episode,stillPath] of [['/tv/910001/season/1/episode/5','/fixture-still.jpg'],['/tv/910002/season/1/episode/5',null]] as const){
    for(const cache of ['refreshed','hit']){
      const detail=episodeDetail.parse(await (await get(episode)).json());
      assert.equal(detail.cache,cache);
      assert.equal(detail.stillPath,stillPath);
    }
  }
  assert.equal((await get('/tv/910002/season/0/episode/1')).status,200);assert.equal((await get('/tv/910002/season/1/episode/7')).status,404);
});
