import {playable,label} from './media.mjs';

// Adapter for trusted providers with Nuvio's four-argument getStreams interface.
// No downloaded JavaScript runs here. Do not remove playback requirements.
export async function collectStreams(provider,media) {
  const rows=await provider.getStreams(media.id,media.type,media.season,media.episode);
  if(!Array.isArray(rows)) throw Error('unexpected provider response');
  const result=[];
  for(const row of rows.slice(0,100)){
    if(!row || row.cookies || row.drm || row.requestHeaders || row.behaviorHints?.proxyHeaders) continue;
    const name=label(row.name||provider.name);
    let title=label(row.title);
    if(title.startsWith(name+' ')) title=title.slice(name.length+1);
    if(/^\d{3,4}p$/i.test(title)) title='';
    const item=playable({...row,provider:name,audio:row.audio||title||'Основна'});
    if(item) result.push(item);
  }
  return result;
}
