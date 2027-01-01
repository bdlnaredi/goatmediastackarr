// Plex access profiles: what each person you share Plex with may see (which libraries, up to which age rating, which
// labels), chosen by their Discord role, by hand, or the Default one for everyone else; and what plex.tv is told.
'use strict';
const BED = require('./bedtime');

// The youngest age a content rating is meant for. Plex keeps ratings as the metadata agent gives them, some with a
// country in front ("in/UA", "gb/12A", "de/16"). Unknown or unrated: 18, so a restricted profile never sees them.
const AGE = {
  0: ['g', 'tv-y', 'tv-g', 'u', 'e', 'all', '0', 'approved', 'passed', 'l', 'al', 'tp', 'btl', 'a.g.'],
  7: ['tv-y7', 'tv-y7-fv', 'pg', 'tv-pg', '6', '7', 'u/a 7+', 'ua7+', 'ua 7+', '8', '9', '10', 'pg-8', 'y7'],
  13: ['pg-13', '12', '12a', '13', '13+', 'ua', 'u/a', 'u/a 13+', 'ua13+', 'ua 13+', 'tv-14', '14', '14a', 'm', 'pg-12', '11'],
  15: ['15', '15+', 'ma15+'],
  16: ['16', '16+', 'u/a 16+', 'ua16+', 'ua 16+'],
  17: ['r', 'tv-ma', '17'],
};
const AGE_OF = new Map(); for (const [a, l] of Object.entries(AGE)) for (const r of l) AGE_OF.set(r, +a);
/** The age a rating is for (0, 7, 13, 15, 16, 17, 18). */
function ageOf(rating) {
  let r = String(rating || '').trim().toLowerCase(); if (!r) return 18;
  if (r.includes('/') && /^[a-z]{2}\//.test(r)) r = r.slice(3);
  return AGE_OF.has(r) ? AGE_OF.get(r) : 18;
}
// The age levels a profile picks from.
const LEVELS = [[7, 'Little kids (up to 7)'], [12, 'Kids (up to 12)'], [15, 'Teenagers (up to 15)'], [17, 'Young adults (up to 17)'], [18, 'Everything (adults)']];
// A start: the roles people often use. The admin changes them as they like.
const STARTER = [
  { id: 'kids', name: 'Kids', role: 'Kids', maxAge: 7, libs: [], blockLabels: [], onlyLabels: [], sync: false, color: 0x57c7ff, maxStreams: 1, bedtime: { from: '21:00', to: '07:00', school: true } },
  { id: 'teen', name: 'Teenager', role: 'Teenager', maxAge: 15, libs: [], blockLabels: [], onlyLabels: [], sync: false, color: 0x9b7bff },
  { id: 'young', name: 'Young adult', role: 'Young adult', maxAge: 17, libs: [], blockLabels: [], onlyLabels: [], sync: true, color: 0xffb347 },
  { id: 'mature', name: 'Mature', role: 'Mature', maxAge: 18, libs: [], blockLabels: [], onlyLabels: [], sync: true, color: 0xff6b6b },
  { id: 'family', name: 'Family', role: 'Family', maxAge: 18, libs: [], blockLabels: [], onlyLabels: [], sync: true, color: 0x3ecf8e },
  { id: 'friends', name: 'Friends', role: 'Friends', maxAge: 18, libs: [], blockLabels: [], onlyLabels: [], sync: false, color: 0xf4d35e, maxStreams: 1, maxRes: 1080 },
];
const DEFAULT = { id: 'default', name: 'Default (everyone else)', role: '', maxAge: 15, libs: [], blockLabels: [], onlyLabels: [], sync: false };

const words = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map(x => String(x).trim()).filter(Boolean))].slice(0, 30);
/** A profile as saved: nothing unexpected, nothing too long. */
function clean(p, i) {
  const a = +p.maxAge, id = String(p.id || '').replace(/[^\w-]/g, '').slice(0, 30) || 'p' + i;
  return { id, name: String(p.name || id).trim().slice(0, 40) || id, role: String(p.role || '').trim().slice(0, 100),
    maxAge: [7, 12, 15, 17, 18].includes(a) ? a : 18, libs: words(p.libs).filter(k => /^\d{1,9}$/.test(k)),
    blockLabels: words(p.blockLabels).map(x => x.slice(0, 60)), onlyLabels: words(p.onlyLabels).map(x => x.slice(0, 60)), sync: !!p.sync,
    // Streams: at most this many at once (0 = any), at most this picture height (0 = any), none in bedtime hours.
    maxStreams: Math.max(0, Math.min(10, Math.round(+p.maxStreams) || 0)), maxRes: [480, 720, 1080, 2160].includes(+p.maxRes) ? +p.maxRes : 0,
    bedtime: BED.clean(p.bedtime) || null,
    ...(p.color != null && Number.isFinite(+p.color) ? { color: Math.max(0, Math.min(0xffffff, Math.round(+p.color))) } : {}) };
}
function cfgOf(raw) {
  const c = raw || {}, list = (Array.isArray(c.profiles) ? c.profiles : STARTER).map(clean);
  const seen = new Set(), profiles = list.filter(p => p.id !== 'default' && !seen.has(p.id) && seen.add(p.id)).slice(0, 20);
  return { on: !!c.on, profiles, def: clean({ ...DEFAULT, ...(c.def || {}), id: 'default', role: '' }, 0), manual: c.manual && typeof c.manual === 'object' ? c.manual : {}, skip: words(c.skip) };
}
/** Which profile is this person's: by hand first, then the first profile (in list order) whose Discord role they have, else Default. */
function pick(cfg, person) {
  const byId = id => id === 'default' ? cfg.def : cfg.profiles.find(p => p.id === id);
  const m = cfg.manual[String(person.id)]; if (m && byId(m)) return { p: byId(m), why: 'set by hand' };
  const roles = (person.roles || []).map(r => String(r).toLowerCase());
  for (const p of cfg.profiles) if (p.role && roles.includes(p.role.toLowerCase())) return { p, why: 'Discord role ' + p.role };
  return { p: cfg.def, why: person.discord ? 'no profile role in Discord' : 'not found in Discord' };
}
/** plex.tv's filter text for a profile: allowed ratings (from the ratings your libraries really have), labels. */
function filterOf(p, ratings) {
  const parts = [];
  if (p.maxAge < 18) { const ok = [...new Set(ratings)].filter(r => ageOf(r) <= p.maxAge).sort(); parts.push('contentRating=' + (ok.length ? ok : ['__none__']).join('%2C')); }
  if (p.onlyLabels.length) parts.push('label=' + p.onlyLabels.join('%2C'));
  if (p.blockLabels.length) parts.push('label!=' + p.blockLabels.join('%2C'));
  return parts.join('|');
}
// plex.tv gives the filter back decoded in places: compare on one form.
const norm = f => { let v = String(f || ''); for (let i = 0; i < 3 && /%[0-9a-f]{2}/i.test(v); i++) { try { v = decodeURIComponent(v); } catch { break; } } return v.split('|').filter(Boolean).map(x => { const i = x.indexOf('='); return i < 0 ? x : x.slice(0, i + 1) + x.slice(i + 1).split(',').map(s => s.trim()).sort().join(','); }).sort().join('|'); };
const sameFilter = (a, b) => norm(a) === norm(b);

/** The people you share Plex with, from plex.tv's /api/users (friends only: Plex Home users have their own restrictions). */
function friends(xml, machineId) {
  const un = v => String(v || '').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const out = [];
  for (const m of String(xml).matchAll(/<User\b([^>]*?)(\/>|>([\s\S]*?)<\/User>)/g)) {
    const at = (s, n) => { const v = s.match(new RegExp('\\b' + n + '="([^"]*)"')); return v ? un(v[1]) : ''; };
    const a = m[1]; if (at(a, 'home') === '1') continue;
    const sv = [...String(m[3] || '').matchAll(/<Server\b([^>]*)\/?>/g)].map(x => x[1]).find(x => !machineId || at(x, 'machineIdentifier') === machineId);
    out.push({ id: at(a, 'id'), name: at(a, 'title') || at(a, 'username'), username: at(a, 'username'), email: at(a, 'email').toLowerCase(),
      thumb: at(a, 'thumb'), sync: at(a, 'allowSync') === '1', filterMovies: at(a, 'filterMovies'), filterTelevision: at(a, 'filterTelevision'),
      share: sv ? { id: at(sv, 'id'), libs: +at(sv, 'numLibraries') || 0, all: at(sv, 'allLibraries') === '1', pending: at(sv, 'pending') === '1' } : null });
  }
  return out.filter(f => f.id);
}
/** What has to change for one person: libraries (plex.tv section ids), filters, downloads. null = nothing. */
function plan(p, friend, ratings, sectionMap, lastIds) {
  const f = filterOf(p, ratings), allIds = Object.values(sectionMap), ids = (p.libs.length ? p.libs : Object.keys(sectionMap)).map(k => sectionMap[k]).filter(Boolean).sort((a, b) => a - b);
  const everything = ids.length === allIds.length;
  const need = { filters: !sameFilter(f, friend.filterMovies) || !sameFilter(f, friend.filterTelevision) || p.sync !== friend.sync,
    libs: !!friend.share && ((everything ? !(friend.share.all || friend.share.libs === allIds.length) : friend.share.all || friend.share.libs !== ids.length) || (lastIds != null && lastIds !== ids.join(','))) };
  return need.filters || need.libs ? { ...need, filter: f, ids, sync: p.sync } : null;
}

/** What a profile says about one stream now: null (fine), or { why, header } to stop it. [n] = which of this person's
 *  streams it is (1 = the first they started). */
function streamRule(p, x, n, d = new Date()) {
  if (!p) return null;
  if (p.bedtime && BED.isNow(p.bedtime, d)) return { header: 'Bedtime', why: `It is bedtime: nothing plays ${BED.until(p.bedtime)}. Sleep well!`, kind: 'bedtime' };
  if (p.maxStreams && n > p.maxStreams) return { header: 'Too many streams', why: `You can watch on ${p.maxStreams} screen${p.maxStreams > 1 ? 's' : ''} at once. Stop one of the others first.`, kind: 'streams' };
  if (p.maxRes && x.outH > p.maxRes * 1.1) return { header: 'Quality too high', why: `Please choose ${p.maxRes === 2160 ? '4K' : p.maxRes + 'p'} or lower in the player's quality setting, then play it again.`, kind: 'quality' };
  return null;
}
module.exports = { streamRule, ageOf, LEVELS, STARTER, DEFAULT, cfgOf, clean, pick, filterOf, sameFilter, friends, plan };
