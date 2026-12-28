import {label,safeURL} from '../core/media.mjs';

import {collectStreams} from '../core/nuvio.mjs';
import {sites,catalogPaths} from './catalogs.mjs';
export {candidates,playerFromCard} from './matching.mjs';

function streamURL(value,base) {
  if(typeof value!=='string' || !value || /[\s<>"'\\]/.test(value)) return;
  let u;
  try {u=safeURL(new URL(value,base).href);} catch {return;}
  if(['https://ashdi.vip','https://zetvideo.net'].includes(u?.origin) && /\.m3u8$/i.test(u.pathname)) return u.href;
}
export function audioTracks(html,media) {
  const raw=/\bfile\s*:\s*'([^']+)'/.exec(html)?.[1] || /\bfile\s*:\s*"(https:\/\/[^"]+)"/.exec(html)?.[1];
  if(!raw) throw Error('player format');
  const tracks=new Map();
  function add(file,title) {
    const url=streamURL(file);
    if(url && !tracks.has(url)) tracks.set(url,{url,audio:label(title)||'Основна'});
  }
  if(raw.startsWith('[')){
    const data=JSON.parse(raw);
    if(!Array.isArray(data)) throw Error('playlist format');
    for(const audio of data){
      if(media.type==='movie') add(audio.file,audio.title);
      else for(const season of audio.folder||[]){
        if(Number(/\d+/.exec(season.title)?.[0])!==media.season) continue;
        for(const ep of season.folder||[]){
          if(Number(/\d+/.exec(ep.title)?.[0])===media.episode) add(ep.file,audio.title);
        }
      }
    }
  } else if(media.type==='movie') {
    add(raw);
    const row=tracks.values().next().value;
    const captions=/\bsubtitle\s*:\s*["']([^'"]+)["']/.exec(html)?.[1] || '';
    if(row) for(const [,name,href] of captions.matchAll(/\[([^\]]+)\](https:\/\/[^,\s]+)/g)){
      const u=safeURL(href);
      if(u && ['https://ashdi.vip','https://zetvideo.net'].includes(u.origin) && /\.vtt$/i.test(u.pathname)){
        (row.subtitles??=[]).push({label:label(name),url:u.href,lang:/україн/i.test(name)?'uk':''});
      }
    }
  }
  return [...tracks.values()].slice(0,6);
}

export function variants(text,track) {
  if(!text.trimStart().startsWith('#EXTM3U')) throw Error('invalid HLS');
  const lines=text.split(/\r?\n/).map(s=>s.trim());
  const rows=new Map();
  const add=(quality,url)=>rows.set(quality,{provider:track.provider||'KlonTV',audio:track.audio,quality,url,...(track.subtitles?{subtitles:track.subtitles}:{})});
  for(let i=0;i<lines.length-1;i++){
    if(!lines[i].startsWith('#EXT-X-STREAM-INF:')) continue;
    const size=/\bRESOLUTION=\d+x(\d{3,4})\b/i.exec(lines[i]);
    const url=streamURL(lines[i+1],track.url);
    // Separate audio renditions need the original master.
    if(url && size && !/\bAUDIO=/.test(lines[i])) add(size[1]+'p',url);
  }
  if(rows.size || lines.some(l=>/^#EXTINF:|^#EXT-X-STREAM-INF:/.test(l))) add('Авто',track.url);
  return [...rows.values()];
}


async function read(url,signal) {
  const res=await fetch(url,{redirect:'manual',signal});
  if(res.status===403){
    const host=new URL(url).hostname;
    const code=host==='klonua.com'?'klon_card_denied':host==='ashdi.vip'?'klon_player_denied':'site_denied';
    throw Object.assign(Error(code),{code});
  }
  if(!res.ok || Number(res.headers.get('content-length'))>1500000) throw Error('upstream');
  const bytes=res.body.getReader(),decoder=new TextDecoder();
  let size=0,text='';
  for(;;){
    const {value,done}=await bytes.read();
    if(done) break;
    size+=value.length;
    if(size>1500000){await bytes.cancel(); throw Error('size');}
    text+=decoder.decode(value,{stream:true});
  }
  text+=decoder.decode();
  if(/<title>\s*(?:404 Not Found|403 Forbidden)/i.test(text)) throw Error('unavailable');
  return text;
}
function failed(results) {
  return results.find(r=>r.status==='rejected')?.reason;
}
function loader(signal) {
  // Share requests only inside the current lookup. Signed media URLs never persist.
  const pending=new Map();
  return url=>{
    if(!pending.has(url)) pending.set(url,read(url,signal));
    return pending.get(url);
  };
}
async function lookup(site,paths,media,load){
  const pages=await Promise.allSettled(paths.map(async path=>{
    const url=site.base+path;
    const html=await load(url);
    return site.parse(html,media);
  }));
  const players=[...new Set(pages.map(p=>p.value).filter(Boolean))];
  if(!players.length && failed(pages)) throw failed(pages);
  return players.length===1?players[0]:null;
}
function createProvider(site,frame,card,load,verify) {
  return {
    name:site.name,
    async getStreams(id,type,season,episode) {
      const tracks=audioTracks(await load(frame),{id,type,season,episode,card});
      const groups=await Promise.allSettled(tracks.map(async track=>{
        const rows=variants(await load(track.url),{...track,provider:site.name});
        if(!verify || !rows.length) return rows;
        const fixed=rows.filter(r=>r.quality!=='Авто');
        if(!fixed.length) return rows;
        const check=fixed.find(r=>r.quality==='720p') || fixed[0];
        const list=await load(check.url);
        if(!list.trimStart().startsWith('#EXTM3U') || !/^#EXTINF:/m.test(list)) throw Error('media playlist missing');
        return rows;
      }));
      if(groups.length && groups.every(g=>g.status==='rejected')) throw failed(groups);
      return groups.flatMap(g=>g.value||[]).map(r=>({...r,name:site.name,title:r.audio}));
    }
  };
}
export function siteJobs(media,env) {
  if(!media.card) return [];
  const indexes={klon:env.KLON_INDEX,kinotron:env.KINO_INDEX,uaflix:env.UA_INDEX};
  const active=sites.filter(s=>indexes[s.id]).map(site=>({site,paths:catalogPaths(indexes[site.id],media,site.id)}))
    .filter(v=>v.paths.length);
  if(!active.length) return [];
  const controller=new AbortController();
  let left=active.length;
  const timeout=setTimeout(()=>controller.abort(),7200);
  const load=loader(controller.signal);
  return active.map(({site,paths})=>async()=>{
    try {
      const frame=await lookup(site,paths,media,load);
      if(!frame) return [];
      return await collectStreams(createProvider(site,frame,media.card,load,env.CHECK_MEDIA),media);
    } finally {if(--left===0) clearTimeout(timeout);}
  });
}
export const klon={
  id:'klon',
  enabled:env=>Boolean(env.KLON_INDEX||env.KINO_INDEX||env.UA_INDEX),
  jobs:siteJobs
};
