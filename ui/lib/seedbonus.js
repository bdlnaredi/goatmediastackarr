// Seeding for bonus points. Private trackers pay bonus points for what you keep seeding, each in its own way:
//   each:    the same for every torrent seeding, up to a number of torrents (IPTorrents: 0.2 an hour each, up to 15).
//   avistaz: the AvistaZ network's formula: by how many torrents are seeding (up to 2 an hour at 100 torrents), plus
//            extra for old torrents that few others seed, and for big and huge ones.
//   unit3d:  UNIT3D sites (Blutopia, Aither, LST…): each torrent earns by its age, size, how long you have seeded it and
//            whether you are its last seeder. No limit: every torrent earns.
//   gazelle: Gazelle sites (Orpheus' open code; PTP, BTN and others use their own versions): each torrent earns by its
//            size, how long you have seeded it and how few others seed it. No limit either.
//   none:    seeding earns no bonus (or it is not known how).
// Per tracker, the set number of torrents keep seeding, even after they met their seeding goal: first the ones still
// short of it, then the newest downloads. The oldest downloads go first. Torrents few others seed keep seeding too.

const GB = 1024 ** 3, DAY = 86400e3, MONTH = 30 * DAY;
const age = (x, now) => x.added > 0 ? now - x.added : 0;

const MODELS = {
  each: {
    name: 'The same for each torrent, up to a number',
    capped: true,
    full: r => Math.max(0, r.bonus || 0),
    base: (n, r) => Math.min(n, r.bonus || 0) * (r.pts || 0),
    extra: () => 0,
    cap: () => Infinity,
  },
  avistaz: {
    name: 'AvistaZ network formula',
    capped: true,
    // [torrents < 10] = max(0.1, 0.05 × torrents); [torrents ≥ 10] = min(2, 1 + 0.01 × torrents): full at 100.
    full: r => r.bonus > 0 ? r.bonus : 100,
    base: n => n <= 0 ? 0 : n < 10 ? Math.max(0.1, 0.05 * n) : Math.min(2, 1 + 0.01 * n),
    // Old (over 6 months, 2 or fewer seeds, at least 1 leech): 1 an hour. Over 10 GB: 0.1. Over 99 GB: 0.5 more.
    // How old the torrent is on the site is not known here; when it was added to the download app is used (it is at
    // least that old).
    extra: (x, now) => (age(x, now) > 182 * DAY && x.seeds != null && x.seeds <= 2 && (x.leeches || 0) >= 1 ? 1 : 0)
      + ((x.size || 0) > 10 * GB ? 0.1 : 0) + ((x.size || 0) > 99 * GB ? 0.5 : 0),
    cap: () => 99,
  },
  torrentleech: {
    name: 'TorrentLeech (100 common + 100 rare torrents)',
    capped: true,
    // 0.04 an hour for each torrent over 10 MB, up to 200: 100 with more than 5 seeders and 100 with up to 5. Size
    // adds 2% (over 1 GB), 4% (2 GB), 8% (5 GB) or 10% (10 GB); up to 5 seeders adds 5% more.
    full: r => r.bonus > 0 ? r.bonus : 200,
    groups: r => { const f = r.bonus > 0 ? r.bonus : 200, rare = Math.ceil(f / 2); return [{ test: x => x.seeds != null && x.seeds <= 5, cap: rare, name: 'rare' }, { test: x => !(x.seeds != null && x.seeds <= 5), cap: f - rare, name: 'common' }]; },
    earns: x => (x.size || 0) > 10e6,
    base: () => 0,
    extra: x => { const sz = x.size || 0; if (sz <= 10e6) return 0;
      const pct = (sz > 10 * GB ? 0.10 : sz > 5 * GB ? 0.08 : sz > 2 * GB ? 0.04 : sz > GB ? 0.02 : 0) + (x.seeds != null && x.seeds <= 5 ? 0.05 : 0);
      return 0.04 * (1 + pct); },
    cap: () => Infinity,
  },
  unit3d: {
    name: 'UNIT3D (by age, size and seeding time)',
    capped: false,
    full: r => Math.max(0, r.bonus || 0),
    base: () => 0,
    // UNIT3D's own defaults (sites can change them), points an hour: last seeder 2; older than 12 months 1.5, than
    // 6 months 1; 100 GiB and up 0.75, 25 GiB 0.5, 1 GiB 0.25; seeded a year 2, 6 months 1, 3 months 0.75, 2 months
    // 0.5, a month 0.25.
    extra: (x, now) => {
      const a = age(x, now), sz = x.size || 0, st = (x.seedSecs || 0) * 1000;
      return (x.seeds === 1 && SEEDING_STATE.test(x.state || '') ? 2 : 0)
        + (a >= 12 * MONTH ? 1.5 : a >= 6 * MONTH ? 1 : 0)
        + (sz >= 100 * GB ? 0.75 : sz >= 25 * GB ? 0.5 : sz >= GB ? 0.25 : 0)
        + (st >= 12 * MONTH ? 2 : st >= 6 * MONTH ? 1 : st >= 3 * MONTH ? 0.75 : st >= 2 * MONTH ? 0.5 : st >= MONTH ? 0.25 : 0);
    },
    cap: () => Infinity,
  },
  gazelle: {
    name: 'Gazelle (by size, seeding time and seeders)',
    capped: false,
    full: r => Math.max(0, r.bonus || 0),
    base: () => 0,
    // GiB × (0.0433 + 0.07 × ln(1 + days seeded)) / seeders^0.35, an hour.
    extra: x => (x.size || 0) / GB * (0.0433 + 0.07 * Math.log(1 + (x.seedSecs || 0) / 86400)) / Math.pow(Math.max(x.seeds || 1, 1), 0.35),
    cap: () => Infinity,
  },
  none: { name: 'No bonus for seeding', capped: false, full: () => 0, base: () => 0, extra: () => 0, cap: () => Infinity },
};

// Trackers' rules, to fill in with one tap (Settings → Download rules → Seeding goals). `match`: the sites (and Prowlarr
// names) that are this tracker. `from`: where the rules come from — 'you' (the rules you sent), 'network' (the same
// network's rules), 'software' (the site software's own defaults: the site may have changed them), 'reported' (from
// other people's write-ups). Anything but 'you' says to check the tracker's own rules page.
const AVZ = { ratio: 0.5, days: 0, how: 'either', model: 'avistaz', bonus: 100, pts: 0, minSeeds: 2, activeDays: 90, loginDays: 60 };
const U3D = { ratio: 0, days: 7, how: 'either', model: 'unit3d', bonus: 25, pts: 0, minSeeds: 0, activeDays: 0 };
const PRESETS = [
  { name: 'IPTorrents', tracker: 'iptorrents.com', match: ['iptorrents', 'stackoverflow.tech', 'ipt'], ratio: 1, days: 14, how: 'either', model: 'each', bonus: 15, pts: 0.2, minSeeds: 0, activeDays: 0, from: 'you',
    note: 'Seed to 1:1 or 336 hours (2 weeks). Bonus: 0.2 points an hour for each torrent seeded in full, up to 15 torrents (72 a day).' },
  { name: 'TorrentDay', tracker: 'torrentday.com', match: ['torrentday', 'td.al', 'tday.love', 'torrentday.it'], ratio: 1, days: 3.5, how: 'either', model: 'each', bonus: 15, pts: 0.2, minSeeds: 0, activeDays: 89, loginDays: 89, from: 'you',
    note: 'Seed to 1:1 or 72 hours (half a day more is used, as the site\'s own count is what counts). Bonus: 0.2 points an hour for each torrent seeding, up to 15 torrents (72 a day), and 1 more an hour while uploading to someone. Use the account at least every 89 days.' },
  { name: 'SceneTime', tracker: 'scenetime.com', match: ['scenetime'], ratio: 0, days: 3.5, how: 'either', model: 'each', bonus: 25, pts: 0, minSeeds: 0, activeDays: 0, from: 'you',
    note: 'Seed every torrent at least 72 hours, whatever the ratio (half a day more is used, to be safe). Bonus: every torrent seeding in full earns the same each hour, with no limit, so more torrents earn more; the 25 newest keep seeding (raise it for more points). How many points each earns is not published.' },
  { name: 'AvistaZ', tracker: 'avistaz.to', match: ['avistaz'], ...AVZ, from: 'you',
    note: 'Ratio 0.5 for each torrent; do not stop while few others seed it. Bonus by number of torrents seeding (full at 100), plus old, big and huge torrents. Download at least one torrent every 90 days.' },
  { name: 'PrivateHD', tracker: 'privatehd.to', match: ['privatehd'], ...AVZ, from: 'network', note: 'AvistaZ network: the same rules and bonus as AvistaZ.' },
  { name: 'CinemaZ', tracker: 'cinemaz.to', match: ['cinemaz'], ...AVZ, from: 'network', note: 'AvistaZ network: the same rules and bonus as AvistaZ.' },
  { name: 'ExoticaZ', tracker: 'exoticaz.to', match: ['exoticaz'], ...AVZ, from: 'network', note: 'AvistaZ network: the same rules and bonus as AvistaZ.' },
  { name: 'AnimeZ', tracker: 'animez.to', match: ['animez', 'animetorrents'], ...AVZ, from: 'network', note: 'AvistaZ network: the same rules and bonus as AvistaZ.' },
  { name: 'FileList', tracker: 'filelist.io', match: ['filelist', 'flro.org', 'thefl.org'], ratio: 1, days: 2, how: 'either', model: 'none', bonus: 0, pts: 0, minSeeds: 0, activeDays: 0, from: 'reported',
    note: 'Seed to ratio 1 or 48 hours. How seeding earns bonus is not known here.' },
  { name: 'TorrentLeech', tracker: 'torrentleech.org', match: ['torrentleech', 'tleechreload', 'tlgetin'], ratio: 1, days: 10, how: 'either', model: 'torrentleech', bonus: 200, pts: 0, minSeeds: 0, activeDays: 0, from: 'reported',
    note: 'Seed to 1:1 or 10 days for new members (8, 7, 6 and 4 days for higher classes; none for VIP) — check its rules page. Bonus (from the rules you sent): 0.04 points an hour for each torrent over 10 MB, up to 100 with more than 5 seeders and 100 with up to 5; bigger and rarer ones earn up to 15% more.' },
  { name: 'BeyondHD', tracker: 'beyond-hd.me', match: ['beyond-hd', 'beyondhd', 'bhd'], ratio: 1, days: 5, how: 'both', model: 'unit3d', bonus: 25, pts: 0, minSeeds: 0, activeDays: 0, from: 'reported',
    note: 'Seed to 1:1 and 5 days (to be safe). Runs on UNIT3D; its bonus may differ from UNIT3D\'s defaults.' },
  { name: 'Blutopia', tracker: 'blutopia.cc', match: ['blutopia', 'blu'], ...U3D, from: 'software', note: 'UNIT3D site: its defaults are 7 days seeding, and bonus by age, size and seeding time.' },
  { name: 'Aither', tracker: 'aither.cc', match: ['aither'], ...U3D, from: 'software', note: 'UNIT3D site: its defaults are 7 days seeding, and bonus by age, size and seeding time.' },
  { name: 'LST', tracker: 'lst.gg', match: ['lst.gg', 'lst'], ...U3D, from: 'software', note: 'UNIT3D site: its defaults are 7 days seeding, and bonus by age, size and seeding time.' },
  { name: 'OnlyEncodes', tracker: 'onlyencodes.cc', match: ['onlyencodes'], ...U3D, from: 'software', note: 'UNIT3D site: its defaults are 7 days seeding, and bonus by age, size and seeding time.' },
  { name: 'Fearnopeer', tracker: 'fearnopeer.com', match: ['fearnopeer'], ...U3D, from: 'software', note: 'UNIT3D site: its defaults are 7 days seeding, and bonus by age, size and seeding time.' },
  { name: 'DesiTorrents', tracker: 'torrent.desi', match: ['desitorrents', 'torrent.desi'], ...U3D, from: 'software', note: 'UNIT3D site: its defaults are 7 days seeding, and bonus by age, size and seeding time.' },
  { name: 'PassThePopcorn', tracker: 'passthepopcorn.me', match: ['passthepopcorn', 'ptp'], ratio: 1, days: 3, how: 'either', model: 'gazelle', bonus: 25, pts: 0, minSeeds: 0, activeDays: 0, from: 'reported',
    note: 'Seed to 1:1 or 72 hours. Bonus grows with size, seeding time and fewer seeders (its own formula; Gazelle\'s is used here).' },
  { name: 'BroadcasTheNet', tracker: 'broadcasthe.net', match: ['broadcasthe', 'btn'], ratio: 1, days: 5, how: 'either', model: 'gazelle', bonus: 25, pts: 0, minSeeds: 0, activeDays: 0, from: 'reported',
    note: 'Seed to 1:1, or 24 hours for an episode and 120 hours for a season pack (120 hours used here, to be safe). Bonus by size, seeding time and seeders.' },
  { name: 'MoreThanTV', tracker: 'morethantv.me', match: ['morethantv', 'mtv'], ratio: 1, days: 3, how: 'either', model: 'gazelle', bonus: 25, pts: 0, minSeeds: 0, activeDays: 0, from: 'reported',
    note: 'Seed to 1:1 or 72 hours. Bonus by size, seeding time and seeders.' },
];
// Any other UNIT3D or Gazelle site: the site software's defaults.
const ENGINES = [
  { re: /unit3d/i, name: 'UNIT3D site', ...U3D, from: 'software', note: 'UNIT3D\'s defaults: 7 days seeding, bonus by age, size and seeding time.' },
  { re: /gazelle/i, name: 'Gazelle site', ratio: 1, days: 3, how: 'either', model: 'gazelle', bonus: 25, pts: 0, minSeeds: 0, activeDays: 0, from: 'software', note: 'Gazelle site: 1:1 or 72 hours is usual; bonus by size, seeding time and seeders.' },
];

// The preset for a Prowlarr indexer (its name, sites and kind) or a tracker address.
function presetFor({ name = '', sites = [], kind = '' }) {
  const words = [String(name).toLowerCase(), ...sites.map(s => String(s).toLowerCase())];
  const hit = PRESETS.find(p => p.match.some(m => words.some(w => m.includes('.') ? w.includes(m) : (w === m || w.split(/[^a-z0-9-]+/).includes(m) || w.startsWith(m + '.')))));
  if (hit) return hit;
  const e = ENGINES.find(x => x.re.test(kind)); if (e) return { ...e, tracker: sites[0] || '', match: [] };
  return null;
}

const SEEDING_STATE = /^(uploading|stalledUP|queuedUP|forcedUP|checkingUP)$/;
const modelOf = r => MODELS[r && r.model] || MODELS.each;
// Others seeding it: the swarm's seeders, without us when we are one.
const others = x => x.seeds == null ? null : Math.max(0, x.seeds - (SEEDING_STATE.test(x.state || '') ? 1 : 0));
// What one torrent earns an hour on that tracker (the count part shared out, for the capped kinds).
const worth = (x, r, now = Date.now()) => modelOf(r).extra(x, now);

// rows: finished torrents { host, size, state, met, importing, scope, added (ms), seeds, leeches, seedSecs }; ruleOf(host) →
// the rule. A tracker has so many bonus places. Every torrent seeding there that is not free to go fills one (still
// short of its goal, waiting for its import, or in a category that is left alone). The places left go to the newest
// downloads that met their goal, so when all are filled the oldest downloads are the ones removed. Marks the ones kept
// (met = false, bonus/rare = true, keepFor) and returns a summary per tracker that has a bonus.
function pick(rows, ruleOf, now = Date.now()) {
  const out = [], by = new Map();
  // By goal, not by address: a tracker can announce on several.
  for (const x of rows) { const r = x.host && ruleOf(x.host); if (!r) continue; const k = r.tracker && r.tracker !== '*' && r.tracker !== 'public' ? r.tracker : x.host; if (!by.has(k)) by.set(k, { r, mine: [] }); by.get(k).mine.push(x); }
  for (const [host, { r, mine }] of by) {
    const M = modelOf(r), free = x => x.met && !x.importing && x.scope !== false, seeding = x => SEEDING_STATE.test(x.state || '');
    // Few others seeding it: kept, whatever the bonus.
    if (r.minSeeds > 0) for (const x of mine) { const o = others(x); if (free(x) && o != null && o < r.minSeeds) { x.met = false; x.rare = true; x.keepFor = `only ${o} other seeder${o === 1 ? '' : 's'} (kept while fewer than ${r.minSeeds})`; } }
    const full = M.full(r); if (!(full > 0) || r.model === 'none') continue;
    const extra = x => M.extra(x, now), earns = x => !M.earns || M.earns(x);
    // Trackers that count torrents in groups (TorrentLeech: 100 common, 100 rare) fill each group's places on its own.
    const groups = M.groups ? M.groups(r) : [{ test: () => true, cap: full }], stays = [];
    for (const gr of groups) {
      const held = mine.filter(x => gr.test(x) && earns(x) && !free(x) && (seeding(x) || x.rare));
      const kept = mine.filter(x => gr.test(x) && earns(x) && free(x)).sort((a, b) => ((b.added || 0) - (a.added || 0)) || ((a.size || 0) - (b.size || 0))).slice(0, Math.max(0, gr.cap - held.length));
      for (const x of kept) { x.met = false; x.bonus = true; x.keepFor = `one of the ${full} bonus places on ${host}`; }
      stays.push([...held, ...kept]);
    }
    const n = stays.reduce((a, l) => a + l.length, 0);
    // Only each group's best count (as many as it has places).
    const earned = stays.reduce((a, l, i) => a + l.map(extra).sort((p, q) => q - p).slice(0, groups[i].cap).reduce((s2, v) => s2 + v, 0), 0);
    const perHour = Math.min(M.cap(r), M.base(n, r) + earned);
    out.push({ host, model: r.model || 'each', capped: !!M.capped, keep: full, seeding: Math.min(n, full), short: Math.max(0, full - n),
      perHour: Math.round(perHour * 100) / 100, perDay: Math.round(perHour * 24 * 10) / 10, fullPerHour: Math.round(M.base(full, r) * 100) / 100 });
  }
  return out;
}

module.exports = { PRESETS, ENGINES, MODELS, SEEDING_STATE, pick, others, worth, presetFor, GB };
