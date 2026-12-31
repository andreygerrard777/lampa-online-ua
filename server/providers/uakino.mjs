import {sameName} from './matching.mjs';
import {createProvider} from './klon.mjs';
import {collectStreams} from '../core/nuvio.mjs';
import {multiAudio} from './multiaudio.mjs';

const com='https://uakino.com.ua',best='https://uakino.best';
function attr(tag,key){
  return new RegExp('\\s'+key+'=["\\x27]([^"\\x27]*)["\\x27]','i').exec(tag)?.[1]||'';
}
function text(html){return html.replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/&#0?39;|&apos;/g,"'").trim();}
function player(value) {
  const url=value?.replace(/^\/\//,'https://');
  if(/^https:\/\/(?:(?:ashdi\.vip|zetvideo\.net)\/(?:vod|serial)\/\d+(?:\?multivoice)?|hdvbua\.pro\/embed\/\d+\/[a-z0-9]+)$/i.test(url))return url;
}
function embeds(html) {
  return [...new Set([...html.matchAll(/<iframe\b[^>]+>/gi)].map(([tag])=>player(attr(tag,'data-src')||attr(tag,'src'))).filter(Boolean))];
}
async function resolve(name,frames,media,load){
  const groups=await Promise.allSettled(frames.slice(0,6).map(frame=>collectStreams(
    createProvider({name},frame,media.card,load,true),media)));
  if(groups.length&&groups.every(g=>g.status==='rejected'))throw groups[0].reason;
  return groups.flatMap(g=>g.value||[]);
}
function match(title,original,media) {
  const parts=/^(.*?)\s*\((\d{4})\)/.exec(text(title));
  if(!parts||+parts[2]!==media.card.year)return false;
  return original&&media.card.original ? sameName(text(original),media.card.original) : sameName(parts[1],media.card.title);
}
export function comResults(html,media) {
  const links=new Set();
  for(const [,tag,content] of html.matchAll(/(<a\b[^>]+>)([\s\S]*?)<\/a>/gi)){
    const href=attr(tag,'href');
    if(!/^(?:https:\/\/uakino\.com\.ua)?\/\d{1,9}-[a-z0-9_-]+\.html$/.test(href))continue;
    const title=/class="ua-card-name">([^<]+)/.exec(content)?.[1];
    const original=/class="ua-card-origin">([^<]+)/.exec(content)?.[1]?.trim();
    if(title&&match(title,original,media))links.add(new URL(href,com).href);
  }
  return [...links];
}
export function multiFrame(html){
  for(const [tag] of html.matchAll(/<iframe\b[^>]+>/gi)){
    const src=attr(tag,'src');
    if(!/^https:\/\/api\.ortified\.ws\/embed\/imdb\/\d{5,10}\/?\?oneSound=[^#&]+$/.test(src))continue;
    const url=new URL(src);
    if(url.searchParams.get('oneSound')!=='укр')continue;
    url.pathname=url.pathname.replace(/\/$/,'');
    return url.href;
  }
}
export async function comSearch(media,load,save){
  const {title,original}=media.card;
  for(const q of new Set([title,original].filter(Boolean))){
    const html=await load(com+'/index.php?do=search&subaction=search&story='+encodeURIComponent(q));
    const links=comResults(html,media);
    if(links.length!==1)continue;
    const card=await load(links[0]);
    const heading=/<h1[^>]*class="ua-full-title"[^>]*>([^<]+)/i.exec(card)?.[1];
    const alt=/class="ua-full-sub">([^<]+)/i.exec(card)?.[1]?.trim();
    if(!heading||!match(heading,alt,media)||/сезон/i.test(heading)!==(media.type==='tv'))continue;
    const multi=multiFrame(card);
    const regular=embeds(card);
    const jobs=[];
    if(regular.length)jobs.push(resolve('UAKino.com.ua',regular.map(url=>({url})),media,load));
    if(multi&&save)jobs.push(load(multi).then(html=>multiAudio(html,media,load,save)));
    const results=await Promise.allSettled(jobs);
    if(results.length&&results.every(v=>v.status==='rejected'))throw results[0].reason;
    return results.flatMap(v=>v.value||[]);
  }
  return [];
}

function bestPage(href){
  if(/^(?:https:\/\/uakino\.best)?\/(?:[a-z0-9_-]+\/)*\d{1,9}-[a-z0-9_-]+\.html$/i.test(href))return new URL(href,best).href;
}
export function bestResults(html,media){
  const links=new Set();
  const hits=[...html.matchAll(/(<a\b[^>]*class=["'][^"']*(?:movie-title|full-movie)[^"']*["'][^>]*>)([^<]+)<\/a>/gi)];
  for(const [i,m] of hits.entries()){
    const href=bestPage(attr(m[1],'href'));
    if(!href) continue;
    const title=text(m[2]).replace(/\s*\(?\d+\s*сезон\)?\s*$/i,'');
    if(!sameName(title,media.card.title)&&!sameName(title,media.card.original))continue;
    const season=Number(/-(\d+)-sezon\.html$/.exec(href)?.[1]||/(\d+)\s*сезон/i.exec(m[2])?.[1]);
    const year=Number(/\/find\/year\/(\d{4})\//.exec(html.slice(m.index,Math.min(hits[i+1]?.index??html.length,m.index+2400)))?.[1]);
    if(media.type==='movie'?season||year!==media.card.year:
      (season||1)!==media.season || !year || year<media.card.year ||
      year>(media.card.last||media.card.year+media.season-1))continue;
    links.add(href);
  }
  return [...links];
}
export function bestList(html,media){
  const frames=[];
  for(const [,tag,title] of html.matchAll(/(<li\b[^>]*>)([\s\S]*?)<\/li>/gi)){
    const url=player(attr(tag,'data-file'));
    if(!url)continue;
    const episode=media.type==='tv';
    if(episode&&Number(/\d+/.exec(text(title))?.[0])!==media.episode)continue;
    frames.push({url,episode:episode&&!url.includes('/serial/'),voice:attr(tag,'data-voice')||undefined});
  }
  return frames;
}
export async function bestSearch(media,load) {
  const form=new URLSearchParams({do:'search',subaction:'search',story:media.card.title});
  const results=bestResults(await load(best+'/ua/',form),media);
  if(results.length!==1)return [];
  const card=await load(results[0]);
  const id=/\/(\d+)-[^/]+\.html$/.exec(results[0])[1];
  const time=/\bdle_edittime\s*=\s*['"](\d+)['"]/.exec(card)?.[1]||'';
  const frames=embeds(card).filter(url=>media.type==='movie'||url.includes('/serial/')).map(url=>({url}));
  if(/playlists-ajax/.test(card)||!frames.length){
    const raw=await load(best+'/engine/ajax/playlists.php?news_id='+id+'&xfield=playlist&time='+time);
    const data=JSON.parse(raw);
    if(data.success&&typeof data.response==='string')frames.push(...bestList(data.response,media));
  }
  return resolve('UAKino.best',frames,media,load);
}
