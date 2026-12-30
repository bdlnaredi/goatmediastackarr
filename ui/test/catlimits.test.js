// Speed limits per category: a total for the category, shared out as limits on its torrents, and taken off again.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup, sleep } = require('./helpers');
const fakes = require('../lib/demo');

test('a category limit is shared among its moving torrents, follows changes, and is taken off again', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`, s = await boot({ MONITOR_MS: '150' }), a = client(s.base); await setup(a);
  try {
    const sv = (await a.post('/api/services', { type: 'qbittorrent', name: 'qBittorrent', url: `${fb}/qbittorrent`, user: 'u', pass: 'p' })).data;
    const id = sv.id || (await a.get('/api/services')).data.find(x => x.type === 'qbittorrent').id;
    const [t1, t2, mv, sw] = fake.state.torrents;
    assert.deepEqual((await a.get(`/api/qb/${id}/catlimits`)).data.limits, {});
    // tv: 1000 KB/s down and 100 up for both of its torrents together.
    let r = await a.put(`/api/qb/${id}/catlimits`, { limits: { tv: { dl: 1000, up: 100 }, movies: { dl: 0, up: 0 }, '': { dl: 5 } } });
    assert.deepEqual(r.data.limits, { tv: { dl: 1000, up: 100 } }, 'empty limits and names left out');
    assert.equal(t1.dl_limit, 512000); assert.equal(t2.dl_limit, 512000); assert.equal(t1.up_limit, 51200);
    assert.ok(!mv.dl_limit && !sw.dl_limit, 'other categories untouched');
    // One stops moving: the other gets most of the limit, the idle one a small part, so together they stay inside it.
    Object.assign(t2, { state: 'stalledDL', dlspeed: 0, upspeed: 0 });
    for (let i = 0; i < 120 && (t1.dl_limit !== 921600 || t1.up_limit !== 92160); i++) await sleep(100);
    assert.equal(t1.dl_limit, 921600); assert.equal(t2.dl_limit, 102400); assert.equal(t1.up_limit, 92160); assert.equal(t2.up_limit, 10240);
    assert.ok(t1.dl_limit + t2.dl_limit <= 1024000 && t1.up_limit + t2.up_limit <= 102400, 'never past the category limit');
    // One moved to another category: its limit is taken off.
    t2.category = 'software';
    for (let i = 0; i < 120 && (t2.dl_limit || t2.up_limit); i++) await sleep(100);
    assert.equal(t2.dl_limit, 0); assert.equal(t2.up_limit, 0);
    // The limit removed: the rest are freed too.
    await a.put(`/api/qb/${id}/catlimits`, { limits: {} });
    assert.equal(t1.dl_limit, 0); assert.equal(t1.up_limit, 0);
    // Only at some hours: outside them no limit; the days list keeps only real days.
    const hh = h => String((new Date().getHours() + h + 24) % 24).padStart(2, '0') + ':00';
    r = await a.put(`/api/qb/${id}/catlimits`, { limits: { tv: { dl: 1000, from: hh(2), to: hh(3), days: [0, 1, 2, 9, 'x'] } } });
    assert.deepEqual(r.data.limits.tv, { dl: 1000, up: 0, from: hh(2), to: hh(3), days: [0, 1, 2] }); assert.equal(r.data.now.tv, false);
    assert.equal(t1.dl_limit, 0, 'outside its hours');
    r = await a.put(`/api/qb/${id}/catlimits`, { limits: { tv: { dl: 1000, from: hh(-1), to: hh(1) } } });
    assert.equal(r.data.now.tv, true); assert.ok(t1.dl_limit > 0, 'inside its hours');
    r = await a.put(`/api/qb/${id}/catlimits`, { limits: { tv: { dl: 1000, days: [(new Date().getDay() + 1) % 7] } } });
    assert.equal(r.data.now.tv, false); assert.equal(t1.dl_limit, 0, 'not today');
    await a.put(`/api/qb/${id}/catlimits`, { limits: {} });
    const k = client(s.base); await a.post('/api/users', { name: 'kid', password: 'kidkidkid', role: 'user' }); await k.post('/api/login', { name: 'kid', password: 'kidkidkid' });
    assert.equal((await k.get(`/api/qb/${id}/catlimits`)).status, 403, 'admins only');
  } finally { await s.stop(); srv.close(); }
});
