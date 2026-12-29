// Seeding rules: for a category, a finished torrent is stopped, removed or deleted once its ratio and/or days are met.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');
const fakes = require('../lib/demo');

test('ratio or days, ratio and days; stop, remove, delete; once only; keep-seeding left alone', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot({ MONITOR_MS: '250' }), a = client(s.base); await setup(a);
  const st = fake.state, wait = async (f, ms = 8000) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 100)); } return true; };
  const DAY = 86400, mk = (c, name, category, ratio, days, tags = '') => ({ hash: c.repeat(40), name, size: 1e9, progress: 1, category, tags, state: 'uploading', ratio, seeding_time: days * DAY, dlspeed: 0, upspeed: 0, eta: 0, num_seeds: 1, num_leechs: 0, added_on: 1, completion_on: 1, save_path: '/nowhere' });
  try {
    const qb = (await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: `${fb}/qbittorrent`, user: 'u', pass: 'p' })).data.id;
    st.torrents = [
      mk('1', 'Movie.Ratio.Met', 'movies', 2.5, 1),          // movies: ratio 2 or 10 days → stop
      mk('2', 'Movie.Not.Yet', 'movies', 0.4, 3),
      mk('3', 'Show.Both.Met', 'tv', 1.2, 15),               // tv: ratio 1 and 14 days → remove (files kept)
      mk('4', 'Show.Only.Days', 'tv', 0.3, 20),
      mk('5', 'Other.Old', 'software', 0.1, 40),             // everything else: 30 days → delete with files
      mk('6', 'Other.Kept', 'software', 9, 99, 'keep-seeding'),
      { ...mk('7', 'Shared.Old', 'software', 0.1, 40), content_path: '/data/Shared.Old' },   // its files are also a cross-seed's
      { ...mk('8', 'Shared.Old', 'cross-seed', 0.1, 1), content_path: '/data/Shared.Old' },
    ];
    let r = await a.put('/api/seedrules', { rules: [
      { sid: qb, category: 'movies', ratio: 2, days: 10, mode: 'any', action: 'stop' },
      { sid: qb, category: 'tv', ratio: 1, days: 14, mode: 'all', action: 'remove' },
      { sid: qb, category: '*', days: 30, action: 'delete' },
      { sid: qb, category: 'empty' } ] });
    assert.equal(r.status, 200); assert.equal(r.data.rules.length, 3, 'a rule with neither ratio nor days is dropped');
    const calls = () => st.calls.filter(c => /qb (delete|\/api\/v2\/torrents\/(stop|pause))/.test(c));
    assert.ok(await wait(async () => calls().length >= 3), JSON.stringify(st.calls.slice(-6)));
    assert.ok(calls().some(c => c.includes('torrents/stop') && c.includes('1'.repeat(40))), 'movies: ratio met → stopped');
    assert.ok(calls().some(c => c.startsWith('qb delete') && c.includes('3'.repeat(40)) && c.endsWith('files=false')), 'tv: both met → removed, files kept');
    assert.ok(calls().some(c => c.startsWith(`qb delete ${'5'.repeat(40)}`) && c.endsWith('files=true')), 'every other: days met → deleted with files');
    assert.ok(await wait(async () => calls().some(c => c.startsWith('qb delete') && c.includes('7'.repeat(40)) && c.endsWith('files=false'))), 'files another torrent uses: only removed');
    const all = calls().join(' ');
    for (const h of ['2', '4', '6']) assert.ok(!all.includes(h.repeat(40)), 'not met, or keep-seeding: left alone ' + h);
    // Started again by hand: not stopped a second time.
    const before = calls().length; await new Promise(r => setTimeout(r, 1500));
    assert.equal(calls().length, before, 'once only');
    const g = await a.get('/api/seedrules');
    assert.equal(g.data.log.length, 4); assert.match(g.data.log.find(x => x.name === 'Shared.Old').why, /files kept/); assert.match(g.data.log.find(x => x.action === 'remove').why, /ratio 1\.20 of 1 and 15 of 14 days/);
  } finally { await s.stop(); srv.close(); }
});

test('older rules (minutes) become days, and their share limits are put back to qBittorrent\'s own', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  let s = await boot(), a = client(s.base); await setup(a);
  try {
    const qb = (await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: `${fb}/qbittorrent`, user: 'u', pass: 'p' })).data.id;
    await s.stop();
    const f = require('path').join(s.dir, 'db.json'), db = JSON.parse(require('fs').readFileSync(f, 'utf8'));
    db.seedRules = [{ sid: qb, category: '*', ratio: 2, minutes: 2880 }]; delete db.settings.seedRulesV2; require('fs').writeFileSync(f, JSON.stringify(db));
    s = await boot({}, s.dir); a = client(s.base); await a.post('/api/login', { name: 'admin', password: 'correct-horse' });
    const r = await a.get('/api/seedrules');
    assert.deepEqual(r.data.rules.map(x => [x.category, x.ratio, x.days, x.mode, x.action]), [['*', 2, 2, 'any', 'stop']]);
    assert.ok(fake.state.calls.some(c => c.includes('setShareLimits')), JSON.stringify(fake.state.calls.slice(-3)));
  } finally { await s.stop(); srv.close(); }
});

test('a private tracker with a seeding goal: the category rule waits for that goal, then wins over bonus slots', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  let s = await boot(), a = client(s.base); await setup(a);
  const st = fake.state, DAY = 86400, wait = async (f, ms = 8000) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 100)); } return true; };
  const mk = (c, name, ratio, days) => ({ hash: c.repeat(40), name, size: 1e9, progress: 1, category: 'movies', tags: '', state: 'uploading', ratio, seeding_time: days * DAY, dlspeed: 0, upspeed: 0, eta: 0, num_seeds: 1, num_leechs: 0, added_on: 1, completion_on: 1, save_path: '/nowhere', tracker: 'https://ssl.empirehost.me/a/announce' });
  try {
    const qb = (await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: `${fb}/qbittorrent`, user: 'u', pass: 'p' })).data.id;
    await s.stop();
    const f = require('path').join(s.dir, 'db.json'), db = JSON.parse(require('fs').readFileSync(f, 'utf8'));
    db.settings.seedGoals = { on: false, rules: [{ tracker: 'empirehost.me', ratio: 1, days: 14, how: 'either', bonus: 15 }] };
    require('fs').writeFileSync(f, JSON.stringify(db));
    s = await boot({ MONITOR_MS: '250' }, s.dir); a = client(s.base); await a.post('/api/login', { name: 'admin', password: 'correct-horse' });
    st.torrents = [mk('a', 'Ratio.Met.Goal.Not', 2.5, 0.5), mk('b', 'Ratio.Met.Goal.Met', 2.5, 20)];
    st.torrents[0].ratio = 0.8;   // past the category's 0.5, short of the tracker's ratio 1 and 14 days
    await a.put('/api/seedrules', { rules: [{ sid: qb, category: 'movies', ratio: 0.5, action: 'stop' }] });
    const calls = () => st.calls.filter(c => /torrents\/(stop|pause)/.test(c)).join(' ');
    assert.ok(await wait(async () => calls().includes('b'.repeat(40))), 'goal met: the category rule stops it, bonus slots or not');
    await new Promise(r => setTimeout(r, 1000));
    assert.ok(!calls().includes('a'.repeat(40)), 'tracker goal not met yet: it keeps seeding (no hit and run)');
  } finally { await s.stop(); srv.close(); }
});
