import {read, safeURL, playable} from '../core/media.mjs';
async function resolve(path,endpoint) {
  const base = safeURL(endpoint);
  if (!base || base.search || base.hash) throw Error('config');
  const json = await read(base.href.replace(/\/+$/, '') + path);
  if (!Array.isArray(json.sources) && !Array.isArray(json.providers)) throw Error('format');
  const result = [];
  for (const group of [json, ...(Array.isArray(json.providers) ? json.providers : [])]) {
    if (!group || group.removed || !Array.isArray(group.sources)) continue;
    for (const item of group.sources) {
      const entry=playable(item,group,json,base.origin);
      if (entry) result.push(entry);
      if (result.length === 100) return result;
    }
  }
  return result;
}
export const omss={
  id:'omss',
  enabled:env=>Boolean(env.OMSS_BASE),
  jobs:({path},env)=>[()=>resolve(path,env.OMSS_BASE)]
};
