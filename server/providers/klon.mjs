import {label,safeURL} from '../core/media.mjs';

const letters={
  а:'a',б:'b',в:'v',г:'g',ґ:'g',д:'d',е:'e',є:'ie',ж:'zh',з:'z',и:'y',і:'i',ї:'i',й:'i',
  к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'c',
  ч:'ch',ш:'sh',щ:'shch',ь:'',ю:'u',я:'ia'
};
function words(s) {
  return String(s||'').toLowerCase().replace(/[’'ʼ]/g,'').replace(/ґ/g,'г')
    .replace(/[^a-z0-9а-яіїє]+/gu,' ').trim();
}
function slug(s) {
  return words(s).replace(/(^| )([єїйяю])/g,(_,space,c)=>space+({є:'ye',ї:'yi',й:'y',я:'ya',ю:'yu'})[c])
    .replace(/[а-яіїє]/gu,c=>letters[c]??c).replace(/ +/g,'-');
}
function sameName(value,title) {
  const wanted=words(title);
  return !!wanted && String(value||'').split(/\s+\/\s+/).some(part=>words(part)===wanted);
}

// The client supplies names, never a target URL. Only paths from the build can be used.
export function candidates(index,media) {
  const key=slug(media.card.title);
  if(!key || !/^[a-z0-9-]+$/.test(key)) return [];
  const byRank=[[],[],[]];
  let offset=0;
  while((offset=index.indexOf('-'+key,offset))!==-1) {
    if(byRank[0].length===4) return [];
    const start=index.lastIndexOf('\n',offset)+1;
    const end=index.indexOf('\n',offset);
    const path=index.slice(start,end<0?undefined:end);
    offset=end<0?index.length:end+1;
    const parts=/^([a-z-]+)\/\d+-([a-z0-9-]+)\.html$/.exec(path);
    if(!parts || (parts[1]!=='anime' && /serialy|doramy/.test(parts[1])!==(media.type==='tv'))) continue;
    const name=parts[2];
    const rank=name===key?0:name.startsWith(key+'-')?1:('-'+name).endsWith('-'+key)?2:-1;
    if(rank>=0 && byRank[rank].length<4) byRank[rank].push(path);
  }
  const found=byRank.find(list=>list.length) || [];
  return found.length>3 ? [] : found;
}

export function playerFromCard(html,media) {
  const tv=media.type==='tv';
  let info;
  for(const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data=JSON.parse(match[1]);
      if(data?.['@type']===(tv?'TVSeries':'Movie')) {info=data;break;}
    } catch {}
  }
  if(!info) return;
  const {title,original,year,last,seasons}=media.card;
  const originalMatch=sameName(info.alternativeHeadline,original);
  const localMatch=sameName(info.name,title);
  if(!localMatch && !originalMatch) return;
  const shown=Number(/<h1\b[^>]*>[^<]*\((\d{4})\)/i.exec(html)?.[1]);
  // Some series show their final season's year instead of the premiere.
  if(shown!==year && !(tv && localMatch && originalMatch && shown>year &&
    (last===shown || (!last && seasons>1 && seasons===Number(info.numberOfSeasons))))) return;
  const frame=/<iframe\b[^>]*\bdata-src=["'](https:\/\/ashdi\.vip\/(serial|vod)\/\d+(?:\?multivoice)?)["']/i.exec(html);
  return frame && frame[2]===(tv?'serial':'vod') ? frame[1] : undefined;
}

function streamURL(value,base) {
  if(typeof value!=='string' || !value || /[\s<>"'\\]/.test(value)) return;
  let u;
  try {u=safeURL(new URL(value,base).href);} catch {return;}
  if(u?.origin==='https://ashdi.vip' && /\.m3u8$/i.test(u.pathname)) return u.href;
}
export function audioTracks(html,media) {
  const raw=/\bfile\s*:\s*'([^']+)'/.exec(html)?.[1];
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
  } else if(media.type==='movie') add(raw);
  return [...tracks.values()].slice(0,6);
}

export function variants(text,track) {
  if(!text.trimStart().startsWith('#EXTM3U')) throw Error('invalid HLS');
  const lines=text.split(/\r?\n/).map(s=>s.trim());
  const rows=new Map();
  const add=(quality,url)=>rows.set(quality,{provider:'KlonTV',audio:track.audio,quality,url});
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
  if(res.status===403) {
    const code=new URL(url).hostname==='klonua.com'?'klon_card_denied':'klon_player_denied';
    throw Object.assign(Error(code),{code});
  }
  if(!res.ok || Number(res.headers.get('content-length'))>1500000) throw Error('KlonTV HTTP '+res.status);
  const text=await res.text();
  if(text.length>1500000) throw Error('size');
  return text;
}
async function resolve(media,index) {
  const paths=candidates(index,media);
  if(!paths.length) return [];
  const timer=new AbortController();
  const timeout=setTimeout(()=>timer.abort(),7200);
  try {
    const load=url=>read(url,timer.signal);
    const pages=await Promise.allSettled(paths.map(async path=>playerFromCard(await load('https://klonua.com/'+path),media)));
    const players=[...new Set(pages.map(p=>p.value).filter(Boolean))];
    if(!players.length && pages.some(p=>p.status==='rejected')) throw pages.find(p=>p.status==='rejected').reason;
    if(players.length!==1) return [];
    const tracks=audioTracks(await load(players[0]),media);
    const results=await Promise.allSettled(tracks.map(async track=>variants(await load(track.url),track)));
    if(results.length && results.every(r=>r.status==='rejected')) throw results[0].reason;
    return results.flatMap(r=>r.value||[]);
  } finally {clearTimeout(timeout);}
}
export const klon={
  id:'klon',
  enabled:env=>!!env.KLON_INDEX,
  jobs:(media,env)=>media.card?[()=>resolve(media,env.KLON_INDEX)]:[]
};
