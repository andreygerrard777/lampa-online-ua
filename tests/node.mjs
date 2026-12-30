import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createNodeApp,configuration} from '../server/node-server.mjs';
import {collectStreams} from '../server/core/nuvio.mjs';
import {collect,target} from '../server/providers/registry.mjs';
import {uaCard,kinoCard} from '../server/providers/catalogs.mjs';
import {audioTracks} from '../server/providers/klon.mjs';

const film={...target('/v1/movies/19'),card:{title:'Метрополіс',original:'Metropolis',year:1927}};
const index={kinotron:'1-metropolis.html',uaflix:'films/metropolis/'};
const kino='<meta property="og:title" content="Метрополіс"><div class="foriginal">Metropolis</div><span>Рік:</span> 1927<iframe data-src="https://ashdi.vip/vod/25">';
const ua='<h1>Метрополіс дивитись онлайн</h1><span itemprop="alternativeHeadline">Metropolis</span><span class="year">1927</span><iframe src="https://ashdi.vip/vod/25">';
const player="file:'https://ashdi.vip/media/master.m3u8',subtitle:\"[Українська]https://ashdi.vip/a.vtt\"";
const master='#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1280x720,BANDWIDTH=1\n720.m3u8';
const segment='#EXTM3U\n#EXTINF:6.00,\nsegment.ts';
test('Nuvio bridge maps episode and rejects credentials, required headers and DRM',async()=>{
  const media=target('/v1/tv/44/seasons/2/episodes/8');
  const source={name:'Джерело',async getStreams(...args){
    assert.deepEqual(args,[44,'tv',2,8]);
    const url='https://cdn.example/a.m3u8';
    return [{title:'Джерело Студія',quality:'HD',url},{url,headers:{Referer:'x'}},{url,drm:true},{url,cookies:'x'},{url:'javascript:alert(1)'}];
  }};
  assert.deepEqual(await collectStreams(source,media),[{audio:'Студія',provider:'Джерело',quality:'720p',url:'https://cdn.example/a.m3u8'}]);
});
test('KinoTron and UAFlix verify year, kind, and original name',()=>{
  for(const [parse,html] of [[kinoCard,kino],[uaCard,ua]]){
    assert.equal(parse(html,film),'https://ashdi.vip/vod/25');
    assert.equal(parse(html,{...film,type:'tv'}),undefined);
    assert.equal(parse(html.replace('1927','2001'),film),undefined);
    assert.equal(parse(html.replace('Metropolis','Something Else'),film),undefined);
    assert.equal(parse(html.replace('ashdi.vip','ashdi.vip.invalid'),film),undefined);
  }
  assert.equal(audioTracks(player,film)[0].subtitles[0].lang,'uk');
});
function mockPages(t,replace={}) {
  const hits=[];
  const pages={'https://kinotron.tv/1-metropolis.html':kino,'https://uafix.net/films/metropolis/':ua,
    'https://ashdi.vip/vod/25':player,'https://ashdi.vip/media/master.m3u8':master,
    'https://ashdi.vip/media/720.m3u8':segment,...replace};
  t.mock.method(globalThis,'fetch',async url=>{
    hits.push(url);
    if(!(url in pages)) throw Error('unexpected request');
    return new Response(pages[url]);
  });
  return hits;
}
test('a common player is requested once and duplicate sources remain attributed',async t=>{
  const hits=mockPages(t);
  const data=await collect(film,configuration(index));
  assert.equal(data.sources.length,2);
  assert.deepEqual(data.sources[0].alsoFrom,['UAFlix']);
  assert.equal(hits.filter(x=>x.includes('/vod/')).length,1);
});
test('HTML error inside HTTP 200 is isolated to the failed provider',async t=>{
  mockPages(t,{'https://kinotron.tv/1-metropolis.html':'<title>404 Not Found</title>'});
  const data=await collect(film,configuration(index));
  assert.ok(data.partial);
  assert.equal(data.sources[0].provider,'UAFlix');
});
test('a media playlist with no segments never reaches the menu',async t=>{
  mockPages(t,{'https://ashdi.vip/media/720.m3u8':'#EXTM3U\n'});
  assert.equal((await collect(film,configuration(index))).sources.length,0);
});
test('Node serves isolated plugin, handles CORS and ignores host injection',async t=>{
  const client=readFileSync(new URL('../docs/online.js',import.meta.url),'utf8');
  const server=createNodeApp({catalogs:index,client},'https://node.example');
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const get=(path,init)=>fetch('http://127.0.0.1:'+server.address().port+path,init);
  const health=await (await get('/health')).json();
  assert.equal(health.cards.kinotron,1);
  const r=await get('/online.js',{headers:{'X-Forwarded-Host':'evil.example'}});
  assert.equal(r.headers.get('access-control-allow-origin'),'*');
  const script=await r.text();
  assert.ok(script.includes('var API = "https://node.example";'));
  for(const query of ['?time=1798663073619','?_=123','?v=1&cache=off']) {
    const js=await get('/online.js'+query);
    assert.equal(js.status,200);
    assert.match(js.headers.get('content-type'),/^application\/javascript/);
    assert.equal(await js.text(),script);
  }
  assert.equal((await get('/online.js?x=1',{method:'HEAD'})).status,200);
  assert.equal((await get('/online.js?x=1',{method:'POST'})).status,404);
  assert.equal((await get('/online.js.other?x=1')).status,404);
  assert.doesNotMatch(script,/evil\.example|workers\.dev/);
  assert.equal((await get('/v1/movies/19',{method:'OPTIONS'})).status,204);
  assert.equal((await get('/v1/movies/19',{method:'POST',body:'x'.repeat(2049)})).status,413);
  assert.equal((await get('/v1/movies/19?url=bad')).status,404);
});
