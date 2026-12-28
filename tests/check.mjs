import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import worker from '../server/worker.mjs';

const request=(path,env={},method='GET')=>worker.fetch(new Request('https://worker.example'+path,{method}),env);
test('health, CORS and exact paths',async()=>{
    const h=await request('/health');
    assert.equal(h.headers.get('access-control-allow-origin'),'*');
    assert.equal((await h.json()).omss,false);
    assert.equal((await request('/health',{},'OPTIONS')).status,204);
    assert.equal((await request('/health',{},'POST')).status,405);
    for (const p of ['/v1/movies/0','/v1/movies/3?host=https://example.org','/v1/tv/23/seasons/1/episodes/0','/x']) {
        assert.equal((await request(p)).status,404);
    }
    assert.deepEqual((await (await request('/v1/movies/42')).json()).sources,[]);
});
test('archive data preserved if a provider fails',async t=>{
    t.mock.method(globalThis,'fetch',async url=>{
        if(!url.includes('tmdb5698')) throw Error();
        return Response.json({metadata:{identifier:url.split('/').pop()},files:[
            {name:'The Great Train Robbery (1903).mp4',height:'1080'}, {name:'unexpected.mp4'}]});
    });
    const data=await (await request('/v1/movies/5698')).json();
    assert.equal(data.partial,true);
    assert.equal(data.sources.length,1);
    assert.match(data.sources[0].url,/^https:\/\/archive.org\/download\//);
});
test('OMSS public episode mapping, validation and deduplication', async t=>{
    const path='/v1/tv/14/seasons/2/episodes/9';
    t.mock.method(globalThis,'fetch',async url=>{
        assert.equal(url,'https://media.example'+path);
        return Response.json({providers:[{name:'Test',sources:[
            {url:'/a.mp4'},{url:'https://media.example/a.mp4',studio:{name:'UA'},quality:'720p'},
            {url:'http://example.org/plain'},{url:'javascript:bad()'},{url:'/b.mp4',headers:{X:'x'}}
        ]}]});
    });
    const data=await (await request(path,{OMSS_BASE:'https://media.example/'})).json();
    assert.deepEqual(data.sources,[{provider:'Test',audio:'UA',quality:'720p',url:'https://media.example/a.mp4'}]);
});
function app(movie, withWorker=false) {
    const box={inserted:0,video:null};
    const root={length:1,eq(){return this;},closest(){return this;},
        find(k){return k==='.view--node-ua-test'?{length:box.inserted}:this;},
        on(k,f){box.start=f;},append(){box.inserted++;}};
    const memory={};
    const Lampa={
        Storage:{get:k=>memory[k],set:(k,v)=>memory[k]=v},
        Listener:{follow:(event,fn)=>box.event=fn},
        Controller:{toggle(){}}, Select:{show:m=>box.menu=m,close:()=>box.menu=null},
        Player:{listener:{follow:(k,f)=>box[k+"Event"]=f},play:x=>box.video=x,playlist:x=>box.list=x}
    };
    class XHR {
        open(method,url){box.method=method;box.url=url;box.xhr=this;}
        send(body){box.body=body;} abort(){box.aborted=true;}
    }
    const js=readFileSync(new URL('../docs/online.js',import.meta.url),'utf8');
    const configured=js.replace(/var API = '[^']*';/,withWorker ? "var API = 'https://api.example';" : "var API = '';");
    runInNewContext(configured,
        {window:{Lampa,$:()=>root},document:{currentScript:{src:'https://test.example/p/online.js?v=1'}},XMLHttpRequest:XHR});
    for(let i=0;i<2;i++)box.event({type:'complite',object:{activity:{render:()=>root}},data:{movie}});
    assert.equal(box.inserted,1);
    box.start();
    box.press=i=>box.menu.onSelect(box.menu.items[i]);
    return box;
}
test('offline menu and manual quality',()=>{
    const a=app({id:5698,title:'Movie'});
    a.press(0);a.press(1);
    assert.match(a.video.url,/201307/);
    assert.equal(a.video.quality,undefined);
    a.start();a.press(1);a.press(2);assert.ok(a.video.quality['1080p']);
    a.start();a.press(2);assert.equal(a.video.url,'https://test.example/p/check.mp4');
});
test('ordinary film does not play demo by mistake',()=>{
    const a=app({id:24,title:'Unrelated'});
    a.press(0);assert.equal(a.video,null);assert.match(a.menu.title,/не знайдено/);
    a.menu.onBack();assert.equal(a.menu.items.length,4);
});
test('episode URL, cancellation, source and voice selection',()=>{
    const a=app({id:14,name:'Test',seasons:[{season_number:2,episode_count:9}]},true);
    a.press(0);a.press(0);a.press(8);assert.equal(a.url,'https://api.example/v1/tv/14/seasons/2/episodes/9');
    a.menu.onBack();assert.ok(a.aborted);a.press(8);
    a.xhr.status=200;a.xhr.responseText=JSON.stringify({sources:[
        {provider:'One',audio:'UA',url:'https://stream.example/a'},
        {provider:'Two',audio:'UA',url:'https://stream.example/b'},
        {provider:'Two',audio:'EN',url:'https://stream.example/c'}
    ]});a.xhr.onload();
    a.press(1);a.press(0);a.press(0);
    assert.equal(a.video.url,'https://stream.example/b');assert.match(a.video.title,/S2E9/);
});
test('server timeout falls back to direct archive',()=>{
    const a=app({id:5698,title:'Movie'},true);
    a.press(0);a.xhr.ontimeout();assert.match(a.menu.items[0].subtitle,/Резерв/);
    a.press(0);assert.match(a.video.url,/archive\.org/);
});
test('a partial API result and the local fallback are distinguished per quality',()=>{
    const a=app({id:123,title:'Movie'},true);
    a.press(1);
    assert.equal(a.url,'https://api.example/v1/movies/5698');
    a.xhr.status=200;
    a.xhr.responseText=JSON.stringify({partial:true,sources:[{
        provider:'Internet Archive',audio:'Архівна копія',quality:'1080p',
        url:'https://archive.org/download/the-great-train-robbery-1903-tmdb5698/The%20Great%20Train%20Robbery%20(1903).mp4'
    }]});
    a.xhr.onload();
    assert.equal(a.menu.items.length,3);
    assert.match(a.menu.items[0].subtitle,/· API$/);
    assert.match(a.menu.items[1].subtitle,/· Резерв$/);
});
import {collect,target} from '../server/providers/registry.mjs';
import {playable,qualityOf} from '../server/core/media.mjs';

test('provider jobs run independently and preserve successes', async()=>{
    const mock=jobs=>({enabled:()=>true,jobs:()=>jobs});
    const result=await collect(target('/v1/movies/1'),{},[
        mock([()=>{throw Error('provider');}]),mock([()=>[{url:'https://media.example/video.m3u8'}]])
    ]);
    assert.equal(result.partial,true);assert.equal(result.sources.length,1);
    assert.equal(target('/v1/tv/12/seasons/2/episodes/8').key,'tv:12:2:8');
    assert.equal(qualityOf('unknown'),'Авто');assert.equal(qualityOf('1920x1080'),'1080p');
});
test('subtitle normalization, no unsafe URLs',()=>{
    const r=playable({url:'/main.m3u8',subtitles:[{url:'javascript:bad'},{url:'/ua.vtt',language:'uk'}]},{},{},'https://media.example');
    assert.deepEqual(r.subtitles,[{label:'uk',lang:'uk',url:'https://media.example/ua.vtt'}]);
});
test('HLS demo, two voices, subtitles, preference and test queue',()=>{
    const a=app({id:14,title:'Film'},true);
    a.press(3);assert.equal(a.menu.items.length,2);
    a.press(1);assert.equal(a.menu.items.length,5);a.press(2);
    assert.equal(a.video.url,'https://test.example/p/hls/b720.m3u8');
    assert.match(a.video.subtitles[0].url,/b\.vtt$/);
    assert.equal(a.list.length,2);assert.match(a.list[1].url,/check\.mp4$/);
    a.start();a.press(3);assert.equal(a.menu.items[1].selected,true);a.press(1);
    assert.equal(a.menu.items[2].selected,true);
    a.press(4);assert.deepEqual(Object.keys(a.video.quality),['1080p','720p','480p']);
    a.start();a.press(3);a.press(0);a.press(0);assert.match(a.video.url,/a\.m3u8$/);
    assert.equal(a.xhr,undefined);
});
function reply(a,sources) {
    a.xhr.status=200;a.xhr.responseText=JSON.stringify({sources});a.xhr.onload();
}
test('prefetch one matching episode, stop at another voice',()=>{
    const a=app({id:17,name:'TV',seasons:[{season_number:1,episode_count:4}]},true);
    const row={provider:'A',audio:'UA',quality:'720p',url:'https://stream.example/1.m3u8',subtitles:[{url:'https://stream.example/c.vtt'}]};
    a.press(0);a.press(0);a.press(0);reply(a,[row]);a.press(0);
    assert.match(a.url,/episodes\/2$/);assert.equal(a.video.subtitles.length,1);
    reply(a,[{...row,url:'https://stream.example/2.m3u8'}]);assert.equal(a.list.length,2);
    a.startEvent(a.list[1]);assert.match(a.url,/episodes\/3$/);
    reply(a,[{...row,url:'https://stream.example/3.m3u8',audio:'EN'}]);
    assert.equal(a.list.length,2);
});
test('HLS static assets and master playlists contain only local files',()=>{
    for (const name of ['a','b']) {
        const root=new URL('../docs/hls/',import.meta.url);
        const read=f=>readFileSync(new URL(f,root),'utf8');
        const master=read(name+'.m3u8');
        assert.ok(read(name+'.vtt').startsWith('WEBVTT'));
        for(const height of [480,720,1080]) {
            const child=name+height+'.m3u8';
            assert.ok(master.includes(child));
            const parts=read(child).split('\n').filter(s=>s.endsWith('.ts'));
            assert.equal(parts.length,3);
            for (const part of parts) {
                assert.ok(/^[ab]\d+-\d\.ts$/.test(part));
                const buf=readFileSync(new URL(part,root));
                assert.equal(buf[0],0x47);assert.equal(buf.length%188,0);
            }
        }
    }
});

import {candidates,playerFromCard,audioTracks,variants} from '../server/providers/klon.mjs';
const index='filmy/1-duna.html\nfilmy/2-duna.html\nserialy/3-duna.html\nfilmy/4-duna-chastyna-druha.html';
const card={title:'Дюна',year:2021,original:'Dune'};
const frame=(year,num=1)=>'<h1>Дюна ('+year+')</h1><script type="application/ld+json">'+
    JSON.stringify({'@type':'Movie',name:'Дюна',alternativeHeadline:'Dune'})+
    '</script><iframe data-src="https://ashdi.vip/vod/'+num+'?multivoice"></iframe>';
const movie={...target('/v1/movies/438631'),card};
const post=(body,path=movie.path)=>worker.fetch(new Request('https://worker.example'+path,
    {method:'POST',body:JSON.stringify(body)}),{KLON_INDEX:index});
test('KlonTV narrows the sitemap by title and type, then checks the release year',()=>{
    assert.deepEqual(candidates(index,movie),['filmy/1-duna.html','filmy/2-duna.html']);
    assert.deepEqual(candidates(index,{...movie,type:'tv'}),['serialy/3-duna.html']);
    assert.deepEqual(candidates('filmy/1-kabinet-doktora-kaligari.html',
        {...movie,card:{title:'Кабінет доктора Каліґарі'}}),['filmy/1-kabinet-doktora-kaligari.html']);
    assert.equal(playerFromCard(frame(1984),movie),undefined);
    assert.equal(playerFromCard(frame(2021),movie),'https://ashdi.vip/vod/1?multivoice');
    assert.equal(playerFromCard(frame(2021).replace('ashdi.vip','other.example'),movie),undefined);
});
test('KlonTV series require matching title, original and known last year when years differ',()=>{
    const series=frame(2017).replace('Movie','TVSeries').replace('/vod/','/serial/');
    const tv={type:'tv',card:{...card,year:2010,last:2017}};
    assert.ok(playerFromCard(series,tv));
    assert.equal(playerFromCard(series,{...tv,card:{...tv.card,last:2015}}),undefined);
    assert.equal(playerFromCard(series,{...tv,card:{...tv.card,original:'Other'}}),undefined);
});
test('KlonTV film HLS includes measured heights and automatic mode',async t=>{
    t.mock.method(globalThis,'fetch',async url=>{
        if(url.endsWith('/1-duna.html')) return new Response(frame(1984));
        if(url.endsWith('/2-duna.html')) return new Response(frame(2021,2));
        if(url==='https://ashdi.vip/vod/2?multivoice') return new Response("file:'https://ashdi.vip/test/master.m3u8'");
        assert.equal(url,'https://ashdi.vip/test/master.m3u8');
        return new Response('#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1280x720,BANDWIDTH=1234\n720.m3u8\n');
    });
    const r=await post(card);
    assert.equal(r.status,200);
    const rows=(await r.json()).sources;
    assert.deepEqual(rows.map(s=>s.quality),['720p','Авто']);
    assert.equal(rows[0].url,'https://ashdi.vip/test/720.m3u8');
    assert.equal(rows[0].provider,'KlonTV');
});
test('KlonTV rejects redirected or external targets and ambiguous matches',async t=>{
    const mock=t.mock.method(globalThis,'fetch',async url=>new Response(frame(2021,url.includes('1-duna')?1:2)));
    assert.deepEqual((await (await post(card)).json()).sources,[]);
    assert.equal(mock.mock.callCount(),2);
    assert.deepEqual(audioTracks("file:'https://ashdi.vip.example/other.m3u8'",movie),[]);
    assert.deepEqual(variants('#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080\n//bad.example/file.m3u8',
        {audio:'UA',url:'https://ashdi.vip/test.m3u8'}).map(x=>x.quality),['Авто']);
});
test('KlonTV maps only the selected episode and distinct voices',()=>{
    const dubs=['Студія А','Студія Б'].map((title,i)=>({title,folder:[{title:'Сезон 02',folder:[
        {title:'Серія 01',file:'https://ashdi.vip/'+i+'.m3u8'},
        {title:'Серія 10',file:'https://ashdi.vip/10.m3u8'}]}]}));
    const html="file:'"+JSON.stringify(dubs)+"'";
    const media=target('/v1/tv/1/seasons/2/episodes/1');
    assert.deepEqual(audioTracks(html,media).map(x=>x.audio),['Студія А','Студія Б']);
    assert.deepEqual(audioTracks(html,{...media,episode:2}),[]);
    assert.deepEqual(audioTracks(html,{...media,season:1}),[]);
});
test('KlonTV errors distinguish player refusal from empty search and invalid card',async t=>{
    t.mock.method(globalThis,'fetch',async url=>url.startsWith('https://ashdi.vip/')?
        new Response('Forbidden',{status:403}):new Response(frame(2021)));
    const result=await post(card);
    assert.equal(result.status,502);
    assert.equal((await result.json()).error,'klon_player_denied');
    assert.equal((await post({title:'X'})).status,400);
    assert.equal((await post({...card,title:'X'.repeat(2100)})).status,413);
    const unknown=await post({...card,title:'Інша назва'});
    assert.equal(unknown.status,200);
    assert.deepEqual((await unknown.json()).sources,[]);
});
test('Lampa sends only card metadata to the Worker on explicit lookup and reuses it for next episode',()=>{
    const a=app({id:1,name:'Шерлок',first_air_date:'2010-07-25',last_air_date:'2017-01-15',
        original_name:'Sherlock',number_of_seasons:4,seasons:[{season_number:2,episode_count:3}],private:'omit'},true);
    assert.equal(a.xhr,undefined);
    a.press(0);a.press(0);a.press(0);
    assert.equal(a.method,'POST');
    const body=a.body;
    assert.deepEqual(JSON.parse(body),{title:'Шерлок',year:2010,original:'Sherlock',last:2017,seasons:4});
    reply(a,[{provider:'KlonTV',audio:'UA',quality:'720p',url:'https://ashdi.vip/test.m3u8'}]);
    a.press(0);
    assert.match(a.url,/episodes\/2$/);
    assert.equal(a.body,body);
    a.start();a.press(1);assert.equal(a.method,'GET');assert.equal(a.body,null);
});
test('Lampa displays a player access error separately',()=>{
    const a=app({id:1,title:'Дюна',release_date:'2021-01-01'},true);
    a.press(0);assert.equal(a.method,'POST');
    a.xhr.status=502;a.xhr.responseText='{"error":"klon_player_denied"}';a.xhr.onload();
    assert.match(a.menu.items[0].subtitle,/плеєр.*403/);
    assert.equal(a.video,null);
});

import {preview} from '../server/preview.mjs';
test('preview script uses its own API and does not replace the stable button',async()=>{
    const code=readFileSync(new URL('../docs/online.js',import.meta.url),'utf8');
    const instance=preview(index,code);
    const origin='https://preview.example';
    const response=await instance.fetch(new Request(origin+'/online.js'));
    const js=await response.text();
    assert.equal(response.status,200);
    assert.equal(response.headers.get('access-control-allow-origin'),'*');
    assert.ok(js.includes('var API = "'+origin+'";'));
    assert.ok(js.includes('var PAGES = "https://andreygerrard777.github.io/lampa-online-ua";'));
    assert.ok(js.includes('Онлайн UA тест'));
    assert.doesNotMatch(js,/onlineUaV01|view--online-ua-v01|onlineua_pref_|lampa-online-ua\.andreygerrard777\.workers\.dev/);
    const health=await instance.fetch(new Request(origin+'/health'));
    const status=await health.json();
    assert.equal(status.klon,true);
    assert.equal(status.preview,'klontv');
});
