import {read,qualityOf} from '../core/media.mjs';
const ids = ['the-great-train-robbery-1903-tmdb5698','TheGreatTrainRobbery1903_201307'];
async function copy(id) {
  const data = await read('https://archive.org/metadata/' + id);
  if (data.metadata?.identifier !== id || !Array.isArray(data.files)) throw Error('catalog');
  return data.files.filter(f => f.name === 'The Great Train Robbery (1903).mp4').map(f => ({
    provider:'Internet Archive', audio:'Архівна копія', quality:qualityOf(f.height),
    url:'https://archive.org/download/' + id + '/' + encodeURIComponent(f.name)
  }));
}
export const archive={
  id:'archive',
  enabled:()=>true,
  jobs:({path})=>path==='/v1/movies/5698' ? ids.map(id=>()=>copy(id)) : []
};
