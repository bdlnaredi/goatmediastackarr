'use strict';
// "Surprise me": one title from the library this person has not watched, leaning toward the genres they watch most.
// items: library titles as libItem gives them ({ sid, id, tmdb, title, tv, genres, runtime, cert, rating, have }).

const FAMILY = /^(G|PG|TV-G|TV-Y|TV-Y7|TV-Y7-FV|TV-PG|U|UA|NR-FAMILY)$/i;
const MOODS = {
  funny: ['Comedy', 'Animation', 'Family'],
  exciting: ['Action', 'Adventure', 'Thriller', 'Action & Adventure', 'War'],
  scary: ['Horror', 'Mystery', 'Thriller'],
  feelgood: ['Romance', 'Family', 'Music', 'Comedy', 'Animation'],
  thoughtful: ['Drama', 'Documentary', 'History', 'Biography'],
  mindbending: ['Science Fiction', 'Sci-Fi', 'Sci-Fi & Fantasy', 'Fantasy', 'Mystery'],
};

/** Genre → how much this person likes it (how often it is among what they watched). */
function taste(items, seen) {
  const t = {};
  for (const x of items) if (x.tmdb && seen.has((x.tv ? 'tv:' : 'movie:') + x.tmdb)) for (const g of x.genres || []) t[g] = (t[g] || 0) + 1;
  return t;
}

/**
 * Picks [n] titles: has a file, not watched, fits the filters ({ kind: 'movie'|'tv'|'any', max: minutes, mood, family }),
 * drawn at random with more weight for liked genres and better ratings. [rand] is for tests.
 */
function pick(items, seen, f = {}, n = 3, rand = Math.random) {
  const mood = MOODS[f.mood], liked = taste(items, seen), top = Math.max(1, ...Object.values(liked));
  const pool = items.filter(x => x.have > 0 && !(x.tmdb && seen.has((x.tv ? 'tv:' : 'movie:') + x.tmdb))
    && (f.kind === 'movie' ? !x.tv : f.kind === 'tv' ? x.tv : true)
    && (!(f.max > 0) || (x.runtime > 0 && x.runtime <= f.max))
    && (!mood || (x.genres || []).some(g => mood.includes(g)))
    && (!f.family || FAMILY.test(String(x.cert || ''))));
  const w = x => 1 + 2 * Math.max(0, ...(x.genres || []).map(g => (liked[g] || 0) / top)) + Math.max(0, (+x.rating || 0) - 5) / 2;
  const out = [], left = pool.map(x => ({ x, w: w(x) }));
  while (out.length < n && left.length) {
    let r = rand() * left.reduce((a, y) => a + y.w, 0), i = 0;
    for (; i < left.length - 1; i++) { r -= left[i].w; if (r <= 0) break; }
    out.push(left.splice(i, 1)[0].x);
  }
  return { picks: out, pool: pool.length };
}

module.exports = { pick, taste, MOODS, FAMILY };
