// Seeding for bonus points. Some private trackers (IPTorrents, for one) pay bonus points for each torrent seeding,
// whatever its size, up to a number of torrents; seeding more than that earns nothing more. So per tracker, that many
// torrents keep seeding and no more: torrents still short of their seeding goal count first, and the rest of the places
// go to ones that met it, the smallest first (they earn the same and take the least space).

// Trackers whose rules are known, to fill in with one tap (Settings → Download rules → Seeding goals). bonus: how many
// seeding torrents earn bonus points; pts: points each earns an hour.
const PRESETS = [
  { name: 'IPTorrents', tracker: 'iptorrents.com', ratio: 1, days: 14, how: 'either', bonus: 15, pts: 0.2,
    note: 'Seed to 1:1 or 336 hours (2 weeks). Bonus: 0.2 points an hour for each torrent seeded in full, up to 15 torrents (72 a day).' },
];
const SEEDING_STATE = /^(uploading|stalledUP|queuedUP|forcedUP|checkingUP)$/;

// rows: finished torrents { host, size, state, met, importing }; ruleOf(host) → the tracker's rule or null.
// Marks the ones kept for bonus (met = false, bonus = true) and returns a summary per tracker with a bonus.
function pick(rows, ruleOf) {
  const out = [];
  for (const host of [...new Set(rows.map(x => x.host).filter(Boolean))]) {
    const r = ruleOf(host); if (!r || !(r.bonus > 0)) continue;
    const mine = rows.filter(x => x.host === host), owed = mine.filter(x => !x.met).length;
    let slots = Math.max(0, r.bonus - owed);
    const can = mine.filter(x => x.met && !x.importing).sort((a, b) => ((a.size || 0) - (b.size || 0)) || (SEEDING_STATE.test(b.state) - SEEDING_STATE.test(a.state)));
    for (const x of can) { if (!slots) break; slots--; x.met = false; x.bonus = true; x.keepFor = `earning bonus points (${r.bonus} torrents count)`; }
    const seeding = Math.min(r.bonus, mine.filter(x => !x.met).length);
    out.push({ host, keep: r.bonus, seeding, short: Math.max(0, r.bonus - seeding), pts: r.pts || 0, perDay: Math.round(seeding * (r.pts || 0) * 24 * 10) / 10 });
  }
  return out;
}

module.exports = { PRESETS, SEEDING_STATE, pick };
