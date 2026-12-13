'use strict';
// Leaving soon: space rules that remove what was watched a while ago, never without warning. A title that fits the
// rules is first put on the "Leaving soon" list for some days; the people who asked for it (or voted for it) hear,
// and anyone can press "Keep it". Only what is still on the list, still fits and was not kept is removed.
//
// Rules: { on, days: watched at least this long ago, unwatchedDays: added this long ago and never watched (0: never),
//          freePct: only while free space is under this % (0: always), warn: days on the list, movies, shows }.

const DAY = 864e5;

/**
 * Which titles fit the rules now. lib: [{ key: 'movie:<tmdb>' | 'tv:<tmdb>', tv, ended, added, title, ... }];
 * watched: Map key → last time anyone watched it; kept: Set of keys; askers: Map key → [uid] who asked or voted;
 * seenBy: (uid, key) → whether that person watched it. Everyone who asked must have watched it.
 */
function candidates(lib, watched, kept, askers, seenBy, r, now = Date.now()) {
  if (!r || !r.on) return [];
  const out = [];
  for (const x of lib) {
    if (kept.has(x.key) || !(x.size > 0)) continue;
    if (x.tv ? !r.shows || !x.ended : !r.movies) continue;
    const last = watched.get(x.key) || 0, added = +x.added || 0;
    let why = '';
    if (last && now - last >= r.days * DAY) why = `watched ${Math.floor((now - last) / DAY)} days ago`;
    else if (!last && r.unwatchedDays > 0 && added && now - added >= r.unwatchedDays * DAY) why = `added ${Math.floor((now - added) / DAY)} days ago, never watched`;
    if (!why) continue;
    const who = askers.get(x.key) || [];
    if (last && who.some(u => !seenBy(u, x.key))) continue;      // someone who asked has not watched it yet
    out.push({ ...x, why });
  }
  return out;
}

/**
 * The list kept day to day: new candidates join (with the day they would go), ones that no longer fit leave, and the
 * ones whose day came are returned to remove. When space is not short (and the rules say "only then"), nothing goes.
 */
function step(list, cands, r, spaceShort, now = Date.now()) {
  const prev = new Map((list || []).map(x => [x.key, x])), next = [], go = [], added = [];
  for (const c of cands) {
    const p = prev.get(c.key);
    if (p) { next.push({ ...p, why: c.why, title: c.title }); if (p.at <= now && (!(r.freePct > 0) || spaceShort)) go.push(p); }
    else { const e = { key: c.key, sid: c.sid, id: c.id, tv: !!c.tv, title: c.title, year: c.year || 0, poster: c.poster || '', size: c.size || 0, why: c.why, since: now, at: now + Math.max(1, r.warn || 7) * DAY };
      next.push(e); added.push(e); }
  }
  const goKeys = new Set(go.map(x => x.key));
  return { list: next.filter(x => !goKeys.has(x.key)), go, added };
}

module.exports = { candidates, step, DAY };
