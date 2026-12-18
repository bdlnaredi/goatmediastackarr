'use strict';
// Freeleech events: a private tracker sometimes makes everything free to download (it does not count against the
// ratio) for a few days. Its newest releases show it: nearly all of them are free. During one, what is still wanted
// is looked for on that tracker, and the free releases are handed to Sonarr and Radarr, which take the ones they want.

const isFree = x => x && (x.downloadVolumeFactor === 0 || (x.indexerFlags || []).map(f => String(f).toLowerCase()).includes('freeleech'));

/** How many of the newest releases are free. */
function share(results) {
  const l = (Array.isArray(results) ? results : []).filter(x => x && x.protocol !== 'usenet');
  const free = l.filter(isFree).length;
  return { n: l.length, free, pct: l.length ? Math.round(free / l.length * 100) : 0 };
}
/** A site-wide freeleech: enough releases seen, and nearly all of them free. */
const isEvent = (s, minPct = 90, minN = 15) => s.n >= minN && s.pct >= minPct;

const pad = n => String(n).padStart(2, '0');
/** What to look for: one search per season of a show (finds episodes and season packs), one per movie. */
function queries(episodes, movies, max = 40) {
  const out = [], seen = new Set();
  for (const e of episodes || []) {
    const s = e.series || {}, k = 'tv:' + (e.seriesId || s.id) + ':' + e.seasonNumber; if (!s.title || seen.has(k)) continue; seen.add(k);
    out.push({ kind: 'tv', query: `${s.title} S${pad(e.seasonNumber)}`, label: `${s.title} season ${e.seasonNumber}` });
  }
  for (const m of movies || []) {
    const k = 'movie:' + m.id; if (!m.title || seen.has(k)) continue; seen.add(k);
    out.push({ kind: 'movie', query: `${m.title}${m.year ? ' ' + m.year : ''}`, label: `${m.title}${m.year ? ' (' + m.year + ')' : ''}` });
  }
  // Shows and movies take turns, so a long list of one does not crowd out the other.
  const tv = out.filter(q => q.kind === 'tv'), mv = out.filter(q => q.kind === 'movie'), mix = [];
  for (let i = 0; mix.length < max && (i < tv.length || i < mv.length); i++) { if (tv[i]) mix.push(tv[i]); if (mv[i] && mix.length < max) mix.push(mv[i]); }
  return mix;
}
/** A Prowlarr search result as Sonarr and Radarr take it by "release push". */
const push = x => ({ title: x.title, downloadUrl: x.downloadUrl || x.magnetUrl, magnetUrl: x.magnetUrl, infoUrl: x.infoUrl, guid: x.guid, protocol: 'torrent',
  publishDate: x.publishDate, indexer: x.indexer, size: x.size, seeders: x.seeders, leechers: x.leechers, downloadVolumeFactor: 0, uploadVolumeFactor: x.uploadVolumeFactor ?? 1 });

module.exports = { isFree, share, isEvent, queries, push };
