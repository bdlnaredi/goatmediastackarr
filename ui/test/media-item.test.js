// A title's page in the app: a movie with where the owner stopped, and a show with its seasons, episodes and next one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');

test('a title page knows the movie or show, its seasons and episodes', async () => {
  const ep = (s, e, seen) => ({ type: 'episode', ratingKey: `5${s}${e}`, parentIndex: s, index: e, title: 'Ep ' + e, grandparentTitle: 'Tide', grandparentRatingKey: '50', parentRatingKey: '5' + s, duration: 1.8e6, viewCount: seen ? 1 : 0, librarySectionID: 2 });
  const eps = [ep(1, 1, true), ep(1, 2, true), ep(2, 1, false), ep(2, 2, false)];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), j = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const M = a => j({ MediaContainer: { Metadata: a } });
    if (u.pathname === '/library/metadata/77') return M([{ type: 'movie', ratingKey: '77', title: 'Quiet Orbit', year: 2021, duration: 6e6, viewOffset: 1.5e6, summary: 'Space.', Genre: [{ tag: 'Drama' }], librarySectionID: 1 }]);
    if (u.pathname === '/library/metadata/50') return M([{ type: 'show', ratingKey: '50', title: 'Tide', childCount: 2, librarySectionID: 2 }]);
    if (u.pathname === '/library/metadata/50/children') return M([1, 2].map(n => ({ type: 'season', ratingKey: '5' + n, index: n, title: 'Season ' + n, leafCount: 2, viewedLeafCount: n === 1 ? 2 : 0 })));
    if (u.pathname === '/library/metadata/51/children' || u.pathname === '/library/metadata/52/children') return M(eps.filter(x => x.parentRatingKey === u.pathname.split('/')[3]));
    if (u.pathname === '/library/metadata/50/allLeaves') return M(eps);
    if (u.pathname === '/accounts') return j({ MediaContainer: { Account: [] } });
    j({ MediaContainer: { machineIdentifier: 'm1' } });
  }).listen(0);
  await new Promise(r => srv.once('listening', r));
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    const sid = (await a.post('/api/services', { type: 'plex', name: 'Plex', url: `http://127.0.0.1:${srv.address().port}`, apiKey: 'tok' })).data.id;
    let r = await a.get(`/api/media/item?sid=${sid}&key=77`);
    assert.equal(r.status, 200); assert.equal(r.data.kind, 'movie'); assert.equal(r.data.title, 'Quiet Orbit'); assert.equal(r.data.duration, 6000);
    assert.equal(r.data.progress, 0.25); assert.equal(r.data.may, true); assert.equal(r.data.machine, 'm1');
    r = await a.get(`/api/media/item?sid=${sid}&key=50`);
    assert.equal(r.data.kind, 'show'); assert.deepEqual(r.data.seasons.map(x => x.left), [0, 2]);
    assert.equal(r.data.season, '52', 'opens on the first season with episodes left');
    assert.deepEqual(r.data.episodes.map(x => x.sub), ['S02E01 Ep 1', 'S02E02 Ep 2']);
    assert.equal(r.data.next.key, '521');
    r = await a.get(`/api/media/item?sid=${sid}&key=50&season=51`);
    assert.equal(r.data.season, '51'); assert.ok(r.data.episodes.every(x => x.watched));
    assert.equal((await a.get('/api/media/item?sid=nope&key=1')).status, 400);
  } finally { await s.stop(); srv.close(); }
});
