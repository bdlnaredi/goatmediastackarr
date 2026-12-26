// Stop or remove public torrents when done: private ones keep seeding; removing waits until Sonarr or Radarr imported it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');
const fakes = require('../lib/demo');

test('remove (files kept) once imported; private torrents and ones still in a queue are left', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot({ MONITOR_MS: '250' }), a = client(s.base); await setup(a);
  const st = fake.state, wait = async (f, ms = 8000) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 100)); } return true; };
  const mk = (c, name, priv) => ({ hash: c.repeat(40), name, size: 1e9, progress: 1, category: 'movies', tags: '', state: 'uploading', ratio: 0.1, private: priv, dlspeed: 0, upspeed: 0, eta: 0, num_seeds: 1, num_leechs: 0, added_on: 1, completion_on: 1, save_path: '/downloads' });
  try {
    await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: `${fb}/qbittorrent`, user: 'u', pass: 'p' });
    await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: `${fb}/radarr`, apiKey: 'k' });
    st.torrents = [mk('a', 'Public.Imported', false), mk('b', 'Private.One', true), mk('c', 'Public.Waiting', false)];
    st.queueExtra = [{ id: 50, downloadId: 'C'.repeat(40), title: 'Public.Waiting', status: 'completed', trackedDownloadState: 'importPending', trackedDownloadStatus: 'ok' }];
    const r = await a.put('/api/pubstop', { on: true, action: 'remove', cats: [] });
    assert.equal(r.data.action, 'remove');
    const dels = () => st.calls.filter(c => c.startsWith('qb delete'));
    assert.ok(await wait(async () => dels().length >= 1), JSON.stringify(st.calls.slice(-5)));
    assert.deepEqual(dels(), [`qb delete ${'a'.repeat(40)} files=false`]);
    // Imported now: removed too. The private one never.
    st.queueExtra = [];
    assert.ok(await wait(async () => dels().length >= 2, 90000), 'removed once imported');
    assert.ok(!dels().join(' ').includes('b'.repeat(40)), 'private keeps seeding');
    assert.equal((await a.get('/api/pubstop')).data.log[0].action, 'remove');
  } finally { await s.stop(); srv.close(); }
});
