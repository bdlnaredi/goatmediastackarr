'use strict';
// "Catch me up": where someone is in a show (the furthest episode they finished), the few episodes before it as a
// short recap, and which one is next (its title only, never its story). And spoiler-free mode: the story and
// pictures of episodes not watched yet are kept out of sight until asked for.

const key = (s, n) => s * 10000 + n;
/** The furthest episode of [show] in [plays] ({ type:'episode', show, season, number, at }), or null. */
function where(plays, show) {
  let best = null;
  for (const p of plays || []) if (p.type === 'episode' && +p.show === +show && p.season > 0 && p.number > 0)
    if (!best || key(p.season, p.number) > key(best.season, best.number) || key(p.season, p.number) === key(best.season, best.number) && p.at > best.at) best = { season: p.season, number: p.number, at: p.at };
  return best;
}
/** The [n] episodes up to the one reached (oldest first), and the next one. episodes: [{ season, number, title, overview }]. */
function recap(episodes, last, n = 3) {
  const l = (episodes || []).filter(e => e.season > 0 && e.number > 0).sort((a, b) => key(a.season, a.number) - key(b.season, b.number));
  const i = l.findIndex(e => e.season === last.season && e.number === last.number);
  const upto = i >= 0 ? l.slice(0, i + 1) : l.filter(e => key(e.season, e.number) <= key(last.season, last.number));
  const nx = l.find(e => key(e.season, e.number) > key(last.season, last.number));
  return { recap: upto.slice(-n).map(e => ({ season: e.season, number: e.number, title: e.title || '', overview: e.overview || '' })),
    next: nx ? { season: nx.season, number: nx.number, title: nx.title || '', date: nx.date || '' } : null };
}
/** How long ago, in words: "3 weeks ago". */
function since(at, now = Date.now()) {
  const d = Math.floor((now - at) / 864e5);
  if (d < 1) return 'today'; if (d < 2) return 'yesterday'; if (d < 14) return d + ' days ago';
  if (d < 60) return Math.round(d / 7) + ' weeks ago'; if (d < 730) return Math.round(d / 30) + ' months ago'; return Math.round(d / 365) + ' years ago';
}
/** Spoiler-free: an episode not watched yet loses its story and its picture (a frame of it). */
function hideEp(e) { return e && !e.watched && !(e.progress > 0.01) ? { ...e, summary: '', overview: '', thumb: '', spoiler: true } : e; }

module.exports = { where, recap, since, hideEp };
