// Finished downloads into the library: by themselves when Sonarr or Radarr clearly knows what they are, by hand otherwise.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');
const fakes = require('../lib/demo');

test('importing a download by hand: what Sonarr and Radarr see, with choices, admins only', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot(), a = client(s.base); await setup(a);
  const st = fake.state, imports = () => st.imports || [];
  try {
    const qbid = (await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: `${fb}/qbittorrent`, user: 'u', pass: 'p' })).data.id;
    const son = (await a.post('/api/services', { type: 'sonarr', name: 'Sonarr', url: `${fb}/sonarr`, apiKey: 'k' })).data.id;
    const rad = (await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: `${fb}/radarr`, apiKey: 'k' })).data.id;
    const now = Math.floor(Date.now() / 1000), mk = (hash, name, category) => ({ hash, name, size: 1e9, progress: 1, category, tags: '', state: 'stalledUP', dlspeed: 0, upspeed: 0, eta: 0, ratio: 0, num_seeds: 1, num_leechs: 0, added_on: now - 100, completion_on: now, save_path: '/downloads', amount_left: 0, uploaded: 0, downloaded: 1e9, priority: 0, tracker: '', seeding_time: 0 });
    st.torrents.push(mk('b'.repeat(40), 'Unknown.Thing.2025.1080p', 'movies'));
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(imports().length, 0, 'nothing is imported by itself any more');
    // By hand: what Sonarr and Radarr see, then import it as a chosen movie.
    let r = await a.get(`/api/import/look?qb=${qbid}&hash=${'b'.repeat(40)}`);
    assert.equal(r.status, 200); assert.equal(r.data.apps[0].type, 'radarr', 'the category says movies, so Radarr first');
    assert.equal(r.data.apps[0].files[0].match, null); assert.deepEqual(r.data.apps[0].files[0].why, ['Unknown Movie']);
    const f = r.data.apps[0].files[0];
    r = await a.post('/api/import', { sid: rad, hash: 'b'.repeat(40), name: 'Unknown.Thing', mode: 'move', files: [{ path: f.path, id: 3, quality: f.quality, languages: f.languages }] });
    assert.equal(r.status, 200); const last = imports().slice(-1)[0];
    assert.equal(last.importMode, 'move'); assert.equal(last.files[0].movieId, 3);
    // A show by season and episode number.
    r = await a.post('/api/import', { sid: son, files: [{ path: '/downloads/x/x.mkv', id: st.shows[0].id, season: 1, episode: 1, quality: f.quality }] });
    assert.equal(r.status, 200); assert.equal(imports().slice(-1)[0].files[0].episodeIds.length, 1);
    assert.equal((await a.post('/api/import', { sid: son, files: [{ path: '/downloads/x.mkv', id: st.shows[0].id, season: 99, episode: 1 }] })).status, 400);
    assert.equal((await a.post('/api/import', { sid: rad, files: [{ path: 'relative.mkv', id: 3 }] })).status, 400);
    await a.post('/api/users', { name: 'u', password: 'useruser1', role: 'user' });
    const u = client(s.base); await u.post('/api/login', { name: 'u', password: 'useruser1' });
    assert.equal((await u.get(`/api/import/look?qb=${qbid}&hash=${'b'.repeat(40)}`)).status, 403);
  } finally { await s.stop(); srv.close(); }
});

test('a download Sonarr or Radarr could not import: one alert, with their reason', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot({ MONITOR_MS: '250' }), a = client(s.base); await setup(a);
  const wait = async (f, ms = 8000) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 100)); } return true; };
  const bell = async () => (await a.get('/api/notifications')).data.items.filter(x => /could not import/.test(x.title));
  try {
    await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: `${fb}/radarr`, apiKey: 'k' });
    await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: `${fb}/qbittorrent`, user: 'u', pass: 'p' });
    fake.state.queueExtra = [{ id: 77, downloadId: 'ABC123', title: 'Glass.Meridian.2024.1080p.WEB', status: 'completed', trackedDownloadStatus: 'warning', trackedDownloadState: 'importBlocked',
      statusMessages: [{ title: 'Glass.Meridian.2024.1080p.WEB', messages: ['Not an upgrade for existing movie file'] }], movie: { title: 'Glass Meridian' } }];
    assert.ok(await wait(async () => (await bell()).length === 1), 'alerted');
    const x = (await bell())[0];
    assert.equal(x.title, 'Radarr could not import Glass Meridian'); assert.match(x.body, /Not an upgrade for existing movie file/);
    await new Promise(r => setTimeout(r, 2500));
    assert.equal((await bell()).length, 1, 'once, not on every check');
    assert.equal((await a.get('/api/import/settings')).status, 404, 'the automatic import setting is gone');
    // Only the ticked categories: this one is in "tv", so a "movies"-only setting keeps it quiet.
    fake.state.torrents.push({ hash: 'def456', name: 'Paper.Moons.2024', category: 'tv', progress: 1, state: 'stalledUP', size: 1, added_on: 1, completion_on: 1, save_path: '/downloads' });
    assert.deepEqual((await a.put('/api/import/alerts', { cats: ['movies'] })).data.cats, ['movies']);
    fake.state.queueExtra.push({ ...fake.state.queueExtra[0], id: 78, downloadId: 'DEF456', title: 'Paper.Moons.2024', movie: { title: 'Paper Moons' } });
    await new Promise(r => setTimeout(r, 2500));
    assert.ok(!(await bell()).some(x => /Paper Moons/.test(x.title)), 'not a ticked category: no alert');
    await a.put('/api/import/alerts', { cats: ['tv'] });
    fake.state.torrents.push({ hash: 'd'.repeat(40), name: 'Iron.Orchard', category: 'tv', progress: 1, state: 'stalledUP', size: 1, added_on: 1, completion_on: 1, save_path: '/downloads' });
    fake.state.queueExtra.push({ ...fake.state.queueExtra[0], id: 79, downloadId: 'D'.repeat(40), title: 'Iron.Orchard', movie: { title: 'Iron Orchard' } });
    assert.ok(await wait(async () => (await bell()).some(x => /Iron Orchard/.test(x.title))), 'a ticked category: alerted');
  } finally { await s.stop(); srv.close(); }
});
