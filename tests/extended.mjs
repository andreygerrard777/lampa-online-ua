import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {comResults,bestList,bestResults,comSearch} from '../server/providers/uakino.mjs';
import {rezkaRows,rezkaResults} from '../server/providers/rezka.mjs';
import {audioTracks,siteJobs,read} from '../server/providers/klon.mjs';
import {uaEpisode,episodeFrames} from '../server/providers/search.mjs';
import {target,collect} from '../server/providers/registry.mjs';

const tv={...target('/v1/tv/17/seasons/2/episodes/1'),card:{title:'Назва',original:'Example',year:2010,last:2017}};
const list='<a href="/17-show.html" class="ua-card-link"><div class="ua-card-name">Назва (2010)</div><div class="ua-card-origin">Example</div></a>';
const card='<h1 class="ua-full-title">Назва (2010) 2 сезон</h1><div class="ua-full-sub">Example</div><iframe src="https://hdvbua.pro/embed/13/abcd"></iframe>';
const master='https://s12.hdvbua.pro/example/main.m3u8';
const data=[{title:'2 сезон',folder:['Студія','Інша'].map((title,i)=>({title,folder:[{title:'1 серія',file:master.replace('main',String(i))}]}))}];
const frame="file:'"+JSON.stringify(data)+"'";
test('UAKino.com.ua checks original, year, kind and host before player lookup',async()=>{
  assert.equal(comResults(list,tv).length,1);
  for(const bad of [list.replace('2010','2011'),list.replace('Example','Other'),list.replace('/17','https://other.example/17')]){
    assert.deepEqual(comResults(bad,tv),[]);
  }
  const rows=await comSearch(tv,async url=>{
    if(url.includes('/index.php?'))return list;
    if(url.endsWith('/17-show.html'))return card;
    if(url.includes('/embed/'))return frame;
    if(url.endsWith('/720.m3u8'))return '#EXTM3U\n#EXTINF:3,\ns.ts';
    return '#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1280x720\n720.m3u8';
  });
  assert.deepEqual(rows.map(r=>r.audio),['Студія','Студія','Інша','Інша']);
  assert.deepEqual(audioTracks(frame,{...tv,episode:2}),[]);
  assert.deepEqual(audioTracks(frame,{...tv,season:1}),[]);
  assert.deepEqual(audioTracks(frame.replaceAll('.pro/','.pro.example/'),tv),[]);
});
test('UAKino.best isolates season, episode, allowed player and voice',()=>{
  const h='<a class="movie-title" href="/series/11-name-2-sezon.html">Назва 2 сезон</a><a href="/find/year/2012/">';
  assert.equal(bestResults(h,tv).length,1);
  assert.equal(bestResults(h,{...tv,season:1}).length,0);
  const li='<li data-voice="Студія" data-file="//ashdi.vip/vod/17">1 серія</li>';
  assert.equal(bestList(li,tv)[0].voice,'Студія');
  assert.deepEqual(bestList(li.replace('1 серія','10 серія'),tv),[]);
  assert.deepEqual(bestList(li.replace('ashdi.vip','other.example'),tv),[]);
});
test('UAFlix confirms parent, episode title and canonical URL',async()=>{
  const base='https://uafix.net/serials/nazva/';
  const home='<h1><span>Назва</span></h1><span class="year">2010</span>';
  const h='<h1><span>Назва</span> 2 сезон 1 серія</h1><iframe src="https://zetvideo.net/vod/7">';
  assert.equal((await uaEpisode(base,home,tv,async p=>{assert.equal(p,base+'season-02-episode-01/');return h})).length,1);
  assert.equal(episodeFrames(h.replace('2 сезон ',''),{...tv,season:1}).length,1);
  assert.deepEqual(episodeFrames(h.replace('2 сезон ',''),tv),[]);
  assert.deepEqual(await uaEpisode(base,home,tv,async()=>'<link rel="canonical" href="/other">'+h),[]);
});
test('Rezka checks edition, voice and episode and discards unsupported formats',()=>{
  assert.equal(rezkaResults('<a href="https://rezka.ag/series/drama/17-example-2010.html">Name</a> <div>2010-2017</div>',tv).length,1);
  const page='initCDNSeriesEvents(17, 2, 2, 1, false,'+JSON.stringify({streams:'[720p]https://prx5-cogent.ukrtelcdn.net/example.m3u8'});
  const voice={n:2,name:'Студія'};
  assert.equal(rezkaRows(page,tv,'17',voice)[0].quality,'720p');
  assert.deepEqual(rezkaRows(page,{...tv,episode:10},'17',voice),[]);
  assert.deepEqual(rezkaRows(page,tv,'17',{...voice,n:3}),[]);
  assert.deepEqual(rezkaRows(page.replace('[720p]','unknown'),tv,'17',voice),[]);
  assert.deepEqual(rezkaRows(page.replace('.net/','.net.example/'),tv,'17',voice),[]);
});
test('KlonTV search works with no sitemap and stays disabled on v1 without an index',async t=>{
  assert.deepEqual(siteJobs(tv,{}),[]);
  t.mock.method(globalThis,'fetch',async u=>{
    if(u.includes('do=search'))return new Response('<a href="https://klonua.com/serialy/17-nazva.html">');
    if(u.endsWith('.html'))return new Response('<h1>Назва (2010)</h1><script type="application/ld+json">{"@type":"TVSeries","name":"Назва"}</script><iframe data-src="https://ashdi.vip/serial/17">');
    if(u.includes('/serial/')) return new Response(frame);
    return new Response('#EXTM3U\n#EXTINF:10,\npart.ts');
  });
  const jobs=siteJobs(tv,{EXTENDED:true});
  assert.equal((await jobs[0]())[0].provider,'KlonTV');
});
test('v2 keeps provider choices when two sites link to the same player',async()=>{
  const row={url:master,quality:'Авто'};
  const p={enabled:()=>true,jobs:()=>['A','B'].map(provider=>async()=>[{...row,provider}])};
  assert.equal((await collect(tv,{EXTENDED:true},[p])).sources.length,2);
  assert.equal((await collect(tv,{},[p])).sources.length,1);
});
test('CDN redirects never leave the allowed origin',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:302,headers:{location:'https://other.example/file.m3u8'}}));
  await assert.rejects(read('https://prx5-cogent.ukrtelcdn.net/example.m3u8'),/unsupported/);
  assert.equal(mock.mock.callCount(),1);
});
test('v2 reports sanitized outcomes and keeps blocked providers isolated',async t=>{
  t.mock.method(globalThis,'fetch',async u=>u.startsWith('https://uakino.best/')
    ?new Response('',{status:403}):new Response('No matches'));
  const d=await collect(tv,{EXTENDED:true,DIAGNOSTICS:{}});
  assert.equal(d.status.best,'denied');
  assert.equal(d.status.uakino,'empty');
  assert.deepEqual(d.checks.best,['search HTTP 403']);
  assert.deepEqual(d.checks.rezka,['search no-results']);
  assert.doesNotMatch(JSON.stringify(d.checks),/https|Example/);
});
test('new Lampa button coexists with 0.4.1 and uses only v2 on explicit search',()=>{
  let event,press,menu,path;
  const root={length:1,find:s=>s==='.view--ua05'?{length:0}:root,eq:()=>root,on:(k,f)=>press=f,append(){}};
  const Lampa={Listener:{follow:(k,f)=>event=f},Player:{},Select:{show:m=>menu=m}};
  class XHR {open(method,url){path=url;} send(){}}
  runInNewContext(readFileSync(new URL('../docs/ua05.js',import.meta.url),'utf8'),
    {window:{onlineUaNodeTest:true,Lampa,$:()=>root},document:{},XMLHttpRequest:XHR});
  event({type:'complite',object:{activity:{render:()=>root}},data:{movie:{id:19,title:'Назва',year:2010}}});
  press();assert.equal(path,undefined);assert.equal(menu.items.length,1);
  menu.onSelect(menu.items[0]);assert.match(path,/\/v2\/movies\/19$/);
});
