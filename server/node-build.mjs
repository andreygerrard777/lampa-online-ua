import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const esbuild=require('esbuild');
const folder=fileURLToPath(new URL('./',import.meta.url));

async function fetchXml(url,limit=16000000) {
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(25000)});
  if(!res.ok || +res.headers.get('content-length')>limit) throw Error('HTTP '+res.status);
  const text=await res.text();
  if(text.length>limit || !/<(?:urlset|sitemapindex)\b/.test(text)) throw Error('unexpected sitemap');
  return text;
}
const build={
  async klon(){
    const xml=await fetchXml('https://klonua.com/news_pages.xml');
    return [...xml.matchAll(/<loc>https:\/\/klonua\.com\/((?:filmy|serialy|multfilmy|multserialy|anime|doramy|turecki-serialy)\/\d{1,9}-[a-z0-9-]{1,220}\.html)<\/loc>/g)].map(m=>m[1]);
  },
  async kinotron(){
    const xml=await fetchXml('https://kinotron.tv/sitemap.xml');
    return [...xml.matchAll(/<loc>https:\/\/kinotron\.tv\/(\d{1,9}-[a-z0-9-]{1,220}\.html)<\/loc>/g)].map(m=>m[1]);
  },
  async uaflix(){
    const xml=await fetchXml('https://uafix.net/sitemap.xml',500000);
    const locations=[...xml.matchAll(/<loc>(https:\/\/uafix\.net\/uploads\/sitemap\d+\.xml)<\/loc>/g)].slice(0,8);
    const texts=await Promise.allSettled(locations.map(m=>fetchXml(m[1])));
    return texts.flatMap(r=>[...(r.value||'').matchAll(/<loc>https:\/\/uafix\.net\/((?:serials|films|cartoons)\/[a-z0-9-]{1,220}\/)<\/loc>/g)].map(m=>m[1]));
  }
};
const catalogs={};
await Promise.all(Object.entries(build).map(async ([name,load])=>{
  try {
    const paths=[...new Set(await load())];
    if(paths.length<100) throw Error('missing cards');
    catalogs[name]=paths.join('\n');
    console.log(name,paths.length);
  }catch(e){ console.warn(name,'unavailable:',e.message.slice(0,90)); }
}));
if(!catalogs.kinotron||!catalogs.uaflix) throw Error('Retain the previous deployment until both baseline catalogs are available');
const client=await readFile(new URL('../docs/online.js',import.meta.url),'utf8');
const dest=new URL('./dist/',import.meta.url);
await mkdir(dest,{recursive:true});
const data=JSON.stringify({client,catalogs});
const result=await esbuild.build({
  stdin:{contents:"import {start} from './node-server.mjs'; start("+data+");",resolveDir:folder},
  bundle:true,platform:'node',format:'esm',target:'node22',charset:'utf8',write:false
});
await writeFile(new URL('lampa.mjs',dest),result.outputFiles[0].contents);
console.log('Built dist/lampa.mjs',result.outputFiles[0].contents.length,'bytes');
