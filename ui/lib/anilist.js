'use strict';
// AniList (anilist.co): what you watch of anime is marked on your AniList, and your "planning to watch" list comes in.
// Each person connects with a token: an admin makes one AniList API client (AniList → Settings → Developer, with the
// redirect URL https://anilist.co/api/v2/oauth/pin), and the app opens AniList's page that shows a token to copy.
// AniList splits a show by season (each season is its own entry), so a season is found by its title and year.

const URL_ = () => process.env.ANILIST_URL || 'https://graphql.anilist.co';
const authUrl = clientId => `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(clientId)}&response_type=token`;

function create(token, fetchImpl = fetch) {
  const q = async (query, variables = {}) => {
    const r = await fetchImpl(URL_(), { method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify({ query, variables }) });
    if (r.status === 401 || r.status === 400 && !token) throw new Error('AniList did not accept the token (it may have run out: connect again)');
    if (r.status === 429) throw new Error('AniList asked to slow down; trying again later');
    const d = await r.json().catch(() => ({}));
    if (d.errors && d.errors.length) { const m = d.errors[0].message || 'AniList error'; if (/invalid token|unauthorized/i.test(m)) throw new Error('AniList did not accept the token (connect again)'); throw new Error(m); }
    if (!r.ok) throw new Error('AniList answered ' + r.status);
    return d.data || {};
  };
  const cache = new Map();
  return {
    /** Who the token belongs to. */
    me: async () => (await q('query { Viewer { id name } }')).Viewer || null,
    /** The AniList entries for a show's title: TV series, in order of airing. */
    search: async title => {
      const k = String(title).toLowerCase(); if (cache.has(k)) return cache.get(k);
      const d = await q(`query ($s: String) { Page(perPage: 20) { media(search: $s, type: ANIME, sort: [SEARCH_MATCH]) { id episodes format startDate { year } title { romaji english } } } }`, { s: title });
      const l = (((d.Page || {}).media) || []).filter(m => ['TV', 'TV_SHORT', 'ONA'].includes(m.format)); cache.set(k, l); return l;
    },
    /** Marks progress (episodes watched) on an entry; finished when it reaches the last episode. */
    progress: async (mediaId, n, total) => q(`mutation ($id: Int, $p: Int, $st: MediaListStatus) { SaveMediaListEntry(mediaId: $id, progress: $p, status: $st) { id progress status } }`,
      { id: mediaId, p: n, st: total && n >= total ? 'COMPLETED' : 'CURRENT' }),
    /** What is on an entry now (to never lower it). */
    entry: async (mediaId, userId) => ((await q(`query ($id: Int, $u: Int) { MediaList(mediaId: $id, userId: $u) { progress status } }`, { id: mediaId, u: userId }).catch(() => ({}))).MediaList) || null,
    /** The "planning to watch" list: titles with their year and kind. */
    planning: async userId => {
      const d = await q(`query ($u: Int) { MediaListCollection(userId: $u, type: ANIME, status: PLANNING) { lists { entries { media { id format startDate { year } title { romaji english } } } } } }`, { u: userId });
      return (((d.MediaListCollection || {}).lists) || []).flatMap(l => (l.entries || []).map(e => e.media)).filter(Boolean);
    },
  };
}

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** The entry for season [season] of a show: the one that started in [year] (when known), else the n-th TV entry. */
function pickSeason(list, title, season, year) {
  const same = list.filter(m => [m.title.english, m.title.romaji].some(t => norm(t).startsWith(norm(title).slice(0, 12))));
  const l = (same.length ? same : list).slice().sort((a, b) => ((a.startDate || {}).year || 9999) - ((b.startDate || {}).year || 9999));
  if (year) { const y = l.find(m => (m.startDate || {}).year === year); if (y) return y; }
  return l[Math.max(0, (season || 1) - 1)] || null;
}

module.exports = { create, authUrl, pickSeason, norm };
