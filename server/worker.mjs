import {available,collect,target} from './providers/registry.mjs';
const headers={
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Methods':'GET, OPTIONS',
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
    if(request.method!=='GET') return answer({error:'method'},405);
    if(pathname==='/health') return answer({version:'0.2.0',...available(env)});
    const media=target(pathname);
    if(search || !media) return answer({error:'route'},404);
    const cacheable=media.key==='movie:5698' && !env.OMSS_BASE;
    if(cacheable && lastArchive?.expires>Date.now()) return answer(lastArchive.data);
    const data=await collect(media,env);
    if(cacheable && data.sources.length && !data.partial) lastArchive={data,expires:Date.now()+60000};
    return answer(data,data.error?502:200);
  }
};
