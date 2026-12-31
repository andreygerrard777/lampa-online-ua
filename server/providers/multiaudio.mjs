import {safeURL,label} from '../core/media.mjs';

// Read the public player's JSON values as data. Never execute embedded scripts.
export function selectedMedia(html,media) {
  if (/\b(?:drm|encrypted)\s*:\s*true/i.test(html)) return;
  if (media.type==='tv') {
    const raw=/^\s*seasons:\s*(\[.*\]),?\s*$/m.exec(html)?.[1];
    if(!raw)return;
    const season=JSON.parse(raw).find(s=>Number(s.season)===media.season);
    if(!season||season.blocked!==false)return;
    const item=season.episodes?.find(ep=>Number(ep.episode)===media.episode);
    if(item&&!item.blocked&&!item.drm&&!item.encrypted)return item;
  }else{
    if(!/^\s*blocked:\s*false\b/m.test(html)||/^\s*seasons:/m.test(html))return;
    const hls=/^\s*hls:\s*"([^"]+)"/m.exec(html)?.[1];
    const audio=/^\s*audio:\s*(\{.*\}),?\s*$/m.exec(html)?.[1];
    const cc=/^\s*cc:\s*(\[.*\]),?\s*$/m.exec(html)?.[1];
    if(hls&&audio)return {hls,audio:JSON.parse(audio),cc:cc?JSON.parse(cc):[]};
  }
}
function mediaLink(v,base,suffix='.m3u8'){
  if(!v||typeof v!=='string'||v.length>3072||/[\s\\<>"']/.test(v))return;
  try{
    const url=safeURL(new URL(v,base).href);
    if(url&&/^https:\/\/[a-z0-9-]+\.interkh\.com$/.test(url.origin)&&url.pathname.endsWith(suffix))return url.href;
  }catch{}
}
function attr(line,key){
  return new RegExp('(?:^|,|:)'+key+'="([^"]+)"').exec(line)?.[1];
}
export function splitMaster(m3u8,info){
  const lines=m3u8.split(/\r?\n/).map(s=>s.trim());
  if(lines[0]!=='#EXTM3U'||lines.some(l=>/^#EXT-X-(?:SESSION-)?KEY:/.test(l)))return [];
  const tracks=new Map();
  for(const line of lines){
    if(!line.startsWith('#EXT-X-MEDIA:TYPE=AUDIO,')||attr(line,'LANGUAGE')!=='uk')continue;
    const name=attr(line,'NAME');
    const index=/^ukr(\d+)$/.exec(name)?.[1];
    const url=mediaLink(attr(line,'URI'),info.hls);
    const group=attr(line,'GROUP-ID');
    if(!url||!group||index===undefined||tracks.has(name))continue;
    const title=label(info.audio?.names?.[+index]);
    const audio=/укр|ukr/i.test(title)?title:'Українська · '+name;
    tracks.set(name,{audio,url,group,variants:[]});
  }
  for(let i=0;i<lines.length-1;i++){
    const line=lines[i];
    if(!line.startsWith('#EXT-X-STREAM-INF:'))continue;
    const group=attr(line,'AUDIO');
    const res=/\bRESOLUTION=(\d{2,5})x(\d{2,4})\b/.exec(line);
    const bw=/(?:,|:)BANDWIDTH=(\d{1,10})\b/.exec(line)?.[1];
    const url=mediaLink(lines[i+1],info.hls);
    if(!res||!bw||!url)continue;
    for(const track of tracks.values()){
      if(group!==track.group||track.variants.some(v=>v.height===res[2]))continue;
      track.variants.push({url,width:res[1],height:res[2],bw});
    }
  }
  return [...tracks.values()].filter(t=>t.variants.length).slice(0,4);
}
function playlist(audio,variants) {
  const lines=['#EXTM3U','#EXT-X-VERSION:3',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="ua",NAME="Українська",DEFAULT=YES,AUTOSELECT=YES,LANGUAGE="uk",URI="'+audio+'"'];
  for(const v of variants)lines.push('#EXT-X-STREAM-INF:BANDWIDTH='+v.bw+',RESOLUTION='+v.width+'x'+v.height+',AUDIO="ua"',v.url);
  return lines.join('\n')+'\n';
}
export async function multiAudio(html,media,load,save) {
  const info=selectedMedia(html,media);
  if(!save||!mediaLink(info?.hls))return [];
  const tracks=splitMaster(await load(info.hls),info);
  const subs=[];
  for(const s of Array.isArray(info.cc)?info.cc.slice(0,8):[]){
    const url=mediaLink(s.url,info.hls,'.vtt');
    if(url)subs.push({url,label:label(s.name)||'Субтитри',lang:/укр/i.test(s.name)?'uk':''});
  }
  async function usable(url){
    try{
      const list=await load(url);
      return list.startsWith('#EXTM3U')&&/^#EXTINF:/m.test(list)&&!/^#EXT-X-KEY:/m.test(list);
    }catch{return false;}
  }
  const result=await Promise.all(tracks.map(async track=>{
    const checks=await Promise.all([track.url,...track.variants.slice(0,6).map(v=>v.url)].map(usable));
    if(!checks[0])return [];
    const playable=track.variants.filter((v,i)=>checks[i+1]);
    if(!playable.length)return [];
    const row=(variants,quality)=>({provider:'UAKino.com.ua',audio:track.audio,quality,
      url:save(playlist(track.url,variants)),...(subs.length?{subtitles:subs}:{})});
    const rows=playable.map(v=>row([v],v.height+'p'));
    if(rows.length>1)rows.push(row(playable,'Авто'));
    return rows;
  }));
  return result.flat();
}
