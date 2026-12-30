// Disk guard: downloads pause when a disk has less free space than the limit, and only those start again with room.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { boot, client, setup } = require('./helpers');
const fakes = require('../lib/demo');

test('disk guard pauses the downloads still going when a disk is nearly full, and starts the same ones again', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-'));
  const s = await boot({ MONITOR_MS: '250', DOWNLOADS_DIR: d, MEDIA_DIR: d }), a = client(s.base); await setup(a);
  const st = fake.state, wait = async f => { for (let i = 0; i < 80 && !f(); i++) await new Promise(r => setTimeout(r, 100)); return f(); };
  try {
    await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: `http://127.0.0.1:${srv.address().port}/qbittorrent`, user: 'u', pass: 'p' });
    const mk = (c, progress, state) => ({ hash: c.repeat(40), name: 'T' + c, size: 1e9, progress, category: 'tv', tags: '', state, ratio: 0, dlspeed: 1, upspeed: 0, eta: 9, num_seeds: 1, num_leechs: 0, added_on: 1, completion_on: 0, save_path: d });
    st.torrents = [mk('1', 0.4, 'downloading'), mk('2', 0.1, 'stalledDL'), mk('3', 1, 'uploading'), mk('4', 0.5, 'stoppedDL')];
    const stops = () => st.calls.filter(c => /torrents\/(stop|pause)/.test(c)).join(' '), starts = () => st.calls.filter(c => /torrents\/(start|resume)/.test(c)).join(' ');
    // A limit far above any disk: "nearly full".
    let r = await a.put('/api/dlrules', { disk: { on: true, minGB: 10000 } }); assert.equal(r.status, 200);
    assert.ok(await wait(() => stops().includes('1'.repeat(40)) && stops().includes('2'.repeat(40))), stops());
    assert.ok(!stops().includes('3'.repeat(40)) && !stops().includes('4'.repeat(40)), 'finished or already stopped: not touched');
    // Room again: the same ones start, not the one stopped by hand.
    r = await a.put('/api/dlrules', { disk: { on: true, minGB: 1 } }); assert.equal(r.status, 200);
    assert.ok(await wait(() => starts().includes('1'.repeat(40))), starts());
    assert.ok(starts().includes('2'.repeat(40)) && !starts().includes('4'.repeat(40)), 'only those it paused');
  } finally { await s.stop(); srv.close(); }
});
