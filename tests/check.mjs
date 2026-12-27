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
        find(k){return k==='.view--online-ua-v01'?{length:box.inserted}:this;},
        on(k,f){box.start=f;},append(){box.inserted++;}};
    const memory={};
    const Lampa={
        Storage:{get:k=>memory[k],set:(k,v)=>memory[k]=v},
        Listener:{follow:(event,fn)=>box.event=fn},
        Controller:{toggle(){}}, Select:{show:m=>box.menu=m,close:()=>box.menu=null},
        Player:{listener:{follow:(k,f)=>box[k+"Event"]=f},play:x=>box.video=x,playlist:x=>box.list=x}
    };
    class XHR {
        open(method,url){box.url=url;box.xhr=this;}
        send(){} abort(){box.aborted=true;}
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
