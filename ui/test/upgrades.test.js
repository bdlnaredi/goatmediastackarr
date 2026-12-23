// Upgrades: what is below the quality its profile wants, and a search for better copies (all, or the ones picked).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');
const fakes = require('../lib/demo');

test('upgrades list what could be better and search for it', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    const rad = (await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: base + '/radarr', apiKey: 'k' })).data.id;
    const son = (await a.post('/api/services', { type: 'sonarr', name: 'Sonarr', url: base + '/sonarr', apiKey: 'k' })).data.id;
    const d = (await a.get('/api/upgrades')).data.apps;
    const r = d.find(x => x.sid === rad), t = d.find(x => x.sid === son);
    assert.equal(r.total, 2); assert.equal(r.items[0].quality, 'HDTV-720p'); assert.ok(r.items[0].wants, 'the profile it wants is named');
    assert.equal(t.total, 3); assert.equal(t.items[0].title, 'Demo Show S01E01'); assert.equal(t.items[0].sub, 'Chapter 1');

    assert.equal((await a.post('/api/upgrades/search', { sid: rad })).status, 200);
    assert.equal((await a.post('/api/upgrades/search', { sid: son, ids: [901, 902] })).status, 200);
    const cmds = (fake.state.cmds || []).map(x => x.app + ':' + x.name);
    assert.ok(cmds.includes('radarr:CutOffUnmetMoviesSearch'), cmds.join());
    assert.ok(fake.state.cmds.some(x => x.app === 'sonarr' && x.name === 'EpisodeSearch' && x.episodeIds.join() === '901,902'));
    assert.equal((await a.post('/api/upgrades/search', { sid: 'nope' })).status, 404);

    await a.post('/api/users', { name: 'u', password: 'useruser1', role: 'user' });
    const u = client(s.base); await u.post('/api/login', { name: 'u', password: 'useruser1' });
    assert.equal((await u.get('/api/upgrades')).status, 403, 'admins only');
  } finally { await s.stop(); srv.close(); }
});

test('better copies on Home: only what is still to be upgraded', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: base + '/radarr', apiKey: 'k' });
    await a.post('/api/services', { type: 'sonarr', name: 'Sonarr', url: base + '/sonarr', apiKey: 'k' });
    const l = (await a.get('/api/upgrades/feed')).data.list;
    assert.ok(l.some(x => x.kind === 'soon' && x.from === 'TELECINE' && x.release === 'digital'), 'a telecine whose digital release is around now');
    assert.ok(l.every(x => ['now', 'soon'].includes(x.kind)), 'nothing that was replaced already');
  } finally { await s.stop(); srv.close(); }
});

test('better copies leaves out new titles just imported, and films that already have the release that came out', async () => {
  const D = 864e5, at = d => new Date(Date.now() + d * D).toISOString(), Q = name => ({ quality: { name } });
  const film = (id, title, q, o = {}) => ({ id, title, year: 2026, tmdbId: id, hasFile: true, movieFile: { quality: Q(q) }, ...o });
  const q = (movie, downloadId, o = {}) => ({ movieId: movie.id, movie, downloadId, quality: Q('WEBDL-2160p'), size: 100, sizeleft: 50, trackedDownloadState: 'downloading', ...o });
  const real = film(1, 'Really upgrading', 'HDTV-720p'), fresh = film(2, 'Just added', 'WEBDL-2160p'), done = film(3, 'Imported', 'WEBDL-2160p'), no = film(4, 'Refused', 'Bluray-1080p');
  const answers = {
    '/api/v3/queue': { records: [q(real, 'AAA'), q(fresh, 'BBB', { sizeleft: 0, trackedDownloadState: 'importPending' }), q(done, 'CCC', { trackedDownloadState: 'imported' }), q(no, 'DDD', { trackedDownloadState: 'importPending', statusMessages: [{ messages: ['Not an upgrade for existing movie file'] }] }), q({ ...film(5, 'New', ''), hasFile: false }, 'EEE')] },
    '/api/v3/history/since': [{ eventType: 'downloadFolderImported', movieId: 2, downloadId: 'bbb', date: at(0) }],
    '/api/v3/wanted/cutoff': { records: [film(11, 'Cam, digital soon', 'CAM', { digitalRelease: at(5) }), film(12, 'WEB-DL, digital was out', 'WEBDL-1080p', { digitalRelease: at(-3) }), film(13, 'WEB-DL, disc soon', 'WEBDL-1080p', { digitalRelease: at(-3), physicalRelease: at(9) }), film(14, 'Blu-ray', 'Bluray-1080p', { physicalRelease: at(-2) })] },
  };
  const srv = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(answers[req.url.split('?')[0]] || { version: '5.0' })); }).listen(0);
  await new Promise(r => srv.once('listening', r));
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: `http://127.0.0.1:${srv.address().port}`, apiKey: 'k' });
    const l = (await a.get('/api/upgrades/feed')).data.list;
    assert.deepEqual(l.map(x => [x.kind, x.title, x.release || '']), [['now', 'Really upgrading', ''], ['soon', 'Cam, digital soon', 'digital'], ['soon', 'WEB-DL, disc soon', 'disc']]);
  } finally { await s.stop(); srv.close(); }
});
