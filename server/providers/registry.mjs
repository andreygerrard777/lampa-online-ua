import {archive} from './archive.mjs';
import {omss} from './omss.mjs';
import {library} from './library.mjs';
import {klon,loader} from './klon.mjs';
import {comSearch,bestSearch} from './uakino.mjs';
import {rezkaSearch} from './rezka.mjs';
const extended=Object.entries({uakino:comSearch,best:bestSearch,rezka:rezkaSearch}).map(([id,search])=>({
  id, enabled:env=>!!env.EXTENDED,
  jobs:media=>!media.card?[]:[Object.assign(async()=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),11000);
    try{return await search(media,loader(controller.signal));}
    finally{clearTimeout(timer);}
  },{site:id})]
}));
const providers=[archive,library,omss,...extended,klon];
export function available(env) {
  return Object.fromEntries(providers.map(p=>[p.id,p.enabled(env)]));
}
export function target(path) {
  const film=/^\/v1\/movies\/([1-9]\d{0,8})$/.exec(path);
  if(film) return {path,id:Number(film[1]),type:'movie',key:'movie:'+film[1]};
  const tv=/^\/v1\/tv\/([1-9]\d{0,8})\/seasons\/(\d{1,3})\/episodes\/([1-9]\d{0,4})$/.exec(path);
  if(tv) return {path,id:Number(tv[1]),type:'tv',season:Number(tv[2]),episode:Number(tv[3]),key:'tv:'+tv.slice(1).map(Number).join(':')};
}
export async function collect(media,env,registry=providers) {
  const jobs=[];
  for (const p of registry) {
    try { if(p.enabled(env)) jobs.push(...p.jobs(media,env)); }
    catch (error) {jobs.push(()=>{throw error;});}
  }
  const results=await Promise.allSettled(jobs.map(job=>Promise.resolve().then(job)));
  const sources=new Map();
  let failed=0,diagnostic;
  const known=['klon_card_denied','klon_player_denied'];
  for(const result of results){
    if(known.includes(result.reason?.code)) diagnostic=result.reason.code;
    if(result.status==='rejected'||!Array.isArray(result.value)){failed++;continue;}
    for(const item of result.value){
      if(!item?.url) continue;
      const key=env.EXTENDED?JSON.stringify([item.provider,item.audio,item.url]):item.url;
      const prev=sources.get(key);
      if(!prev) sources.set(key,item);
      else {
        if(item.provider && prev.provider!==item.provider) {
          prev.alsoFrom??=[];
          if(!prev.alsoFrom.includes(item.provider)) prev.alsoFrom.push(item.provider);
        }
        if(prev.quality==='Авто' && item.quality) prev.quality=item.quality;
        if(prev.audio==='Основна' && item.audio) prev.audio=item.audio;
        if(!prev.subtitles && item.subtitles) prev.subtitles=item.subtitles;
      }
    }
  }
  const data=failed && failed===jobs.length ? {error:diagnostic||'upstream',sources:[]} :
    {sources:[...sources.values()],partial:failed>0};
  if(env.EXTENDED){
    data.status={};
    results.forEach((r,i)=>{
      if(!jobs[i].site)return;
      data.status[jobs[i].site]=r.status==='fulfilled'?(r.value.length?'ok':'empty'):
        /denied/.test(r.reason?.code||'')?'denied':r.reason?.name==='AbortError'?'timeout':'unavailable';
    });
  }
  return data;
}
