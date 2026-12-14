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
    assert.deepEqual(r.data.cfg.rules, [{ tracker: 'private-hd.net', ratio: 1, days: 30, how: 'either', bonus: 0, pts: 0 }]);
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

test('bonus points: exactly as many seeding as earn bonus, short-of-goal ones first, then the smallest', () => {
  const SB = require('../lib/seedbonus');
  const row = (name, size, met, state = 'stalledUP') => ({ name, host: 'iptorrents.com', size, met, state });
  const rows = [row('owed1', 50, false), row('big', 900, true), row('small', 10, true, 'stoppedUP'), row('mid', 100, true), row('tiny', 5, true), row('other', 1, true)];
  rows[5].host = 'elsewhere.org';
  const sum = SB.pick(rows, h => h === 'iptorrents.com' ? { bonus: 3, pts: 0.2 } : null);
  assert.deepEqual(rows.filter(x => x.bonus).map(x => x.name).sort(), ['small', 'tiny'], 'one place goes to the torrent still owed; the two smallest finished fill the rest');
  assert.equal(rows.find(x => x.name === 'big').met, true, 'the big one is free to go');
  assert.equal(rows.find(x => x.name === 'other').met, true, 'trackers with no bonus are not touched');
  assert.deepEqual(sum, [{ host: 'iptorrents.com', keep: 3, seeding: 3, short: 0, pts: 0.2, perDay: 14.4 }]);
  const few = [row('a', 1, true)]; assert.equal(SB.pick(few, () => ({ bonus: 15, pts: 0.2 }))[0].short, 14);
  const p = SB.PRESETS.find(x => x.name === 'IPTorrents'); assert.deepEqual([p.ratio, p.days, p.bonus, p.pts], [1, 14, 15, 0.2]);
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
    let r = await a.put('/api/seedgoals', { on: true, act: 'stop', cats: ['tv', 'movies'], rules: [{ tracker: 'private-hd.net', ratio: 1, days: 30, bonus: 1, pts: 0.2 }] });
    assert.equal(r.data.cfg.act, 'stop'); assert.equal(r.data.cfg.rules[0].bonus, 1);
    r = await a.get('/api/seedgoals/check');
    assert.equal(r.data.rows[0].bonus, true); assert.equal(r.data.rows[0].met, false);
    assert.deepEqual(r.data.bonus, [{ host: 'private-hd.net', keep: 1, seeding: 1, short: 0, pts: 0.2, perDay: 4.8 }]);
    // No bonus: stopped (not removed), and logged.
    await a.put('/api/seedgoals', { on: true, act: 'stop', cats: ['tv', 'movies'], rules: [{ tracker: 'private-hd.net', ratio: 1, days: 30 }] });
    for (let i = 0; i < 40 && !fake.state.calls.some(c => c.includes('stop') && c.includes(movie.hash)); i++) await sleep(150);
    assert.ok(fake.state.torrents.includes(movie), 'kept');
    assert.ok(fake.state.calls.some(c => c.includes('stop') && c.includes(movie.hash)), 'stopped: ' + fake.state.calls.slice(-5));
    assert.equal((await a.get('/api/seedgoals')).data.log[0].why, 'goal met, stopped seeding');
    movie.state = 'stoppedUP';   // what qBittorrent then says
    // A bonus place again: started again.
    await a.put('/api/seedgoals', { on: true, act: 'stop', cats: ['tv', 'movies'], rules: [{ tracker: 'private-hd.net', ratio: 1, days: 30, bonus: 1 }] });
    for (let i = 0; i < 40 && !fake.state.calls.some(c => c.includes('start') && c.includes(movie.hash)); i++) await sleep(150);
    assert.ok(fake.state.calls.some(c => c.includes('start') && c.includes(movie.hash)), 'started: ' + fake.state.calls.slice(-5));
  } finally { await s.stop(); srv.close(); }
});
