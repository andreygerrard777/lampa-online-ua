import {readFile,writeFile} from 'node:fs/promises';

// Compile public card paths once per deployment, never on the TV or per request.
const res=await fetch('https://klonua.com/news_pages.xml',{redirect:'error',signal:AbortSignal.timeout(25000)});
if (!res.ok) throw Error('KlonTV sitemap HTTP '+res.status);
const xml=await res.text();
const index=[];
for(const match of xml.matchAll(/<loc>https:\/\/klonua\.com\/((?:filmy|serialy|multfilmy|multserialy|anime|doramy|turecki-serialy)\/\d{1,9}-[a-z0-9-]{1,220}\.html)<\/loc>/g)) {
  index.push(match[1]);
}
if (index.length<1000) throw Error('KlonTV sitemap unavailable or changed');
const script=await readFile(new URL('../docs/online.js',import.meta.url),'utf8');
await writeFile(new URL('./klon-entry.mjs',import.meta.url),
  "import {preview} from './preview.mjs';\nexport default preview("+
  JSON.stringify(index.join('\n'))+','+JSON.stringify(script)+");\n");
console.log('KlonTV cards:',index.length);
