import {playable} from '../core/media.mjs';
// Optional curated public catalogue. Example keys: 'movie:123', 'tv:123:1:4'.
// Each value is an array of {provider, audio, quality, url, subtitles?}.
// Publish only streams intended for public distribution. No access tokens.
const libraryEntries = new Map();
export const library={
  id:'library',
  enabled:()=>libraryEntries.size>0,
  jobs:({key})=>libraryEntries.has(key) ? [
    ()=>libraryEntries.get(key).map(item=>playable(item)).filter(Boolean)
  ] : []
};
