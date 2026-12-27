// Only public HTTPS media that a TV can play without custom request headers.
export function safeURL(value, origin) {
  if (typeof value !== 'string' || !value || /[\s<>"\\]/.test(value)) return;
  try {
    const u = /^\/[^/]/.test(value) && origin ? new URL(value, origin) : new URL(value);
    if (u.protocol === 'https:' && !u.username && !u.password) return u;
  } catch {}
}
export function label(v) {
  return typeof v === 'string' ? v.replace(/[<>&"'\x00-\x1f]/g,'').trim().slice(0,72) : '';
}
export function qualityOf(value) {
  const raw = String(value?.resolution || value?.label || value?.height || value || '').trim();
  const match = /^(?:\d{3,4}[x×])?([1-9]\d{2,3})p?$/i.exec(raw);
  if (match) return match[1]+'p';
  return new Map([['HD','720p'],['FHD','1080p'],['UHD','2160p'],['4K','2160p']]).get(raw.toUpperCase()) || 'Авто';
}
export function playable(item, group={}, data={}, origin) {
  if (!item || item.drm || item.removed || (item.headers && Object.keys(item.headers).length)) return;
  const url=safeURL(item.url,origin);
  if (!url) return;
  const result={
    provider:label(item.provider?.name || item.provider || group.name || group.provider?.name) || 'OMSS',
    audio:label(item.studio?.name || item.audio || item.title) || 'Основна',
    quality:qualityOf(item.quality),
    url:url.href
  };
  const tracks=[item.subtitles,group.subtitles,data.subtitles].find(v=>Array.isArray(v) && v.length) || [];
  const subtitles=[];
  for(const t of tracks) {
    if(!t || t.headers && Object.keys(t.headers).length) continue;
    const sub=safeURL(t.url,origin);
    if(!sub || subtitles.some(s=>s.url===sub.href)) continue;
    subtitles.push({url:sub.href,label:label(t.label || t.name || t.language || t.lang) || 'Субтитри',lang:label(t.language || t.lang)});
    if(subtitles.length>=12) break;
  }
  if(subtitles.length) result.subtitles=subtitles;
  return result;
}
export async function read(url) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 5500);
  try {
    const res = await fetch(url, {signal:ac.signal, redirect:'manual', headers:{Accept:'application/json'}});
    if (res.status === 404) return {sources:[]};
    if (!res.ok || Number(res.headers.get('content-length')) > 1500000) throw Error('upstream');
    const text = await res.text();
    if(text.length>1500000) throw Error('oversized response');
    return JSON.parse(text);
  } finally { clearTimeout(timer); }
}
