'use strict';
// "What uses the space": the size of each app's library, the biggest titles, what came in over the last 30 days and
// how much of it each person asked for. Worked out from the lists Sonarr and Radarr give (sizes as they count them).
const DAY = 864e5;

/**
 * libs: [{ sid, name, type: 'sonarr'|'radarr', items: [Sonarr series or Radarr movies] }]
 * requests: the requests kept here; users: [{ id, name }].
 */
function summarize(libs, requests = [], users = [], now = Date.now()) {
  const apps = [], all = [], byTmdb = { movie: new Map(), tv: new Map() };
  for (const l of libs || []) {
    const tv = l.type === 'sonarr'; let bytes = 0, count = 0, recent = 0;
    for (const x of Array.isArray(l.items) ? l.items : []) {
      const size = tv ? +((x.statistics || {}).sizeOnDisk) || 0 : +x.sizeOnDisk || 0; if (!(size > 0)) continue;
      bytes += size; count++;
      const added = Date.parse(x.added || '') || 0; if (added && now - added < 30 * DAY) recent += size;
      const img = (x.images || []).find(i => i.coverType === 'poster') || {};
      const e = { sid: l.sid, id: x.id, title: String(x.title || '').slice(0, 200), year: +x.year || 0, tv, bytes: size, poster: img.remoteUrl || x.remotePoster || '',
        files: tv ? +((x.statistics || {}).episodeFileCount) || 0 : 1 };
      all.push(e);
      if (+x.tmdbId > 0) { const m = byTmdb[tv ? 'tv' : 'movie'], o = m.get(+x.tmdbId); m.set(+x.tmdbId, (o || 0) + size); }
    }
    apps.push({ sid: l.sid, name: l.name, type: l.type, bytes, count, recent });
  }
  const top = all.sort((a, b) => b.bytes - a.bytes).slice(0, 25);
  // Each title counts once for each person (asking twice, or voting for it, does not count it twice).
  const per = new Map();
  for (const r of requests || []) {
    if (r.status !== 'approved' || r.episode) continue;
    const size = byTmdb[r.mediaType === 'tv' ? 'tv' : 'movie'].get(+r.mediaId) || 0; if (!size) continue;
    const p = per.get(r.uid) || { seen: new Set(), bytes: 0, count: 0 }, k = r.mediaType + r.mediaId;
    if (!p.seen.has(k)) { p.seen.add(k); p.bytes += size; p.count++; }
    per.set(r.uid, p);
  }
  const names = new Map((users || []).map(u => [u.id, u.name]));
  const people = [...per.entries()].filter(([id]) => names.has(id)).map(([id, p]) => ({ id, name: names.get(id), bytes: p.bytes, count: p.count }))
    .sort((a, b) => b.bytes - a.bytes).slice(0, 12);
  const total = apps.reduce((a, x) => a + x.bytes, 0), recent = apps.reduce((a, x) => a + x.recent, 0);
  return { total, recent, perDay: Math.round(recent / 30), apps: apps.sort((a, b) => b.bytes - a.bytes), top, people };
}

module.exports = { summarize };
