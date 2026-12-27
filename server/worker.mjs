// Public, read-only API. Only metadata travels through this Worker.
const version = '0.1.0';
const archiveIds = ['the-great-train-robbery-1903-tmdb5698','TheGreatTrainRobbery1903_201307'];
const routes = /^\/v1\/(?:movies\/[1-9]\d{0,8}|tv\/[1-9]\d{0,8}\/seasons\/\d{1,3}\/episodes\/[1-9]\d{0,4})$/;
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Accept, Content-Type',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff'
};
function answer(body, status=200) {
  return Response.json(body, {status, headers});
}

async function read(url) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 5500);
  try {
    const res = await fetch(url, {signal:ac.signal, redirect:'manual', headers:{Accept:'application/json'}});
    if (res.status === 404) return {sources:[]};
    if (!res.ok || Number(res.headers.get('content-length')) > 1500000) throw Error('upstream');
    return await res.json();
  } finally { clearTimeout(timer); }
}

async function archive(id) {
  const data = await read('https://archive.org/metadata/' + id);
  if (data.metadata?.identifier !== id || !Array.isArray(data.files)) throw Error('catalog');
  return data.files.filter(f => f.name === 'The Great Train Robbery (1903).mp4').map(f => ({
    provider:'Internet Archive', audio:'Архівна копія', quality:f.height + 'p',
    url:'https://archive.org/download/' + id + '/' + encodeURIComponent(f.name)
  }));
}

function https(value) {
  try {
    const u = new URL(value);
    if (u.protocol === 'https:' && !u.username && !u.password) return u;
  } catch {}
}

function label(v) {
  return typeof v === 'string' ? v.replace(/[<>&"'\x00-\x1f]/g, '').trim().slice(0,72) : '';
}

// Optional public OMSS endpoint. Never accept an origin from a viewer.
async function omss(endpoint, path) {
  const base = https(endpoint);
  if (!base || base.search || base.hash) throw Error('config');
  const json = await read(base.href.replace(/\/+$/, '') + path);
  if (!Array.isArray(json.sources) && !Array.isArray(json.providers)) throw Error('format');
  const result = [];
  for (const group of [json, ...(Array.isArray(json.providers) ? json.providers : [])]) {
    if (!group || group.removed || !Array.isArray(group.sources)) continue;
    for (const item of group.sources) {
      if (!item || typeof item.url !== 'string' || item.drm || item.headers && Object.keys(item.headers).length) continue;
      const url = https(/^\/[^/]/.test(item.url) ? base.origin + item.url : item.url);
      if (!url) continue;
      result.push({
        provider:label(item.provider?.name || item.provider || group.name) || 'OMSS',
        audio:label(item.studio?.name || item.audio || item.title) || 'Основна',
        quality:label(String(item.quality?.resolution || item.quality?.label || item.quality || 'Авто')),
        url:url.href
      });
      if (result.length === 100) return result;
    }
  }
  return result;
}

export default {
  async fetch(request, env={}) {
    const {pathname, search} = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, {status:204,headers});
    if (request.method !== 'GET') return answer({error:'method'},405);
    if (pathname === '/health') return answer({version,archive:true,omss:!!env.OMSS_BASE});
    if (search || !routes.test(pathname)) return answer({error:'route'},404);
    const jobs = [];
    if (pathname === '/v1/movies/5698') jobs.push(...archiveIds.map(archive));
    if (env.OMSS_BASE) jobs.push(omss(env.OMSS_BASE, pathname));
    const results = await Promise.allSettled(jobs);
    const sources = new Map();
    let failed = 0;
    for (const row of results) {
      if (row.status === 'rejected') { failed++; continue; }
      for (const it of row.value) sources.set(it.url, it);
    }
    if (failed && failed === jobs.length) return answer({error:'upstream',sources:[]},502);
    return answer({sources:[...sources.values()], partial:failed>0});
  }
};
