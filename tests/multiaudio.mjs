import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createNodeApp} from '../server/node-server.mjs';
import {multiFrame} from '../server/providers/uakino.mjs';
import {multiAudio,selectedMedia,splitMaster} from '../server/providers/multiaudio.mjs';

const origin='https://media.interkh.com';
const media={type:'tv',season:1,episode:2};
const info={episode:'2',hls:origin+'/master.m3u8',audio:{names:['Eng','Студія (укр)','Укр. Дубльований']}};
const page=(blocked=false)=>'seasons: '+JSON.stringify([{season:1,blocked,episodes:[info]}])+',';
const iframe='<iframe src="https://api.ortified.ws/embed/imdb/1234567/?oneSound=%D1%83%D0%BA%D1%80">';
const master=['#EXTM3U',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="eng0",LANGUAGE="en",URI="en.m3u8"',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="ukr1",LANGUAGE="uk",URI="uk1.m3u8"',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="ukr2",LANGUAGE="uk",URI="uk2.m3u8"',
  '#EXT-X-STREAM-INF:BANDWIDTH=99999,RESOLUTION=1280x648,AUDIO="a"','hi.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=22222,RESOLUTION=640x324,AUDIO="a"','lo.m3u8'].join('\n');
const child='#EXTM3U\n#EXTINF:5,\nseg.ts\n';
test('Player restricts hosts, Ukrainian request, season, episode and access flags',()=>{
  assert.equal(multiFrame(iframe),'https://api.ortified.ws/embed/imdb/1234567?oneSound=%D1%83%D0%BA%D1%80');
  assert.equal(multiFrame(iframe.replace('.ws/','.ws.example/')),undefined);
  assert.equal(multiFrame(iframe.replace('oneSound','other')),undefined);
  assert.deepEqual(selectedMedia(page(),media),info);
  assert.equal(selectedMedia(page(true),media),undefined);
  assert.equal(selectedMedia(page(),{...media,episode:1}),undefined);
  assert.equal(selectedMedia(page(),{...media,season:3}),undefined);
  assert.equal(selectedMedia(page(),{type:'movie'}),undefined);
});
test('HLS maps Ukrainian tracks only and preserves real resolution',async()=>{
  const saved=[];
  const rows=await multiAudio(page(),media,async u=>u===info.hls?master:child,t=>saved.push(t));
  assert.deepEqual(rows.map(r=>r.quality),['648p','324p','Авто','648p','324p','Авто']);
  assert.equal(rows[0].audio,'Студія (укр)');
  assert.match(saved[0],/uk1\.m3u8/);
  assert.doesNotMatch(saved[0],/uk2|en\.m3u8|lo\.m3u8/);
  assert.match(saved[3],/uk2\.m3u8/);
  assert.equal(saved[2].match(/#EXT-X-STREAM-INF/g).length,2);
});
test('Foreign targets, blocked or broken renditions cannot become playback choices',async()=>{
  assert.deepEqual(splitMaster(master.replaceAll('LANGUAGE="uk"','LANGUAGE="en"'),info),[]);
  assert.deepEqual(splitMaster(master.replaceAll('URI="uk','URI="https://media.interkh.com.other/uk'),info),[]);
  const items=await multiAudio(page(),media,async u=>u===info.hls?master:child+'#EXT-X-KEY:METHOD=SAMPLE-AES',()=>assert.fail());
  assert.deepEqual(items,[]);
});
test('Node v2 serves only saved playlists, with GET, HEAD and CORS and no client URL relay',async t=>{
  const server=createNodeApp({client:'',catalogs:{}},'https://test.example');
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const addr='http://127.0.0.1:'+server.address().port;
  const real=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async u=>{
    if(u.startsWith('https://uakino.com.ua/index.php'))return new Response('<a href="/1-test.html"><div class="ua-card-name">Назва (2010)</div></a>');
    if(u==='https://uakino.com.ua/1-test.html')return new Response('<h1 class="ua-full-title">Назва (2010) 1 сезон</h1>'+iframe);
    if(u.startsWith('https://api.ortified.ws/'))return new Response(page());
    if(u.startsWith(origin+'/'))return new Response(u===info.hls?master:child);
    return new Response('',{status:403});
  });
  const r=await real(addr+'/v2/tv/1/seasons/1/episodes/2',{method:'POST',body:JSON.stringify({title:'Назва',year:2010})});
  const d=await r.json();
  assert.equal(d.sources.length,6);
  const path=new URL(d.sources[0].url).pathname;
  const reply=await real(addr+path);
  assert.equal(reply.headers.get('access-control-allow-origin'),'*');
  assert.match(reply.headers.get('content-type'),/mpegurl/);
  assert.match(await reply.text(),/LANGUAGE="uk"/);
  assert.equal((await real(addr+path,{method:'HEAD'})).status,200);
  assert.equal((await real(addr+'/v2/hls/missing.m3u8?url=bad')).status,404);
  assert.equal((await real(addr+path,{method:'POST'})).status,404);
});
