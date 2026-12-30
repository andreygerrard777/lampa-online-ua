import {candidates,playerFromCard,sameName,slug} from './matching.mjs';

const frame=/<iframe\b[^>]*?\s(?:data-)?src=["'](https:\/\/(?:ashdi\.vip|zetvideo\.net)\/(vod|serial)\/\d+(?:\?multivoice)?)["']/gi;
function select(html,kind) {
  for(const [,url,type] of html.matchAll(frame)){
    if(type===(kind==='tv'?'serial':'vod')) return url;
  }
}
function matches(media,year,title,original) {
  const card=media.card;
  if(Number(year)!==card.year) return false;
  return original?.trim() && card.original ? sameName(original,card.original) : sameName(title,card.title);
}
export function kinoCard(html,media) {
  const title=/<meta\s+property="og:title"\s+content="([^"]+)"/i.exec(html)?.[1];
  const original=/<div class="foriginal">\s*([^<]+)/i.exec(html)?.[1];
  const year=/Рік:\s*<\/span>\s*(\d{4})/i.exec(html)?.[1];
  if(matches(media,year,title,original)) return select(html,media.type);
}
export function uaIdentity(html,media) {
  const title=/<h1\b[^>]*>(?:<span\b[^>]*>)?([^<]+)/i.exec(html)?.[1]?.replace(/\s+дивити(?:сь|ся)\s+онлайн.*$/i,'');
  const original=/<span\b[^>]*itemprop="alternativeHeadline"[^>]*>\s*([^<\s][^<]*)/i.exec(html)?.[1];
  const year=/<span\b[^>]*class="year"[^>]*>\s*(\d{4})/i.exec(html)?.[1];
  return matches(media,year,title,original);
}
export function uaCard(html,media) {
  if(uaIdentity(html,media)) return select(html,media.type);
}
function otherKeys(title) {
  const normalized=slug(title);
  const latin={а:'a',б:'b',в:'v',г:'g',ґ:'g',д:'d',е:'e',є:'je',ж:'zh',з:'z',и:'i',
    і:'i',ї:'ji',й:'j',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',
    ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sch',ь:'',ю:'ju',я:'ja'};
  const alt=title.toLowerCase().replace(/[’'ʼ]/g,'').replace(/[а-яіїєґ]/gu,c=>latin[c]??'')
    .replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  return [...new Set([normalized,alt,alt.replace(/ja/g,'ya').replace(/ju/g,'yu')])].filter(Boolean);
}
export function catalogPaths(index,media,site) {
  if(site==='klon') return candidates(index,media);
  const keys=otherKeys(media.card.title);
  const paths=new Set();
  for(const key of keys) {
    const lines=index.get(key);
    if(!lines) continue;
    for(const path of lines){
      if(site==='uaflix' && path.startsWith('serials/')!==(media.type==='tv')) continue;
      paths.add(path);
    }
  }
  return paths.size>3 ? [] : [...paths];
}
export function makeIndex(paths) {
  const map=new Map();
  for(const path of paths){
    const m=/^(?:\d+-([a-z0-9-]+)\.html|(?:serials|films|cartoons)\/([a-z0-9-]+)\/)$/.exec(path);
    if(!m) continue;
    const key=m[1]||m[2];
    if(!map.has(key)) map.set(key,[]);
    map.get(key).push(path);
  }
  return map;
}
export const sites=[
  {id:'klon',name:'KlonTV',base:'https://klonua.com/',parse:playerFromCard},
  {id:'kinotron',name:'KinoTron',base:'https://kinotron.tv/',parse:kinoCard},
  {id:'uaflix',name:'UAFlix',base:'https://uafix.net/',parse:uaCard}
];
