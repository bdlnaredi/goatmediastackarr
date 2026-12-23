// RSS articles: the description as safe text and pictures, and what a release is of.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');
const fakes = require('../lib/demo');
const R = require('../lib/rssbody');

test('a description becomes text and pictures, and nothing else', () => {
  assert.deepEqual(R.blocks('<h2>Film &amp; more</h2><p>One<br/>Two <b>bold</b></p><ul><li>A</li><li>B</li></ul><img src="/p/a.jpg" onerror="alert(1)"><script>alert(2)</script>', 'https://site.org/feed'), [
    { t: 'h', v: 'Film & more' }, { t: 'p', v: 'One' }, { t: 'p', v: 'Two bold' }, { t: 'li', v: 'A' }, { t: 'li', v: 'B' }, { t: 'img', v: 'https://site.org/p/a.jpg' }]);
  assert.deepEqual(R.blocks('&lt;p&gt;Escaped&lt;/p&gt;'), [{ t: 'p', v: 'Escaped' }]);
  assert.deepEqual(R.blocks('[b]Info[/b]\nSize: 2 GB\n[img]http://pics.org/x.png[/img]'), [{ t: 'p', v: 'Info' }, { t: 'p', v: 'Size: 2 GB' }, { t: 'img', v: 'https://pics.org/x.png' }]);
  assert.deepEqual(R.blocks('<img src="javascript:alert(1)"><img src="data:text/html,x"><img src=""><img width="1" height="1" src="https://t.org/c.gif"><iframe src="https://x.org"></iframe>', 'https://site.org/f?passkey=abc'), []);
  // The member's key in a tracker's addresses is never passed on.
  const l = JSON.stringify(R.blocks('Get https://t.org/download.php?id=1&passkey=SECRET1 or https://t.org/dl/0123456789abcdef0123456789abcdef/x now. <img src="https://t.org/i.png?token=SECRET2">'));
  assert.ok(!/SECRET|0123456789abcdef/.test(l), l); assert.match(l, /now\./);
  const t0 = Date.now(); R.blocks('<a "'.repeat(20000)); R.blocks('<'.repeat(60000)); R.blocks('[img]'.repeat(12000)); R.blocks('<!--'.repeat(15000)); R.blocks('<script>'.repeat(7000)); assert.ok(Date.now() - t0 < 3000, 'a broken feed does not hang it: ' + (Date.now() - t0));
  assert.equal(R.pageOf({ link: 'https://t.org/details/42', torrentURL: 'https://t.org/dl/42.torrent' }), 'https://t.org/details/42');
  assert.equal(R.pageOf({ link: 'https://t.org/download.php/42/x.torrent' }), ''); assert.equal(R.pageOf({ link: 'https://t.org/t/42?passkey=x' }), '');
});

test('what a release is of', () => {
  assert.deepEqual(R.release('Harbor.Lights.S03E01.1080p.WEB'), { tv: true, title: 'Harbor Lights', year: 0 });
  assert.deepEqual(R.release('[Movies] Glass Meridian (2024) 1080p'), { tv: false, title: 'Glass Meridian', year: 2024 });
  assert.deepEqual(R.release('Neon.City.2049.2017.2160p.BluRay'), { tv: false, title: 'Neon City 2049', year: 2017 });
  assert.deepEqual(R.release('The.Office.2005.S01.COMPLETE'), { tv: true, title: 'The Office', year: 2005 });
  assert.equal(R.release('Some album FLAC'), null);
  assert.equal(R.pick({ title: 'Heat', year: 1995 }, [{ title: 'Heat', year: 2013 }, { title: 'White Heat', year: 1995 }, { title: 'Heat', year: 1995, x: 1 }]).x, 1);
});

test('one article through the server', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const b = `http://127.0.0.1:${srv.address().port}`, s = await boot(), a = client(s.base); await setup(a);
  try {
    const id = (await a.post('/api/services', { type: 'qbittorrent', name: 'qBittorrent', url: b + '/qbittorrent', user: 'u', pass: 'p' })).data.id;
    await a.post('/api/services', { type: 'sonarr', name: 'Sonarr', url: b + '/sonarr', apiKey: 'k' });
    const get = (n, x = '') => a.get(`/api/rss/${id}/article${x}?feed=Open%20Movies&id=${n}`);
    const d = (await get('a1')).data; assert.ok(d.blocks.some(x => x.t === 'img')); assert.ok(d.blocks.some(x => x.v.includes('a "lost" radio'))); assert.equal(d.page, 'https://example.org/details/42');
    assert.equal(JSON.stringify(d).includes('magnet:'), false);
    const n = (await get('a3', '/about')).data.about; assert.equal(n.title, 'Harbor Lights'); assert.ok(n.tv && n.poster);
    assert.equal((await get('nope')).status, 404);
  } finally { await s.stop(); srv.close(); }
});
