import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import worker from './worker.mjs';
import {makeIndex} from './providers/catalogs.mjs';

export function configuration(catalogs) {
  return {
    RUNTIME:'node',CHECK_MEDIA:true,
    KLON_INDEX:catalogs.klon,
    KINO_INDEX:catalogs.kinotron?makeIndex(catalogs.kinotron.split('\n')):null,
    UA_INDEX:catalogs.uaflix?makeIndex(catalogs.uaflix.split('\n')):null
  };
}
export function createNodeApp({client,catalogs},origin) {
  const url=new URL(origin);
  if(url.username||url.password||url.pathname!=='/'||url.search||url.hash||
    (url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) throw Error('Use a public HTTPS origin or HTTP loopback');
  const env=configuration(catalogs);
  const script=client.replace("var API = '';",()=> 'var API = '+JSON.stringify(url.origin)+';')
    .replace("var PAGES = '';",'var PAGES = "https://andreygerrard777.github.io/lampa-online-ua";');
  const counts=Object.fromEntries(Object.entries(catalogs).map(([name,paths])=>[name,paths.split('\n').length]));
  const inflight=new Map();
  // Shared only by the selected audio and video renditions. No media is proxied.
  const playlists=new Map();
  function savePlaylist(text){
    if(text.length>24000||!text.startsWith('#EXTM3U\n'))throw Error('invalid playlist');
    if(playlists.size>=1024)playlists.delete(playlists.keys().next().value);
    const path='/v2/hls/'+randomUUID()+'.m3u8';
    const expires=Date.now()+2*60*60*1000;
    playlists.set(path,{text,expires});
    return url.origin+path;
  }
  async function handle(method,path,body) {
    if(path==='/' && method==='GET') return new Response('Онлайн UA 0.5.1 · API v1 + v2\n'+url.origin+'/health\n',{headers:{'Content-Type':'text/plain; charset=utf-8'}});
    // Script loaders may append a cache key. Keep API paths strict.
    if(method==='GET' && (path==='/online.js'||path.startsWith('/online.js?'))) {
      return new Response(script,{headers:{'Content-Type':'application/javascript; charset=utf-8'}});
    }
    if(method==='GET' && path.startsWith('/v2/hls/')){
      const item=playlists.get(path.split('?')[0]);
      if(!item||item.expires<=Date.now())return new Response(null,{status:404});
      return new Response(item.text,{headers:{'Content-Type':'application/vnd.apple.mpegurl; charset=utf-8'}});
    }
    if(path==='/health' && method==='GET') return Response.json({version:'0.5.1',runtime:'node',cards:counts,archive:true,
      v2:['uakino.com.ua','uakino.best','rezka.ag','klonua.com','kinotron.tv','uafix.net'],klonSearch:true});
    const extended=path.startsWith('/v2/');
    if(extended)path='/v1/'+path.slice(4);
    if(!/^\/v1\/(?:movies\/\d+|tv\/\d+\/seasons\/\d+\/episodes\/\d+)$/.test(path)) return Response.json({error:'route'},{status:404});
    const request=new Request(url.origin+path,{method,body:method==='POST'?body:undefined});
    if(method==='OPTIONS') return worker.fetch(request,env);
    const key=JSON.stringify([extended,method,path,body?.toString('base64')]);
    if(!inflight.has(key)) {
      if(inflight.size>=12) return Response.json({error:'busy'},{status:503});
      const lookup=worker.fetch(request,extended?{...env,EXTENDED:true,DIAGNOSTICS:{},savePlaylist}:env).then(async res=>({status:res.status,body:await res.text()}))
        .finally(()=>inflight.delete(key));
      inflight.set(key,lookup);
    }
    const result=await inflight.get(key);
    return new Response(result.body,{status:result.status,headers:{'Content-Type':'application/json; charset=utf-8'}});
  }
  const server=createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Robots-Tag','noindex');
    try{
      if(!['GET','POST','OPTIONS','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
      if(req.url.length>160){res.writeHead(414).end();return;}
      let length=0,parts=[];
      for await(const b of req){
        length+=b.length;
        if(length>2048){res.writeHead(413).end();return;}
        parts.push(b);
      }
      const reply=await handle(req.method==='HEAD'?'GET':req.method,req.url,Buffer.concat(parts));
      res.writeHead(reply.status,Object.fromEntries(reply.headers));
      res.end(req.method==='HEAD'?undefined:await reply.text());
    }catch{
      if(!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  const sweep=setInterval(()=>{
    for(const [key,value] of playlists)if(value.expires<=Date.now())playlists.delete(key);
  },60000);
  sweep.unref();
  server.once('close',()=>clearInterval(sweep));
  return server;
}
export function start(bundle){
  const port=Number(process.env.PORT||8788);
  const external=process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
  if(process.env.RENDER && !external) throw Error('Configure PUBLIC_URL for the test service');
  const origin=external||'http://127.0.0.1:'+port;
  const app=createNodeApp(bundle,origin);
  app.listen(port,external?'0.0.0.0':'127.0.0.1',()=>console.log('Online UA 0.5.1',origin+'/health'));
  process.on('SIGTERM',()=>app.close());
}
