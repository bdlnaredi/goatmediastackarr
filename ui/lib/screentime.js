'use strict';
// Daily screen time for a profile (usually a kids profile): so many minutes a day on school days (Monday to Friday)
// and on weekends. Time counts while something plays: on Plex or Jellyfin, or in the app's own player. The day is
// the server's (the container's TZ).

const MAX = 24 * 60;
const mins = v => { const n = Math.round(+v); return Number.isFinite(n) && n > 0 ? Math.min(MAX, n) : 0; };

/** The saved setting, cleaned: { school, weekend } in minutes, or null when off. 0 for one of them: no limit that day. */
function clean(b) {
  if (!b || b.on === false) return null;
  const c = { school: mins(b.school), weekend: mins(b.weekend) };
  return c.school || c.weekend ? c : null;
}
const weekend = d => d.getDay() === 0 || d.getDay() === 6;
/** Minutes allowed on day [d]; 0 means no limit that day. */
const allowed = (c, d = new Date()) => { const x = clean(c); return x ? (weekend(d) ? x.weekend : x.school) : 0; };
/** "2026-12-18": the key of the day's count. */
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** { limit, used, left } in minutes for day [d] (left null when there is no limit). usedMs: what was counted today. */
function today(c, usedMs, d = new Date()) {
  const limit = allowed(c, d), used = Math.floor((usedMs || 0) / 60000);
  return { limit, used, left: limit ? Math.max(0, limit - used) : null };
}
/** "1 h 20 min" */
const human = m => m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : `${m} min`;

module.exports = { clean, allowed, dayKey, today, human, weekend };
