import {sameName} from './matching.mjs';
import {label} from '../core/media.mjs';

// Only public, directly linked HTML and unprotected HLS. No sessions or player scripts.
export function rezkaResults(html,media) {
  const urls=new Set();
  for(const [,href,kind,year] of html.matchAll(/<a\s+href="(https:\/\/rezka\.ag\/(films|series|animation|cartoons)\/[a-z-]+\/\d+-[a-z0-9_-]+\.html)">[^<]+<\/a>\s*<div>(\d{4})/gi)){
    if(+year===media.card.year && !(kind==='films'&&media.type==='tv') && !(kind==='series'&&media.type==='movie'))urls.add(href);
  }
  return [...urls].slice(0,2);
}
function identify(html,media){
  const name=/itemprop="alternativeHeadline">\s*([^<]+)/i.exec(html)?.[1];
  return sameName(name,media.card.original||media.card.title)&&html.includes('/year/'+media.card.year+'/');
}
function links(html,id){
  const result=[];
  for(const [,name,n,url,post] of html.matchAll(/<a title="([^"]+)" class="b-translator__item(?: active)?" data-translator_id="(\d+)" href="(https:\/\/(?:rezka\.ag|rezka-tv\.org)\/(?:series|films|animation|cartoons)\/[a-z-]+\/(\d+)-[a-z0-9_-]+\/\d+-[a-z0-9_-]+\.html)"/gi)){
    if(post!==id||!/укра[иї]н/i.test(name))continue;
    result.push({name:label(name).replace(/Украинский дубляж/i,'Український дубляж'),n:+n,url});
  }
  return result.slice(0,3);
}
function episode(html,media,voice){
  const expected=voice.url.replace(/\.html$/,'/')+media.season+'-season/'+media.episode+'-episode.html';
  return html.includes('href="'+expected+'"')?expected:null;
}
export function rezkaRows(html,media,id,voice) {
  const marker=/initCDN(Movies|Series)Events\((\d+),\s*(\d+),\s*(\d+),\s*(\d+),/.exec(html);
  if(!marker||marker[2]!==id||voice.n!==+marker[3]|| (media.type==='tv')!==(marker[1]==='Series'))return [];
  if(media.type==='tv'&&(+marker[4]!==media.season||+marker[5]!==media.episode))return [];
  const raw=/"streams"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(html.slice(marker.index,marker.index+50000));
  if(!raw)return [];
  const value=JSON.parse(raw[1]);
  if(!value.startsWith('['))return [];
  const rows=[];
  for(const [,quality,group] of value.matchAll(/\[(\d{3,4}p)\]([^\[]+)/g)){
    const url=group.match(/https:\/\/prx\d+-cogent\.ukrtelcdn\.net\/[^\s,"'<>\\]+?\.m3u8(?=\s|,|$)/)?.[0];
    if(url)rows.push({provider:'Rezka',quality,audio:voice.name,url});
  }
  return rows.slice(0,5);
}
export async function rezkaSearch(media,load){
  const q=encodeURIComponent(media.card.original||media.card.title);
  const results=rezkaResults(await load('https://rezka.ag/search/?do=search&subaction=search&q='+q),media);
  for(const url of results){
    const id=/\/(\d+)-/.exec(url)[1];
    const html=await load(url);
    if(!identify(html,media))continue;
    const voices=links(html,id);
    if(!voices.length && media.type==='movie'){
      const name=/<h2>В переводе<\/h2>:\s*<\/td>\s*<td>([^<]+)/i.exec(html)?.[1];
      const n=Number(/initCDNMoviesEvents\(\d+,\s*(\d+)/.exec(html)?.[1]);
      if(name&&n&&/укра[иї]н|ориг[иі]нал/i.test(name))voices.push({name:label(name).replace(/Оригинал/i,'Оригінал').replace(/субтитры/i,'субтитри'),n,url});
    }
    const out=await Promise.allSettled(voices.map(async voice=>{
      let page=voice.url===url?html:await load(voice.url);
      if(media.type==='tv'){
        const ep=episode(page,media,voice);
        if(!ep)return [];
        page=await load(ep);
      }
      const rows=rezkaRows(page,media,id,voice);
      const checked=await Promise.allSettled(rows.map(async r=>{
        const data=await load(r.url);
        if(!data.trimStart().startsWith('#EXTM3U')||!/^#EXTINF:/m.test(data))throw Error('invalid HLS');
        return r;
      }));
      if(checked.length&&checked.every(v=>v.status==='rejected'))throw checked[0].reason;
      return checked.flatMap(v=>v.value?[v.value]:[]);
    }));
    if(out.length&&out.every(v=>v.status==='rejected'))throw out[0].reason;
    return out.flatMap(v=>v.value||[]);
  }
  return [];
}
