import {sameName,slug} from './matching.mjs';
import {uaIdentity} from './catalogs.mjs';

function unique(values){return [...new Set(values)];}
export async function klonSearch(media,load) {
  const {title}=media.card;
  const html=await load('https://klonua.com/index.php?do=search&subaction=search&story='+encodeURIComponent(title));
  const paths=unique([...html.matchAll(/href=["']https:\/\/klonua\.com\/((filmy|serialy|multfilmy|multserialy|anime|doramy|turecki-serialy)\/\d{1,9}-([a-z0-9-]{1,220})\.html)["']/gi)]
    .filter(m=>m[2]==='anime'||/serialy|doramy/.test(m[2])===(media.type==='tv'))
    .map(m=>m[1]));
  const key=slug(title);
  const exact=paths.filter(p=>p.split('/')[1].replace(/^\d+-|\.html$/g,'')===key);
  return (exact.length?exact:paths).slice(0,3);
}

export function episodeFrames(html,media) {
  const title=/<h1\b[^>]*>([\s\S]{1,500}?)<\/h1>/i.exec(html)?.[1]?.replace(/<[^>]*>/g,' ');
  const numbers=/^(.+?)\s+(?:(\d+)\s*сезон\s*)?(\d+)\s*сері/i.exec(title||'');
  if(!numbers||!sameName(numbers[1],media.card.title)||Number(numbers[2]||1)!==media.season||+numbers[3]!==media.episode)return [];
  return unique([...html.matchAll(/<iframe\b[^>]*?\s(?:data-)?src=["'](https:\/\/(?:ashdi\.vip|zetvideo\.net)\/vod\/\d+(?:\?multivoice)?)["']/gi)].map(m=>m[1])).slice(0,3);
}
export async function uaEpisode(page,html,media,load) {
  if(media.type!=='tv'||!uaIdentity(html,media))return [];
  const num=n=>String(n).padStart(2,'0');
  const episode=page+'season-'+num(media.season)+'-episode-'+num(media.episode)+'/';
  const body=await load(episode);
  const canonical=/<link rel="canonical" href="([^"]+)"/i.exec(body)?.[1];
  if(canonical&&canonical!==episode)return [];
  return episodeFrames(body,media).map((url,i)=>({url,episode:true,voice:'Плеєр '+(i+1)}));
}
