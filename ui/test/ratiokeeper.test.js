// Ratio keeper: counting each tracker's upload and download, its standing, judging search results, and Prowlarr set
// per tracker (freeleech only in danger, priority by health, put back when turned off).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');
const RK = require('../lib/ratiokeeper');
const GB = RK.GB;

test('sites: tracker addresses and indexer addresses meet', () => {
  assert.equal(RK.siteOf('tracker.example.cc'), 'example.cc');
  assert.equal(RK.siteOf('www.Example.CC'), 'example.cc');
  assert.equal(RK.siteOf('announce.site.co.uk'), 'site.co.uk');
});

test('counting: deltas per torrent, a removed torrent still counts, a re-added one starts again', () => {
  const st = {};
  RK.accumulate(st, [{ hash: 'a', host: 't.x.org', up: 10, down: 100 }, { hash: 'b', host: 'x.org', up: 5, down: 0 }], 1);
  assert.deepEqual([st.trk['x.org'].up, st.trk['x.org'].down], [15, 100]);
  RK.accumulate(st, [{ hash: 'a', host: 't.x.org', up: 40, down: 100 }], 2);   // b removed: what it did stays
  assert.deepEqual([st.trk['x.org'].up, st.trk['x.org'].down], [45, 100]);
  RK.accumulate(st, [{ hash: 'a', host: 't.x.org', up: 3, down: 0 }], 3);      // added again: counts from zero
  assert.equal(st.trk['x.org'].up, 48);
});

test('standing and the buffer', () => {
  assert.equal(RK.standing({ up: 0, down: 0 }, {}).status, 'good', 'nothing downloaded yet');
  const g = RK.standing({ up: 300 * GB, down: 100 * GB }, { min: 1 }); assert.equal(g.status, 'good'); assert.equal(Math.round(g.buffer / GB), 200);
  assert.equal(RK.standing({ up: 130 * GB, down: 100 * GB }, { min: 1 }).status, 'watch');
  const d = RK.standing({ up: 1 * GB, down: 0 }, { min: 1, baseUp: 104 * GB, baseDown: 100 * GB });
  assert.equal(d.status, 'danger'); assert.equal(d.fromSite, true); assert.ok(Math.abs(d.ratio - 1.05) < 0.001);
});

test('judging a search result', () => {
  const danger = RK.standing({ up: 105 * GB, down: 100 * GB }, { min: 1 }), good = RK.standing({ up: 400 * GB, down: 100 * GB }, { min: 1 });
  const r = { size: 10 * GB, seeders: 50, leechers: 60 };
  assert.equal(RK.judge({ ...r, downloadVolumeFactor: 0 }, danger).verdict, 'good', 'freeleech is always fine');
  assert.equal(RK.judge(r, danger).verdict, 'avoid');
  assert.equal(RK.judge(r, good).verdict, 'good', 'many downloading it: good to seed');
  assert.equal(RK.judge({ ...r, leechers: 0 }, good).verdict, 'ok');
  assert.equal(RK.judge({ ...r, size: 500 * GB }, good).verdict, 'avoid', 'bigger than the buffer');
  assert.equal(RK.judge({ ...r, seeders: 0 }, good).verdict, 'avoid', 'dead');
  assert.match(RK.judge({ ...r, indexerFlags: ['freeleech'] }, null).why.join(), /freeleech/);
});

test('through the server: counted from qBittorrent, Prowlarr set by it, put back when off, search results judged', async () => {
  const puts = [];
  let indexers = [
    { id: 1, name: 'GoodTracker', priority: 25, privacy: 'private', protocol: 'torrent', indexerUrls: ['https://good.example/'], fields: [{ name: 'freeleech', type: 'checkbox', value: false }] },
    { id: 2, name: 'TightTracker', priority: 25, privacy: 'private', protocol: 'torrent', indexerUrls: ['https://tight.example/'], fields: [{ name: 'onlyFreeLeech', type: 'checkbox', value: false }] },
  ];
  const fake = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), j = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      if (u.pathname === '/qb/api/v2/auth/login') { res.writeHead(200, { 'Set-Cookie': 'SID=x' }); return res.end('Ok.'); }
      if (u.pathname === '/qb/api/v2/app/version') return res.end('v5.0.0');
      if (u.pathname === '/qb/api/v2/torrents/info') return j([
        { hash: 'a'.repeat(40), name: 'Good.Release', state: 'uploading', progress: 1, size: 50 * GB, uploaded: 300 * GB, downloaded: 100 * GB, ratio: 3, tracker: 'https://t.good.example/announce/x', category: 'tv' },
        { hash: 'b'.repeat(40), name: 'Tight.Release', state: 'uploading', progress: 1, size: 50 * GB, uploaded: 102 * GB, downloaded: 100 * GB, ratio: 1.02, tracker: 'https://tight.example/a/y', category: 'tv' }]);
      if (u.pathname === '/pr/api/v1/indexer' && req.method === 'GET') return j(indexers);
      if (u.pathname.startsWith('/pr/api/v1/indexer/') && req.method === 'PUT') { const x = JSON.parse(b); puts.push(x); indexers = indexers.map(i => i.id === x.id ? x : i); return j(x); }
      if (u.pathname === '/pr/api/v1/search') return j([
        { title: 'Show.S01.1080p', size: 20 * GB, seeders: 40, leechers: 3, indexer: 'TightTracker', indexerId: 2, downloadVolumeFactor: 1, uploadVolumeFactor: 1, protocol: 'torrent' },
        { title: 'Show.S01.720p', size: 8 * GB, seeders: 12, leechers: 1, indexer: 'TightTracker', indexerId: 2, downloadVolumeFactor: 0, uploadVolumeFactor: 1, indexerFlags: ['freeleech'], protocol: 'torrent' }]);
      j({});
    });
  }).listen(0);
  await new Promise(r => fake.once('listening', r));
  const base = `http://127.0.0.1:${fake.address().port}`;
  const s = await boot({ RATIO_MS: '300', MONITOR_MS: '300' }), a = client(s.base); await setup(a);
  try {
    await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: base + '/qb', user: 'u', pass: 'p' });
    await a.post('/api/services', { type: 'prowlarr', name: 'Prowlarr', url: base + '/pr', apiKey: 'k' });
    assert.equal((await a.put('/api/ratiokeeper', { on: true })).status, 200);
    const t0 = Date.now(); let d;
    while (Date.now() - t0 < 8000) { d = (await a.get('/api/ratiokeeper')).data; if (puts.length >= 2 && d.trackers.length === 2) break; await new Promise(r => setTimeout(r, 150)); }
    const by = n => d.trackers.find(t => t.name === n);
    assert.equal(by('GoodTracker').status, 'good'); assert.equal(by('TightTracker').status, 'danger');
    assert.equal(indexers.find(i => i.id === 2).fields[0].value, true, 'the tight tracker searches freeleech only');
    assert.equal(indexers.find(i => i.id === 2).priority, RK.PRIORITY.danger);
    assert.equal(indexers.find(i => i.id === 1).fields[0].value, false); assert.equal(indexers.find(i => i.id === 1).priority, RK.PRIORITY.good);
    // Search: the not-freeleech one from the tight tracker is to avoid, the freeleech one is good.
    const sr = (await a.get('/api/trackers/search?q=Show')).data;
    assert.equal(sr.find(x => x.title.endsWith('1080p')).ratio.verdict, 'avoid');
    assert.equal(sr.find(x => x.title.endsWith('720p')).ratio.verdict, 'good'); assert.equal(sr.find(x => x.title.endsWith('720p')).free, true);
    // The profile page's numbers: the site's own ratio, and counting starts again from them.
    await a.put('/api/ratiokeeper', { tracker: { site: 'tight.example', min: 0.5, baseUp: 500, baseDown: 100 } });
    const tt = (await a.get('/api/ratiokeeper')).data.trackers.find(t => t.site === 'tight.example');
    assert.equal(tt.min, 0.5); assert.ok(tt.ratio > 4.9 && tt.ratio < 5.1); assert.equal(tt.status, 'good');
    // Off: Prowlarr goes back to how it was.
    await a.put('/api/ratiokeeper', { on: false });
    assert.equal(indexers.find(i => i.id === 2).fields[0].value, false); assert.equal(indexers.find(i => i.id === 2).priority, 25);
    assert.equal(indexers.find(i => i.id === 1).priority, 25);
  } finally { await s.stop(); fake.close(); }
});
