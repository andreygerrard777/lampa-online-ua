import worker from './worker.mjs';

const assets='https://andreygerrard777.github.io/lampa-online-ua';
const production='https://lampa-online-ua.andreygerrard777.workers.dev';

export function preview(index,script) {
  return {
    async fetch(request,env={}) {
      const {origin,pathname}=new URL(request.url);
      if(pathname==='/health' && request.method==='GET') {
        const health=await worker.fetch(request,{OMSS_BASE:env.OMSS_BASE,KLON_INDEX:index});
        return Response.json({...await health.json(),preview:'klontv'},{headers:health.headers});
      }
      if(pathname==='/online.js' && request.method==='GET') {
        if(origin===production) return new Response('Preview only',{status:404});
        const file=script.replace("var API = '';",()=> 'var API = '+JSON.stringify(origin)+';')
          .replace("var PAGES = '';",()=> 'var PAGES = '+JSON.stringify(assets)+';');
        return new Response(file,{headers:{
          'Content-Type':'application/javascript; charset=utf-8',
          'Cache-Control':'no-store','Access-Control-Allow-Origin':'*',
          'X-Content-Type-Options':'nosniff'
        }});
      }
      return worker.fetch(request,{OMSS_BASE:env.OMSS_BASE,KLON_INDEX:index});
    }
  };
}
