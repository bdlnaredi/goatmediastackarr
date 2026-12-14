// Seeding for bonus points. Private trackers pay bonus points for what you keep seeding, each in its own way:
//   each:    the same for every torrent seeding, up to a number of torrents (IPTorrents: 0.2 an hour each, up to 15).
//   avistaz: the AvistaZ formula: by how many torrents are seeding (up to 2 an hour at 100 torrents), plus extra for
//            old torrents that few others seed, and for big and huge ones.
// Per tracker, at least as many torrents as earn the full count bonus keep seeding, even after they met their seeding
// goal: first the ones still short of it, then the ones that earn the most extra, then the smallest (same points, least
// space). Torrents few others are seeding keep seeding too (the trackers ask not to leave them).

const GB = 1024 ** 3, DAY = 86400e3;

const MODELS = {
  each: {
    name: 'The same for each torrent',
    full: r => Math.max(0, r.bonus || 0),
    base: (n, r) => Math.min(n, r.bonus || 0) * (r.pts || 0),
    extra: () => 0,
    cap: () => Infinity,
  },
  avistaz: {
    name: 'AvistaZ formula',
    // [torrents < 10] = max(0.1, 0.05 × torrents); [torrents ≥ 10] = min(2, 1 + 0.01 × torrents): full at 100.
    full: r => r.bonus > 0 ? r.bonus : 100,
    base: n => n <= 0 ? 0 : n < 10 ? Math.max(0.1, 0.05 * n) : Math.min(2, 1 + 0.01 * n),
    // Old (over 6 months, 2 or fewer seeds, at least 1 leech): 1 an hour. Over 10 GB: 0.1. Over 99 GB: 0.5 more.
    // How old the torrent is on the site is not known here; when it was added to the download app is used (it is at
    // least that old).
    extra: (x, now) => (x.added > 0 && now - x.added > 182 * DAY && x.seeds != null && x.seeds <= 2 && (x.leeches || 0) >= 1 ? 1 : 0)
      + ((x.size || 0) > 10 * GB ? 0.1 : 0) + ((x.size || 0) > 99 * GB ? 0.5 : 0),
    cap: () => 99,
  },
};

// Trackers whose rules are known, to fill in with one tap (Settings → Download rules → Seeding goals).
const PRESETS = [
  { name: 'IPTorrents', tracker: 'iptorrents.com', ratio: 1, days: 14, how: 'either', model: 'each', bonus: 15, pts: 0.2, minSeeds: 0, activeDays: 0,
    note: 'Seed to 1:1 or 336 hours (2 weeks). Bonus: 0.2 points an hour for each torrent seeded in full, up to 15 torrents (72 a day).' },
  { name: 'AvistaZ', tracker: 'avistaz.to', ratio: 0.5, days: 0, how: 'either', model: 'avistaz', bonus: 100, pts: 0, minSeeds: 2, activeDays: 90,
    note: 'Ratio 0.5 for each torrent; do not stop while few others seed it. Bonus by number of torrents seeding (full at 100), plus old, big and huge torrents. Download at least one torrent every 90 days.' },
];
const SEEDING_STATE = /^(uploading|stalledUP|queuedUP|forcedUP|checkingUP)$/;

const modelOf = r => MODELS[r && r.model] || MODELS.each;
// Others seeding it: the swarm's seeders, without us when we are one.
const others = x => x.seeds == null ? null : Math.max(0, x.seeds - (SEEDING_STATE.test(x.state || '') ? 1 : 0));

// rows: finished torrents { host, size, state, met, importing, added (ms), seeds, leeches }; ruleOf(host) → the rule.
// Marks the ones kept for bonus or for few seeders (met = false, bonus/rare = true, keepFor) and returns a summary per
// tracker that has a bonus.
function pick(rows, ruleOf, now = Date.now()) {
  const out = [];
  for (const host of [...new Set(rows.map(x => x.host).filter(Boolean))]) {
    const r = ruleOf(host); if (!r) continue;
    const mine = rows.filter(x => x.host === host), M = modelOf(r);
    // Few others seeding it: kept, whatever the bonus.
    if (r.minSeeds > 0) for (const x of mine) { const o = others(x); if (x.met && !x.importing && o != null && o < r.minSeeds) { x.met = false; x.rare = true; x.keepFor = `only ${o} other seeder${o === 1 ? '' : 's'}`; } }
    const hasBonus = r.model === 'avistaz' || r.bonus > 0;
    if (!hasBonus) continue;
    const full = M.full(r), extra = x => M.extra(x, now);
    let slots = Math.max(0, full - mine.filter(x => !x.met).length);
    const can = mine.filter(x => x.met && !x.importing).sort((a, b) => (extra(b) - extra(a)) || ((a.size || 0) - (b.size || 0)) || (SEEDING_STATE.test(b.state) - SEEDING_STATE.test(a.state)));
    for (const x of can) {
      // A torrent that earns 1 an hour by itself (old and rare) is worth keeping even past the count.
      if (!slots && extra(x) < 1) break;
      if (slots) slots--;
      x.met = false; x.bonus = true; x.keepFor = `earning bonus points${extra(x) ? ` (+${Math.round(extra(x) * 100) / 100} an hour)` : ''}`;
    }
    const kept = mine.filter(x => !x.met), n = kept.length;
    const perHour = Math.min(M.cap(r), M.base(n, r) + kept.reduce((a, x) => a + extra(x), 0));
    out.push({ host, model: r.model || 'each', keep: full, seeding: Math.min(n, full), short: Math.max(0, full - n), perHour: Math.round(perHour * 100) / 100, perDay: Math.round(perHour * 24 * 10) / 10,
      fullPerHour: Math.round(M.base(full, r) * 100) / 100 });
  }
  return out;
}

module.exports = { PRESETS, MODELS, SEEDING_STATE, pick, others, GB };
