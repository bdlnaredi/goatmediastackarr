'use strict';
// Refract (getrefract.app): a free tracker for what you watch. Each person connects their own personal key (rfk_…,
// made in Refract under Settings, Developers). GoatMediaStackarr then
//  - brings their Refract history in (counted as watched for Surprise me and For you), and
//  - sends what they finish in Plex (through Tautulli), Jellyfin, Emby and the app's player to their Refract history.
// API: https://getrefract.app/v1 (OpenAPI at /v1/openapi.json). Titles are found by their TMDB number.
const crypto = require('crypto');

const BASE = () => (process.env.REFRACT_URL || 'https://getrefract.app').replace(/\/+$/, '') + '/v1';
const KEY_RE = /^rfk_[A-Za-z0-9_-]{8,200}$/;

function create(key, fetchImpl = fetch) {
  const call = async (method, pth, body, headers = {}) => {
    const r = await fetchImpl(BASE() + pth, { method, signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    if (r.status === 401 || r.status === 403) throw new Error('Refract did not accept the key (it may have been removed, or lacks history access)');
    if (r.status === 429) throw new Error('Refract asked to slow down; trying again later');
    if (!r.ok && r.status !== 404) throw new Error('Refract answered ' + r.status);
    if (r.status === 404) return null;
    return r.status === 204 ? {} : r.json().catch(() => ({}));
  };
  // Refract's own id for a title (kept, as a title's id does not change).
  const ids = new Map();
  const refractId = async (type, tmdb) => {
    const k = type + ':' + tmdb; if (ids.has(k)) return ids.get(k);
    const d = await call('GET', `/search/tmdb/${encodeURIComponent(tmdb)}?type=${type === 'tv' ? 'show' : 'movie'}`);
    const id = (((d && d.data) || [])[0] || {}).ids?.refract || null; ids.set(k, id); return id;
  };
  return {
    me: () => call('GET', '/me'),
    /** Every movie and show in their history, as "movie:<tmdb>" / "tv:<tmdb>" (up to [pages] pages of 200 each). */
    async history(pages = 25) {
      const out = new Set();
      for (const kind of ['movies', 'episodes']) {
        let cursor = '';
        for (let i = 0; i < pages; i++) {
          const d = await call('GET', `/history/${kind}?limit=200${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`); if (!d) break;
          for (const x of d.data || []) { const w = kind === 'movies' ? x.movie : x.show, t = w && w.ids && w.ids.tmdb; if (t) out.add((kind === 'movies' ? 'movie:' : 'tv:') + t); }
          if (!d.has_more || !d.next_cursor) break; cursor = d.next_cursor;
        }
      }
      return out;
    },
    /** One finished play: { type: 'movie', tmdb, at } or { type: 'episode', show (TMDB), season, number, at }. True when sent. */
    async send(p, who = '') {
      const at = new Date(p.at || Date.now()).toISOString();
      if (p.type === 'movie') {
        const id = await refractId('movie', p.tmdb); if (!id) return false;
        // The same play sent twice (a retry) is one play: the key is made from who, what and when.
        const ik = crypto.createHash('sha256').update([who, 'movie', p.tmdb, at].join('|')).digest('hex').slice(0, 32);
        await call('POST', '/history/movies', { movie_id: id, watched_at: at }, { 'Idempotency-Key': ik }); return true;
      }
      const id = await refractId('tv', p.show); if (!id || !(p.number > 0)) return false;
      const r = await call('PUT', `/history/episodes/${encodeURIComponent(id)}/${+p.season || 0}/${+p.number}`, { watched_at: at });
      return r !== null;
    },
  };
}

module.exports = { create, KEY_RE, BASE };
