const letters={
  а:'a',б:'b',в:'v',г:'g',ґ:'g',д:'d',е:'e',є:'ie',ж:'zh',з:'z',и:'y',і:'i',ї:'i',й:'i',
  к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'c',
  ч:'ch',ш:'sh',щ:'shch',ь:'',ю:'u',я:'ia'
};
function words(s) {
  return String(s||'').toLowerCase().replace(/[’'ʼ]/g,'').replace(/ґ/g,'г')
    .replace(/[^a-z0-9а-яіїє]+/gu,' ').trim();
}
export function slug(s) {
  return words(s).replace(/(^| )([єїйяю])/g,(_,space,c)=>space+({є:'ye',ї:'yi',й:'y',я:'ya',ю:'yu'})[c])
    .replace(/[а-яіїє]/gu,c=>letters[c]??c).replace(/ +/g,'-');
}
export function sameName(value,title) {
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
