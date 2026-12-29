// Remove after the tracker's seeding goal: what happens to each finished torrent, and why.
// Nothing here talks to an app. server.js collects the torrents and what Sonarr and Radarr say, and carries out the result.
//
// Every torrent ends in exactly one fate, with a reason in plain words:
//   due      its goal is met and nothing holds it: removed (or stopped) at the next check
//   import   goal met, but Sonarr, Radarr or Lidarr has not imported it yet (or cannot be asked)
//   bonus    goal met, kept: one of the tracker's bonus slots (the newest downloads have them; the oldest go)
//   ratio    goal met, kept: the ratio keeper says this tracker needs upload
//   tag      kept by hand, with the tag "keep-seeding"
//   seeding  goal not met yet, and it is seeding
//   stopped  goal not met yet, and it is NOT seeding, so it never will be
//   done     goal met and already stopped (when the choice is to stop instead of remove)
//   norule   no goal for its tracker: left alone
const SEED = require('./seedbonus');
const { siteOf } = require('./ratiokeeper');

const DAY = 86400;
// A tracker's torrents often announce to another address than its website (IPTorrents: bgp.technology), so a goal for
// "iptorrents.com" has to know those too. Others are learned from what Sonarr and Radarr grabbed, or set by hand.
const HOSTS = {
  'iptorrents.com': ['bgp.technology', 'stackoverflow.tech', 'empirehost.me'],
  'torrentday.com': ['td-peers.com', 'jumbohostpro.eu'],
  'torrentleech.org': ['tleechreload.org', 'tlgetin.cc'],
  'filelist.io': ['thefl.org', 'flro.org'],
  'broadcasthe.net': ['landof.tv'],
};
const CANON = new Map(Object.entries(HOSTS).flatMap(([t, l]) => [[t, t], ...l.map(h => [h, t])]));
const canon = h => CANON.get(siteOf(h)) || siteOf(h);

/** The goal a tracker address belongs to. alias: { site: tracker } set by hand; learned: { site: { name, sites } }. */
function findRule(rules, host, alias = {}, learned = {}) {
  if (!host) return null;
  const list = rules.filter(r => r.tracker), site = siteOf(host), hit = n => list.find(r => n.includes(r.tracker)) || list.find(r => canon(n) === canon(r.tracker));
  if (alias[site]) return list.find(r => r.tracker === alias[site]) || hit(alias[site]) || null;
  const own = hit(host); if (own) return own;
  for (const s of (learned[site] && learned[site].sites) || []) { const r = hit(s); if (r) return r; }
  return null;
}

const goalMet = (r, x) => {
  if (r.now) return true;
  const byR = r.ratio > 0, byD = r.days > 0; if (!byR && !byD) return false;
  const okR = byR && x.ratio >= r.ratio, okD = byD && x.seedSecs >= r.days * DAY;
  return r.how === 'both' ? (!byR || okR) && (!byD || okD) : okR || okD;
};
const n1 = v => String(Math.floor(v * 10) / 10), plural = (n, w) => `${n} ${w}${+n === 1 ? '' : 's'}`;
/** What is still missing: "ratio 1 (now 0.42) or 7 days seeding (now 2.5)". */
function need(r, x) {
  if (r.now) return '';
  const p = [];
  if (r.ratio > 0 && !(r.how === 'both' && x.ratio >= r.ratio)) p.push(`ratio ${r.ratio} (now ${(Math.floor((+x.ratio || 0) * 100) / 100).toFixed(2)})`);
  if (r.days > 0 && !(r.how === 'both' && x.seedSecs >= r.days * DAY)) p.push(`${plural(r.days, 'day')} seeding (now ${n1((x.seedSecs || 0) / DAY)})`);
  return p.join(r.how === 'both' ? ' and ' : ' or ');
}
/** Why its goal is met: "ratio 1.20", "15 days seeding". */
function metBy(r, x) {
  if (r && r.now) return 'public tracker, finished';
  if (!r) return 'finished seeding';
  return [r.ratio > 0 && x.ratio >= r.ratio ? `ratio ${x.ratio.toFixed(2)}` : '', r.days > 0 && x.seedSecs >= r.days * DAY ? `${plural(Math.floor(x.seedSecs / DAY), 'day')} seeding` : ''].filter(Boolean).join(' and ') || 'goal met';
}

const tagsOf = x => String(x.tags || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
/** A copy cross-seed added on another tracker: by its tag, its category or its folder. */
const isCross = x => tagsOf(x).includes('cross-seed') || /(^|\.)cross-seed(-link)?$/i.test(x.cat || '');

/**
 * rows: finished torrents { hash, name, cat, host, state, ratio, seedSecs, size, added, seeds, leeches, tags, scope }.
 *   scope false: in a category that is not ticked. It still counts for the tracker's bonus places, but is never touched.
 * ctx: { ruleOf(host), act(row) → 'remove' | 'stop', done, waiting(row) → '' or why it is not imported, needsUpload(host) → '' or why }
 * Sets fate and why (and met, importing, bonus, rare, keepFor) on each row; returns the bonus summary per tracker.
 */
function decide(rows, ctx, now = Date.now()) {
  for (const x of rows) {
    const r = x.rule = ctx.ruleOf(x.host) || null, seeding = SEED.SEEDING_STATE.test(x.state || '');
    x.cross = isCross(x); x.bonus = false; x.keepFor = '';
    // Stopped by the download app's own limit: only for a tracker with no goal. With one, stopping early meets nothing.
    x.met = r ? goalMet(r, x) : !!ctx.done && /^(paused|stopped)UP$/.test(x.state || '');
    const wait = x.met && x.scope !== false ? ctx.waiting(x) : '';
    x.importing = !!wait;
    if (tagsOf(x).includes('keep-seeding')) { x.fate = 'tag'; x.why = 'Kept by its tag "keep-seeding"'; x.met = false; continue; }
    if (ctx.ruled && ctx.ruled(x)) { x.fate = 'rule'; x.why = 'Stopped by its category\'s seeding rule'; x.met = false; continue; }
    if (!x.met) {
      x.fate = !r ? 'norule' : seeding ? 'seeding' : 'stopped';
      x.why = !r ? (x.host ? `No goal set for ${x.host}` : 'Its tracker is not known yet') : `${seeding ? 'Needs' : 'Not seeding, but still needs'} ${need(r, x)}`;
      continue;
    }
    const up = ctx.needsUpload(x.host);
    if (up) { x.met = false; x.fate = 'ratio'; x.why = x.keepFor = up; continue; }
    if (wait) { x.fate = 'import'; x.why = wait; continue; }
    const by = metBy(r, x);
    if (ctx.act(x) === 'stop' && !seeding) { x.fate = 'done'; x.why = `Goal met (${by}), already stopped`; continue; }
    x.fate = 'due'; x.why = `Goal met: ${by}`;
  }
  // Bonus slots take some of the due ones back, the newest downloads (and stopped ones, to seed again).
  const bonus = SEED.pick(rows, ctx.ruleOf, now);
  for (const x of rows) if (x.bonus) { x.fate = 'bonus'; x.why = `Goal met, kept: ${x.keepFor}`; }
  return bonus;
}
/** The order they go in: the oldest download first. */
const dueList = rows => rows.filter(x => x.fate === 'due' && x.scope !== false).sort((a, b) => (a.added || 0) - (b.added || 0));

const inside = (a, b) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
/** Another torrent (still there) that uses the same files: then only the torrent is removed, never the files. */
const sharesFiles = (x, all) => !!x.files && all.some(y => y !== x && !y.gone && (y.hash !== x.hash || y.sid !== x.sid) && y.files && inside(x.files, y.files));

module.exports = { HOSTS, canon, findRule, goalMet, need, metBy, isCross, decide, dueList, sharesFiles };
