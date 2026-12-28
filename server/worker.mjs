import {available,collect,target} from './providers/registry.mjs';
const headers={
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':'Accept, Content-Type',
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff'
};
function answer(body,status=200) {
  return Response.json(body,{status,headers});
}
// Tiny per-isolate cache only for the public archive. OMSS URLs may be temporary.
let lastArchive;
export default {
  async fetch(request,env={}) {
    const {pathname,search}=new URL(request.url);
    if(request.method==='OPTIONS') return new Response(null,{status:204,headers});
    if(request.method!=='GET' && (request.method!=='POST' || !target(pathname))) return answer({error:'method'},405);
    if(pathname==='/health') return answer({version:'0.3.0',...available(env)});
    const media=target(pathname);
    if(search || !media) return answer({error:'route'},404);
    if(request.method==='POST') {
      if(Number(request.headers.get('content-length'))>2048) return answer({error:'size'},413);
      try {
        const reader=request.body.getReader();
        const decoder=new TextDecoder();
        let raw='',size=0;
        while(true) {
          const {value,done}=await reader.read();
          if(done) break;
          size+=value.length;
          if(size>2048) {await reader.cancel();return answer({error:'size'},413);}
          raw+=decoder.decode(value,{stream:true});
        }
        const {title,year,original='',last=0,seasons=0}=JSON.parse(raw+decoder.decode());
        if(typeof title!=='string'||!title.trim()||title.length>160||
          typeof original!=='string'||original.length>160||!Number.isInteger(year)||year<1870||year>2100||
          !Number.isInteger(last)||last<0||last>2100||!Number.isInteger(seasons)||seasons<0||seasons>999)
          return answer({error:'card'},400);
        media.card={title,year,original,last,seasons};
      } catch {return answer({error:'card'},400);}
    }
    const cacheable=!media.card && media.key==='movie:5698' && !env.OMSS_BASE;
    if(cacheable && lastArchive?.expires>Date.now()) return answer(lastArchive.data);
    const data=await collect(media,env);
    if(cacheable && data.sources.length && !data.partial) lastArchive={data,expires:Date.now()+60000};
    return answer(data,data.error?502:200);
  }
};
