// Tracker seeding goals: a finished movie or show is removed once its tracker's ratio or seeding time is reached.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup, sleep } = require('./helpers');
const fakes = require('../lib/demo');

test('per-tracker goals: preview, only chosen categories, never while importing, then removed and logged', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot({ MONITOR_MS: '150', SEED_GOALS_MS: '200' }), a = client(s.base); await setup(a);
  try {
    await a.post('/api/services', { type: 'qbittorrent', name: 'qBittorrent', url: `${fb}/qbittorrent`, user: 'u', pass: 'p' });
    await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: `${fb}/radarr`, apiKey: 'k' });
    const movie = fake.state.torrents.find(t => t.category === 'movies'), iso = fake.state.torrents.find(t => t.category === 'software');
    // Off by default; the check lists finished torrents in the chosen categories with their tracker.
    let r = await a.get('/api/seedgoals'); assert.equal(r.data.cfg.on, false); assert.deepEqual(r.data.cfg.cats, ['tv', 'movies']);
    r = await a.get('/api/seedgoals/check');
    assert.deepEqual(r.data.hosts, ['private-hd.net']);
    assert.equal(r.data.rows.length, 1, 'only the finished movie, not the ISO or unfinished episodes'); assert.equal(r.data.rows[0].rule, null);
    // A rule for its tracker: ratio 1.0 or 30 days. The movie has ratio 1.2, so it is due.
    assert.equal((await a.put('/api/seedgoals', { on: true, cats: [], rules: [] })).status, 400, 'needs a category');
    fake.state.importing = [movie.hash];
    r = await a.put('/api/seedgoals', { on: true, cats: ['tv', 'movies'], files: true, rules: [{ tracker: 'https://private-hd.net/announce', ratio: 1, days: 30 }, { tracker: '', ratio: 1 }] });
    assert.deepEqual(r.data.cfg.rules, [{ tracker: 'private-hd.net', ratio: 1, days: 30, how: 'either', bonus: 0, pts: 0, model: 'each', minSeeds: 0, activeDays: 0 }]);
    r = await a.get('/api/seedgoals/check'); assert.equal(r.data.rows[0].met, true); assert.equal(r.data.rows[0].importing, true);
    await sleep(1200);
    assert.ok(fake.state.torrents.includes(movie), 'not removed while Radarr is still importing it');
    // Imported: it goes, with its files; the ISO in another category stays.
    fake.state.importing = [];
    for (let i = 0; i < 40 && fake.state.torrents.includes(movie); i++) await sleep(150);
    assert.ok(!fake.state.torrents.includes(movie)); assert.ok(fake.state.torrents.includes(iso));
    assert.ok(fake.state.calls.some(c => c === `qb delete ${movie.hash} files=true`));
    r = await a.get('/api/seedgoals'); assert.equal(r.data.log[0].name, movie.name); assert.match(r.data.log[0].why, /ratio 1\.20/);
    // "both" needs the ratio and the days.
    await a.put('/api/seedgoals', { on: false, cats: ['tv'], rules: [{ tracker: 'demo-tracker.org', ratio: 1, days: 5, how: 'both' }] });
    assert.equal((await a.get('/api/seedgoals')).data.cfg.rules[0].how, 'both');
    const k = client(s.base); await a.post('/api/users', { name: 'kid', password: 'kidkidkid', role: 'user' }); await k.post('/api/login', { name: 'kid', password: 'kidkidkid' });
    assert.equal((await k.get('/api/seedgoals')).status, 403, 'admins only');
  } finally { await s.stop(); srv.close(); }
});

test('bonus places: filled first by torrents still owed, then the newest downloads; the oldest go', () => {
  const SB = require('../lib/seedbonus');
  const row = (name, added, met, state = 'stalledUP', o = {}) => ({ name, host: 'iptorrents.com', size: 10, added, met, state, ...o });
  const rows = [row('owed', 1, false), row('oldest', 2, true), row('old', 3, true), row('new', 4, true, 'stoppedUP'), row('newest', 5, true), row('other', 1, true)];
  rows[5].host = 'elsewhere.org';
  const rule = o => h => h === 'elsewhere.org' ? null : { tracker: 'iptorrents.com', bonus: 3, pts: 0.2, ...o };
  const sum = SB.pick(rows, rule());
  assert.deepEqual(rows.filter(x => x.bonus).map(x => x.name), ['new', 'newest'], 'one place goes to the torrent still owed; the two newest fill the rest');
  assert.deepEqual(rows.filter(x => x.met).map(x => x.name), ['oldest', 'old', 'other'], 'the oldest are free to go');
  assert.deepEqual(sum, [{ host: 'iptorrents.com', model: 'each', capped: true, keep: 3, seeding: 3, short: 0, perHour: 0.6, perDay: 14.4, fullPerHour: 0.6 }]);
  const few = [row('a', 1, true)]; assert.equal(SB.pick(few, rule({ bonus: 15 }))[0].short, 14);
  // One tracker on two addresses has its places once, and a torrent in a category left alone fills one too.
  const two = [row('a', 1, true), row('b', 2, true, 'stalledUP', { host: 'routing.bgp.technology' }), row('c', 3, true, 'stalledUP', { scope: false }), row('d', 0, false, 'stoppedUP')];
  assert.equal(SB.pick(two, rule({ bonus: 2 })).length, 1);
  assert.deepEqual(two.filter(x => x.met && x.scope !== false).map(x => x.name), ['a']); assert.equal(two[2].bonus, undefined, 'left alone');
  const p = SB.PRESETS.find(x => x.name === 'IPTorrents'); assert.deepEqual([p.ratio, p.days, p.bonus, p.pts], [1, 14, 15, 0.2]);
});

test('fates: one for each torrent, with its reason', () => {
  const G = require('../lib/seedgoals'), D = 86400, rules = [{ tracker: 'iptorrents.com', ratio: 1, days: 14, how: 'either' }, { tracker: 'beyond-hd.me', ratio: 1, days: 5, how: 'both' }];
  // The tracker's announce address is not its website; learned ones and ones set by hand count too.
  assert.equal(G.findRule(rules, 'routing.bgp.technology'), rules[0]); assert.equal(G.findRule(rules, 'localhost.stackoverflow.tech'), rules[0]);
  assert.equal(G.findRule(rules, 'x.unknown.net'), null);
  assert.equal(G.findRule(rules, 'x.unknown.net', {}, { 'unknown.net': { name: 'BeyondHD', sites: ['beyond-hd.me'] } }), rules[1]);
  assert.equal(G.findRule(rules, 'x.unknown.net', { 'unknown.net': 'iptorrents.com' }), rules[0]);
  const row = (name, o) => ({ name, hash: name, sid: 'q', cat: 'tv', host: 'bgp.technology', state: 'stalledUP', ratio: 0.2, seedSecs: D, added: 1, size: 1, scope: true, ...o });
  const rows = [row('due', { ratio: 1.2 }), row('days', { seedSecs: 15 * D, added: 0 }), row('seeding', {}), row('stopped', { state: 'stoppedUP' }), row('norule', { host: 'elsewhere.org', ratio: 9 }), row('tag', { ratio: 2, tags: 'a, keep-seeding' }),
    row('wait', { ratio: 2 }), row('both', { host: 'beyond-hd.me', ratio: 3, seedSecs: 2.5 * D }), row('out', { ratio: 5, scope: false }), row('up', { host: 'needy.org', ratio: 5 })];
  const ctx = { ruleOf: h => G.findRule([...rules, { tracker: 'needy.org', ratio: 1 }], h), act: () => 'remove', done: true, waiting: x => x.name === 'wait' ? 'Sonarr has not imported it yet' : '', needsUpload: h => h === 'needy.org' ? 'needs upload' : '' };
  G.decide(rows, ctx);
  assert.deepEqual(Object.fromEntries(rows.filter(x => x.scope).map(x => [x.name, x.fate])), { due: 'due', days: 'due', seeding: 'seeding', stopped: 'stopped', norule: 'norule', tag: 'tag', wait: 'import', both: 'seeding', up: 'ratio' });
  const why = n => rows.find(x => x.name === n).why;
  assert.equal(why('seeding'), 'Needs ratio 1 (now 0.20) or 14 days seeding (now 1)'); assert.equal(why('both'), 'Needs 5 days seeding (now 2.5)'); assert.match(why('stopped'), /^Not seeding, but still needs/);
  assert.deepEqual(G.dueList(rows).map(x => x.name), ['days', 'due'], 'oldest download first, and never one in a category that is not ticked');
  // Stopped by the download app counts only where there is no goal: a private goal not met stays not met.
  const s = [row('x', { state: 'stoppedUP', host: 'elsewhere.org' })]; G.decide(s, ctx); assert.equal(s[0].fate, 'due');
  // The same files under two torrents: only the last one takes them along.
  const a = { hash: 'a', sid: 'q', files: '/dl/tv/Show' }, b = { hash: 'b', sid: 'q', files: '/dl/tv/Show/e1.mkv' }, c = { hash: 'c', sid: 'q', files: '/dl/tv/Show 2' };
  assert.equal(G.sharesFiles(a, [a, b, c]), true); b.gone = true; assert.equal(G.sharesFiles(a, [a, b, c]), false);
  assert.ok(G.isCross({ tags: 'cross-seed' }) && G.isCross({ cat: 'cross-seed-link' }) && G.isCross({ cat: 'tv.cross-seed' }) && !G.isCross({ cat: 'tv' }));
});

const world = async (opts = {}) => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`, s = await boot({ MONITOR_MS: '500', SEED_GOALS_MS: '3600000', ...opts }), a = client(s.base); await setup(a);
  await a.post('/api/services', { type: 'qbittorrent', name: 'qBittorrent', url: `${fb}/qbittorrent`, user: 'u', pass: 'p' });
  const base = fake.state.torrents.find(t => t.category === 'movies'), D = 86400, now = Math.floor(Date.now() / 1000);
  let n = 0; const add = (name, o = {}) => { const t = { ...base, private: true, hash: (++n).toString(16).padStart(40, 'a'), name, content_path: '/downloads/' + name, tracker: 'https://routing.bgp.technology/x/announce', ratio: 1.2, added_on: now - 30 * D + n * D, ...o }; fake.state.torrents.push(t); return t; };
  fake.state.torrents.length = 0;
  return { fake, fb, s, a, add, D, has: t => fake.state.torrents.includes(t), row: async t => (await a.get('/api/seedgoals/check')).data.rows.find(r => r.name === t.name), end: async () => { await s.stop(); srv.close(); } };
};

test('goal met and it really goes: announce addresses, places by download date, cross-seeds, shared files', async () => {
  const w = await world(), { a, add, has, fake } = w;
  try {
    const old = add('Old.Movie'), mid = add('Mid.Movie'), young = add('Young.Movie');
    const owed = add('Owed.Movie', { ratio: 0.1, seeding_time: 60 });
    const never = add('Stopped.Movie', { ratio: 0.1, seeding_time: 0, completion_on: Math.floor(Date.now() / 1000) - 40 * w.D, state: 'stoppedUP' });
    const x = add('Old.Movie', { category: 'cross-seed-link', tags: 'cross-seed', tracker: 'https://tracker.avistaz.to/a/announce', ratio: 0.1, content_path: '/downloads/Old.Movie' });
    const cfg = { on: true, done: true, cats: ['movies'], rules: [{ tracker: 'iptorrents.com', ratio: 1, days: 14, bonus: 2, pts: 0.2 }, { tracker: 'avistaz.to', ratio: 0.5, model: 'none' }] };
    await a.put('/api/seedgoals', { ...cfg, on: false });
    assert.equal((await a.post('/api/seedgoals/run', {})).status, 400, 'nothing chosen');
    const c = (await a.get('/api/seedgoals/check')).data;
    assert.deepEqual(c.seen.map(z => [z.site, z.tracker]), [['avistaz.to', 'avistaz.to'], ['bgp.technology', 'iptorrents.com']]);
    assert.deepEqual(c.counts, { due: 2, bonus: 1, seeding: 2, stopped: 1 });
    assert.equal((await w.row(never)).fate, 'stopped', '40 days stopped is not 40 days seeding, and stopped is not done');
    await a.put('/api/seedgoals', cfg);
    const r = await a.post('/api/seedgoals/run', { all: true }); assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.ok(!has(old) && !has(mid), 'the two oldest are gone'); assert.ok(has(young), 'the newest has the last bonus place'); assert.ok(has(owed) && has(never) && has(x));
    const del = fake.state.calls.filter(z => z.startsWith('qb delete'));
    assert.deepEqual(del, [`qb delete ${old.hash} files=false`, `qb delete ${mid.hash} files=true`], 'oldest first; files another torrent seeds stay');
    // The cross-seed goes by its own tracker's goal, now with the files.
    x.ratio = 0.6; await a.post('/api/seedgoals/run', { all: true }); assert.ok(!has(x)); assert.ok(fake.state.calls.includes(`qb delete ${x.hash} files=true`));
    const g = (await a.get('/api/seedgoals')).data; assert.equal(g.last.removed, 1); assert.deepEqual(g.last.errors, []);
    // Not wanted for cross-seeds: left alone.
    const y = add('Y', { category: 'cross-seed-link', tracker: 'https://tracker.avistaz.to/a/announce' }); await a.put('/api/seedgoals', { ...cfg, xseed: false }); await a.post('/api/seedgoals/run', { all: true }); assert.ok(has(y));
  } finally { await w.end(); }
});

test('manual: nothing goes by itself, one click removes what is clicked; automatic: they go on their own', async () => {
  const w = await world({ SEED_GOALS_MS: '300' }), { a, add, has } = w;
  try {
    const one = add('One'), two = add('Two'), three = add('Three'), kept = add('Kept'), short = add('Short', { ratio: 0.1, seeding_time: 60 });
    const cfg = { cats: ['movies'], rules: [{ tracker: 'iptorrents.com', ratio: 1, days: 14, bonus: 2 }] };
    await a.put('/api/seedgoals', { ...cfg, on: false }); await sleep(1500);
    assert.ok([one, two, three, kept, short].every(has), 'manual: all still there');
    const rows = (await a.get('/api/seedgoals/check')).data.rows, it = t => { const r = rows.find(x => x.hash === t.hash); return { sid: r.sid, hash: r.hash }; };
    assert.deepEqual(rows.filter(r => r.fate === 'due').map(r => r.name), ['One', 'Two', 'Three']);
    let r = await a.post('/api/seedgoals/run', { items: [it(two), it(short)] });
    assert.deepEqual(r.data.removed.map(x => x.name), ['Two'], 'only the clicked one, and never one short of its goal'); assert.ok(has(one) && has(short));
    r = await a.post('/api/seedgoals/run', { items: [it(kept)] }); assert.ok(!has(kept), 'one kept for bonus can be removed by hand');
    await a.post('/api/seedgoals/run', { all: true }); assert.ok(!has(one) && has(three) && has(short), 'all due: the bonus place freed goes to the newest left');
    const four = add('Four'); await a.put('/api/seedgoals', { ...cfg, on: true });
    for (let i = 0; i < 40 && has(three); i++) await sleep(150);
    assert.ok(!has(three) && has(four) && has(short), 'automatic: by itself');
  } finally { await w.end(); }
});

test('an app that is off holds up only its own downloads, and grabbed but never imported is not removed', async () => {
  const w = await world(), { a, add, has, fake } = w;
  try {
    fake.state.arrCat = true;
    await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: `${w.fb}/radarr`, apiKey: 'k' }); await a.post('/api/services', { type: 'sonarr', name: 'Sonarr', url: `${w.fb}/sonarr`, apiKey: 'k' });
    const film = add('Film'), show = add('Show', { category: 'tv' }), grabbed = add('Grabbed'), odd = add('Odd', { tracker: 'https://a.strange-host.net/announce' });
    const h = (t, app, eventType, data = {}) => ({ app, downloadId: t.hash.toUpperCase(), eventType, data });
    fake.state.arrHist = [h(film, 'radarr', 'grabbed'), h(film, 'radarr', 'downloadFolderImported'), h(grabbed, 'radarr', 'grabbed'), h(odd, 'radarr', 'grabbed', { indexer: 'IPTorrents (Prowlarr)' }), h(odd, 'radarr', 'downloadFolderImported')];
    await a.put('/api/seedgoals', { on: true, cats: ['movies', 'tv'], rules: [{ tracker: 'iptorrents.com', ratio: 1, model: 'none' }] });
    const o = await w.row(odd); assert.equal(o.fate, 'due', 'its address is learned from what Radarr grabbed: ' + o.why);
    fake.state.arrDown = 'sonarr';
    assert.match((await w.row(show)).why, /Sonarr is not answering/); assert.match((await w.row(grabbed)).why, /Radarr grabbed it but has not imported it/);
    await a.post('/api/seedgoals/run', { all: true });
    assert.ok(!has(film) && !has(odd), 'Radarr answers: its films go'); assert.ok(has(show) && has(grabbed));
    fake.state.arrDown = ''; fake.state.importing = [show.hash];
    assert.match((await w.row(show)).why, /Sonarr has not imported it yet/);
    fake.state.importing = []; await a.post('/api/seedgoals/run', { all: true }); assert.ok(!has(show));
    // An address set by hand.
    const z = add('Zed', { tracker: 'https://b.other-host.net/announce' }); assert.equal((await w.row(z)).fate, 'norule');
    const r = await a.put('/api/seedgoals', { on: true, cats: ['movies'], alias: { 'other-host.net': 'iptorrents.com', 'gone.net': 'nobody.org' }, rules: [{ tracker: 'iptorrents.com', ratio: 1, model: 'none' }] });
    assert.deepEqual(r.data.cfg.alias, { 'other-host.net': 'iptorrents.com' }); assert.equal((await w.row(z)).fate, 'due');
    const k = client(w.s.base); await a.post('/api/users', { name: 'kid', password: 'kidkidkid', role: 'user' }); await k.post('/api/login', { name: 'kid', password: 'kidkidkid' });
    assert.equal((await k.post('/api/seedgoals/run', { all: true })).status, 403, 'admins only');
  } finally { await w.end(); }
});

test('bonus points through the server: stopped instead of removed, and a stopped one started again for bonus', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot({ MONITOR_MS: '150', SEED_GOALS_MS: '200' }), a = client(s.base); await setup(a);
  try {
    await a.post('/api/services', { type: 'qbittorrent', name: 'qBittorrent', url: `${fb}/qbittorrent`, user: 'u', pass: 'p' });
    const movie = fake.state.torrents.find(t => t.category === 'movies');
    const g = await a.get('/api/seedgoals'); assert.equal(g.data.presets[0].tracker, 'iptorrents.com');
    // Goal met (ratio 1.2 ≥ 1) but one bonus place: it keeps seeding.
    let r = await a.put('/api/seedgoals', { on: true, act: 'stop', cats: ['tv', 'movies'], rules: [{ tracker: 'private-hd.net', ratio: 1, days: 30, bonus: 1, pts: 0.2, activeDays: 90 }] });
    assert.equal(r.data.cfg.act, 'stop'); assert.equal(r.data.cfg.rules[0].bonus, 1);
    r = await a.get('/api/seedgoals/check');
    assert.equal(r.data.rows[0].bonus, true); assert.equal(r.data.rows[0].met, false);
    assert.equal(r.data.active[0].tracker, 'private-hd.net'); assert.ok(r.data.active[0].left > 0 && r.data.active[0].left <= 90, 'days left to download something: ' + r.data.active[0].left);
    assert.deepEqual(r.data.bonus, [{ host: 'private-hd.net', model: 'each', capped: true, keep: 1, seeding: 1, short: 0, perHour: 0.2, perDay: 4.8, fullPerHour: 0.2 }]);
    // No bonus: stopped (not removed), and logged.
    await a.put('/api/seedgoals', { on: true, act: 'stop', cats: ['tv', 'movies'], rules: [{ tracker: 'private-hd.net', ratio: 1, days: 30 }] });
    for (let i = 0; i < 40 && !fake.state.calls.some(c => c.includes('stop') && c.includes(movie.hash)); i++) await sleep(150);
    assert.ok(fake.state.torrents.includes(movie), 'kept');
    assert.ok(fake.state.calls.some(c => c.includes('stop') && c.includes(movie.hash)), 'stopped: ' + fake.state.calls.slice(-5));
    assert.equal((await a.get('/api/seedgoals')).data.log[0].why, 'ratio 1.20, stopped seeding');
    movie.state = 'stoppedUP';   // what qBittorrent then says
    // A bonus place again: started again.
    await a.put('/api/seedgoals', { on: true, act: 'stop', cats: ['tv', 'movies'], rules: [{ tracker: 'private-hd.net', ratio: 1, days: 30, bonus: 1 }] });
    for (let i = 0; i < 40 && !fake.state.calls.some(c => c.includes('start') && c.includes(movie.hash)); i++) await sleep(150);
    assert.ok(fake.state.calls.some(c => c.includes('start') && c.includes(movie.hash)), 'started: ' + fake.state.calls.slice(-5));
  } finally { await s.stop(); srv.close(); }
});

test('AvistaZ: its formula, extra for old rare and big torrents, and never leaving a torrent few others seed', () => {
  const SB = require('../lib/seedbonus'), A = SB.MODELS.avistaz, now = Date.UTC(2026, 11, 14), DAY = 864e5;
  // The site's own example: 18 torrents earn 1.18 an hour; under 10 it is 0.05 each (at least 0.1); 2 is the most.
  assert.equal(A.base(18), 1.18); assert.equal(A.base(1), 0.1); assert.equal(A.base(4), 0.2); assert.equal(A.base(10), 1.1); assert.equal(A.base(100), 2); assert.equal(A.base(500), 2);
  assert.equal(A.extra({ added: now - 200 * DAY, seeds: 2, leeches: 1, size: 1 }, now), 1, 'old, 2 seeds, 1 leech');
  assert.equal(A.extra({ added: now - 200 * DAY, seeds: 3, leeches: 1, size: 1 }, now), 0, 'too many seeds');
  assert.equal(A.extra({ added: now - 20 * DAY, seeds: 1, leeches: 4, size: 1 }, now), 0, 'not old');
  assert.equal(Math.round(A.extra({ size: 120 * SB.GB }, now) * 10) / 10, 0.6, 'huge is big too');
  const row = (name, size, met, extra = {}) => ({ name, host: 'avistaz.to', size, met, state: 'stalledUP', added: now - 10 * DAY, seeds: 20, leeches: 0, ...extra });
  const rows = [row('owed', 5, false), row('newest', 1, true, { added: now - DAY }), row('big', 20 * SB.GB, true, { added: now - 5 * DAY }), row('old-rare', 50, true, { added: now - 300 * DAY, seeds: 3, leeches: 1 }),
    row('lonely', 70, true, { seeds: 1 }), row('plain', 60, true)];
  const sum = SB.pick(rows, () => ({ model: 'avistaz', bonus: 4, minSeeds: 1 }), now);
  const kept = n => rows.find(x => x.name === n);
  assert.equal(kept('lonely').rare, true, 'nobody else seeds it: kept'); assert.equal(kept('lonely').met, false);
  assert.equal(kept('newest').bonus, true); assert.equal(kept('big').bonus, true, 'the two newest have the places left');
  assert.equal(kept('old-rare').met, true, 'places are full: the oldest goes'); assert.equal(kept('plain').met, true);
  assert.equal(sum[0].keep, 4); assert.equal(sum[0].seeding, 4);
  assert.equal(sum[0].perHour, Math.round((A.base(4) + 0.1) * 100) / 100);
  const p = SB.PRESETS.find(x => x.name === 'AvistaZ'); assert.deepEqual([p.ratio, p.model, p.bonus, p.minSeeds, p.activeDays], [0.5, 'avistaz', 100, 2, 90]);
});

test('UNIT3D and Gazelle: every torrent earns; the newest ones keep seeding, and the presets for every tracker', () => {
  const SB = require('../lib/seedbonus'), now = Date.UTC(2026, 11, 15), DAY = 864e5, M = 30 * DAY;
  const U = SB.MODELS.unit3d, G = SB.MODELS.gazelle;
  // UNIT3D's defaults: 13 months old 1.5, 30 GiB 0.5, seeded 7 months 1, last seeder 2.
  assert.equal(U.extra({ added: now - 13 * M, size: 30 * SB.GB, seedSecs: 7 * M / 1000, seeds: 1, state: 'stalledUP' }, now), 5);
  assert.equal(U.extra({ added: now - 7 * M, size: 2 * SB.GB, seedSecs: 0, seeds: 9, state: 'stalledUP' }, now), 1.25);
  assert.equal(U.extra({ added: now, size: 500e6, seedSecs: 0, seeds: 1, state: 'pausedUP' }, now), 0, 'stopped: not its last seeder');
  // Gazelle: 10 GiB seeded a day by 1 seeder = 10 × (0.0433 + 0.07 ln 2).
  assert.equal(Math.round(G.extra({ size: 10 * SB.GB, seedSecs: 86400, seeds: 1 }) * 1e4) / 1e4, Math.round(10 * (0.0433 + 0.07 * Math.log(2)) * 1e4) / 1e4);
  assert.ok(G.extra({ size: 10 * SB.GB, seedSecs: 86400, seeds: 20 }) < G.extra({ size: 10 * SB.GB, seedSecs: 86400, seeds: 1 }), 'fewer seeders earn more');
  const row = (name, size, extra = {}) => ({ name, host: 'blutopia.cc', size, met: true, state: 'stalledUP', added: now - DAY, seeds: 10, seedSecs: 0, ...extra });
  const rows = [row('small', 2e9), row('old', 3e9, { added: now - 14 * M }), row('huge', 120 * SB.GB, { added: now - 2 * DAY }), row('tiny', 1e8, { added: now - 3 * DAY })];
  const sum = SB.pick(rows, () => ({ model: 'unit3d', bonus: 2 }), now);
  assert.deepEqual(rows.filter(x => x.bonus).map(x => x.name).sort(), ['huge', 'small'], 'the two newest');
  assert.equal(sum[0].capped, false); assert.equal(sum[0].perHour, 0.25 + 0.75);
  assert.deepEqual(SB.pick([row('a', 1e9)], () => ({ model: 'none', bonus: 5 }), now), [], 'no bonus: nothing kept for it');
  // Presets: by site, by Prowlarr name, by the site software, and the AvistaZ network.
  const f = q => (SB.presetFor(q) || {}).name;
  assert.equal(f({ name: 'IPTorrents', sites: ['iptorrents.com'] }), 'IPTorrents');
  assert.equal(f({ name: 'PrivateHD', sites: ['privatehd.to'] }), 'PrivateHD');
  assert.equal(f({ name: 'TorrentDay', sites: ['www.torrentday.com'] }), 'TorrentDay');
  { const t = SB.PRESETS.find(p => p.name === 'SceneTime'); assert.equal(f({ name: 'SceneTime', sites: ['www.scenetime.com'] }), 'SceneTime'); assert.deepEqual([t.ratio, t.days], [0, 3.5], 'time only'); }
  { const t = SB.PRESETS.find(p => p.name === 'TorrentDay'); assert.deepEqual([t.ratio, t.days, t.how, t.model, t.bonus, t.pts, t.activeDays], [1, 3.5, 'either', 'each', 15, 0.2, 89]); }
  assert.equal(f({ name: 'CinemaZ (API)', sites: ['cinemaz.to'] }), 'CinemaZ');
  assert.equal(f({ name: 'Blutopia (API)', sites: ['blutopia.cc'] }), 'Blutopia');
  assert.equal(f({ name: 'Somewhere New', sites: ['new.example'], kind: 'Cardigann unit3d-template' }), 'UNIT3D site');
  assert.equal(SB.presetFor({ name: 'Club', sites: ['club.example'] }), null);
  for (const p of SB.PRESETS) { assert.ok(SB.MODELS[p.model], p.name); assert.ok(p.tracker && p.note && p.from, p.name); assert.ok(p.ratio > 0 || p.days > 0, p.name + ' has a goal'); }
  for (const n of ['PrivateHD', 'CinemaZ', 'ExoticaZ', 'AnimeZ']) assert.equal(SB.PRESETS.find(p => p.name === n).model, 'avistaz');
});

test('your trackers in Prowlarr come with their rules', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    fake.state.indexers.push(
      { id: 50, name: 'AvistaZ', protocol: 'torrent', privacy: 'private', enable: true, indexerUrls: ['https://avistaz.to/'], implementation: 'AvistaZ' },
      { id: 51, name: 'Blutopia (API)', protocol: 'torrent', privacy: 'private', enable: true, indexerUrls: ['https://blutopia.cc/'], implementation: 'Cardigann', definitionName: 'blutopia-api' },
      { id: 52, name: 'Club', protocol: 'torrent', privacy: 'private', enable: true, indexerUrls: ['https://club.example/'], implementation: 'Cardigann' },
      { id: 53, name: 'Open', protocol: 'torrent', privacy: 'public', enable: true, indexerUrls: ['https://open.example/'] });
    await a.post('/api/services', { type: 'prowlarr', name: 'Prowlarr', url: `http://127.0.0.1:${srv.address().port}/prowlarr`, apiKey: 'k' });
    await a.put('/api/seedgoals', { on: false, rules: [{ tracker: 'blutopia.cc', days: 7 }] });
    const l = (await a.get('/api/seedgoals/suggest')).data.list, by = n => l.find(x => x.name === n);
    assert.equal(by('Open'), undefined, 'public trackers have no rules');
    assert.equal(by('AvistaZ').preset.model, 'avistaz'); assert.equal(by('AvistaZ').have, false); assert.equal(by('AvistaZ').preset.from, 'you');
    assert.equal(by('Blutopia (API)').have, true, 'already has a rule');
    assert.equal(by('Club').preset, null);
  } finally { await s.stop(); srv.close(); }
});

test('TorrentLeech: 100 common and 100 rare places, size and rarity extras, nothing for tiny torrents', () => {
  const SB = require('../lib/seedbonus'), T = SB.MODELS.torrentleech, GB = SB.GB;
  const r4 = v => Math.round(v * 1e5) / 1e5;
  assert.equal(r4(T.extra({ size: 500e6, seeds: 20 })), 0.04);
  assert.equal(r4(T.extra({ size: 1.5 * GB, seeds: 20 })), r4(0.04 * 1.02));
  assert.equal(r4(T.extra({ size: 12 * GB, seeds: 3 })), r4(0.04 * 1.15), 'over 10 GB and rare');
  assert.equal(T.extra({ size: 5e6, seeds: 1 }), 0, '10 MB or less earns nothing');
  // Two places each (bonus 4): 3 common and 3 rare finished torrents, and one tiny rare one.
  const row = (name, size, seeds) => ({ name, host: 'torrentleech.org', size, seeds, added: size, met: true, state: 'stalledUP' });
  const rows = [row('c-big', 20 * GB, 30), row('c-mid', 3 * GB, 30), row('c-small', 1e9, 30), row('r-big', 15 * GB, 2), row('r-mid', 1.5 * GB, 4), row('r-small', 600e6, 5), row('r-tiny', 2e6, 1)];
  const sum = SB.pick(rows, () => ({ model: 'torrentleech', bonus: 4 }));
  assert.deepEqual(rows.filter(x => x.bonus).map(x => x.name).sort(), ['c-big', 'c-mid', 'r-big', 'r-mid']);
  assert.equal(sum[0].keep, 4); assert.equal(sum[0].seeding, 4);
  assert.equal(sum[0].perHour, Math.round((0.04 * 1.10 + 0.04 * 1.04 + 0.04 * 1.15 + 0.04 * 1.07) * 100) / 100);
  const t = SB.PRESETS.find(p => p.name === 'TorrentLeech'); assert.equal(t.model, 'torrentleech'); assert.equal(t.bonus, 200);
});

test('private and public trackers: each its own rule and action, and the ratio keeper lists private ones only', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const s = await boot({ MONITOR_MS: '150', SEED_GOALS_MS: '200' }), a = client(s.base); await setup(a);
  try {
    const movie = fake.state.torrents.find(t => t.category === 'movies'), iso = fake.state.torrents.find(t => t.category === 'software');
    movie.private = true; iso.private = false;   // what qBittorrent says about each
    await a.post('/api/services', { type: 'qbittorrent', name: 'qBittorrent', url: `http://127.0.0.1:${srv.address().port}/qbittorrent`, user: 'u', pass: 'p' });
    const cfg = { on: false, act: 'stop', cats: ['movies', 'software'], rules: [{ tracker: 'private-hd.net', ratio: 1, days: 30 }], other: { ratio: 5 }, pub: { on: true, now: true, act: 'remove' } };
    let r = await a.put('/api/seedgoals', cfg);
    assert.deepEqual(r.data.cfg.pub, { on: true, now: true, ratio: 0, days: 0, how: 'either', act: 'remove' });
    r = await a.get('/api/seedgoals/check');
    const row = n => r.data.rows.find(x => x.name === n);
    assert.equal(row(iso.name).rule.tracker, 'public'); assert.equal(row(iso.name).met, true, 'public: done as soon as it finished'); assert.equal(row(iso.name).priv, false);
    assert.equal(row(movie.name).rule.tracker, 'private-hd.net'); assert.equal(row(movie.name).priv, true);
    assert.deepEqual(r.data.pubHosts, ['torrent.ubuntu.com']); assert.ok(!r.data.hosts.includes('torrent.ubuntu.com'), 'not offered for private rules');
    // On: the public one is removed (its own choice), the private one stopped (the private trackers' choice).
    await a.put('/api/seedgoals', { ...cfg, on: true });
    const calls = () => fake.state.calls.join('\n');
    for (let i = 0; i < 60 && !(calls().includes('qb delete ' + iso.hash) && fake.state.calls.some(c => c.includes('stop') && c.includes(movie.hash))); i++) await sleep(150);
    assert.ok(calls().includes('qb delete ' + iso.hash), 'public removed');
    assert.ok(fake.state.calls.some(c => c.includes('stop') && c.includes(movie.hash)), 'private stopped');
    assert.ok(!calls().includes('qb delete ' + movie.hash), 'private not removed');
    const log = (await a.get('/api/seedgoals')).data.log; assert.ok(log.some(x => x.why === 'public tracker, finished'));
    // A public tracker with a ratio goal instead: not met until then.
    await a.put('/api/seedgoals', { ...cfg, on: false, pub: { on: true, now: false, ratio: 2, act: 'stop' } });
    fake.state.torrents.push({ ...iso, hash: 'f'.repeat(40), name: 'Another.iso' });
    r = await a.get('/api/seedgoals/check');
    assert.equal(r.data.rows.find(x => x.name === 'Another.iso').met, false, 'ratio 1.2 < 2');
    // The ratio keeper counts and lists private trackers only.
    await a.put('/api/ratiokeeper', { on: true });
    let d; for (let i = 0; i < 40; i++) { d = (await a.get('/api/ratiokeeper')).data; if (d.trackers.some(t => t.site === 'private-hd.net')) break; await sleep(150); }
    assert.ok(d.trackers.some(t => t.site === 'private-hd.net'), JSON.stringify(d.trackers.map(t => t.site)));
    assert.ok(!d.trackers.some(t => t.site === 'ubuntu.com' || t.site === 'torrent.ubuntu.com'), 'public tracker left out');
  } finally { await s.stop(); srv.close(); }
});
